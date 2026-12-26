package apis

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/llm"
	"github.com/lumm2509/pocketbomb/tools/theme"
	validation "github.com/pocketbase/ozzo-validation/v4"
)

const (
	websiteAIAttempts   = 3
	websiteAIMaxTokens  = 16000
	websiteAIMaxHistory = 10
)

type websiteAIForm struct {
	Prompt   string             `json:"prompt"`
	Template string             `json:"template"`
	Files    map[string]*string `json:"files"`

	// Selected is the id of the selected section (if any).
	Selected string `json:"selected"`

	// History has the previous prompts of the conversation.
	History []string `json:"history"`
}

type websiteAIResult struct {
	Message string             `json:"message"`
	Files   map[string]*string `json:"files"`
}

// websiteAI changes the unsaved theme files with the default LLM provider.
//
// Nothing is stored: the changes are validated and returned to the
// editor, where they could be reviewed, reverted and saved as any other.
func websiteAI(e *core.RequestEvent) error {
	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}

	form := &websiteAIForm{}
	if err := e.BindBody(form); err != nil {
		return e.BadRequestError("An error occurred while loading the submitted data.", err)
	}
	if err := decodeWebsiteFiles(form.Files); err != nil {
		return e.BadRequestError(err.Error(), err)
	}
	err = validation.ValidateStruct(form,
		validation.Field(&form.Prompt, validation.Required, validation.Length(1, 5000)),
		validation.Field(&form.Template, validation.Required),
		validation.Field(&form.History, validation.Length(0, websiteAIMaxHistory), validation.Each(validation.Length(0, 5000))),
	)
	if err != nil {
		return e.BadRequestError("Invalid request.", err)
	}
	if err := checkWebsiteCode(e, form.Files); err != nil {
		return err
	}

	system, err := websiteAISystem(e, current, form)
	if err != nil {
		return websiteError(e, err)
	}

	client, err := e.App.NewLLMClient()
	if errors.Is(err, core.ErrLLMNotConfigured) {
		return e.BadRequestError("Configure an LLM provider in the settings to use the assistant.", nil)
	}
	if err != nil {
		return e.BadRequestError("Failed to initialize the LLM client.", err)
	}
	defer client.Close()

	// the generation could take longer than the server write timeout
	if err := http.NewResponseController(e.Response).SetWriteDeadline(time.Time{}); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return e.InternalServerError("", err)
	}

	ctx := core.WithLLMCallInfo(e.Request.Context(), &core.LLMCallInfo{Auth: e.Auth, IP: e.RealIP()})

	prompt := form.Prompt
	if len(form.History) > 0 {
		prompt = "Previous requests (already applied):\n- " + strings.Join(form.History, "\n- ") + "\n\nNew request:\n" + prompt
	}
	messages := []llm.Message{{Role: llm.RoleUser, Parts: []llm.Part{llm.TextPart(prompt)}}}

	var lastErr error
	for range websiteAIAttempts {
		resp, err := client.Generate(ctx, &llm.Request{System: system, Messages: messages, MaxTokens: websiteAIMaxTokens})
		if err != nil {
			return llmCallError(e, err)
		}

		var result *websiteAIResult
		if result, lastErr = parseWebsiteAIResult(resp.Text(), e.IsOwner()); lastErr == nil {
			if len(result.Files) == 0 {
				return e.JSON(http.StatusOK, result)
			}

			files := maps.Clone(form.Files)
			if files == nil {
				files = map[string]*string{}
			}
			maps.Copy(files, result.Files)

			// also reports the errors that happen only while rendering
			if _, lastErr = e.App.Website().Preview(ctx, current.Id, files, form.Template, "", nil); lastErr == nil {
				return e.JSON(http.StatusOK, result)
			}
		}

		messages = append(messages,
			llm.Message{Role: llm.RoleAssistant, Parts: []llm.Part{llm.TextPart(resp.Text())}},
			llm.Message{Role: llm.RoleUser, Parts: []llm.Part{llm.TextPart("The response isn't valid: " + lastErr.Error() + "\nReply again with the complete corrected JSON.")}},
		)
	}

	return e.BadRequestError("The assistant couldn't make a valid change. Try to describe it in another way.", lastErr)
}

func parseWebsiteAIResult(text string, allowCode bool) (*websiteAIResult, error) {
	start, end := strings.Index(text, "{"), strings.LastIndex(text, "}")
	if start < 0 || end < start {
		return nil, errors.New("expected a JSON object")
	}

	raw := struct {
		Message string                     `json:"message"`
		Files   map[string]json.RawMessage `json:"files"`
	}{}
	if err := json.Unmarshal([]byte(text[start:end+1]), &raw); err != nil {
		return nil, fmt.Errorf("invalid JSON: %w", err)
	}

	result := &websiteAIResult{Message: raw.Message, Files: map[string]*string{}}

	for path, value := range raw.Files {
		isNewSection := strings.HasPrefix(path, "sections/ai-") && strings.HasSuffix(path, ".liquid")
		if !theme.IsContentPath(path) && !(allowCode && isNewSection) {
			return nil, fmt.Errorf("the file %q can't be changed", path)
		}

		content := ""
		if json.Unmarshal(value, &content) != nil { // the JSON files are returned as objects
			formatted, err := json.MarshalIndent(value, "", "  ")
			if err != nil {
				return nil, err
			}
			content = string(formatted) + "\n"
		}
		if content == "" || content == "null\n" {
			return nil, fmt.Errorf("the file %q is empty", path)
		}
		result.Files[path] = &content
	}

	return result, nil
}

