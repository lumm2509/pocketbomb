package vector

import (
	"bytes"
	"context"
	"fmt"
	"io"

	"github.com/pdfcpu/pdfcpu/pkg/api"
)

// maxDocumentPages is the max number of pages of a single document.
const maxDocumentPages = 1000

// documentKind handles the PDFs. Each page is a separate piece
// so that a search could tell in which one is the answer.
type documentKind struct{}

func (documentKind) Name() string {
	return "document"
}

func (documentKind) Match(mimeType string) bool {
	return mimeType == "application/pdf"
}

func (documentKind) Split(ctx context.Context, content *Content) (pieces []*Piece, err error) {
	// extra precaution because the file could be malformed on purpose
	defer func() {
		if r := recover(); r != nil {
			pieces, err = nil, fmt.Errorf("vector: invalid PDF: %v", r)
		}
	}()

	// by default pdfcpu creates a directory in the home of the user
	conf, err := api.LoadConfiguration(api.ConfigurationOptions{Mode: api.ConfigurationModeStateless})
	if err != nil {
		return nil, err
	}

	doc, err := api.ReadValidateAndOptimize(ctx, bytes.NewReader(content.Data), conf, nil)
	if err != nil {
		return nil, fmt.Errorf("vector: invalid PDF: %w", err)
	}

	if doc.PageCount > maxDocumentPages {
		return nil, fmt.Errorf("vector: the PDF can't have more than %d pages", maxDocumentPages)
	}

	for page := 1; page <= doc.PageCount; page++ {
		r, err := api.ExtractPage(ctx, doc, page)
		if err != nil {
			return nil, fmt.Errorf("vector: failed to extract page %d: %w", page, err)
		}

		data, err := io.ReadAll(r)
		if err != nil {
			return nil, err
		}

		pieces = append(pieces, &Piece{
			Content:  Content{Data: data, MimeType: content.MimeType},
			Location: Location{"page": page},
		})
	}

	return pieces, nil
}
