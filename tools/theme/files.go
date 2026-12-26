package theme

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"fmt"
	"io/fs"
	"mime"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"
)

//go:embed all:default
var defaultFS embed.FS

// Limits of a single theme file.
const (
	MaxFileSize   = 1 << 20 // text files
	MaxBinarySize = 5 << 20 // images and fonts
)

const binaryExtensions = `png|jpg|jpeg|gif|webp|avif|ico|woff|woff2|ttf|otf`

var (
	filePathRegex = regexp.MustCompile(`^(?:(?:layout|sections|blocks|snippets)/[\w-]{1,64}\.liquid|(?:templates|groups|config)/[\w-]{1,64}\.json|assets/[\w-][\w.-]{0,99}\.(?:css|js|mjs|json|svg|txt|xml|webmanifest|` + binaryExtensions + `))$`)
	binaryRegex   = regexp.MustCompile(`^assets/.+\.(?:` + binaryExtensions + `)$`)
)

// Files maps the theme file paths to their content.
type Files map[string]string

// DefaultFiles returns the files of the embedded default theme.
func DefaultFiles() Files {
	result := Files{}

	err := fs.WalkDir(defaultFS, "default", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		raw, err := defaultFS.ReadFile(path)
		if err != nil {
			return err
		}
		result[strings.TrimPrefix(path, "default/")] = string(raw)
		return nil
	})
	if err != nil {
		panic(err) // the files are embedded
	}

	return result
}

// IsContentPath reports whether the file has only content (aka. it can't add code to the pages).
func IsContentPath(path string) bool {
	return strings.HasPrefix(path, "templates/") || strings.HasPrefix(path, "groups/") || path == "config/settings.json"
}

// IsBinaryPath reports whether the file is an image or a font, aka. its content isn't text.
func IsBinaryPath(path string) bool {
	return binaryRegex.MatchString(path)
}

func maxSize(path string) int {
	if IsBinaryPath(path) {
		return MaxBinarySize
	}
	return MaxFileSize
}

// contentTypes are the types that could be missing in the system.
var contentTypes = map[string]string{
	".avif": "image/avif", ".ico": "image/x-icon", ".webp": "image/webp", ".webmanifest": "application/manifest+json",
	".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".mjs": "text/javascript; charset=utf-8",
}

// ContentType returns the content type of an assets/* file.
func ContentType(path string) string {
	ext := filepath.Ext(path)
	if t := contentTypes[ext]; t != "" {
		return t
	}
	if t := mime.TypeByExtension(ext); t != "" {
		return t
	}
	return "text/plain; charset=utf-8"
}

// CheckFile validates the path and the size of a single theme file.
func CheckFile(path string, content string) error {
	if !filePathRegex.MatchString(path) {
		return fmt.Errorf("%s: invalid theme file path", path)
	}
	if limit := maxSize(path); len(content) > limit {
		return fmt.Errorf("%s: the file exceeds the max allowed size of %d bytes", path, limit)
	}
	if !IsBinaryPath(path) && !utf8.ValidString(content) {
		return fmt.Errorf("%s: the file isn't valid UTF-8 text", path)
	}
	return nil
}

// Hash returns the content hash used as storage key and version of a file.
func Hash(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

// AssetURL returns the versioned url of an asset (it could be cached forever).
func AssetURL(path string, content string) string {
	return path + "?v=" + Hash(content)[:16]
}
