package apis

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type mcpThemeInput struct {
	Theme string `json:"theme" jsonschema:"id of the theme or published"`
}

type mcpCreateThemeInput struct {
	Name   string `json:"name"`
	Source string `json:"source,omitempty" jsonschema:"id of the theme to copy. The published one by default, or default for the original one"`
}

type mcpReadFilesInput struct {
	Theme string   `json:"theme" jsonschema:"id of the theme or published"`
	Paths []string `json:"paths" jsonschema:"e.g. sections/banner.liquid"`
}

type mcpSearchFilesInput struct {
	Theme string `json:"theme" jsonschema:"id of the theme or published"`
	Query string `json:"query" jsonschema:"text to find, not case sensitive"`
}

type mcpWriteFilesInput struct {
	Theme  string            `json:"theme" jsonschema:"id of a draft theme"`
	Files  map[string]string `json:"files,omitempty" jsonschema:"complete content of each path. The images and fonts as base64"`
	Delete []string          `json:"delete,omitempty" jsonschema:"paths to delete (or to restore if they are part of the default theme)"`
}

type mcpEdit struct {
	OldText string `json:"oldText" jsonschema:"exact text, that must be only once in the file"`
	NewText string `json:"newText"`
}

type mcpEditFileInput struct {
	Theme string    `json:"theme" jsonschema:"id of a draft theme"`
	Path  string    `json:"path"`
	Edits []mcpEdit `json:"edits"`
}

type mcpPreviewInput struct {
	Theme    string `json:"theme" jsonschema:"id of the theme or published"`
	Template string `json:"template" jsonschema:"name without the extension, e.g. index"`
	RecordId string `json:"recordId,omitempty" jsonschema:"for the templates with a source (the first record by default)"`
}

type mcpMediaInput struct {
	Search string `json:"search,omitempty"`
	Page   int    `json:"page,omitempty"`
}

var mcpPreviewScriptRegex = regexp.MustCompile(`(?s)<(?:style|script)\b[^>]*data-pb-editor[^>]*>.*?</(?:style|script)>`)

func themePath(id string, suffix string) string {
	return "/api/website/themes/" + url.PathEscape(id) + suffix
}

// themeInfo is the subset of the theme endpoint response used by the tools.
type mcpThemeInfo struct {
	Theme     *core.WebsiteTheme     `json:"theme"`
	Error     string                 `json:"error"`
	Files     []*core.WebsiteFile    `json:"files"`
	Templates []*websiteTemplateInfo `json:"templates"`
}

func (a *mcpAgent) themeInfo(ctx context.Context, id string) (*mcpThemeInfo, error) {
	if id == "" {
		return nil, errors.New("missing theme id")
	}
	raw, err := a.call(ctx, http.MethodGet, themePath(id, ""), nil, nil)
	if err != nil {
		return nil, err
	}
	result := &mcpThemeInfo{}
	return result, json.Unmarshal(raw, result)
}

func (i *mcpThemeInfo) file(path string) *core.WebsiteFile {
	for _, file := range i.Files {
		if file.Path == path {
			return file
		}
	}
	return nil
}

// saveTheme changes the files of a draft theme. The published one is never changed by the agents because it is live.
func (a *mcpAgent) saveTheme(ctx context.Context, info *mcpThemeInfo, files map[string]*string) (any, error) {
	if info.Theme.Published {
		return nil, errors.New("this theme is live: make a draft of it with create_theme, change the draft and publish it with publish_theme")
	}

	// don't overwrite the changes made in the meantime
	expected := map[string]string{}
	for path := range files {
		expected[path] = ""
		if file := info.file(path); file != nil {
			expected[path] = file.Hash
		}
	}

	if _, err := a.call(ctx, http.MethodPatch, themePath(info.Theme.Id, "/files"), nil, map[string]any{"files": files, "expected": expected}); err != nil {
		return nil, err
	}

	return "The files are valid and were saved.", nil
}

