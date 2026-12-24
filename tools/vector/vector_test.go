package vector_test

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"testing"

	"github.com/lumm2509/pocketbomb/tests"
	"github.com/lumm2509/pocketbomb/tools/vector"
)

func TestSplitKinds(t *testing.T) {
	scenarios := []struct {
		name      string
		content   vector.Content
		kind      string
		locations []vector.Location
		err       error
	}{
		{"plain text", vector.Content{Text: "hello"}, "text", []vector.Location{nil}, nil},
		{"blank text", vector.Content{Text: " \n "}, "", nil, nil},
		{"text file", vector.Content{Data: []byte("a,b"), MimeType: "text/csv; charset=utf-8"}, "text", []vector.Location{nil}, nil},
		{"image", vector.Content{Data: []byte("x"), MimeType: "image/png"}, "image", []vector.Location{nil}, nil},
		{"audio", vector.Content{Data: []byte("x"), MimeType: "audio/mpeg"}, "audio", []vector.Location{nil}, nil},
		{"video", vector.Content{Data: []byte("x"), MimeType: "VIDEO/mp4"}, "video", []vector.Location{nil}, nil},
		{"pdf", vector.Content{Data: tests.PDF("one", "two", "three"), MimeType: "application/pdf"}, "document", []vector.Location{{"page": 1}, {"page": 2}, {"page": 3}}, nil},
		{"svg", vector.Content{Data: []byte("x"), MimeType: "image/svg+xml"}, "", nil, vector.ErrUnsupportedContent},
		{"unknown", vector.Content{Data: []byte("x"), MimeType: "application/zip"}, "", nil, vector.ErrUnsupportedContent},
	}

	for _, s := range scenarios {
		t.Run(s.name, func(t *testing.T) {
			pieces, err := vector.Split(context.Background(), &s.content)
			if !errors.Is(err, s.err) {
				t.Fatalf("Expected error %v, got %v", s.err, err)
			}
			if len(pieces) != len(s.locations) {
				t.Fatalf("Expected %d pieces, got %d", len(s.locations), len(pieces))
			}
			for i, p := range pieces {
				if p.Kind != s.kind || fmt.Sprint(p.Location) != fmt.Sprint(s.locations[i]) {
					t.Fatalf("Unexpected piece %d: %s %v", i, p.Kind, p.Location)
				}
				if p.Text == "" && len(p.Data) == 0 {
					t.Fatalf("Piece %d is empty", i)
				}
			}
		})
	}
}

func TestSplitInvalidFiles(t *testing.T) {
	for name, content := range map[string]*vector.Content{
		"pdf":           {Data: []byte("%PDF-1.4 nothing"), MimeType: "application/pdf"},
		"truncated pdf": {Data: tests.PDF("one", "two")[:300], MimeType: "application/pdf"},
		"binary text":   {Data: []byte{0xff, 0xfe, 0x00}, MimeType: "text/plain"},
	} {
		if _, err := vector.Split(context.Background(), content); err == nil {
			t.Fatalf("[%s] Expected error", name)
		}
	}
}

func TestSplitLongText(t *testing.T) {
	paragraph := strings.Repeat("Una línea con acentós. ", 60)
	text := paragraph + "\n\n" + paragraph + "\n\n" + paragraph + strings.Repeat("x", 5000)
	runes := []rune(text)

	pieces, err := vector.Split(context.Background(), &vector.Content{Text: text})
	if err != nil {
		t.Fatal(err)
	}

	last := 0
	for i, p := range pieces {
		start, end := p.Location["start"].(int), p.Location["end"].(int)
		if start != last || end-start > 2000 {
			t.Fatalf("Unexpected location of piece %d: %v", i, p.Location)
		}
		if strings.TrimSpace(string(runes[start:end])) != p.Text {
			t.Fatalf("The location of piece %d doesn't match its text", i)
		}
		last = end
	}
	if last != len(runes) {
		t.Fatalf("Expected to end in %d, got %d", len(runes), last)
	}

	if pieces[0].Text != strings.TrimSpace(paragraph) {
		t.Fatalf("Expected to divide by paragraphs, got %q", pieces[0].Text)
	}
}

type customKind struct{}

func (customKind) Name() string           { return "model3d" }
func (customKind) Match(mime string) bool { return mime == "model/test" }
func (customKind) Split(_ context.Context, c *vector.Content) ([]*vector.Piece, error) {
	return []*vector.Piece{{Content: vector.Content{Text: "a chair"}}}, nil
}

func TestRegister(t *testing.T) {
	vector.Register(customKind{})

	pieces, err := vector.Split(context.Background(), &vector.Content{Data: []byte("x"), MimeType: "model/test"})
	if err != nil || len(pieces) != 1 || pieces[0].Kind != "model3d" {
		t.Fatalf("Expected the custom kind, got %v (%v)", pieces, err)
	}
}

func TestEncode(t *testing.T) {
	raw, err := vector.Encode([]float64{3, 4})
	if err != nil {
		t.Fatal(err)
	}
	if expected := "\x9a\x99\x19\x3f\xcd\xcc\x4c\x3f"; string(raw) != expected { // 0.6 and 0.8
		t.Fatalf("Expected %x, got %x", expected, raw)
	}

	for _, v := range [][]float64{nil, {0, 0}, {math.NaN()}, {math.Inf(1)}} {
		if _, err := vector.Encode(v); !errors.Is(err, vector.ErrInvalidVector) {
			t.Fatalf("Expected ErrInvalidVector for %v, got %v", v, err)
		}
	}
}
