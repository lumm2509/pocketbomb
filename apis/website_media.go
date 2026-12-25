package apis

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"github.com/lumm2509/pocketbomb/core"
)

const (
	websiteMediaMaxSize int64 = 100 << 20
	websiteMediaPerPage       = 60
)

type websiteMediaItem struct {
	*core.WebsiteMedia
	URL string `json:"url"`
}

func newWebsiteMediaItem(media *core.WebsiteMedia) *websiteMediaItem {
	return &websiteMediaItem{WebsiteMedia: media, URL: "/api/website/media/" + media.Id + "/" + media.Name}
}

func websiteMediaList(e *core.RequestEvent) error {
	query := e.Request.URL.Query()
	page, _ := strconv.Atoi(query.Get("page"))

	items, err := e.App.Website().Media(query.Get("search"), websiteMediaPerPage, (max(page, 1)-1)*websiteMediaPerPage)
	if err != nil {
		return e.InternalServerError("Failed to load the files.", err)
	}

	result := make([]*websiteMediaItem, len(items))
	for i, item := range items {
		result[i] = newWebsiteMediaItem(item)
	}

	return e.JSON(http.StatusOK, map[string]any{"items": result, "hasMore": len(items) == websiteMediaPerPage})
}

func websiteMediaUpload(e *core.RequestEvent) error {
	files, err := e.FindUploadedFiles("file")
	if err != nil || len(files) != 1 {
		return e.BadRequestError("Missing file to upload.", err)
	}

	media, err := e.App.Website().AddMedia(files[0])
	if errors.Is(err, core.ErrWebsiteMediaType) {
		return e.BadRequestError("Only images and videos are supported.", err)
	}
	if err != nil {
		return e.InternalServerError("Failed to store the file.", err)
	}

	return e.JSON(http.StatusOK, newWebsiteMediaItem(media))
}

func websiteMediaDelete(e *core.RequestEvent) error {
	err := e.App.Website().DeleteMedia(e.Request.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		return e.NotFoundError("", err)
	}
	if err != nil {
		return e.InternalServerError("Failed to delete the file.", err)
	}

	return e.NoContent(http.StatusNoContent)
}

func websiteMediaServe(e *core.RequestEvent) error {
	media, err := e.App.Website().FindMedia(e.Request.PathValue("id"))
	if err != nil || media.Name != e.Request.PathValue("name") {
		return e.NotFoundError("", err)
	}

	fsys, err := e.App.NewFilesystem()
	if err != nil {
		return e.InternalServerError("Filesystem initialization failure.", err)
	}
	defer fsys.Close()

	key := media.Key("")
	if size := e.Request.URL.Query().Get("thumb"); media.HasThumb(size) {
		thumbKey := media.Key(size)
		exists, _ := fsys.Exists(thumbKey)
		if !exists {
			err = fsys.CreateThumb(key, thumbKey, size)
			if err != nil {
				e.App.Logger().Warn("Fallback to original - failed to create website thumb", "id", media.Id, "error", err.Error())
			}
			exists = err == nil
		}
		if exists {
			key = thumbKey
		}
	}

	e.Response.Header().Del("X-Frame-Options")
	// the content of a file never changes
	e.Response.Header().Set("Cache-Control", "public, max-age=31536000, immutable")

	if err := fsys.Serve(e.Response, e.Request, key, media.Name); err != nil {
		e.Response.Header().Del("Cache-Control")
		return e.NotFoundError("", err)
	}
	return nil
}
