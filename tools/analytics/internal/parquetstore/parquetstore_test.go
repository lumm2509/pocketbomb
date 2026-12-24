package parquetstore

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/lumm2509/pocketbomb/tools/analytics/store"
	"github.com/lumm2509/pocketbomb/tools/filesystem"
)

func newTestStore(t *testing.T, dir string) *Store {
	t.Helper()
	fsys, err := filesystem.NewLocal(dir)
	if err != nil {
		t.Fatal(err)
	}
	s, err := New(fsys)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

func insert(t *testing.T, s *Store, at time.Time, total int) {
	t.Helper()
	for i := range total {
		err := s.Insert(context.Background(), []*store.Event{{
			UUID: fmt.Sprintf("%d-%d", at.Unix(), i), Event: "test", DistinctID: "u", Timestamp: at, Properties: []byte(`{}`),
		}})
		if err != nil {
			t.Fatal(err)
		}
	}
}

func count(t *testing.T, s *Store) int64 {
	t.Helper()
	q := store.Query{From: time.Now().AddDate(-1, 0, 0), To: time.Now().Add(time.Hour)}
	result, err := s.Overview(context.Background(), q)
	if err != nil {
		t.Fatal(err)
	}
	return result.Events
}

func TestOptimizeMergesSmallFiles(t *testing.T) {
	s := newTestStore(t, t.TempDir())
	now := time.Now().UTC()

	insert(t, s, now.AddDate(0, 0, -2), 3)
	insert(t, s, now, minMergeFiles-1)

	if err := s.Optimize(context.Background()); err != nil {
		t.Fatal(err)
	}
	// the past date is merged but the current one doesn't have enough files yet
	if total := len(s.files); total != minMergeFiles {
		t.Fatalf("Expected %d files, got %d", minMergeFiles, total)
	}

	insert(t, s, now, 1)
	if err := s.Optimize(context.Background()); err != nil {
		t.Fatal(err)
	}
	if total := len(s.files); total != 2 {
		t.Fatalf("Expected 2 files, got %d", total)
	}

	if total := count(t, s); total != 3+minMergeFiles {
		t.Fatalf("Expected %d events, got %d", 3+minMergeFiles, total)
	}
}

func TestInterruptedMerge(t *testing.T) {
	dir := t.TempDir()
	s := newTestStore(t, dir)
	insert(t, s, time.Now().UTC().AddDate(0, 0, -2), 3)

	// restore a source file after the merge
	source := filepath.Join(dir, filepath.FromSlash(s.files[1].key))
	raw, err := os.ReadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Optimize(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, raw, 0o644); err != nil {
		t.Fatal(err)
	}

	reopened := newTestStore(t, dir)
	if total := count(t, reopened); total != 3 {
		t.Fatalf("Expected 3 events without duplicates, got %d", total)
	}
	if _, err := os.Stat(source); !os.IsNotExist(err) {
		t.Fatalf("Expected the leftover file to be deleted, got %v", err)
	}
}

func TestConcurrentAccess(t *testing.T) {
	s := newTestStore(t, t.TempDir())
	now := time.Now().UTC()

	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() { insert(t, s, now, 20) })
		wg.Go(func() {
			for range 10 {
				if err := s.Optimize(context.Background()); err != nil {
					t.Error(err)
				}
			}
		})
		wg.Go(func() {
			for range 20 {
				count(t, s)
			}
		})
	}
	wg.Wait()

	if total := count(t, s); total != 80 {
		t.Fatalf("Expected 80 events, got %d", total)
	}
}
