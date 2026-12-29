package views

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// #980: the partner's AI refused a key: Settings › Partner says the home's own
// line about it, and the provider's reason is behind See why, not in the line.
func troubleCase() d322Case {
	k := heldCase(true)
	pi := protocol.DeviceHarness{Harness: "pi", Installed: true, LoggedIn: true, CanBePartner: true, Billing: "usage"}
	k.home.Harnesses = []protocol.DeviceHarness{pi}
	k.setting = &protocol.Brain{Harness: "pi", Model: "moonshotai-cn/kimi-k3.1-pro"}
	k.brain = &protocol.BrainNow{Brain: *k.setting, Models: []protocol.BrainModel{{ID: "moonshotai-cn/kimi-k3.1-pro", Label: "Kimi K3.1 Pro"}, {ID: "moonshotai-cn/kimi-k3", Label: "Kimi K3"}},
		Held: &protocol.BrainHeld{From: "pi", Why: "error", Until: k.brain.Held.Until, Waits: true, Yours: true,
			Trouble: &protocol.AiTrouble{Kind: "auth", Provider: "moonshot-cn", Status: 401, Detail: "Invalid Authentication"},
			Say:     map[string]string{"zh": "Kimi（月之暗面）不认这个 API 密钥。贴一个新的。\n好了就按顺序回你。", "en": "Kimi (Moonshot) didn't accept the API key. Paste a new one.\nMessages are answered in order once it works."}}}
	k.name = "trouble"
	return k
}

func TestAiTroubleSaidWithItsReasonATapAway(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		k := troubleCase()
		app, _ := d322App(t, lang, k)
		tt := ui.NewTesterWith(app.View, 1280, 1400, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.Frame()
		tt.Frame()
		all := strings.Join(tt.Texts(), "\n")
		if !strings.Contains(strings.ReplaceAll(all, "\u2060", ""), k.brain.Held.Say[string(lang)]) {
			t.Fatalf("%s: the home's line isn't shown: %q", lang, all)
		}
		if strings.Contains(all, "Invalid Authentication") {
			t.Fatalf("%s: the provider's words are shown before the tap", lang)
		}
		if err := tt.Click(app.L.T("cant.why")); err != nil {
			t.Fatal(err)
		}
		tt.Frame()
		all = strings.Join(tt.Texts(), "\n")
		if !strings.Contains(all, "Invalid Authentication") || strings.Contains(all, "401") {
			t.Fatalf("%s: no reason after the tap: %q", lang, all)
		}
	}
}

// DUCTER_980_SHOTS=<dir> go test ./internal/views -run TestAiTroubleShots
func TestAiTroubleShots(t *testing.T) {
	dir := os.Getenv("DUCTER_980_SHOTS")
	if dir == "" {
		t.Skip("DUCTER_980_SHOTS not set")
	}
	t.Setenv("DUCTER_SHOTS_DIR", dir)
	said := map[i18n.Lang][2]string{
		i18n.ZH: {"2+2等于几？", "Kimi（月之暗面）不认这个 API 密钥。去设置 › 伙伴贴一个新的。好了我就接着回你。"},
		i18n.EN: {"What is 2+2?", "Kimi (Moonshot) didn't accept the API key. Paste a new one in Settings › Partner. I'll answer as soon as it works."},
	}
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, w := range []int{1000, 1400} {
			k := troubleCase()
			app, _ := d322App(t, lang, k)
			app.Status = 1
			tt := ui.NewTesterWith(app.View, w, 900, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
			tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
			settle := func() {
				for i := 0; i < 4; i++ {
					tt.Frame()
					tt.Advance(300 * time.Millisecond)
				}
			}
			at := map[int]string{1000: "-1000", 1400: "-1400"}[w]
			settle()
			if err := tt.Click(app.L.T("cant.why")); err != nil {
				t.Fatal(err)
			}
			d302Both(t, app, tt, settle, "980-partner"+at, lang)
			app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
				ev("channel", protocol.KindUserMsg, protocol.UserMsg{Text: said[lang][0]}),
				ev("channel", protocol.KindAIMsg, protocol.AIMsg{Text: said[lang][1], Trouble: k.brain.Held.Trouble}),
			}})
			app.Route = RouteConversation
			d302Both(t, app, tt, settle, "980-conv"+at, lang)
			if err := tt.Click(app.L.T("cant.why")); err != nil {
				t.Fatal(err)
			}
			d302Both(t, app, tt, settle, "980-conv-open"+at, lang)
		}
	}
}
