package theme

import (
	"fmt"
	"html"
	"maps"
	"slices"
	"strings"

	liquid "github.com/lumm2509/go-liquid"
)

const (
	// FormField is the name of the hidden input that identifies the submitted form.
	FormField = "_form"

	// FormPostedParam is the query parameter with the id of the form that was successfully submitted.
	FormPostedParam = "form_posted"
)

// FormType is a type of {% form %}, that defines what happens when it is submitted.
type FormType struct {
	Name        string      `json:"name"`
	Description string      `json:"description"`
	Options     []TagOption `json:"options,omitempty"` // in addition to the ones of all forms
}

// Form is the definition of a rendered {% form %}. It is signed, aka. the visitors can't change it.
type Form struct {
	Type       string `json:"t"`
	Id         string `json:"i,omitempty"`
	Collection string `json:"c,omitempty"`
	Record     string `json:"r,omitempty"`
	ReturnTo   string `json:"u,omitempty"`

	// Options are the values of the [FormType.Options].
	Options map[string]string `json:"o,omitempty"`
}

// ChatMessage is a message of a conversation.
type ChatMessage struct {
	Role    string `json:"role"` // user or assistant
	Content string `json:"content"`
}

// FormState is the result of the submitted form of the current request.
type FormState struct {
	Id      string
	Success bool
	Message string
	Errors  map[string]string // field name -> message
	Values  map[string]any    // submitted values

	// Messages is the conversation, only for the forms that have it.
	Messages []ChatMessage

	// Hidden are the values that must be sent again with the next submit.
	Hidden map[string]string
}

// liquid returns the "form" variable.
func (s *FormState) liquid() map[string]any {
	errs, values := make(map[string]any, len(s.Errors)), make(map[string]any, len(s.Values))
	for k, v := range s.Errors {
		errs[k] = v
	}
	maps.Copy(values, s.Values)

	messages := make([]any, len(s.Messages))
	for i, m := range s.Messages {
		messages[i] = map[string]any{"role": m.Role, "content": m.Content}
	}

	return map[string]any{"id": s.Id, "success": s.Success, "message": s.Message, "errors": errs, "values": values, "messages": messages}
}

// formOptions are the options of all forms.
var formOptions = []TagOption{
	{Name: "id", Description: "Unique id in the page (by default the type, collection and record)."},
	{Name: "collection", Description: "Collection of the record."},
	{Name: "record", Description: "Record or its id."},
	{Name: "return_to", Description: "Path after a success, {id} is the id of the record."},
	{Name: "class", Description: "Classes of the element."},
	{Name: "attributes", Description: "Safe HTML with other attributes of the element."},
}

// NewFormTag returns the {% form %} tag with the supported types.
//
// The sign function returns the value that identifies the form when it is submitted.
func NewFormTag(types []FormType, sign func(form Form) string) *Tag {
	options := slices.Clone(formOptions)
	names := make([]string, len(types))
	for i, t := range types {
		names[i] = t.Name
		for _, o := range t.Options {
			if !slices.ContainsFunc(options, func(other TagOption) bool { return other.Name == o.Name }) {
				options = append(options, TagOption{Name: o.Name, Description: o.Description}) // required only by its type
			}
		}
	}

	find := func(markup *Markup) *FormType {
		name, _ := markup.Argument()
		if i := slices.Index(names, name); i >= 0 {
			return &types[i]
		}
		return nil
	}

	return &Tag{
		Name:        "form",
		Description: "Form that works without JS. Its state is in the \"form\" variable. Types: " + strings.Join(names, ", ") + ".",
		Argument:    "type",
		Options:     options,
		HasBody:     true,
		Check: func(markup *Markup) error {
			t := find(markup)
			if t == nil {
				return fmt.Errorf("the type must be one of %s", strings.Join(names, ", "))
			}
			for _, o := range t.Options {
				if o.Required && !markup.Has(o.Name) {
					return fmt.Errorf("the %q option is required by the %s forms", o.Name, t.Name)
				}
			}
			return nil
		},
		Render: func(call *TagCall) error {
			return renderForm(call, find(call.node.markup), sign)
		},
	}
}

func renderForm(call *TagCall, formType *FormType, sign func(form Form) string) error {
	form := Form{
		Type:       formType.Name,
		Id:         call.Text("id"),
		Collection: call.Text("collection"),
		Record:     call.Text("record"),
		ReturnTo:   call.Text("return_to"),
	}
	if record, ok := call.Option("record").(map[string]any); ok {
		form.Record, form.Collection = scalarString(record["id"]), scalarString(record["collectionId"])
	}
	if form.Id == "" {
		form.Id = strings.Trim(form.Type+"-"+form.Collection+"-"+form.Record, "-")
	}
	for _, o := range formType.Options {
		if value := call.Text(o.Name); value != "" {
			if form.Options == nil {
				form.Options = map[string]string{}
			}
			form.Options[o.Name] = value
		}
	}

	state := call.Page().Form
	if state == nil || state.Id != form.Id {
		state = &FormState{Id: form.Id}
	}

	// without an action the form is sent to the current page
	call.WriteHTML(`<form method="post" enctype="multipart/form-data"`)
	if class := call.Text("class"); class != "" {
		call.WriteHTML(` class="` + html.EscapeString(class) + `"`)
	}
	if attributes, ok := call.Option("attributes").(liquid.SafeHTML); ok && attributes != "" {
		call.WriteHTML(" " + string(attributes))
	}
	call.WriteHTML(">")
	writeHidden(call, FormField, sign(form))
	for _, name := range slices.Sorted(maps.Keys(state.Hidden)) {
		writeHidden(call, name, state.Hidden[name])
	}

	call.SetResult(state.liquid())
	if err := call.RenderBody(); err != nil {
		return err
	}
	call.WriteHTML("</form>")

	return nil
}

func writeHidden(call *TagCall, name string, value string) {
	call.WriteHTML(`<input type="hidden" name="` + html.EscapeString(name) + `" value="` + html.EscapeString(value) + `">`)
}
