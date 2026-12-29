package views

import (
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D-PENDING-FIN on the Mac: the card that keeps the permission has its own two buttons, and
// Done for you says how each pull request ended, by which review, on whose words, and how to stop it.
//
//	DUCTER_FINISH_SHOTS=<repo>/.shots/finish-prs go test ./internal/views -run TestFinish
func TestFinishOnTheMac(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		w := func(zh, en string) string { return pastWord(lang, zh, en) }
		L := i18n.New(lang)
		said := w("acme 里我和你的任务开的 PR，别的任务独立复查过、检查全绿、没人说要等，就直接 /lgtm 或合并，不用再问我", "In acme, once another task has independently reviewed my pull requests, the checks are green and nobody asks to wait, post /lgtm or merge them without asking me")
		app, _ := pastApp(t, lang)
		tt := ui.NewTesterWith(app.View, 1000, 820, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.SetScale(2)
		tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
		frames := func() {
			for i := 0; i < 4; i++ {
				tt.Frame()
				tt.Advance(200 * time.Millisecond)
			}
		}
		shots := func(name string) {
			dir := os.Getenv("DUCTER_FINISH_SHOTS")
			if dir == "" {
				return
			}
			for _, dark := range []bool{false, true} {
				tt.SetDark(dark)
				frames()
				f, err := os.Create(filepath.Join(dir, "mac-"+name+"-1000-"+string(lang)+map[bool]string{true: "-dark"}[dark]+".png"))
				if err != nil {
					t.Fatal(err)
				}
				if err := png.Encode(f, tt.Image()); err != nil {
					t.Fatal(err)
				}
				f.Close()
			}
			tt.SetDark(false)
		}
		app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
			ev("channel", protocol.KindUserMsg, protocol.UserMsg{Text: said}),
			ev("channel", protocol.KindDecision, protocol.Decision{DecisionID: "d_fin", DefaultOption: "hold",
				Question: w("以后 acme 里你自己的 PR 由我收尾，不再问你？\n\n我会发 /lgtm；没有自动合并的仓库，我直接合并。\n\n只限你或你的任务开的 PR，而且另一个任务独立复查过当前提交并通过，检查全绿，没人要求等。\n\n有些部署是在仓库外面触发的，我看不到。这样的仓库，第一次合并前我会先问你一次。\n\n草稿、别人的 PR、发版和部署，照旧问你。每一个都记在「替你做过的」里，随时能在设置里收回。",
					"Finish your own pull requests in acme from now on, without asking you?\n\nI post /lgtm. Where the repository has no auto-merge, I merge directly.\n\nOnly ones you or your tasks opened, once another task has independently reviewed the present commit and passed it, every check is green and nobody asks to wait.\n\nSome deployments start outside the repository, where I can't see them. In such a repository I ask you once, before the first merge.\n\nDrafts, other people's pull requests, releases and deployments still ask you. Each one is in Done for you, and you can take this back in Settings any time."),
				GoLabel: w("以后不用问我", "Don't ask me again"), HoldLabel: w("先不要", "Not now"), Finish: &protocol.FinishAsk{Orgs: []string{"acme"}}}),
		}})
		frames()
		for _, want := range []string{w("以后不用问我", "Don't ask me again"), w("先不要", "Not now")} {
			if !hasText(tt, want) {
				t.Fatalf("%s: the card has no %q in %q", lang, want, tt.Texts())
			}
		}
		shots("card")
		app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
			ev("channel", protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: "d_fin", Option: "go", By: "user"}),
			ev("channel", protocol.KindDecision, protocol.Decision{DecisionID: "d_dep", DefaultOption: "hold",
				Question: w("合并到 acme/board 之后，会自动发版或部署吗？\n\n这个仓库的检查或合并有一部分在仓库外面，合并之后会触发什么，我看不到。\n\n选「不会」，这里复查通过的 PR 我就照你说的直接收尾。选「会」，这里每次合并前都问你。这个问题只问一次。",
					"Does merging into acme/board release or deploy anything by itself?\n\nPart of its checks or merges runs outside the repository, so I can't see what a merge sets off.\n\nIf it doesn't, I finish reviewed pull requests here as you said. If it does, I ask you before each merge here. I ask this only once."),
				GoLabel: w("不会", "It doesn't"), HoldLabel: w("会，每次问我", "It does, ask me each time"), Deploys: &protocol.DeploysAsk{Repo: "acme/board"}}),
		}})
		frames()
		for _, want := range []string{w("不会", "It doesn't"), w("会，每次问我", "It does, ask me each time")} {
			if !hasText(tt, want) {
				t.Fatalf("%s: the card has no %q in %q", lang, want, tt.Texts())
			}
		}
		shots("deploys")

		who := didTask("t1", w("修好空看板导出", "Fix the empty-board export"))
		review := w("复查看板导出的修复", "Review the board export fix")
		item := func(id string, n, sub, state string, min int) protocol.DidItem {
			return protocol.DidItem{ID: id, Kind: "changed", Sub: sub, At: didAt(0, 9, min), To: "acme/board#" + n, Who: who, Link: "https://github.com/acme/board/pull/" + n,
				Go: &protocol.DidGo{By: "said", Words: said}, Finish: &protocol.DidFinish{State: state, Review: review}}
		}
		items := []protocol.DidItem{item("a", "41", "merge", "merged", 50), item("b", "42", "approve", "approved", 40), item("c", "43", "approve", "taken_back", 30),
			item("d", "44", "approve", "not_taken", 20), item("e", "45", "approve", "newer", 10), item("f", "46", "merge", "going", 5),
			item("g", "48", "approve", "posted", 4), item("h", "49", "approve", "closed", 3), item("i", "50", "approve", "other", 2)}
		app.OpenDid()
		app.did.focusField = false
		app.Receive(didResult(items, items, ""))
		tt.SetSize(1000, 2100)
		frames()
		for _, it := range items {
			if want := L.T("did.l.finish."+it.Finish.State, it.To); !hasText(tt, want) {
				t.Errorf("%s: no %q in %q", lang, want, tt.Texts())
			}
		}
		if !strings.Contains(strings.Join(tt.Texts(), " "), said) {
			t.Errorf("%s: Done for you doesn't show the words it went by: %q", lang, tt.Texts())
		}
		if !hasText(tt, L.T("did.finish.stop")) || !hasText(tt, L.T("did.finish.review", review)) {
			t.Errorf("%s: a line doesn't say its review or how to stop it: %q", lang, tt.Texts())
		}
		shots("did")
	}
}

