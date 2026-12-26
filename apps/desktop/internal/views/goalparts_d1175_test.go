package views

// D1175: a judged goal in the opened task names its parts, each beside its
// light; the one that waits says on what, once.

import (
	"strings"
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

func TestGoalNamesItsParts(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.EN, i18n.ZH} {
		w := func(zh, en string) string {
			if lang == i18n.ZH {
				return zh
			}
			return en
		}
		on := w("安卓手机那个任务", "the Android test")
		for _, rests := range []bool{false, true} {
			app := tailApp(t, lang)
			app.S.Task("t1").Card.Until = &protocol.Until{Condition: w("iPhone 和安卓都能日常用", "good enough for every day on both phones"), MaxTries: 20, State: "on", Rests: rests,
				Tries: []protocol.UntilTry{{N: 1, Verdict: "better", Summary: "x"}, {N: 2, Verdict: "better", Summary: "y"}},
				Parts: []protocol.GoalPart{
					{What: w("iPhone 上走通", "Works on an iPhone"), State: "done"},
					{What: w("离线也能记", "Works offline"), State: "done"},
					{What: w("安卓真机走通", "Works on an Android phone"), State: "waiting", On: on},
				}}
			for _, width := range []int{1000, 1400} {
				tt := focusTester(app, width)
				all := strings.Join(tt.Texts(), "\n")
				try := 3
				if rests {
					try = 2
				}
				for _, p := range app.S.Task("t1").Card.Until.Parts {
					if !strings.Contains(all, p.What) {
						t.Fatalf("%s: no part %q in %s", lang, p.What, all)
					}
				}
				if !hasText(tt, app.L.T("until.items", 2, 3)) || !hasText(tt, app.L.T("until.n", try)) {
					t.Errorf("%s: the count or the try is missing: %s", lang, all)
				}
				if got := strings.Contains(all, app.L.T("until.part.waits", on)); got == rests {
					t.Errorf("%s: rests %v, says what the part waits on: %v", lang, rests, got)
				}
				if !rests {
					saidShot(t, tt, "mac-goal-"+string(lang)+map[int]string{1000: "-1000", 1400: "-1400"}[width])
				}
			}
		}
	}
}
