package core

import (
	"errors"
	"slices"
	"strings"

	"github.com/gabriel-vasile/mimetype"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/pocketbase/dbx"
)

const (
	WebsiteMediaTableName = "_websiteMedia"

	websiteMediaPrefix = "_websiteMedia/"
)

// WebsiteMediaThumbs are the available sizes of the images (the last ones are for the responsive images).
var WebsiteMediaThumbs = []string{"300x300f", "480x0", "960x0", "1600x0"}

// ErrWebsiteMediaType is returned for the files that aren't images or videos.
var ErrWebsiteMediaType = errors.New("only images and videos are supported")

var (
	websiteThumbTypes = []string{"image/png", "image/jpeg", "image/webp"}
	websiteMediaTypes = append([]string{"image/gif", "image/svg+xml", "image/avif", "video/mp4", "video/webm", "video/quicktime"}, websiteThumbTypes...)
)

// WebsiteMedia is an image or video of the website library. The files are always public.
type WebsiteMedia struct {
	Id      string         `db:"id" json:"id"`
	Name    string         `db:"name" json:"name"`   // stored file name
	Title   string         `db:"title" json:"title"` // original file name
	Type    string         `db:"type" json:"type"`
	Size    int64          `db:"size" json:"size"`
	Created types.DateTime `db:"created" json:"created"`
}

// Key returns the storage key of the file or of one of its [WebsiteMediaThumbs].
func (m *WebsiteMedia) Key(thumb string) string {
	if thumb == "" {
		return websiteMediaPrefix + m.Id + "/" + m.Name
	}
	return websiteMediaPrefix + m.Id + "/thumbs/" + thumb + "_" + m.Name
}

// HasThumb reports whether the thumb size is available for the file.
func (m *WebsiteMedia) HasThumb(size string) bool {
	return slices.Contains(WebsiteMediaThumbs, size) && slices.Contains(websiteThumbTypes, m.Type)
}

// Media returns the library files, the latest first.
func (w *Website) Media(search string, limit int, offset int) ([]*WebsiteMedia, error) {
	result := []*WebsiteMedia{}
	query := w.app.DB().Select("*").From(WebsiteMediaTableName).OrderBy("created DESC", "id").Limit(int64(limit)).Offset(int64(offset))
	if search = strings.TrimSpace(search); search != "" {
		query.Where(dbx.Like("title", search))
	}
	err := query.All(&result)

	return result, err
}

// FindMedia returns a single library file.
func (w *Website) FindMedia(id string) (*WebsiteMedia, error) {
	media := &WebsiteMedia{}
	err := w.app.DB().Select("*").From(WebsiteMediaTableName).Where(dbx.HashExp{"id": id}).Limit(1).One(media)
	if err != nil {
		return nil, err
	}
	return media, nil
}

// AddMedia stores a new library file.
func (w *Website) AddMedia(file *filesystem.File) (*WebsiteMedia, error) {
	contentType, err := websiteContentType(file)
	if err != nil {
		return nil, err
	}

	media := &WebsiteMedia{
		Id:      GenerateDefaultRandomId(),
		Name:    file.Name,
		Title:   file.OriginalName,
		Type:    contentType,
		Size:    file.Size,
		Created: types.NowDateTime(),
	}

	fsys, err := w.app.NewFilesystem()
	if err != nil {
		return nil, err
	}
	defer fsys.Close()

	if err := fsys.UploadFile(file, media.Key("")); err != nil {
		return nil, err
	}

	_, err = w.app.DB().Insert(WebsiteMediaTableName, dbx.Params{
		"id": media.Id, "name": media.Name, "title": media.Title, "type": media.Type, "size": media.Size, "created": media.Created.String(),
	}).Execute()
	if err != nil {
		return nil, errors.Join(err, fsys.Delete(media.Key("")))
	}

	return media, nil
}

// DeleteMedia deletes a library file (the pages that use it aren't changed).
func (w *Website) DeleteMedia(id string) error {
	media, err := w.FindMedia(id)
	if err != nil {
		return err
	}

	if _, err := w.app.DB().Delete(WebsiteMediaTableName, dbx.HashExp{"id": media.Id}).Execute(); err != nil {
		return err
	}

	fsys, err := w.app.NewFilesystem()
	if err != nil {
		return err
	}
	defer fsys.Close()

	return errors.Join(fsys.DeletePrefix(websiteMediaPrefix + media.Id + "/")...)
}

// websiteContentType detects the type from the content because the file name could be anything.
func websiteContentType(file *filesystem.File) (string, error) {
	r, err := file.Reader.Open()
	if err != nil {
		return "", err
	}
	defer r.Close()

	detected, err := mimetype.DetectReader(r)
	if err != nil {
		return "", err
	}
	for _, contentType := range websiteMediaTypes {
		if detected.Is(contentType) {
			return contentType, nil
		}
	}

	return "", ErrWebsiteMediaType
}
