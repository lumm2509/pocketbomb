package core

import (
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"io"
	"maps"
	"time"

	"github.com/gabriel-vasile/mimetype"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/lumm2509/pocketbomb/tools/hook"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/lumm2509/pocketbomb/tools/vector"
	"github.com/pocketbase/dbx"
)

// VectorsTableName is the db table name of the records vectors.
const VectorsTableName = "_vectors"

const (
	// maxVectorsPerRecord is the max number of vectors of a single record.
	maxVectorsPerRecord = 2000

	// maxVectorFileSize is the max size of a file to embed.
	maxVectorFileSize int64 = 50 << 20

	// The files are sent inside the provider request, so it is limited also by size.
	maxVectorsPerRequest     = 100
	maxVectorsRequestSize    = 14 << 20 // ~19MB as base64
	defaultVectorsDimensions = 1536
)

// defaultEmbeddingsModels are the embeddings models used when the settings don't specify one.
//
// The Gemini one supports also images, audios, videos and PDFs.
var defaultEmbeddingsModels = map[string]string{
	llm.ProviderGemini: "gemini-embedding-2",
	llm.ProviderOpenAI: "text-embedding-3-small",
}

var (
	// ErrVectorsNotConfigured is returned if there is no LLM provider for the embeddings.
	ErrVectorsNotConfigured = errors.New("there is no enabled LLM provider with an embeddings model")

	// ErrInvalidVectorContent is returned if a [VectorContent] can't be embedded.
	ErrInvalidVectorContent = errors.New("invalid vector content")
)

// VectorContent defines something of a record to be searched by its meaning.
//
// Either Text or Field must be set.
type VectorContent struct {
	// Text is a custom text. It is returned with the matches,
	// aka. everyone that can view the record can also read it.
	Text string `form:"text" json:"text"`

	// Field is the name of a text, editor or file field of the record.
	// The hidden fields are not allowed.
	Field string `form:"field" json:"field"`
}

// VectorMatch defines a record found by its meaning.
type VectorMatch struct {
	// RecordId is the id of the found record.
	RecordId string `db:"record" json:"recordId"`

	// Score is the similarity of the closest content of the record (1 is the same meaning).
	// The scores of different models are not comparable.
	Score float64 `db:"score" json:"score"`

	// Kind is the kind of that content, e.g. text or image (see [vector.Kind]).
	Kind string `db:"kind" json:"kind"`

	// Text is empty if the content is not a text.
	Text string `db:"text" json:"text"`

	// Location is where the content is in the record, e.g. {"field": "file", "file": "a.pdf", "page": 3}.
	Location types.JSONMap[any] `db:"location" json:"location"`
}

type recordVector struct {
	space string
	data  []byte
	piece *vector.Piece
}

// SaveVectors replaces the vectors of the record with the ones of the specified contents,
// so that the record could be found by their meaning with [App.SearchVectors].
//
// The vectors are NOT updated when the record changes, but they are deleted with it.
func (app *BaseApp) SaveVectors(ctx context.Context, record *Record, contents ...VectorContent) error {
	if record.IsNew() || record.Collection().IsView() {
		return fmt.Errorf("%w: only the saved records of non-view collections can have vectors", ErrInvalidVectorContent)
	}

	pieces, err := app.vectorPieces(ctx, record, contents)
	if err != nil {
		return err
	}

	vectors, err := app.embedVectorPieces(ctx, pieces)
	if err != nil {
		return err
	}

	return app.RunInTransaction(func(txApp App) error {
		// it could have been deleted in the meantime
		if _, err := txApp.FindRecordById(record.Collection(), record.Id); err != nil {
			return err
		}

		if err := txApp.DeleteVectors(record); err != nil {
			return err
		}

		for _, v := range vectors {
			location, err := json.Marshal(v.piece.Location)
			if err != nil {
				return err
			}

			_, err = txApp.DB().Insert(VectorsTableName, dbx.Params{
				"collection": record.Collection().Id,
				"record":     record.Id,
				"space":      v.space,
				"kind":       v.piece.Kind,
				"text":       v.piece.Text,
				"location":   string(location),
				"vector":     v.data,
			}).WithContext(ctx).Execute()
			if err != nil {
				return err
			}
		}

		return nil
	})
}

// DeleteVectors deletes all vectors of the record.
func (app *BaseApp) DeleteVectors(record *Record) error {
	_, err := app.NonconcurrentDB().Delete(VectorsTableName, dbx.HashExp{
		"collection": record.Collection().Id,
		"record":     record.Id,
	}).Execute()

	return err
}

