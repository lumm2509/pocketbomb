package apis

import (
	"errors"
	"net/http"
	"strings"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/router"
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// websitePreviewCSP keeps the previews in an opaque origin
// (they share the origin of the dashboard whose tokens are in localStorage).
const websitePreviewCSP = "sandbox allow-scripts; frame-ancestors 'self'"

// bindWebsiteApi registers the website editor api endpoints.
func bindWebsiteApi(app core.App, rg *router.RouterGroup[*core.RequestEvent]) {
	sub := rg.Group("/website")

	read := RequirePermission(core.PermissionResourceWebsite, core.PermissionLevelRead)
	write := RequirePermission(core.PermissionResourceWebsite, core.PermissionLevelWrite)

	sub.GET("/themes", websiteThemeList).Bind(read)
	sub.POST("/themes", websiteThemeCreate).Bind(write)
	sub.POST("/themes/import", websiteThemeImport).Bind(BodyLimit(theme.MaxTotalSize+(1<<20)), write)

	// {theme} is the id of a theme or "published"
	current := sub.Group("/themes/{theme}")
	current.GET("", websiteInfo).Bind(read)
	current.PATCH("", websiteThemeRename).Bind(write)
	current.DELETE("", websiteThemeDelete).Bind(write)
	current.GET("/export", websiteThemeExport).Bind(read)
	current.POST("/publish", websiteThemePublish).Bind(write)
	current.PATCH("/files", websiteSave).Bind(write)
	current.POST("/validate", websiteValidate).Bind(write, SkipSuccessActivityLog())
	current.POST("/preview", websitePreview).Bind(write, SkipSuccessActivityLog())
	current.POST("/ai", websiteAI).Bind(write, SkipSuccessActivityLog())
	current.GET("/versions", websiteVersions).Bind(read)
	current.POST("/versions/{id}/restore", websiteRestore).Bind(write)

	sub.GET("/media", websiteMediaList).Bind(read)
	sub.POST("/media", websiteMediaUpload).Bind(BodyLimit(websiteMediaMaxSize), write)
	sub.DELETE("/media/{id}", websiteMediaDelete).Bind(write)
	sub.GET("/media/{id}/{name}", websiteMediaServe).Bind(SkipSuccessActivityLog())

	// sign in of the visitors
	bindWebsiteAuthApi(sub)

	// public because an iframe can't send the token (the ids are random and expire)
	sub.GET("/preview/{id}", websitePreviewContent).Bind(SkipSuccessActivityLog())
	sub.GET("/preview/{id}/{path...}", websitePreviewAsset).Bind(SkipSuccessActivityLog())
}

type websiteTemplateInfo struct {
	Name string `json:"name"`

	// Path is the path of its first public page (if any).
	Path string `json:"path"`
}

func websiteInfo(e *core.RequestEvent) error {
	website := e.App.Website()

	current, err := findWebsiteTheme(e)
	if err != nil {
		return err
	}
	files, err := website.Files(current.Id)
	if err != nil {
		return e.InternalServerError("Failed to load the website files.", err)
	}

	// note: the files are always returned, otherwise it wouldn't be possible to fix them
	message := ""
	parsed, err := website.Theme(current.Id, nil)
	if err != nil {
		message = websiteErrorMessage(err)
		parsed = &theme.Theme{}
	}

	tags, err := website.Tags()
	if err != nil {
		return e.InternalServerError("Failed to load the Liquid tags.", err)
	}

	templates := []websiteTemplateInfo{}
	for _, tpl := range parsed.Templates() {
		info := websiteTemplateInfo{Name: tpl.FileName}
		if current.Published {
			info.Path = website.TemplatePath(e.Request.Context(), tpl.FileName)
		}
		templates = append(templates, info)
	}

	for _, file := range files {
		if file.IsBinary {
			file.Content = ""
		}
	}

	authCollection := ""
	if e.IsOwner() {
		if collection, err := website.AuthCollection(); err == nil {
			authCollection = collection.Name
		}
	}

	return e.JSON(http.StatusOK, map[string]any{
		"authCollection": authCollection,
		"theme":          current,
		"error":          message,
		"files":          files,
		"tags":           tags, // for the code editor
		"templates":      templates,
		"sections":       parsed.Sections(),
		"blocks":         parsed.Blocks(),
		"settingsSchema": parsed.SettingsSchema,
		"canEditCode":    e.IsOwner(),
		"hasAI":          len(e.App.LLMProviders()) > 0,
	})
}

type websiteFilesForm struct {
	// Files maps the changed file paths to their new content (null to delete or restore the default one)
	// (as base64 for the images and fonts).
	Files map[string]*string `json:"files"`

	// Expected optionally maps the changed paths to the hash of the content
	// on which the change is based (empty for the new files).
	Expected map[string]string `json:"expected"`

	Template string `json:"template"`
	RecordId string `json:"recordId"`

	// UserId is the visitor of the preview (empty for a guest).
	UserId string `json:"userId"`
}

// loadWebsiteFilesForm reads the changed files and checks that the actor can change them.
//
// The theme code runs in the same origin as the dashboard, aka. it could
// read the token of an Owner and therefore only the Owners can change it.
func loadWebsiteFilesForm(e *core.RequestEvent) (*core.WebsiteTheme, *websiteFilesForm, error) {
	current, err := findWebsiteTheme(e)
	if err != nil {
		return nil, nil, err
	}
	form := &websiteFilesForm{}
	if err := e.BindBody(form); err != nil {
		return nil, nil, e.BadRequestError("An error occurred while loading the submitted data.", err)
	}
	if err := decodeWebsiteFiles(form.Files); err != nil {
		return nil, nil, e.BadRequestError(err.Error(), err)
	}

	return current, form, checkWebsiteCode(e, form.Files)
}

func checkWebsiteCode(e *core.RequestEvent, files map[string]*string) error {
	for filePath := range files {
		if !theme.IsContentPath(filePath) && !e.IsOwner() {
			return e.ForbiddenError("Only the Owners can change the theme code.", nil)
		}
	}
	return nil
}

func websiteSave(e *core.RequestEvent) error {
	current, form, err := loadWebsiteFilesForm(e)
	if err != nil {
		return err
	}
	if len(form.Files) == 0 {
		return e.BadRequestError("Missing files to save.", nil)
	}

	build, err := e.App.Website().Save(e.Request.Context(), current.Id, form.Files, form.Expected)
	if err != nil {
		return websiteError(e, err)
	}

	return e.JSON(http.StatusOK, build)
}

func websitePreview(e *core.RequestEvent) error {
	current, form, err := loadWebsiteFilesForm(e)
	if err != nil {
		return err
	}

	var user *core.Record
	if form.UserId != "" {
		// the preview has everything that the user can access
		if !e.IsOwner() {
			return e.ForbiddenError("Only the Owners can preview the website as another user.", nil)
		}
		collection, err := e.App.Website().AuthCollection()
		if err != nil {
			return websiteAuthError(e, err)
		}
		if user, err = e.App.FindRecordById(collection, form.UserId); err != nil {
			return e.BadRequestError("Missing preview user.", err)
		}
	}

	id, err := e.App.Website().Preview(e.Request.Context(), current.Id, form.Files, form.Template, form.RecordId, user)
	if err != nil {
		return websiteError(e, err)
	}

	return e.JSON(http.StatusOK, map[string]string{"url": core.WebsitePreviewPath + id})
}

func websitePreviewContent(e *core.RequestEvent) error {
	content, ok := e.App.Website().FindPreview(e.Request.PathValue("id"), "")
	if !ok {
		return e.NotFoundError("The preview has expired.", nil)
	}

	e.Response.Header().Set("Content-Security-Policy", websitePreviewCSP)
	e.Response.Header().Set("Cache-Control", "no-store")
	e.Response.Header().Set("Referrer-Policy", "no-referrer")

	return e.HTML(http.StatusOK, content)
}

func websitePreviewAsset(e *core.RequestEvent) error {
	name := "/" + e.Request.PathValue("path")
	content, ok := e.App.Website().FindPreview(e.Request.PathValue("id"), name)
	if !ok {
		return e.NotFoundError("", nil)
	}

	// an opened svg could have scripts
	e.Response.Header().Set("Content-Security-Policy", websitePreviewCSP)
	e.Response.Header().Set("Cache-Control", "no-store")
	e.Response.Header().Set("Access-Control-Allow-Origin", "*") // the previews have an opaque origin

	return e.Blob(http.StatusOK, theme.ContentType(name), []byte(content))
}

func websiteErrorMessage(err error) string {
	return strings.TrimPrefix(err.Error(), core.ErrWebsiteTheme.Error()+": ")
}

func websiteError(e *core.RequestEvent, err error) error {
	if errors.Is(err, core.ErrWebsiteTheme) {
		message := websiteErrorMessage(err)
		if name, _, _ := strings.Cut(message, ":"); strings.Contains(name, "/") {
			message = "Error in " + message // the first letter of the message is always capitalized
		}
		return e.BadRequestError(message, err)
	}
	if errors.Is(err, core.ErrWebsiteConflict) {
		return e.Error(http.StatusConflict, err.Error(), nil)
	}
	return e.InternalServerError("Failed to render the website.", err)
}