func websiteAISystem(e *core.RequestEvent, current *core.WebsiteTheme, form *websiteAIForm) (string, error) {
	parsed, err := e.App.Website().Theme(current.Id, form.Files)
	if err != nil {
		return "", err
	}
	if parsed.Template(form.Template) == nil {
		return "", fmt.Errorf("%w: missing template %q", core.ErrWebsiteTheme, form.Template)
	}

	saved, err := e.App.Website().Files(current.Id)
	if err != nil {
		return "", err
	}
	files := map[string]string{}
	for _, file := range saved {
		files[file.Path] = file.Content
	}
	for path, content := range form.Files {
		if content != nil {
			files[path] = *content
		} else {
			delete(files, path)
		}
	}

	var out strings.Builder
	out.WriteString(websiteAIInstructions)
	if e.IsOwner() {
		out.WriteString(websiteAICodeInstructions)
	}

	writeSchemas := func(title string, schemas map[string]theme.Schema) {
		out.WriteString("\n## " + title + "\n")
		for _, name := range slices.Sorted(maps.Keys(schemas)) {
			schema := schemas[name]
			if len(schema.Presets) == 0 {
				continue // deprecated
			}
			settings := []string{}
			for _, s := range schema.Settings {
				if s.Type == "header" {
					continue
				}
				info := s.Id + ":" + s.Type
				if len(s.Options) > 0 {
					values := []string{}
					for _, o := range s.Options {
						values = append(values, o.Value)
					}
					info += "(" + strings.Join(values, "|") + ")"
				}
				if s.Min != nil && s.Max != nil {
					info += fmt.Sprintf("(%g..%g)", *s.Min, *s.Max)
				}
				settings = append(settings, info)
			}
			fmt.Fprintf(&out, "- %s: %s. blocks: [%s]. settings: %s\n", name, schema.Name, strings.Join(schema.Blocks, ","), strings.Join(settings, ", "))
		}
	}
	writeSchemas("Sections", parsed.Sections())
	writeSchemas("Blocks", parsed.Blocks())

	out.WriteString("\n## Public collections (fields)\n")
	collections, err := e.App.FindAllCollections()
	if err != nil {
		return "", err
	}
	for _, c := range collections {
		if c.System || c.ListRule == nil || c.ViewRule == nil {
			continue
		}
		fields := []string{}
		for _, f := range c.Fields {
			if !f.GetHidden() {
				fields = append(fields, f.GetName()+":"+f.Type())
			}
		}
		fmt.Fprintf(&out, "- %s: %s\n", c.Name, strings.Join(fields, ", "))
	}

	out.WriteString("\n## Current files\n")
	for _, path := range slices.Sorted(maps.Keys(files)) {
		if path == "templates/"+form.Template+".json" || strings.HasPrefix(path, "groups/") || path == "config/settings.json" {
			fmt.Fprintf(&out, "### %s\n%s\n", path, files[path])
		}
	}
	fmt.Fprintf(&out, "\nThe user is viewing templates/%s.json.", form.Template)
	if form.Selected != "" {
		fmt.Fprintf(&out, " The selected section is %q.", form.Selected)
	}

	return out.String(), nil
}

const websiteAIInstructions = `You are the design assistant of a visual website builder. Change the website as requested with a professional, polished and responsive result, and real copy (never lorem ipsum) in the language of the user.

Reply ONLY with a JSON object: {"message": "short summary for the user, in their language", "files": {"<path>": <complete new content>}}
Return only the changed files, always complete. Keep everything that the user didn't ask to change, including the ids. If nothing has to be changed, return empty files.

- templates/<name>.json (pages): {"route"?, "source"?: {"collection"}, "title", "description", "sections": {id: node}, "order": [ids]}. Omit the route for /<name> (index is the home page). With a source a page is generated for each record and the route needs a unique field, e.g. "/products/{id}".
- groups/header.json and groups/footer.json (shared sections): {"sections": {id: node}, "order": [ids]}
- config/settings.json: {setting id: value}
- node: {"type", "settings": {id: value}, "blocks": {id: node}, "order": [ids], "disabled"?}. The order must have exactly the ids of the blocks. Ids: letters, numbers, - and _.
- The "records" settings are {"collection", "filter"?, "sort"?: "-created", "limit"?}. The blocks inside of a repeated block are rendered for each record. The texts, urls and images use {field} placeholders of the record, and {record_url} for the link to its page.
- richtext is simple HTML (p, strong, em, a, ul, ol, li, h1-h6). The colors are hex values. Don't invent image urls: leave the image empty.
- Use only the listed types, settings, option values and ranges.
`

const websiteAICodeInstructions = `- If the request can't be made with the existing types, add a new section file "sections/ai-<name>.liquid" (as a string): Liquid HTML that uses {{ section.settings.x }} and {{ content_for_blocks }}, with {% stylesheet %} (classes with a unique prefix, colors from var(--background), var(--text), var(--accent)), optional {% javascript %} and a {% schema %} with {"name", "settings": [{"type", "id", "label", "default"}], "blocks": ["*"], "presets": [{"name"}]}. Then use it in the page. Prefer the existing types.
`