// SearchVectors returns the collection records whose contents are the
// closest in meaning to the text, starting with the closest one.
//
// The optional records query must select only the ids of the records to search in
// (e.g. the ones that the user can view).
func (app *BaseApp) SearchVectors(ctx context.Context, collection *Collection, records *dbx.SelectQuery, text string, limit int) ([]*VectorMatch, error) {
	embedded, err := app.embed(ctx, llm.EmbedPurposeQuery, []llm.EmbedContent{{Text: text}})
	if err != nil {
		return nil, err
	}

	return searchVectors(app, ctx, collection, records, embedded, limit)
}

func searchVectors(app App, ctx context.Context, collection *Collection, records *dbx.SelectQuery, embedded *embeddedContents, limit int) ([]*VectorMatch, error) {
	// note: all vectors are compared because an approximate index can't be combined
	// with the records query without missing some of the closest ones
	query := app.ConcurrentDB().
		Select(
			"record", "kind", "text", "location",
			// with a single min() SQLite takes the other columns from the same row
			"1 - min(vec_distance_cosine([[vector]], {:queryVector})) AS [[score]]",
		).
		From(VectorsTableName).
		AndWhere(dbx.HashExp{"collection": collection.Id, "space": embedded.space}).
		AndBind(dbx.Params{"queryVector": embedded.vectors[0]}).
		GroupBy("record").
		OrderBy("score DESC", "record").
		Limit(int64(limit)).
		WithContext(ctx)

	if records != nil {
		subquery := records.Build()
		query.AndWhere(dbx.NewExp("[[record]] IN ("+subquery.SQL()+")", subquery.Params()))
	}

	matches := []*VectorMatch{}
	if err := query.All(&matches); err != nil {
		return nil, err
	}

	return matches, nil
}

// vectorPieces loads and divides the contents of the record.
func (app *BaseApp) vectorPieces(ctx context.Context, record *Record, contents []VectorContent) ([]*vector.Piece, error) {
	var fsys *filesystem.System
	result := []*vector.Piece{}

	add := func(content *vector.Content, location vector.Location) error {
		pieces, err := vector.Split(ctx, content)
		if err != nil {
			return fmt.Errorf("%w: %w", ErrInvalidVectorContent, err)
		}

		if len(result)+len(pieces) > maxVectorsPerRecord {
			return fmt.Errorf("%w: a record can't have more than %d vectors", ErrInvalidVectorContent, maxVectorsPerRecord)
		}

		for _, p := range pieces {
			if p.Location == nil {
				p.Location = vector.Location{}
			}
			maps.Copy(p.Location, location)
			result = append(result, p)
		}

		return nil
	}

	for _, c := range contents {
		if (c.Text == "") == (c.Field == "") {
			return nil, fmt.Errorf("%w: either text or field must be set", ErrInvalidVectorContent)
		}

		if c.Text != "" {
			if err := add(&vector.Content{Text: c.Text}, nil); err != nil {
				return nil, err
			}
			continue
		}

		field := record.Collection().Fields.GetByName(c.Field)
		if field == nil || field.GetHidden() {
			return nil, fmt.Errorf("%w: missing or hidden field %q", ErrInvalidVectorContent, c.Field)
		}

		switch field.Type() {
		case FieldTypeText, FieldTypeEditor:
			if text := record.GetString(c.Field); text != "" {
				if err := add(&vector.Content{Text: text}, vector.Location{"field": c.Field}); err != nil {
					return nil, err
				}
			}
		case FieldTypeFile:
			if fsys == nil {
				var err error
				if fsys, err = app.NewFilesystem(); err != nil {
					return nil, err
				}
				defer fsys.Close()
				fsys.SetContext(ctx)
			}

			for _, name := range record.GetStringSlice(c.Field) {
				content, err := readVectorFile(fsys, record.BaseFilesPath()+"/"+name)
				if err != nil {
					return nil, err
				}
				if err := add(content, vector.Location{"field": c.Field, "file": name}); err != nil {
					return nil, err
				}
			}
		default:
			return nil, fmt.Errorf("%w: the field %q is not a text, editor or file", ErrInvalidVectorContent, c.Field)
		}
	}

	return result, nil
}

func readVectorFile(fsys *filesystem.System, key string) (*vector.Content, error) {
	r, err := fsys.GetReader(key)
	if err != nil {
		return nil, err
	}
	defer r.Close()

	if r.Size() > maxVectorFileSize {
		return nil, fmt.Errorf("%w: the file can't be larger than %dMB", ErrInvalidVectorContent, maxVectorFileSize>>20)
	}

	data, err := io.ReadAll(r)
	if err != nil {
		return nil, err
	}

	return &vector.Content{Data: data, MimeType: mimetype.Detect(data).String()}, nil
}

