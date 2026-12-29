package views

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/hints"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// bareApp is a connected app with no task on hand.
func bareApp(t *testing.T, lang i18n.Lang) (*App, *[]any) {
	app, sent := iaApp(t, lang)
	app.Local, app.Status, app.LocaleFixed = hints.Open(t.TempDir()), client.Connected, true
	return app, sent
}

// D-PENDING-NAME: a list shows a task's name and what it is to the work it is about; the whole title is
// in the tooltip; the person's rename wins.
func namedApp(t *testing.T, lang i18n.Lang) (*App, *[]any) {
	app, sent := bareApp(t, lang)
	now := time.Now().UTC()
	card := func(id, title, name string, ago time.Duration, role *protocol.TaskRole) protocol.TaskCard {
		at := now.Add(-ago).Format(time.RFC3339)
		return protocol.TaskCard{TaskID: id, Title: title, Name: name, Role: role, Persona: "default", Place: protocol.Place{Kind: "none"}, Harness: "codex", Attention: protocol.Working, OpenedAt: at, UpdatedAt: at}
	}
	app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{Tasks: []protocol.TaskCard{
		card("w1", "修复 Orchard #2078 草稿被另一台设备的旧内容覆盖", "草稿覆盖", 5*time.Hour, nil),
		card("w2", "把 Orchard 的两套向量索引合并成一套", "向量索引合并", 3*time.Hour, nil),
		card("r2", "再审 Orchard #2078", "草稿覆盖", time.Hour, &protocol.TaskRole{As: "review", Of: "w1", N: 2}),
		card("r1", "独立复审 Orchard #2078", "草稿覆盖", 2*time.Hour, &protocol.TaskRole{As: "review", Of: "w1"}),
		card("r3", "实测一个不在这里的任务", "登录页", 4*time.Hour, &protocol.TaskRole{As: "test", Of: "gone"}),
		card("old", "没有名字的旧任务", "", 6*time.Hour, nil),
	}, Sidebar: &protocol.SidebarView{}}})
	app.Route = RouteOnHand
	return app, sent
}

func TestTaskNames(t *testing.T) {
	app, sent := namedApp(t, i18n.ZH)
	tt := focusTester(app, 1400)
	var rows []string
	for _, p := range app.sidebarParts(app.S.Board()) {
		for _, r := range p.rows {
			title, role, right, _, _ := app.sbRowWords(r)
			if role != "" && right != "" {
				t.Errorf("%s: a word and a time beside one name", r.task.ID)
			}
			rows = append(rows, fmt.Sprintf("%v %s %s", r.under, strings.ReplaceAll(title, "\u2060", ""), role))
		}
	}
	want := []string{"false 向量索引合并 ", "false 登录页 实测", "false 草稿覆盖 ", "true 草稿覆盖 复审", "true 草稿覆盖 复审 2", "false 没有名字的旧任务 "}
	if !slices.Equal(rows, want) {
		t.Errorf("rows %q\nwant %q", rows, want)
	}
	if tip := app.rowSays(app.S.Task("w1"), rowCtx{room: roomSidebar}).tip(); !strings.HasPrefix(tip, "修复 Orchard #2078") {
		t.Errorf("the tooltip starts %q, not with the whole title", tip)
	}
	if !app.findMatches(app.S.Task("w1"), "草稿覆盖") || !app.findMatches(app.S.Task("w1"), "旧内容") {
		t.Error("a task is found by its name and by its title")
	}
	// Rename starts from the name the row shows; unchanged, nothing is sent, and what is typed is the person's own.
	app.oh.sb.rename, app.oh.sb.nameDraft = "w1", app.S.Task("w1").Name()
	sbSettle(tt)
	sentBefore := len(*sent)
	tt.Key(0, ui.KeyEnter)
	sbSettle(tt)
	for _, f := range (*sent)[sentBefore:] {
		if m, ok := f.(protocol.PastMarkReq); ok {
			t.Errorf("an unchanged name was kept as the person's: %+v", m)
		}
	}
	c := *app.S.Task("w1").Card
	c.Mark, c.Original, c.Title = &protocol.PastMark{Name: "我的草稿"}, c.Title, "我的草稿"
	app.S.Task("w1").Card = &c
	if n := app.S.Task("w1").Name(); n != "我的草稿" {
		t.Errorf("the person's name gave way to %q", n)
	}
}

// DUCTER_NAMES_SHOTS=<dir with before-zh.json …> DUCTER_NAMES_OUT=<dir> writes the Mac's pictures.
func TestTaskNameShots(t *testing.T) {
	in, out := os.Getenv("DUCTER_NAMES_SHOTS"), os.Getenv("DUCTER_NAMES_OUT")
	if in == "" {
		t.Skip("DUCTER_NAMES_SHOTS not set")
	}
	for _, set := range []string{"before", "after"} {
		for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
			for _, dark := range []bool{false, true} {
				for _, w := range []int{1000, 1400} {
					b, err := os.ReadFile(filepath.Join(in, fmt.Sprintf("%s-%s.json", set, lang)))
					if err != nil {
						t.Fatal(err)
					}
					var f protocol.ServerFrame
					if err := json.Unmarshal(b, &f); err != nil {
						t.Fatal(err)
					}
					app, _ := bareApp(t, lang)
					mode := map[bool]string{true: "dark", false: "light"}[dark]
					app.Receive(f)
					app.Route = RouteOnHand
					tt := ui.NewTesterWith(app.View, w, 900, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
					tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
					tt.SetScale(2)
					tt.SetDark(dark)
					sbSettle(tt)
					goingShot(t, tt, filepath.Join(out, set, fmt.Sprintf("mac-%d-%s-%s.png", w, lang, mode)), nil)
					if set == "after" && w == 1000 {
						app.oh.sw, app.oh.swQuery = true, map[i18n.Lang]string{i18n.ZH: "草稿", i18n.EN: "draft"}[lang]
						sbSettle(tt)
						goingShot(t, tt, filepath.Join(out, set, fmt.Sprintf("mac-%d-%s-%s-find.png", w, lang, mode)), nil)
					}
				}
			}
		}
	}
}
