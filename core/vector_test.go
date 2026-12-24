package core_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/pocketbase/dbx"
)

const vectorTestPNG = "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR chart"

func setupVectorsTest(t testing.TB) (*tests.TestApp, *tests.EmbeddingsFakeServer, *core.Collection) {
	app, err := tests.NewTestApp()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.Cleanup)

	server := tests.NewEmbeddingsFakeServer(t, map[string][]float64{
		"pago":     {1, 0.1, 0},
		"pasarela": {1, 0, 0},
		"chart":    {0.5, 1, 0},
	})
	app.Settings().LLM = core.LLMConfig{
		Providers: []core.LLMProviderConfig{{Name: "fake", Provider: llm.ProviderGemini, BaseURL: server.URL, Enabled: true}},
		Logs:      core.LLMLogsConfig{Enabled: true, MaxDays: 7},
	}

	collection := core.NewBaseCollection("notes")
	collection.Fields.Add(
		&core.TextField{Name: "text", Max: 100000},
		&core.TextField{Name: "secret", Hidden: true},
		&core.NumberField{Name: "total"},
		&core.FileField{Name: "files", MaxSelect: 5, MaxSize: 1 << 20},
	)
	if err := app.Save(collection); err != nil {
		t.Fatal(err)
	}

	return app, server, collection
}

func newVectorsTestRecord(t testing.TB, app core.App, collection *core.Collection, text string, files ...string) *core.Record {
	record := core.NewRecord(collection)
	record.Set("text", text)
	record.Set("secret", "x")

	uploads := []*filesystem.File{}
	for i, content := range files {
		f, err := filesystem.NewFileFromBytes([]byte(content), fmt.Sprintf("f%d.bin", i))
		if err != nil {
			t.Fatal(err)
		}
		uploads = append(uploads, f)
	}
	record.Set("files", uploads)

	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}

	return record
}

func countVectors(t testing.TB, app core.App, where dbx.HashExp) int {
	var total int
	if err := app.DB().Select("count(*)").From(core.VectorsTableName).Where(where).Row(&total); err != nil {
		t.Fatal(err)
	}
	return total
}

func TestVectorsSaveAndSearch(t *testing.T) {
	app, server, collection := setupVectorsTest(t)
	ctx := context.Background()

	text := newVectorsTestRecord(t, app, collection, "Incidencia en la pasarela")
	media := newVectorsTestRecord(t, app, collection, "Otra cosa", vectorTestPNG, string(tests.PDF("nada", "informe")))

	if err := app.SaveVectors(ctx, text, core.VectorContent{Field: "text"}); err != nil {
		t.Fatal(err)
	}
	if err := app.SaveVectors(ctx, media, core.VectorContent{Text: "custom"}, core.VectorContent{Field: "files"}); err != nil {
		t.Fatal(err)
	}

	if last := server.Batches()[1]; strings.Join(last, "|") != "title: none | text: custom|image/png|application/pdf|application/pdf" {
		t.Fatalf("Unexpected batch %q", last)
	}

	matches, err := app.SearchVectors(ctx, collection, nil, "¿por qué se cayó el pago?", 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) != 2 || matches[0].RecordId != text.Id || matches[0].Kind != "text" || matches[0].Text != "Incidencia en la pasarela" || matches[0].Score < 0.99 {
		t.Fatalf("Unexpected matches %v", matches)
	}
	// only the closest content of the record
	if m := matches[1]; m.RecordId != media.Id || m.Kind != "image" || m.Text != "" || m.Location["field"] != "files" || m.Location["file"] != media.GetStringSlice("files")[0] || m.Score > 0.8 {
		t.Fatalf("Unexpected second match %v", m)
	}

	// restricted
	query := app.DB().Select("id").From("notes").Where(dbx.HashExp{"id": media.Id})
	if matches, err = app.SearchVectors(ctx, collection, query, "pago", 10); err != nil || len(matches) != 1 || matches[0].RecordId != media.Id {
		t.Fatalf("Unexpected restricted matches %v (%v)", matches, err)
	}

	// logged
	app.FlushLLMLogs()
	logs := []*core.LLMLog{}
	if err := app.LLMLogQuery().All(&logs); err != nil || len(logs) != 4 || logs[0].Model != "gemini-embedding-2" || logs[0].Status != core.LLMLogStatusSuccess {
		t.Fatalf("Unexpected logs %v (%v)", logs, err)
	}

	// another model doesn't use the old vectors
	app.Settings().LLM.Embeddings = core.LLMEmbeddingsConfig{Provider: "fake", Model: "other"}
	if matches, err = app.SearchVectors(ctx, collection, nil, "pago", 10); err != nil || len(matches) != 0 {
		t.Fatalf("Expected no matches from another model, got %v (%v)", matches, err)
	}
}

