package vector

import (
	"context"
	"strings"
)

// audioKind handles the audios.
//
// They are not divided, so their max duration depends on the model.
type audioKind struct{}

func (audioKind) Name() string {
	return "audio"
}

func (audioKind) Match(mimeType string) bool {
	return strings.HasPrefix(mimeType, "audio/")
}

func (audioKind) Split(ctx context.Context, content *Content) ([]*Piece, error) {
	return []*Piece{{Content: *content}}, nil
}
