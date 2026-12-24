package vector

import (
	"context"
	"strings"
)

// videoKind handles the videos.
//
// They are not divided (it would require an external encoder),
// so their max duration depends on the model.
type videoKind struct{}

func (videoKind) Name() string {
	return "video"
}

func (videoKind) Match(mimeType string) bool {
	return strings.HasPrefix(mimeType, "video/")
}

func (videoKind) Split(ctx context.Context, content *Content) ([]*Piece, error) {
	return []*Piece{{Content: *content}}, nil
}
