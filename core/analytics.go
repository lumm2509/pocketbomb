package core

import (
	"context"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/lumm2509/pocketbomb/tools/analytics"
	"github.com/lumm2509/pocketbomb/tools/analytics/posthog"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
	"github.com/lumm2509/pocketbomb/tools/hook"
	"github.com/lumm2509/pocketbomb/tools/routine"
	"github.com/lumm2509/pocketbomb/tools/security"
	"github.com/lumm2509/pocketbomb/tools/types"
	"github.com/pocketbase/dbx"
)

const (
	// LocalAnalyticsDirName is the name of the pb_data sub directory with the analytics events.
	LocalAnalyticsDirName = "analytics"

	localAnalyticsDuckDBName = "analytics.duckdb"

	// AnalyticsPersonsTableName is the auxiliary db table with the identified persons.
	AnalyticsPersonsTableName = "_analyticsPersons"

	// AnalyticsAliasesTableName is the auxiliary db table with the merged distinct ids.
	AnalyticsAliasesTableName = "_analyticsAliases"
)

const (
	analyticsFlushInterval = 5 * time.Second
	analyticsBatchSize     = 5000
	analyticsMaxPending    = 200_000
	analyticsMaxRecent     = 50_000
	analyticsMaxAge        = 30 * 24 * time.Hour
)

var (
	// ErrAnalyticsDisabled is returned when the analytics are not enabled in the app settings.
	ErrAnalyticsDisabled = errors.New("the analytics are not enabled")

	// ErrAnalyticsBusy is returned when the events cannot be temporary accepted or queried.
	ErrAnalyticsBusy = errors.New("the analytics store is temporary unavailable")
)

// AnalyticsPerson is an identified person or a person with custom properties.
type AnalyticsPerson struct {
	// Id is the main distinct id of the person.
	Id string `db:"id" json:"id"`

	// Identified indicates whether the person was explicitly identified
	// (such persons are never automatically merged into another one).
	Identified bool `db:"identified" json:"identified"`

	Properties types.JSONRaw  `db:"properties" json:"properties"`
	Created    types.DateTime `db:"created" json:"created"`
	Updated    types.DateTime `db:"updated" json:"updated"`
}

// Analytics is the app product analytics service.
//
// The captured events are buffered in memory and persisted
// in batches every ~5s (and before the app is terminated).
type Analytics struct {
	app *BaseApp

	// pending events queue
	mu      sync.Mutex
	pending []*posthog.Event
	timer   *time.Timer

	// uuids of the recently captured events in 2 generations
	// (used to ignore the SDKs retries of already accepted requests)
	recent, oldRecent map[string]struct{}

	flushMu sync.Mutex // serializes the flushes

	// events store that is lazily opened based on the app settings
	systemMu  sync.RWMutex
	system    *analytics.System
	systemKey string
	paused    bool // see registerAnalyticsHooks

	aliasesMu sync.Mutex
	aliases   *analytics.Aliases // immutable snapshot
}

func newAnalytics(app *BaseApp) *Analytics {
	return &Analytics{app: app, recent: map[string]struct{}{}}
}

// Analytics returns the app product analytics service.
func (app *BaseApp) Analytics() *Analytics {
	return app.analytics
}

// analyticsConfig returns a snapshot of the current analytics settings.
func (s *Settings) analyticsConfig() AnalyticsConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()

	return s.Analytics
}

// Config returns a snapshot of the current analytics settings.
func (a *Analytics) Config() AnalyticsConfig {
	return a.app.Settings().analyticsConfig()
}

// Track captures a single server-side event.
//
// Example:
//
//	app.Analytics().Track("USER_ID", "purchase", map[string]any{"amount": 10.5})
func (a *Analytics) Track(distinctId string, event string, properties map[string]any) error {
	if distinctId == "" || event == "" {
		return errors.New("the distinct id and the event name are required")
	}

	payload, err := json.Marshal(map[string]any{
		"distinct_id": distinctId,
		"event":       event,
		"properties":  properties,
	})
	if err != nil {
		return err
	}

	batch, err := posthog.Decode(payload, nil, time.Now())
	if err != nil {
		return err
	}
	if len(batch.Events) == 0 {
		return errors.New("invalid or too large event")
	}

	return a.Capture(batch.Events)
}