// embedVectorPieces makes the vectors of the pieces with as few provider requests as possible.
func (app *BaseApp) embedVectorPieces(ctx context.Context, pieces []*vector.Piece) ([]*recordVector, error) {
	result := make([]*recordVector, 0, len(pieces))

	for start := 0; start < len(pieces); {
		contents := []llm.EmbedContent{}
		size := 0

		for _, p := range pieces[start:] {
			size += len(p.Text) + len(p.Data)
			if len(contents) > 0 && (len(contents) == maxVectorsPerRequest || size > maxVectorsRequestSize) {
				break
			}
			contents = append(contents, llm.EmbedContent{Text: p.Text, Data: p.Data, MimeType: p.MimeType})
		}

		embedded, err := app.embed(ctx, llm.EmbedPurposeDocument, contents)
		if err != nil {
			return nil, err
		}

		for i, data := range embedded.vectors {
			result = append(result, &recordVector{space: embedded.space, data: data, piece: pieces[start+i]})
		}

		start += len(contents)
	}

	return result, nil
}

type embeddedContents struct {
	// space identifies the model and size of the vectors since only the ones from the same could be compared.
	space   string
	vectors [][]byte
}

// embed makes and logs a single provider embeddings request.
func (app *BaseApp) embed(ctx context.Context, purpose llm.EmbedPurpose, contents []llm.EmbedContent) (*embeddedContents, error) {
	provider, options, err := app.resolveEmbeddings()
	if err != nil {
		return nil, err
	}

	client, err := llm.New(llm.Config{
		Provider: provider.Provider,
		APIKey:   provider.APIKey,
		BaseURL:  provider.BaseURL,
		Timeout:  time.Duration(provider.Timeout) * time.Second,
	})
	if err != nil {
		return nil, err
	}
	defer client.Close()

	start := time.Now()

	resp, err := client.Embed(ctx, &llm.EmbedRequest{
		Model:      options.Model,
		Contents:   contents,
		Dimensions: options.Dimensions,
		Purpose:    purpose,
	})

	log := app.newLLMLog(provider.Name, nil, options.Model, nil, false, LLMCallInfoFromContext(ctx))
	log.DurationMs = int(time.Since(start).Milliseconds())
	log.Status = LLMLogStatusSuccess
	if err != nil {
		log.Status = LLMLogStatusError
		log.Error = err.Error()
	} else {
		log.InputTokens = resp.Usage.InputTokens
	}
	app.WriteLLMLog(log)

	if err != nil {
		return nil, err
	}

	if len(resp.Embeddings) != len(contents) {
		return nil, fmt.Errorf("expected %d vectors, the provider returned %d", len(contents), len(resp.Embeddings))
	}

	size := len(resp.Embeddings[0])
	result := &embeddedContents{space: fmt.Sprintf("%s@%d", options.Model, size)}

	for _, values := range resp.Embeddings {
		if len(values) != size {
			return nil, errors.New("the provider returned vectors with different sizes")
		}

		data, err := vector.Encode(values)
		if err != nil {
			return nil, err
		}
		result.vectors = append(result.vectors, data)
	}

	return result, nil
}

// resolveEmbeddings returns the provider and the options (with the defaults applied) of the embeddings.
func (app *BaseApp) resolveEmbeddings() (*resolvedLLMProvider, LLMEmbeddingsConfig, error) {
	options := app.Settings().LLM.Embeddings

	for _, p := range app.resolveLLMProviders() {
		if options.Provider != "" && options.Provider != p.Name {
			continue
		}

		if options.Model == "" {
			options.Model = defaultEmbeddingsModels[p.Provider]
			if options.Model != "" && options.Dimensions == 0 {
				options.Dimensions = defaultVectorsDimensions
			}
		}

		if options.Model != "" {
			return &p, options, nil
		}
	}

	return nil, options, ErrVectorsNotConfigured
}

func (app *BaseApp) registerVectorHooks() {
	app.OnRecordDeleteExecute().Bind(&hook.Handler[*RecordEvent]{
		Id: "__pbVectorsRecordDelete__",
		Func: func(e *RecordEvent) error {
			if err := e.Next(); err != nil {
				return err
			}

			return ignoreMissingVectorsTable(e.App, e.App.DeleteVectors(e.Record))
		},
		Priority: 99,
	})

	app.OnCollectionDeleteExecute().Bind(&hook.Handler[*CollectionEvent]{
		Id: "__pbVectorsCollectionDelete__",
		Func: func(e *CollectionEvent) error {
			if err := e.Next(); err != nil {
				return err
			}

			_, err := e.App.NonconcurrentDB().
				Delete(VectorsTableName, dbx.HashExp{"collection": e.Collection.Id}).
				Execute()

			return ignoreMissingVectorsTable(e.App, err)
		},
		Priority: 99,
	})
}

// ignoreMissingVectorsTable clears the error if the table doesn't exist,
// aka. for the records that are deleted by the older migrations.
func ignoreMissingVectorsTable(app App, err error) error {
	if err != nil && !app.HasTable(VectorsTableName) {
		return nil
	}

	return err
}
