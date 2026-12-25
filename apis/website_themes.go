package apis

import (
	"bytes"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"path"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// websitePublishedAlias is the {theme} path value of the published theme.
const websitePublishedAlias = "published"

func findWebsiteTheme(e *core.RequestEvent) (*core.WebsiteTheme, error) {
	id := e.Request.PathValue("theme")
	if id == websitePublishedAlias {
		id = ""
	}

	result, err := e.App.Website().FindTheme(id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, e.NotFoundError("Missing theme.", err)
	}
	if err != nil {
		return nil, e.InternalServerError("Failed to load the theme.", err)
	}

	return result, nil
}

func websiteThemeList(e *core.RequestEvent) error {
	themes, err := e.App.Website().Themes()
	if err != nil {
		return e.InternalServerError("Failed to load the themes.", err)
	}
	return e.JSON(http.StatusOK, themes)
}

type websiteThemeForm struct {
	Name string `json:"name"`

	// Source is the id of the theme to duplicate (empty for a new copy of the default one).
	Source string `json:"source"`
}

func websiteThemeCreate(e *core.RequestEvent) error {
	form := &websiteThemeForm{}
	if err := e.BindBody(form); err != nil {
		return e.BadRequestError("An error occurred while loading the submitted data.", err)
	}

	var result *core.WebsiteTheme
	var err error
	if form.Source == "" {
		result, err = e.App.Website().CreateTheme(form.Name)
	} else {
		source := form.Source
		if source == websitePublishedAlias {
			source = ""
		}
		result, err = e.App.Website().DuplicateTheme(source, form.Name)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("Missing source theme.", err)
	}
	if err != nil {
		return websiteError(e, err)
	}

	return e.JSON(http.StatusOK, result)
}

func websiteThemeImport(e *core.RequestEvent) error {
	if !e.IsOwner() {
		return e.ForbiddenError("Only the Owners can change the theme code.", nil)
	}

	uploads, err := e.FindUploadedFiles("file")
	if err != nil || len(uploads) != 1 {
		return e.BadRequestError("Missing file to upload.", err)
	}
	upload := uploads[0]

	r, err := upload.Reader.Open()
	if err != nil {
		return e.InternalServerError("Failed to read the file.", err)
	}
	defer r.Close()

	raw := &bytes.Buffer{}
	if _, err := raw.ReadFrom(r); err != nil {
		return e.BadRequestError("Failed to read the file.", err)
	}

	files, ignored, err := theme.ReadArchive(bytes.NewReader(raw.Bytes()), int64(raw.Len()))
	if err != nil {
		return e.BadRequestError(err.Error(), err)
	}

	name := strings.TrimSpace(e.Request.FormValue("name"))
	if name == "" {
		name = strings.TrimSuffix(upload.OriginalName, path.Ext(upload.OriginalName))
	}

	result, err := e.App.Website().ImportTheme(name, files)
	if err != nil {
		for _, file := range ignored {
			if strings.HasPrefix(file, "locales/") && errors.Is(err, core.ErrWebsiteTheme) {
				err = fmt.Errorf("%w (it looks like a Shopify theme, that has other objects and has to be adapted first)", err)
				break
			}
		}
		return websiteError(e, err)
	}

	return e.JSON(http.StatusOK, map[string]any{"theme": result, "ignored": ignored})
}

func websiteThemeExport(e *core.RequestEvent) error {
	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}
	saved, err := e.App.Website().Files(current.Id)
	if err != nil {
		return e.InternalServerError("Failed to load the website files.", err)
	}

	files := theme.Files{}
	for _, file := range saved {
		files[file.Path] = file.Content
	}
	out := &bytes.Buffer{}
	if err := theme.WriteArchive(out, files); err != nil {
		return e.InternalServerError("Failed to create the zip file.", err)
	}

	e.Response.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": current.Name + ".zip"}))

	return e.Blob(http.StatusOK, "application/zip", out.Bytes())
}

func websiteThemeRename(e *core.RequestEvent) error {
	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}
	form := &websiteThemeForm{}
	if err := e.BindBody(form); err != nil {
		return e.BadRequestError("An error occurred while loading the submitted data.", err)
	}
	if err := e.App.Website().RenameTheme(current.Id, form.Name); err != nil {
		return websiteError(e, err)
	}

	return e.NoContent(http.StatusNoContent)
}

func websiteThemeDelete(e *core.RequestEvent) error {
	// the code can't be recovered
	if !e.IsOwner() {
		return e.ForbiddenError("Only the Owners can delete the themes.", nil)
	}
	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}
	err = e.App.Website().DeleteTheme(current.Id)
	if errors.Is(err, core.ErrWebsitePublishedTheme) {
		return e.BadRequestError("The published theme can't be deleted.", err)
	}
	if err != nil {
		return e.InternalServerError("Failed to delete the theme.", err)
	}

	return e.NoContent(http.StatusNoContent)
}

func websiteThemePublish(e *core.RequestEvent) error {
	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}
	build, err := e.App.Website().PublishTheme(e.Request.Context(), current.Id)
	if err != nil {
		return websiteError(e, err)
	}

	return e.JSON(http.StatusOK, build)
}

// websiteValidate checks the unsaved changes (e.g. while they are being written in the code editor).
func websiteValidate(e *core.RequestEvent) error {
	current, form, err := loadWebsiteFilesForm(e)
	if err != nil {
		return err
	}

	message := ""
	if _, err := e.App.Website().Theme(current.Id, form.Files); errors.Is(err, core.ErrWebsiteTheme) {
		message = websiteErrorMessage(err)
	} else if err != nil {
		return e.InternalServerError("Failed to load the theme.", err)
	}

	return e.JSON(http.StatusOK, map[string]string{"error": message})
}

func websiteVersions(e *core.RequestEvent) error {
	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}
	versions, err := e.App.Website().Versions(current.Id)
	if err != nil {
		return e.InternalServerError("Failed to load the versions.", err)
	}
	return e.JSON(http.StatusOK, versions)
}

func websiteRestore(e *core.RequestEvent) error {
	website := e.App.Website()

	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}
	changes, err := website.VersionChanges(current.Id, e.Request.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("", err)
	}
	if err != nil {
		return e.InternalServerError("Failed to load the version.", err)
	}
	if err := checkWebsiteCode(e, changes); err != nil {
		return err
	}
	if len(changes) == 0 {
		return e.JSON(http.StatusOK, &core.WebsiteBuild{Warnings: []string{}})
	}

	build, err := website.Save(e.Request.Context(), current.Id, changes, nil)
	if err != nil {
		return websiteError(e, err)
	}
	return e.JSON(http.StatusOK, build)
}

// decodeWebsiteFiles decodes the content of the images and fonts, that is sent as base64.
func decodeWebsiteFiles(files map[string]*string) error {
	for name, content := range files {
		if content == nil || !theme.IsBinaryPath(name) {
			continue
		}
		raw, err := base64.StdEncoding.DecodeString(*content)
		if err != nil {
			return fmt.Errorf("%s: the content must be base64: %w", name, err)
		}
		decoded := string(raw)
		files[name] = &decoded
	}
	return nil
}
