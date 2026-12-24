package vector

import (
	"context"
	"strings"
)

// imageKind handles the images (it is always a single piece).
type imageKind struct{}

func (imageKind) Name() string {
	return "image"
}

func (imageKind) Match(mimeType string) bool {
	// the vector images are actually text and the models can't see them
	return strings.HasPrefix(mimeType, "image/") && mimeType != "image/svg+xml"
}

func (imageKind) Split(ctx context.Context, content *Content) ([]*Piece, error) {
	return []*Piece{{Content: *content}}, nil
}
