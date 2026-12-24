// Package vector prepares contents of any kind (text, images, videos, PDFs, etc.)
// to be searched by their meaning.
//
// Each kind of content is a separate [Kind] implementation and the rest
// of the package (and its users) don't know about the specific ones:
//
//	pieces, err := vector.Split(ctx, &vector.Content{Data: raw, MimeType: "application/pdf"})
//
// Use [Register] to add support for other kinds.
package vector

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
)

// ErrUnsupportedContent is returned for contents without a registered [Kind].
var ErrUnsupportedContent = errors.New("vector: unsupported content type")

// Content defines something that could be searched by its meaning.
//
// Either Text or Data (together with its MimeType) must be set.
type Content struct {
	Text     string
	Data     []byte
	MimeType string
}

// Location specifies where a piece is inside its content (e.g. {"page": 3}).
type Location map[string]any

// Piece defines a part of a content that is small enough to have its own vector.
type Piece struct {
	Content

	// Kind is the name of the [Kind] that created the piece.
	Kind string

	// Location is empty if the piece is the entire content.
	Location Location
}

// Kind defines the interface that every kind of content must implement.
type Kind interface {
	// Name returns the unique name of the kind (e.g. "image").
	Name() string

	// Match reports whether the kind handles the specified mime type
	// (it is always in lower case and without parameters).
	Match(mimeType string) bool

	// Split divides the content in one or more pieces.
	Split(ctx context.Context, content *Content) ([]*Piece, error)
}

var (
	kindsMu sync.RWMutex
	kinds   []Kind
)

func init() {
	Register(textKind{})
	Register(imageKind{})
	Register(audioKind{})
	Register(videoKind{})
	Register(documentKind{})
}

// Register makes a kind of content available.
//
// The last registered kinds have precedence, so that the built-in ones could be replaced.
// It panics if the kind is nil.
func Register(kind Kind) {
	if kind == nil {
		panic("vector: Register kind is nil")
	}

	kindsMu.Lock()
	defer kindsMu.Unlock()

	kinds = append([]Kind{kind}, kinds...)
}

// Split divides the content in pieces with the first registered kind that matches it.
//
// Returns [ErrUnsupportedContent] if there is no such kind.
func Split(ctx context.Context, content *Content) ([]*Piece, error) {
	mimeType := "text/plain"
	if content.Text == "" {
		mimeType, _, _ = strings.Cut(strings.ToLower(content.MimeType), ";")
		mimeType = strings.TrimSpace(mimeType)
	}

	kind := findKind(mimeType)
	if kind == nil {
		return nil, fmt.Errorf("%w %q", ErrUnsupportedContent, mimeType)
	}

	pieces, err := kind.Split(ctx, &Content{Text: content.Text, Data: content.Data, MimeType: mimeType})
	if err != nil {
		return nil, err
	}

	for _, p := range pieces {
		p.Kind = kind.Name()
	}

	return pieces, nil
}

func findKind(mimeType string) Kind {
	kindsMu.RLock()
	defer kindsMu.RUnlock()

	for _, k := range kinds {
		if k.Match(mimeType) {
			return k
		}
	}

	return nil
}
