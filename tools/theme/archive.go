package theme

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"maps"
	"path"
	"slices"
	"strings"
)

// Limits of an imported theme archive.
const (
	MaxFiles     = 1000
	MaxTotalSize = 50 << 20
)

const layoutPath = "layout/theme.liquid"

// ReadArchive reads the theme files of a zip archive. The theme could be in a subdirectory (e.g. the GitHub archives).
//
// The files that can't be part of a theme (e.g. README.md) are skipped and their paths returned.
func ReadArchive(r io.ReaderAt, size int64) (Files, []string, error) {
	archive, err := zip.NewReader(r, size)
	if err != nil {
		return nil, nil, fmt.Errorf("invalid zip file: %w", err)
	}

	root, hasRoot := "", false
	for _, file := range archive.File {
		if prefix, ok := strings.CutSuffix(file.Name, layoutPath); ok && (prefix == "" || strings.HasSuffix(prefix, "/")) && (!hasRoot || len(prefix) < len(root)) {
			root, hasRoot = prefix, true
		}
	}
	if !hasRoot {
		return nil, nil, errors.New("the zip file doesn't have a theme: missing " + layoutPath)
	}

	files, ignored, total := Files{}, []string{}, 0

	for _, file := range archive.File {
		name, ok := strings.CutPrefix(file.Name, root)
		if !ok || file.FileInfo().IsDir() {
			continue
		}
		if !filePathRegex.MatchString(name) {
			if len(ignored) < 100 && !strings.HasPrefix(path.Base(name), ".") {
				ignored = append(ignored, name)
			}
			continue
		}
		if len(files) >= MaxFiles {
			return nil, nil, fmt.Errorf("the theme has more than %d files", MaxFiles)
		}

		content, err := readArchiveFile(file, maxSize(name))
		if err != nil {
			return nil, nil, fmt.Errorf("%s: %w", name, err)
		}
		if total += len(content); total > MaxTotalSize {
			return nil, nil, fmt.Errorf("the theme exceeds the max allowed size of %d bytes", MaxTotalSize)
		}
		files[name] = content
	}

	return files, ignored, nil
}

// readArchiveFile never reads more than the limit because the size declared in the archive could be a fake one.
func readArchiveFile(file *zip.File, limit int) (string, error) {
	r, err := file.Open()
	if err != nil {
		return "", err
	}
	defer r.Close()

	raw, err := io.ReadAll(io.LimitReader(r, int64(limit)+1))
	if err != nil {
		return "", err
	}
	if len(raw) > limit {
		return "", fmt.Errorf("the file exceeds the max allowed size of %d bytes", limit)
	}

	return string(raw), nil
}

// WriteArchive writes the theme files as a zip archive (see [ReadArchive]).
func WriteArchive(w io.Writer, files Files) error {
	archive := zip.NewWriter(w)
	for _, name := range slices.Sorted(maps.Keys(files)) {
		file, err := archive.Create(name)
		if err != nil {
			return err
		}
		if _, err := io.WriteString(file, files[name]); err != nil {
			return err
		}
	}
	return archive.Close()
}