func TestVectorsReplaceAndDelete(t *testing.T) {
	app, server, collection := setupVectorsTest(t)
	ctx := context.Background()

	long := newVectorsTestRecord(t, app, collection, strings.Repeat("palabra ", 12000)) // more than one request
	if err := app.SaveVectors(ctx, long, core.VectorContent{Field: "text"}, core.VectorContent{Text: strings.Repeat("a", 2000*70)}); err != nil {
		t.Fatal(err)
	}
	total := countVectors(t, app, dbx.HashExp{"record": long.Id})
	if batches := server.Batches(); len(batches) != 2 || len(batches[0]) != 100 || len(batches[0])+len(batches[1]) != total {
		t.Fatalf("Expected 2 requests for %d vectors, got %d", total, len(batches))
	}

	if err := app.SaveVectors(ctx, long, core.VectorContent{Text: "short"}); err != nil {
		t.Fatal(err)
	}
	if total := countVectors(t, app, dbx.HashExp{"record": long.Id}); total != 1 {
		t.Fatalf("Expected the vectors to be replaced, got %d", total)
	}

	// a failed request keeps the old ones
	server.Status = 500
	var apiErr *llm.APIError
	if err := app.SaveVectors(ctx, long, core.VectorContent{Text: "new"}); !errors.As(err, &apiErr) {
		t.Fatalf("Expected a provider error, got %v", err)
	}
	server.Status = 200
	if total := countVectors(t, app, dbx.HashExp{"text": "short"}); total != 1 {
		t.Fatal("Expected the old vectors to be preserved")
	}

	if err := app.Delete(long); err != nil {
		t.Fatal(err)
	}
	if total := countVectors(t, app, nil); total != 0 {
		t.Fatalf("Expected the vectors to be deleted with the record, got %d", total)
	}

	other := newVectorsTestRecord(t, app, collection, "a")
	if err := app.SaveVectors(ctx, other, core.VectorContent{Field: "text"}); err != nil {
		t.Fatal(err)
	}
	if err := app.Delete(collection); err != nil {
		t.Fatal(err)
	}
	if total := countVectors(t, app, nil); total != 0 {
		t.Fatalf("Expected the vectors to be deleted with the collection, got %d", total)
	}
}

func TestVectorsInvalidContents(t *testing.T) {
	app, server, collection := setupVectorsTest(t)
	record := newVectorsTestRecord(t, app, collection, "a", "\x00\x01\x02")

	for name, content := range map[string]core.VectorContent{
		"empty":            {},
		"both":             {Text: "a", Field: "text"},
		"missing field":    {Field: "missing"},
		"hidden field":     {Field: "secret"},
		"number field":     {Field: "total"},
		"unsupported file": {Field: "files"},
	} {
		if err := app.SaveVectors(context.Background(), record, content); !errors.Is(err, core.ErrInvalidVectorContent) {
			t.Fatalf("[%s] Expected ErrInvalidVectorContent, got %v", name, err)
		}
	}

	if err := app.SaveVectors(context.Background(), core.NewRecord(collection), core.VectorContent{Text: "a"}); !errors.Is(err, core.ErrInvalidVectorContent) {
		t.Fatalf("Expected ErrInvalidVectorContent for a new record, got %v", err)
	}

	if total := len(server.Batches()); total != 0 {
		t.Fatalf("Expected no provider requests, got %d", total)
	}

	app.Settings().LLM.Providers[0].Provider = llm.ProviderAnthropic
	if err := app.SaveVectors(context.Background(), record, core.VectorContent{Text: "a"}); !errors.Is(err, core.ErrVectorsNotConfigured) {
		t.Fatalf("Expected ErrVectorsNotConfigured, got %v", err)
	}
}