// Capture queues the provided events for async batched write.
func (a *Analytics) Capture(events []*posthog.Event) error {
	config := a.Config()
	if !config.Enabled {
		return ErrAnalyticsDisabled
	}

	a.mu.Lock()
	defer a.mu.Unlock()

	if len(a.pending)+len(events) > analyticsMaxPending {
		return ErrAnalyticsBusy
	}

	for _, e := range events {
		if e.UUID == "" {
			e.UUID = uuid.NewString()
		}

		if _, ok := a.recent[e.UUID]; ok {
			continue
		}
		if _, ok := a.oldRecent[e.UUID]; ok {
			continue
		}
		if len(a.recent) >= analyticsMaxRecent {
			a.oldRecent = a.recent
			a.recent = make(map[string]struct{}, analyticsMaxRecent)
		}
		a.recent[e.UUID] = struct{}{}

		// the project token is public and without this limit anyone could
		// create a large number of partitions with random dates
		if !config.AllowHistorical && e.ReceivedAt.Sub(e.Timestamp) > analyticsMaxAge {
			e.Timestamp = e.ReceivedAt
		}

		a.pending = append(a.pending, e)
	}

	a.schedule()

	return nil
}

// schedule must be called with a.mu locked.
func (a *Analytics) schedule() {
	if len(a.pending) == 0 {
		return
	}

	if a.timer == nil {
		interval := analyticsFlushInterval
		if len(a.pending) >= analyticsBatchSize {
			interval = 0
		}
		a.timer = time.AfterFunc(interval, a.flushAndLog)
	} else if len(a.pending) == analyticsBatchSize {
		a.timer.Reset(0)
	}
}

func (a *Analytics) flushAndLog() {
	if err := a.Flush(); err != nil && !errors.Is(err, ErrAnalyticsBusy) {
		a.app.Logger().Error("Failed to persist the analytics events", slog.String("error", err.Error()))
	}
}

// Flush synchronously persists all queued events.
//
// On failure the events remain in the queue and will be retried.
func (a *Analytics) Flush() error {
	a.flushMu.Lock()
	defer a.flushMu.Unlock()

	a.mu.Lock()
	if a.timer != nil {
		a.timer.Stop()
		a.timer = nil
	}
	batch := a.pending
	a.pending = nil
	a.mu.Unlock()

	if len(batch) == 0 {
		return nil
	}

	err := ErrAnalyticsBusy
	if a.app.IsBootstrapped() {
		err = a.withWritableSystem(func(system *analytics.System) error {
			events := make([]*analytics.Event, len(batch))
			for i, e := range batch {
				events[i] = &e.Event
			}
			return system.Insert(context.Background(), events)
		})
	}
	if err != nil {
		a.mu.Lock()
		a.pending = append(batch, a.pending...)
		if a.app.IsBootstrapped() {
			a.timer = time.AfterFunc(analyticsFlushInterval, a.flushAndLog)
		}
		a.mu.Unlock()
		return err
	}

	if err := a.updatePersons(batch); err != nil {
		return fmt.Errorf("failed to update the analytics persons: %w", err)
	}

	return nil
}

// -------------------------------------------------------------------
// Queries
// -------------------------------------------------------------------

// Events returns the latest events in descending order.
func (a *Analytics) Events(ctx context.Context, q analytics.EventsQuery) (result []*analytics.Event, err error) {
	err = a.withSystem(func(system *analytics.System) error {
		result, err = system.Events(ctx, q)
		return err
	})
	return result, err
}

// Trends returns the metric values over the time.
func (a *Analytics) Trends(ctx context.Context, q analytics.TrendsQuery) (result *analytics.Trends, err error) {
	err = a.withAliases(&q.Query, func(system *analytics.System) error {
		result, err = system.Trends(ctx, q)
		return err
	})
	return result, err
}