func (a *mcpAgent) addWebsiteTools(server *mcp.Server) {
	const read, write = core.AgentScopeWebsiteRead, core.AgentScopeWebsiteWrite

	addMCPTool(a, server, read, mcpToolRead, "theme_guide", "Documentation of the theme files. Read it before changing a theme.",
		func(ctx context.Context, _ struct{}) (any, error) { return mcpThemeGuide, nil })

	addMCPTool(a, server, read, mcpToolRead, "list_themes", "Themes of the website. The published one is live and the others are drafts.",
		func(ctx context.Context, _ struct{}) (any, error) {
			return a.call(ctx, http.MethodGet, "/api/website/themes", nil, nil)
		})

	addMCPTool(a, server, read, mcpToolRead, "list_theme_files", "Paths and sizes of the files and pages of a theme.",
		func(ctx context.Context, in mcpThemeInput) (any, error) {
			info, err := a.themeInfo(ctx, in.Theme)
			if err != nil {
				return nil, err
			}
			files := map[string]int{}
			for _, file := range info.Files {
				files[file.Path] = file.Size
			}
			return map[string]any{"theme": info.Theme, "error": info.Error, "files": files, "templates": info.Templates}, nil
		})

	addMCPTool(a, server, read, mcpToolRead, "read_theme_files", "Content of some files of a theme.",
		func(ctx context.Context, in mcpReadFilesInput) (any, error) {
			info, err := a.themeInfo(ctx, in.Theme)
			if err != nil {
				return nil, err
			}
			result := map[string]string{}
			for _, path := range in.Paths {
				file := info.file(path)
				if file == nil {
					return nil, fmt.Errorf("missing file %q", path)
				}
				if file.IsBinary {
					return nil, fmt.Errorf("%q isn't a text file", path)
				}
				result[path] = file.Content
			}
			return result, nil
		})

	addMCPTool(a, server, read, mcpToolRead, "search_theme_files", "Finds a text in the files of a theme.",
		func(ctx context.Context, in mcpSearchFilesInput) (any, error) {
			info, err := a.themeInfo(ctx, in.Theme)
			if err != nil {
				return nil, err
			}
			query := strings.ToLower(in.Query)
			if query == "" {
				return nil, errors.New("missing text to find")
			}
			matches := []string{}
			for _, file := range info.Files {
				number := 0
				for line := range strings.Lines(file.Content) {
					number++
					if strings.Contains(strings.ToLower(line), query) && len(matches) < 200 {
						line = strings.TrimSpace(line)
						if len(line) > 300 {
							line = strings.ToValidUTF8(line[:300], "") + "…"
						}
						matches = append(matches, fmt.Sprintf("%s:%d: %s", file.Path, number, line))
					}
				}
			}
			return matches, nil
		})

	addMCPTool(a, server, write, mcpToolWrite, "create_theme", "Creates a draft theme as a copy of another one.",
		func(ctx context.Context, in mcpCreateThemeInput) (any, error) {
			switch in.Source {
			case "":
				in.Source = websitePublishedAlias
			case core.WebsiteDefaultBase:
				in.Source = ""
			}
			return a.call(ctx, http.MethodPost, "/api/website/themes", nil, websiteThemeForm{Name: in.Name, Source: in.Source})
		})

	addMCPTool(a, server, write, mcpToolDestructive, "write_theme_files", "Creates, replaces or deletes files of a draft theme. All of them are saved together and only if the resulting theme is valid. Only the Owners can change the code; the other staff members can change the templates, groups and settings.",
		func(ctx context.Context, in mcpWriteFilesInput) (any, error) {
			info, err := a.themeInfo(ctx, in.Theme)
			if err != nil {
				return nil, err
			}
			files := map[string]*string{}
			for path, content := range in.Files {
				files[path] = &content
			}
			for _, path := range in.Delete {
				files[path] = nil
			}
			return a.saveTheme(ctx, info, files)
		})

	addMCPTool(a, server, write, mcpToolDestructive, "edit_theme_file", "Replaces some parts of a file of a draft theme, without sending it completely.",
		func(ctx context.Context, in mcpEditFileInput) (any, error) {
			info, err := a.themeInfo(ctx, in.Theme)
			if err != nil {
				return nil, err
			}
			file := info.file(in.Path)
			if file == nil || theme.IsBinaryPath(in.Path) {
				return nil, fmt.Errorf("missing text file %q", in.Path)
			}
			content := file.Content
			for i, edit := range in.Edits {
				if total := strings.Count(content, edit.OldText); edit.OldText == "" || total != 1 {
					return nil, fmt.Errorf("the oldText of the edit %d must be exactly once in the file (found %d)", i+1, total)
				}
				content = strings.Replace(content, edit.OldText, edit.NewText, 1)
			}
			return a.saveTheme(ctx, info, map[string]*string{in.Path: &content})
		})

	addMCPTool(a, server, write, mcpToolRead, "preview_page", "Renders a page of a theme and returns its HTML and a url to open it in a browser during the next 2 minutes (e.g. to take a screenshot).",
		func(ctx context.Context, in mcpPreviewInput) (any, error) {
			raw, err := a.call(ctx, http.MethodPost, themePath(in.Theme, "/preview"), nil, map[string]string{"template": in.Template, "recordId": in.RecordId})
			if err != nil {
				return nil, err
			}
			preview := struct {
				URL string `json:"url"`
			}{}
			if err := json.Unmarshal(raw, &preview); err != nil {
				return nil, err
			}
			html, _ := a.app.Website().FindPreview(strings.TrimPrefix(preview.URL, core.WebsitePreviewPath), "")
			html = mcpPreviewScriptRegex.ReplaceAllString(html, "")
			if len(html) > mcpMaxResultLen/2 {
				html = strings.ToValidUTF8(html[:mcpMaxResultLen/2], "") + "\n<!-- truncated -->"
			}
			return "Url: " + a.origin + preview.URL + "\n\n" + html, nil
		})

	addMCPTool(a, server, core.AgentScopeWebsitePublish, mcpToolDestructive, "publish_theme", "Replaces the live website with a draft theme. The previous theme is kept as a draft. Ask the user before.",
		func(ctx context.Context, in mcpThemeInput) (any, error) {
			if in.Theme == "" || in.Theme == websitePublishedAlias {
				return nil, errors.New("the id of a draft theme is required")
			}
			return a.call(ctx, http.MethodPost, themePath(in.Theme, "/publish"), nil, nil)
		})

	addMCPTool(a, server, read, mcpToolRead, "list_media", "Images and videos of the website library. Their urls can be used in the image and video settings.",
		func(ctx context.Context, in mcpMediaInput) (any, error) {
			query := mcpPagination(in.Page, 0)
			if in.Search != "" {
				query.Set("search", in.Search)
			}
			return a.call(ctx, http.MethodGet, "/api/website/media", query, nil)
		})
}
