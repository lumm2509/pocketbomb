package forms

import (
	"errors"
	"fmt"

	"github.com/lumm2509/pocketbomb/core"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/lumm2509/pocketbomb/tools/security"
	validation "github.com/pocketbase/ozzo-validation/v4"
)

const (
	s3FilesystemStorage   = "storage"
	s3FilesystemBackups   = "backups"
	s3FilesystemAnalytics = "analytics"
)

// TestS3Filesystem defines a S3 filesystem connection test.
type TestS3Filesystem struct {
	app core.App

	// The name of the filesystem - storage, backups or analytics
	Filesystem string `form:"filesystem" json:"filesystem"`
}

// NewTestS3Filesystem creates and initializes new TestS3Filesystem form.
func NewTestS3Filesystem(app core.App) *TestS3Filesystem {
	return &TestS3Filesystem{app: app}
}

// Validate makes the form validatable by implementing [validation.Validatable] interface.
func (form *TestS3Filesystem) Validate() error {
	return validation.ValidateStruct(form,
		validation.Field(
			&form.Filesystem,
			validation.Required,
			validation.In(s3FilesystemStorage, s3FilesystemBackups, s3FilesystemAnalytics),
		),
	)
}

// Submit validates and performs a S3 filesystem connection test.
func (form *TestS3Filesystem) Submit() error {
	if err := form.Validate(); err != nil {
		return err
	}

	var s3Config core.S3Config

	switch form.Filesystem {
	case s3FilesystemBackups:
		s3Config = form.app.Settings().Backups.S3
	case s3FilesystemAnalytics:
		s3Config = form.app.Settings().Analytics.S3
	default:
		s3Config = form.app.Settings().S3
	}

	if !s3Config.Enabled {
		return errors.New("S3 storage filesystem is not enabled")
	}

	fsys, err := filesystem.NewS3(
		s3Config.Bucket,
		s3Config.Region,
		s3Config.Endpoint,
		s3Config.AccessKey,
		s3Config.Secret,
		s3Config.ForcePathStyle,
	)
	if err != nil {
		return fmt.Errorf("failed to initialize the S3 filesystem: %w", err)
	}
	defer fsys.Close()

	testPrefix := "pb_settings_test_" + security.PseudorandomString(5)
	testFileKey := testPrefix + "/test.txt"

	// try to upload a test file
	if err := fsys.Upload([]byte("test"), testFileKey); err != nil {
		return fmt.Errorf("failed to upload a test file: %w", err)
	}

	// test prefix deletion (ensures that both bucket list and delete works)
	if errs := fsys.DeletePrefix(testPrefix); len(errs) > 0 {
		return fmt.Errorf("failed to delete a test file: %w", errs[0])
	}

	return nil
}
