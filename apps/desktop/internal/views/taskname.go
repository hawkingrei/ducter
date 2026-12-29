package views

import (
	"slices"
	"strings"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D-PENDING-NAME: what lists call a task, and what it is to the work it is about. A list shows the name
// and this one small word; the whole title is one hover (the tooltip) or one press (the opened task)
// away. The web's task-name.tsx says the same.

// roleWord is the word beside a name: 复审 / Review, 实测 / Test (numbered from the second on), or an
// Auto's round by when it ran.
func (a *App) roleWord(x *store.Task) string {
	if x == nil || x.Card == nil || x.Card.Role == nil {
		return ""
	}
	r := x.Card.Role
	switch r.As {
	case "review", "test":
		word := a.L.T("task.role." + r.As)
		if r.N > 1 {
			return a.L.T("task.role.nth", word, r.N)
		}
		return word
	case "round":
		if at := store.ParseTime(r.At); !at.IsZero() {
			return a.L.T("task.role.round", a.pastDate(at)) // today's by the clock
		}
	}
	return ""
}

// sameName: the same name to a person's eye (the web's sameName).
func sameName(a, b string) bool {
	flat := func(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), "")) }
	return flat(a) == flat(b)
}

// cutToFit is words whole where they fit room, else cut at a word's end.
func cutToFit(words string, room float32, wide func(string) float32) string {
	if wide(words) <= room {
		return words
	}
	lo, hi := 1, cols(words)
	for lo < hi {
		if mid := (lo + hi + 1) / 2; wide(sayWords(words, mid)) <= room {
			lo = mid
		} else {
			hi = mid - 1
		}
	}
	return sayWords(words, lo)
}

// roundWord is s's word when the row is one round of an Auto: under the Auto's own row it is its name.
func roundWord(x *store.Task, s rowSays) string {
	if x.Card != nil && x.Card.Role != nil && x.Card.Role.As == "round" {
		return s.role
	}
	return ""
}

// nameWords is the name and its word as one string: a menu's line, a label, a toast. A title standing
// in for the name is shortened; the whole never goes through shortTitle, which drops what stands in
// brackets, the word.
func (a *App) nameWords(x *store.Task) string {
	name := x.Name()
	if name == x.Title() {
		name = shortTitle(name)
	}
	if w := a.roleWord(x); w != "" {
		return a.L.T("task.role.of", name, w)
	}
	return name
}

// spokenName is a row's name for the reader, its word after it.
func (a *App) spokenName(x *store.Task) string { return spoken(a.L, x.Name(), a.roleWord(x)) }

// roleText draws the word beside a name: small, muted, never cut. No word, nothing drawn.
func (a *App) roleText(c *ui.Context, word string) ui.Element {
	if word == "" {
		return ui.Element{}
	}
	return uiText(c.Key("role"), word).FontSize(a.T.XS).FontWeight(500).TextColor(a.T.InkMuted).FontFeatures("tnum").SingleLine().Shrink(0)
}

// wayUnder is standUnder over a plain list of tasks (All tasks).
func (a *App) wayUnder(ts []*store.Task) []*store.Task {
	rows := make([]sbItem, len(ts))
	for i, x := range ts {
		rows[i].task = x
	}
	out := make([]*store.Task, len(ts))
	for i, r := range a.standUnder(rows) {
		out[i] = r.task
	}
	return out
}

// standUnder puts a review or a test right under the work it is about, in the order they were opened,
// when both are in the part and one hand carries both; alone it keeps its place, and its word says
// what it is.
func (a *App) standUnder(rows []sbItem) []sbItem {
	work := map[string]sbItem{}
	for _, r := range rows {
		if r.task != nil && !r.sub && !r.done {
			work[r.task.ID] = r
		}
	}
	below, moved := map[string][]sbItem{}, map[string]bool{}
	for _, r := range rows {
		if r.task == nil || r.sub || r.done || r.task.Card == nil || r.task.Card.Role == nil {
			continue
		}
		w, ok := work[r.task.Card.Role.Of]
		if ok && w.task.Card != nil && w.task.Card.Role != nil {
			_, chain := work[w.task.Card.Role.Of]
			ok = !chain // one level: the home already says whose work it is in the end
		}
		if !ok || w.task.ID == r.task.ID {
			continue
		}
		cw, _ := a.carrierOf(w.task.ID)
		cr, _ := a.carrierOf(r.task.ID)
		if cw == cr {
			r.under = true
			below[w.task.ID] = append(below[w.task.ID], r)
			moved[r.task.ID] = true
		}
	}
	if len(moved) == 0 {
		return rows
	}
	out := make([]sbItem, 0, len(rows))
	for _, r := range rows {
		if r.task != nil && !r.sub && moved[r.task.ID] {
			continue
		}
		out = append(out, r)
		if r.task != nil && !r.sub {
			l := below[r.task.ID]
			slices.SortStableFunc(l, func(p, q sbItem) int { return strings.Compare(p.task.Card.OpenedAt, q.task.Card.OpenedAt) })
			out = append(out, l...)
		}
	}
	return out
}
