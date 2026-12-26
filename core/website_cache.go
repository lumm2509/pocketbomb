package core

import (
	"time"

	"github.com/lumm2509/pocketbomb/tools/store"
)

// websiteCacheSize is the max number of items of each cache.
const websiteCacheSize = 1000

// websiteCache keeps in memory the results of the paid requests.
type websiteCache[T any] struct {
	items *store.Store[string, websiteCacheItem[T]]
}

type websiteCacheItem[T any] struct {
	value   T
	expires time.Time
}

func newWebsiteCache[T any]() *websiteCache[T] {
	return &websiteCache[T]{items: store.New[string, websiteCacheItem[T]](nil)}
}

func (c *websiteCache[T]) get(key string) (value T, ok bool) {
	item, ok := c.items.GetOk(key)
	if !ok || time.Now().After(item.expires) {
		return value, false
	}
	return item.value, true
}

func (c *websiteCache[T]) set(key string, value T, ttl time.Duration) {
	item := websiteCacheItem[T]{value: value, expires: time.Now().Add(ttl)}
	if !c.items.SetIfLessThanLimit(key, item, websiteCacheSize) {
		c.items.RemoveAll() // it is full, start again
		c.items.Set(key, item)
	}
}
