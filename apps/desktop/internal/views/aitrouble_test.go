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
	k.home.Name = "Selene's MacBook Pro"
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

// Under the line in the conversation: the way to mend it, one tap away; none
// where nothing in Ducter mends it, or Ducter already did.
func TestAiTroubleWay(t *testing.T) {
	for _, x := range []struct {
		w     protocol.AiTrouble
		label string
		route Route
	}{
		{protocol.AiTrouble{Kind: "auth", Provider: "moonshot-cn"}, "ai.trouble.go", RouteSettings},
		{protocol.AiTrouble{Kind: "auth"}, "nav.devices.label", RouteDevices},
		{protocol.AiTrouble{Kind: "balance", Provider: "moonshot-cn", Detail: "no money"}, "", 0},
		{protocol.AiTrouble{Kind: "model", Provider: "moonshot-cn", Next: "kimi-k3.1-pro", Detail: "gone"}, "", 0},
	} {
		app, _ := d322App(t, i18n.EN, troubleCase())
		w := x.w
		app.Status = 1
		app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{ev("channel", protocol.KindAIMsg, protocol.AIMsg{Text: "It can't answer.", Trouble: &w})}})
		app.Route = RouteConversation
		tt := ui.NewTesterWith(app.View, 1280, 900, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.Frame()
		tt.Frame()
		if x.label == "" {
			if hasText(tt, app.L.T("ai.trouble.go")) {
				t.Fatalf("%+v: a way is offered where there is none", w)
			}
			continue
		}
		if err := tt.Click(app.L.T(x.label)); err != nil {
			t.Fatalf("%+v: %v", w, err)
		}
		tt.Frame()
		if app.Route != x.route {
			t.Fatalf("%+v: landed on %v, want %v", w, app.Route, x.route)
		}
		if x.route == RouteSettings && app.settingsTab() != TabPartner {
			t.Fatalf("landed on the tab %q", app.settingsTab())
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
			tt.SetScale(2)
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
	kimi := func(w protocol.AiTrouble) protocol.AiTrouble { w.Provider = "moonshot-cn"; return w }
	for _, x := range []struct {
		name   string
		w      protocol.AiTrouble
		zh, en string
	}{
		{"balance", kimi(protocol.AiTrouble{Kind: "balance", Detail: "Your account is suspended, please check your plan and billing details"}), "Kimi（月之暗面）的账户没有余额了。去充值一下。好了我就接着回你。", "Your Kimi (Moonshot) account is out of credit. Top it up. I'll answer as soon as it works."},
		{"moved", kimi(protocol.AiTrouble{Kind: "model", Model: "kimi-k2.6", Next: "kimi-k3.1-pro", Detail: "Not found the model kimi-k2.6 or Permission denied"}), "Kimi（月之暗面）没有 kimi-k2.6 这个模型了，我换成了 kimi-k3.1-pro，接着回你。", "Kimi (Moonshot) no longer offers kimi-k2.6, so I switched to kimi-k3.1-pro. Your answer is on its way."},
		{"down", kimi(protocol.AiTrouble{Kind: "unreachable", Detail: "Connection error.: getaddrinfo ENOTFOUND api.moonshot.cn"}), "连不上 Kimi（月之暗面）。看看运行 Ducter 的电脑能不能上网。好了我就接着回你。", "I can't reach Kimi (Moonshot). Check that the computer running Ducter is online. I'll answer as soon as it works."},
		{"silent", kimi(protocol.AiTrouble{Kind: "silent", Detail: "Request timed out."}), "又试了一次，等了 10 分钟，还是没有等到 Kimi（月之暗面）的回答，我先停在这里。要再试，跟我说一声；也可以去设置 › 伙伴换一个 AI。", "I tried again and no answer came from Kimi (Moonshot) within 10 minutes, so I've stopped here. Tell me to try once more, or pick another AI in Settings › Partner."},
		{"signedout", protocol.AiTrouble{Kind: "auth", Detail: "OAuth token has expired. Please run /login"}, "Claude Code 的登录失效了。去设置 › 你的设备重新登录一下。好了我就接着回你。", "Claude Code is signed out. Sign in again in Settings › Your devices. I'll answer as soon as it works."},
	} {
		for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
			line := x.en
			if lang == i18n.ZH {
				line = x.zh
			}
			app, _ := d322App(t, lang, troubleCase())
			app.Status = 1
			tt := ui.NewTesterWith(app.View, 1000, 900, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
			tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
			tt.SetScale(2)
			settle := func() {
				for i := 0; i < 4; i++ {
					tt.Frame()
					tt.Advance(300 * time.Millisecond)
				}
			}
			w := x.w
			app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
				ev("channel", protocol.KindUserMsg, protocol.UserMsg{Text: said[lang][0]}),
				ev("channel", protocol.KindAIMsg, protocol.AIMsg{Text: line, Trouble: &w}),
			}})
			app.Route = RouteConversation
			settle()
			if err := tt.Click(app.L.T("cant.why")); err != nil {
				t.Fatal(err)
			}
			d302Both(t, app, tt, settle, "980-open-"+x.name+"-1000", lang)
		}
	}
}
