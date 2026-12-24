package vector

import (
	"context"
	"errors"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// maxTextPieceLength is the max number of characters of a single text piece
// (long enough to keep an idea and short enough to not mix several ones).
const maxTextPieceLength = 2000

// textKind handles the plain texts and the text files (Markdown, CSV, HTML, etc.).
type textKind struct{}

func (textKind) Name() string {
	return "text"
}

func (textKind) Match(mimeType string) bool {
	return strings.HasPrefix(mimeType, "text/") || mimeType == "application/json"
}

func (textKind) Split(ctx context.Context, content *Content) ([]*Piece, error) {
	text := content.Text
	if text == "" {
		if !utf8.Valid(content.Data) {
			return nil, errors.New("vector: the text file must be UTF-8 encoded")
		}
		text = string(content.Data)
	}

	runes := []rune(text)
	pieces := []*Piece{}

	for start := 0; start < len(runes); {
		end := textPieceEnd(runes, start)

		if part := strings.TrimSpace(string(runes[start:end])); part != "" {
			pieces = append(pieces, &Piece{
				Content:  Content{Text: part},
				Location: Location{"start": start, "end": end},
			})
		}

		start = end
	}

	if len(pieces) == 1 {
		pieces[0].Location = nil
	}

	return pieces, nil
}

// textPieceEnd returns where the piece that begins at start should end,
// preferring the end of a paragraph, then of a line, of a sentence and of a word.
func textPieceEnd(runes []rune, start int) int {
	limit := start + maxTextPieceLength
	if limit >= len(runes) {
		return len(runes)
	}

	// don't look too far to prevent very small pieces
	from := start + maxTextPieceLength/2

	isBreak := []func(i int) bool{
		func(i int) bool { return runes[i-1] == '\n' && runes[i-2] == '\n' },
		func(i int) bool { return runes[i-1] == '\n' },
		func(i int) bool {
			return unicode.IsSpace(runes[i-1]) && slices.Contains([]rune(".!?"), runes[i-2])
		},
		func(i int) bool { return unicode.IsSpace(runes[i-1]) },
	}

	for _, check := range isBreak {
		for i := limit; i > from; i-- {
			if check(i) {
				return i
			}
		}
	}

	return limit
}
