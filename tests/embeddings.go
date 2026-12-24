package tests

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// EmbeddingsFakeServer defines a fake Gemini embeddings server
// that could be used in tests without network access.
type EmbeddingsFakeServer struct {
	*httptest.Server

	mu      sync.Mutex
	batches [][]string

	// Vectors maps a part of a text (or of a decoded file) to its vector.
	// Everything else gets {0, 0, 1}.
	Vectors map[string][]float64

	// Status is the response status code (default to 200).
	Status int
}

// Batches returns the contents of each request: the texts or the mime types of the files.
func (s *EmbeddingsFakeServer) Batches() [][]string {
	s.mu.Lock()
	defer s.mu.Unlock()

	return append([][]string{}, s.batches...)
}

// NewEmbeddingsFakeServer creates and starts a new fake embeddings server
// (it is automatically closed on test cleanup).
//
// Use the returned server URL as "gemini" provider BaseURL.
func NewEmbeddingsFakeServer(t testing.TB, vectors map[string][]float64) *EmbeddingsFakeServer {
	s := &EmbeddingsFakeServer{Vectors: vectors, Status: http.StatusOK}

	s.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Requests []struct {
				Content struct {
					Parts []struct {
						Text       string `json:"text"`
						InlineData struct {
							MimeType string `json:"mimeType"`
							Data     []byte `json:"data"`
						} `json:"inlineData"`
					} `json:"parts"`
				} `json:"content"`
			} `json:"requests"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("Invalid embeddings request: %v", err)
		}

		batch := []string{}
		embeddings := []map[string]any{}
		for _, item := range body.Requests {
			part := item.Content.Parts[0]
			batch = append(batch, part.Text+part.InlineData.MimeType)

			values := []float64{0, 0, 1}
			for k, v := range s.Vectors {
				if strings.Contains(part.Text+string(part.InlineData.Data), k) {
					values = v
				}
			}
			embeddings = append(embeddings, map[string]any{"values": values})
		}

		s.mu.Lock()
		s.batches = append(s.batches, batch)
		s.mu.Unlock()

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(s.Status)
		_ = json.NewEncoder(w).Encode(map[string]any{"embeddings": embeddings})
	}))

	t.Cleanup(s.Close)

	return s
}

// PDF returns a minimal PDF file with a page for each one of the texts.
func PDF(pages ...string) []byte {
	objects := []string{"<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"}

	kids := ""
	for _, text := range pages {
		stream := "BT /F1 24 Tf 72 700 Td (" + text + ") Tj ET"
		n := len(objects) + 1
		kids += fmt.Sprintf("%d 0 R ", n)
		objects = append(objects,
			fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>", n+1),
			fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(stream), stream),
		)
	}
	objects[1] = fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>", kids, len(pages))

	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n")
	offsets := make([]int, len(objects))
	for i, o := range objects {
		offsets[i] = b.Len()
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, o)
	}
	xref := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, o := range offsets {
		fmt.Fprintf(&b, "%010d 00000 n \n", o)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objects)+1, xref)

	return b.Bytes()
}
