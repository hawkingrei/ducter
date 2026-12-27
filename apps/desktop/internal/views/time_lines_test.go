package views

import (
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D1183: talk that never pauses still says when it is, at each half hour's first message.
func TestTimeLinesHalfHour(t *testing.T) {
	a := &App{}
	at := func(ts string) *store.Entry {
		return &store.Entry{Event: protocol.LogEvent{TS: "2026-12-27T" + ts + ":00.000Z"}}
	}
	for _, c := range []struct {
		prev, e string
		want    bool
	}{{"05:05", "05:08", false}, {"05:26", "05:37", true}, {"05:31", "05:46", true}, {"05:46", "05:58", false}} {
		if got := a.timeLineBefore(at(c.prev), at(c.e)); got != c.want {
			t.Errorf("%s then %s: line %v, want %v", c.prev, c.e, got, c.want)
		}
	}
	if !a.timeLineBefore(nil, at("05:05")) {
		t.Error("no line before the first message")
	}
}
