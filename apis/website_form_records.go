package apis

import (
	"errors"
	"maps"
	"net/http"
	"net/url"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/theme"
	"github.com/spf13/cast"
)

// The forms of the records are submitted through the records API as the current
// visitor, aka. with its rules, validations, hooks and rate limits.

func websiteRecordCreate(e *core.WebsiteFormEvent) error {
	collection, err := websiteFormCollection(e)
	if err != nil {
		return err
	}
	body, err := websiteRecordBody(e, collection)
	if err != nil {
		return err
	}

	result, err := sendWebsiteRecord(e, collection, http.MethodPost, "", body)
	if err != nil {
		return err
	}

	record := struct {
		Id string `json:"id"`
	}{}
	if err := decodeWebsiteResult(result.Body, &record); err != nil {
		return err
	}
	e.RecordId = record.Id

	return nil
}

func websiteRecordUpdate(e *core.WebsiteFormEvent) error {
	return changeWebsiteRecord(e, http.MethodPatch)
}

func websiteRecordDelete(e *core.WebsiteFormEvent) error {
	return changeWebsiteRecord(e, http.MethodDelete)
}

func changeWebsiteRecord(e *core.WebsiteFormEvent, method string) error {
	collection, err := websiteFormCollection(e)
	if err != nil {
		return err
	}
	if e.Form.Record == "" {
		return e.BadRequestError("The form isn't available.", errors.New("missing form record"))
	}

	var body map[string]any
	if method != http.MethodDelete {
		if body, err = websiteRecordBody(e, collection); err != nil {
			return err
		}
	}

	if _, err := sendWebsiteRecord(e, collection, method, "/"+url.PathEscape(e.Form.Record), body); err != nil {
		return err
	}
	e.RecordId = e.Form.Record

	return nil
}

func websiteFormCollection(e *core.WebsiteFormEvent) (*core.Collection, error) {
	collection, err := e.App.FindCachedCollectionByNameOrId(e.Form.Collection)
	if err != nil || collection.System {
		return nil, e.BadRequestError("The form isn't available.", errors.New("missing or invalid form collection"))
	}
	return collection, nil
}

// websiteRecordBody returns the submitted fields and files of the record.
func websiteRecordBody(e *core.WebsiteFormEvent, collection *core.Collection) (map[string]any, error) {
	body := maps.Clone(e.Body)
	delete(body, theme.FormField)

	// the browsers send an empty value for the file inputs without a
	// selected file, that would otherwise delete the current files
	for _, field := range collection.Fields {
		if field.Type() == core.FieldTypeFile && cast.ToString(body[field.GetName()]) == "" {
			delete(body, field.GetName())
		}
	}

	if strings.HasPrefix(e.Request.Header.Get("Content-Type"), "multipart/form-data") {
		files, err := extractPrefixedFiles(e.Request, "")
		if err != nil {
			return nil, e.BadRequestError("Failed to read the submitted files.", err)
		}
		for name, items := range files {
			body[name] = items
		}
	}

	return body, nil
}

func sendWebsiteRecord(e *core.WebsiteFormEvent, collection *core.Collection, method string, path string, body map[string]any) (*BatchRequestResult, error) {
	result, err := processInternalRequest(e.App, e.RequestEvent, &core.InternalRequest{
		Method: method,
		URL:    "/api/collections/" + url.PathEscape(collection.Id) + "/records" + path,
		Body:   body,
	}, core.RequestInfoContextDefault, nil)
	if err != nil {
		return nil, err
	}
	if result.Status >= 400 {
		return nil, router.NewApiError(result.Status, "", nil)
	}
	return result, nil
}
