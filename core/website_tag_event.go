package core

import (
	"github.com/lumm2509/pocketbomb/tools/theme"
)

// websiteMaxEvents is the limit of the events sent by a single page.
const websiteMaxEvents = 20

// newWebsiteEventTag returns the {% event 'name', property: value %} tag.
func newWebsiteEventTag() *theme.Tag {
	return &theme.Tag{
		Name:        "event",
		Description: "Sends an analytics event with any properties each time that it is rendered.",
		Argument:    "name",
		AnyOption:   true,
		Render:      renderWebsiteEvent,
	}
}

func renderWebsiteEvent(call *theme.TagCall) error {
	r := websiteRenderOf(call)

	name := theme.Text(call.Argument())
	if name == "" || r.visit.IsCheck || r.visit.Track == nil || r.totalEvents >= websiteMaxEvents {
		return nil
	}
	r.totalEvents++
	r.visit.Track(name, call.Params())
	return nil
}