// Top returns the most common values of a property.
func (a *Analytics) Top(ctx context.Context, q analytics.TopQuery) (result []*analytics.TopItem, err error) {
	err = a.withAliases(&q.Query, func(system *analytics.System) error {
		result, err = system.Top(ctx, q)
		return err
	})
	return result, err
}

// Overview returns the web analytics totals.
func (a *Analytics) Overview(ctx context.Context, q analytics.Query) (result *analytics.Overview, err error) {
	err = a.withAliases(&q, func(system *analytics.System) error {
		result, err = system.Overview(ctx, q)
		return err
	})
	return result, err
}

// Funnel returns the number of persons that completed each of the steps in order.
func (a *Analytics) Funnel(ctx context.Context, q analytics.FunnelQuery) (result []*analytics.FunnelStep, err error) {
	err = a.withAliases(&q.Query, func(system *analytics.System) error {
		result, err = system.Funnel(ctx, q)
		return err
	})
	return result, err
}

// Truncate deletes all events and persons.
func (a *Analytics) Truncate(ctx context.Context) error {
	a.flushMu.Lock()
	defer a.flushMu.Unlock()

	a.mu.Lock()
	a.pending = nil
	a.mu.Unlock()

	err := a.withWritableSystem(func(system *analytics.System) error {
		return system.Truncate(ctx)
	})
	if err != nil {
		return err
	}

	a.aliasesMu.Lock()
	defer a.aliasesMu.Unlock()

	err = a.app.AuxRunInTransaction(func(txApp App) error {
		for _, table := range []string{AnalyticsPersonsTableName, AnalyticsAliasesTableName} {
			if _, err := txApp.AuxDB().Delete(table, nil).Execute(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}

	a.aliases = newAliases(map[string]string{})

	return nil
}

// -------------------------------------------------------------------
// Store
// -------------------------------------------------------------------

func (a *Analytics) withAliases(q *analytics.Query, fn func(system *analytics.System) error) error {
	aliases, err := a.loadAliases()
	if err != nil {
		return err
	}
	q.Aliases = aliases

	return a.withSystem(fn)
}

// withWritableSystem is the same as withSystem but fails while a backup is being created.
func (a *Analytics) withWritableSystem(fn func(system *analytics.System) error) error {
	return a.withSystem(func(system *analytics.System) error {
		if a.paused { // protected by systemMu
			return ErrAnalyticsBusy
		}
		return fn(system)
	})
}

// withSystem calls fn with the events store of the current app settings.
//
// The store is guaranteed to be open until fn returns.
func (a *Analytics) withSystem(fn func(system *analytics.System) error) error {
	for {
		config := a.Config()
		key, err := analyticsSystemKey(config)
		if err != nil {
			return err
		}

		a.systemMu.RLock()
		if a.system != nil && a.systemKey == key {
			defer a.systemMu.RUnlock()
			return fn(a.system)
		}
		a.systemMu.RUnlock()

		if err := a.openSystem(config, key); err != nil {
			return err
		}
	}
}

// analyticsSystemKey identifies the settings that require reopening the store.
func analyticsSystemKey(config AnalyticsConfig) (string, error) {
	raw, err := json.Marshal([]any{config.Provider, config.S3})
	return string(raw), err
}

func (a *Analytics) openSystem(config AnalyticsConfig, key string) error {
	a.systemMu.Lock()
	defer a.systemMu.Unlock()

	if a.system != nil && a.systemKey == key {
		return nil // already opened by another goroutine
	}

	if a.paused && config.Provider == analytics.ProviderDuckDB {
		return ErrAnalyticsBusy
	}

	if err := a.closeSystem(); err != nil {
		a.app.Logger().Warn("Failed to close the previous analytics store", slog.String("error", err.Error()))
	}

	dir := filepath.Join(a.app.DataDir(), LocalAnalyticsDirName)

	var system *analytics.System
	var err error

	switch config.Provider {
	case analytics.ProviderDuckDB:
		system, err = analytics.NewDuckDB(filepath.Join(dir, localAnalyticsDuckDBName))
	case analytics.ProviderParquet, "":
		var fsys *filesystem.System
		if config.S3.Enabled {
			fsys, err = filesystem.NewS3(
				config.S3.Bucket,
				config.S3.Region,
				config.S3.Endpoint,
				config.S3.AccessKey,
				config.S3.Secret,
				config.S3.ForcePathStyle,
			)
		} else {
			fsys, err = filesystem.NewLocal(dir)
		}
		if err == nil {
			system, err = analytics.NewParquet(fsys)
			if err != nil {
				err = errors.Join(err, fsys.Close())
			}
		}
	default:
		err = fmt.Errorf("unknown analytics provider %q", config.Provider)
	}
	if err != nil {
		return err
	}

	a.system = system
	a.systemKey = key

	return nil
}

// closeSystem must be called with a.systemMu locked.
func (a *Analytics) closeSystem() error {
	if a.system == nil {
		return nil
	}

	err := a.system.Close()
	a.system = nil
	a.systemKey = ""

	return err
}

// -------------------------------------------------------------------
// Persons
// -------------------------------------------------------------------

// analyticsReservedIds are common placeholders that are usually a result of a wrong
// SDK setup and must be never merged (otherwise unrelated persons will be joined).
var analyticsReservedIds = map[string]struct{}{
	"": {}, "0": {}, "anonymous": {}, "guest": {}, "distinctid": {}, "distinct_id": {}, "id": {}, "email": {},
	"not_authenticated": {}, "undefined": {}, "null": {}, "none": {}, "nil": {}, "nan": {}, "true": {}, "false": {},
	"[object object]": {},
}

func isReservedAnalyticsId(id string) bool {
	_, ok := analyticsReservedIds[strings.ToLower(strings.Trim(id, " \"'"))]
	return ok
}

func newAliases(m map[string]string) *analytics.Aliases {
	// the time is used as version because it must be unique also between app restarts
	return &analytics.Aliases{Version: time.Now().UnixNano(), Map: m}
}

func (a *Analytics) loadAliases() (*analytics.Aliases, error) {
	a.aliasesMu.Lock()
	defer a.aliasesMu.Unlock()

	return a.loadAliasesLocked()
}

func (a *Analytics) loadAliasesLocked() (*analytics.Aliases, error) {
	if a.aliases != nil {
		return a.aliases, nil
	}

	var rows []struct {
		Id     string `db:"id"`
		Person string `db:"person"`
	}
	if err := a.app.AuxDB().Select("id", "person").From(AnalyticsAliasesTableName).All(&rows); err != nil {
		return nil, err
	}

	m := make(map[string]string, len(rows))
	for _, r := range rows {
		m[r.Id] = r.Person
	}
	a.aliases = newAliases(m)

	return a.aliases, nil
}

// updatePersons applies the person changes of the provided events.
func (a *Analytics) updatePersons(events []*posthog.Event) error {
	var changes []*posthog.Event
	for _, e := range events {
		if e.ChangesPerson() && !isReservedAnalyticsId(e.DistinctID) {
			changes = append(changes, e)
		}
	}
	if len(changes) == 0 {
		return nil
	}

	a.aliasesMu.Lock()
	defer a.aliasesMu.Unlock()

	current, err := a.loadAliasesLocked()
	if err != nil {
		return err
	}

	update := &analyticsPersonsUpdate{aliases: current}

	err = a.app.AuxRunInTransaction(func(txApp App) error {
		update.db = txApp.AuxDB()
		for _, e := range changes {
			if err := update.apply(e); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}

	a.aliases = update.aliases

	return nil
}

type analyticsPersonsUpdate struct {
	db      dbx.Builder
	aliases *analytics.Aliases
	cloned  bool
}

func (u *analyticsPersonsUpdate) find(id string) (*AnalyticsPerson, error) {
	var rows []*AnalyticsPerson
	err := u.db.Select().From(AnalyticsPersonsTableName).Where(dbx.HashExp{"id": id}).Limit(1).All(&rows)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return rows[0], nil
}

func (u *analyticsPersonsUpdate) apply(e *posthog.Event) error {
	id := u.aliases.Person(e.DistinctID)

	person, err := u.find(id)
	if err != nil {
		return err
	}
	isNew := person == nil
	if isNew {
		created, _ := types.ParseDateTime(e.Timestamp)
		person = &AnalyticsPerson{Id: id, Created: created}
	}

	props := map[string]jsontext.Value{}
	if len(person.Properties) > 0 {
		if err := json.Unmarshal(person.Properties, &props); err != nil {
			return err
		}
	}

	if e.Event.Event == posthog.EventIdentify {
		person.Identified = true
	}

	if e.MergeID != "" && !isReservedAnalyticsId(e.MergeID) {
		if err := u.merge(person, props, e); err != nil {
			return err
		}
	}

	for k, v := range e.SetOnce {
		if _, ok := props[k]; !ok {
			props[k] = v
		}
	}
	maps.Copy(props, e.Set)

	encoded, err := json.Marshal(props, json.Deterministic(true))
	if err != nil {
		return err
	}
	if len(encoded) > posthog.MaxEventSize {
		return nil // ignore the changes to prevent unlimited growth
	}

	person.Properties = encoded
	person.Updated = types.NowDateTime()

	params := dbx.Params{
		"id":         person.Id,
		"identified": person.Identified,
		"properties": person.Properties,
		"created":    person.Created,
		"updated":    person.Updated,
	}
	if isNew {
		_, err = u.db.Insert(AnalyticsPersonsTableName, params).Execute()
	} else {
		_, err = u.db.Update(AnalyticsPersonsTableName, params, dbx.HashExp{"id": person.Id}).Execute()
	}

	return err
}

// merge merges the event other distinct id into the provided person.
func (u *analyticsPersonsUpdate) merge(person *AnalyticsPerson, props map[string]jsontext.Value, e *posthog.Event) error {
	otherId := u.aliases.Person(e.MergeID)
	if otherId == person.Id {
		return nil // already merged
	}

	other, err := u.find(otherId)
	if err != nil {
		return err
	}

	// never implicitly join 2 identified persons
	// (e.g. different users that signed in from the same browser)
	if e.Event.Event != posthog.EventMerge && ((other != nil && other.Identified) || otherId != e.MergeID) {
		return nil
	}

	if other != nil {
		otherProps := map[string]jsontext.Value{}
		if len(other.Properties) > 0 {
			if err := json.Unmarshal(other.Properties, &otherProps); err != nil {
				return err
			}
		}
		for k, v := range otherProps {
			if _, ok := props[k]; !ok {
				props[k] = v
			}
		}
		if other.Created.Before(person.Created) {
			person.Created = other.Created
		}
		if _, err := u.db.Delete(AnalyticsPersonsTableName, dbx.HashExp{"id": otherId}).Execute(); err != nil {
			return err
		}
	}

	if !u.cloned {
		u.aliases = newAliases(maps.Clone(u.aliases.Map))
		u.cloned = true
	}

	// move the ids that were already merged into the other person
	_, err = u.db.Update(AnalyticsAliasesTableName, dbx.Params{"person": person.Id}, dbx.HashExp{"person": otherId}).Execute()
	if err != nil {
		return err
	}
	if other != nil || otherId != e.MergeID {
		for id, p := range u.aliases.Map {
			if p == otherId {
				u.aliases.Map[id] = person.Id
			}
		}
	}

	// note: otherId is always a main person id, aka. it can't have an alias on its own
	_, err = u.db.Insert(AnalyticsAliasesTableName, dbx.Params{"id": otherId, "person": person.Id}).Execute()
	if err != nil {
		return err
	}
	u.aliases.Map[otherId] = person.Id

	return nil
}

// FindPerson returns the person with the specified distinct id
// and all distinct ids that are associated to it.
//
// The returned person is nil if it was never identified and doesn't have any properties.
func (a *Analytics) FindPerson(distinctId string) (*AnalyticsPerson, []string, error) {
	aliases, err := a.loadAliases()
	if err != nil {
		return nil, nil, err
	}

	id := aliases.Person(distinctId)

	person, err := (&analyticsPersonsUpdate{db: a.app.AuxDB()}).find(id)
	if err != nil {
		return nil, nil, err
	}

	ids := []string{}
	err = a.app.AuxDB().Select("id").
		From(AnalyticsAliasesTableName).
		Where(dbx.HashExp{"person": id}).
		OrderBy("id").
		Column(&ids)
	if err != nil {
		return nil, nil, err
	}

	return person, append([]string{id}, ids...), nil
}

// PersonQuery returns a new persons select query.
func (a *Analytics) PersonQuery() *dbx.SelectQuery {
	return a.app.AuxDB().Select("{{" + AnalyticsPersonsTableName + "}}.*").From(AnalyticsPersonsTableName)
}

// -------------------------------------------------------------------
// Hooks
// -------------------------------------------------------------------

func (app *BaseApp) registerAnalyticsHooks() {
	a := app.analytics

	// generate the project token
	app.OnModelValidate(paramsTable).Bind(&hook.Handler[*ModelEvent]{
		Id: "__pbAnalyticsToken__",
		Func: func(e *ModelEvent) error {
			if settings, ok := e.Model.(*Settings); ok {
				settings.mu.Lock()
				if settings.Analytics.Enabled && settings.Analytics.ProjectToken == "" {
					settings.Analytics.ProjectToken = AnalyticsTokenPrefix + security.RandomString(43)
				}
				settings.mu.Unlock()
			}
			return e.Next()
		},
		Priority: -999,
	})

	app.OnBootstrapClear().Bind(&hook.Handler[*BootstrapEvent]{
		Id: "__pbAnalyticsClose__",
		Func: func(e *BootstrapEvent) error {
			closeAll := func() {
				a.flushAndLog()

				a.systemMu.Lock()
				defer a.systemMu.Unlock()

				if err := a.closeSystem(); err != nil {
					app.Logger().Warn("Failed to close the analytics store", slog.String("error", err.Error()))
				}

				a.aliasesMu.Lock()
				a.aliases = nil
				a.aliasesMu.Unlock()
			}

			// extra precaution in case the hook was manually triggered while inside aux db transaction
			if _, isTx := e.App.AuxNonconcurrentDB().(*dbx.Tx); isTx {
				routine.FireAndForget(closeAll)
			} else {
				closeAll()
			}

			return e.Next()
		},
		Priority: bootstrapClearPriorityLLMLogs,
	})

	// ensure that the local analytics files don't change while they are being archived
	app.OnBackupCreate().Bind(&hook.Handler[*BackupEvent]{
		Id: "__pbAnalyticsBackup__",
		Func: func(e *BackupEvent) error {
			a.flushAndLog()

			a.systemMu.Lock()
			a.paused = true
			var closeErr error
			if a.Config().Provider == analytics.ProviderDuckDB {
				closeErr = a.closeSystem()
			}
			a.systemMu.Unlock()

			defer func() {
				a.systemMu.Lock()
				a.paused = false
				a.systemMu.Unlock()
			}()

			if closeErr != nil {
				return closeErr
			}

			return e.Next()
		},
		Priority: 999, // as close as possible to the actual backup
	})

	maintenance := func(name string, fn func(system *analytics.System) error) {
		// don't create the store if it was never used
		if !a.Config().Enabled {
			return
		}
		if err := a.withWritableSystem(fn); err != nil && !errors.Is(err, ErrAnalyticsBusy) {
			app.Logger().Warn("Failed to run the analytics "+name, slog.String("error", err.Error()))
		}
	}

	app.Cron().Add("__pbAnalyticsOptimize__", "*/10 * * * *", func() {
		maintenance("optimization", func(system *analytics.System) error {
			return system.Optimize(context.Background())
		})
	})

	app.Cron().Add("__pbAnalyticsCleanup__", "30 */6 * * *", func() {
		maxDays := a.Config().MaxDays
		if maxDays <= 0 {
			return
		}
		maintenance("cleanup", func(system *analytics.System) error {
			return system.DeleteBefore(context.Background(), time.Now().AddDate(0, 0, -maxDays))
		})
	})
}