// While they let Ducter finish their own pull requests, the switch for handed-over work says those are
// merged either way: "merging still asks" would be untrue.
func TestFinishHandedSwitchLine(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		L := i18n.New(lang)
		for _, kept := range []bool{false, true} {
			app, _ := iaApp(t, lang)
			app.OpenPartner()
			fr := settingsFrame()
			on := true
			fr.Settings.HandedGo = &on
			app.Receive(fr)
			app.Receive(protocol.ServerFrame{T: "partners", Shown: "default", Partners: d513Partners(lang)})
			app.Receive(readyFrame())
			app.Receive(protocol.ServerFrame{T: "first_screen", First: &protocol.FirstScreen{Visit: "returning"}})
			if kept {
				app.S.Standing = []protocol.StandingView{{ID: "s", Action: "pr_finish", Orgs: []string{"acme"}, Text: "acme"}}
			}
			tt := ui.NewTesterWith(app.View, 1000, 2400, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
			tt.SetScale(2)
			for i := 0; i < 4; i++ {
				tt.Frame()
			}
			if err := tt.Click(L.T("partner.trust.title")); err != nil {
				t.Fatal(err)
			}
			for i := 0; i < 3; i++ {
				tt.Frame()
			}
			want, not := L.T("handed.row.line"), L.T("handed.row.line.finish")
			if kept {
				want, not = not, want
			}
			if !hasText(tt, want) || hasText(tt, not) {
				t.Errorf("%s kept=%v: the switch's line is wrong: %q", lang, kept, tt.Texts())
			}
			if dir := os.Getenv("DUCTER_FINISH_SHOTS"); dir != "" && kept {
				for _, dark := range []bool{false, true} {
					tt.SetDark(dark)
					for i := 0; i < 4; i++ {
						tt.Frame()
						tt.Advance(200 * time.Millisecond)
					}
					f, err := os.Create(filepath.Join(dir, "mac-handed-1000-"+string(lang)+map[bool]string{true: "-dark"}[dark]+".png"))
					if err != nil {
						t.Fatal(err)
					}
					if err := png.Encode(f, tt.Image()); err != nil {
						t.Fatal(err)
					}
					f.Close()
				}
			}
		}
	}
}
