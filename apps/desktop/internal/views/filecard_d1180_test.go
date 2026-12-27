package views

import (
	"encoding/json"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/media"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

const playerPatch = `diff --git a/apps/web/src/player.tsx b/apps/web/src/player.tsx
--- a/apps/web/src/player.tsx
+++ b/apps/web/src/player.tsx
@@ -1,3 +1,4 @@
 import { useRef } from "preact/hooks";
-const solo = false;
+const solo = true;
+const still = 0;
 export {};
`

// fileLookApp is a conversation with one of each: a page alone, a report with
// its data, a change and an archive, a change alone.
func fileLookApp(t *testing.T, lang i18n.Lang) (*App, *fakeHome, map[string]protocol.MediaRef) {
	app, _, h := mediaApp(t, lang)
	pick := func(z, e string) string {
		if lang == i18n.ZH {
			return z
		}
		return e
	}
	look := func(r protocol.MediaRef, l protocol.FileLook) protocol.MediaRef {
		b, _ := json.Marshal(l)
		h.looks[r.ID] = string(b)
		return r
	}
	pic := h.ref(t, pageShot(), "")
	r := map[string]protocol.MediaRef{
		"page": look(h.fileRef([]byte("<h1>Which tests catch the reported bugs</h1><script>1</script>"), "text/html", pick("哪些测试抓得到.html", "which-tests.html")), protocol.FileLook{Kind: "page", Pic: &pic, Title: "Which tests catch the reported bugs"}),
		"words": look(h.fileRef([]byte("<h1>Third quarter</h1><p>14 releases.</p>"), "text/html", pick("第三季度回顾.html", "third-quarter.html")),
			protocol.FileLook{Kind: "page", Title: pick("第三季度回顾", "The third quarter in review"), Lines: []string{pick("发了 14 个版本，用户报的问题平均两天内修好。", "14 releases; a reported bug was fixed in two days on average.")}}),
		"json":   h.fileRef([]byte("{\"caught\": 5, \"missed\": 2}\n"), "application/json", pick("结果.json", "result.json")),
		"report": h.fileRef([]byte(reportMD(lang == i18n.ZH)), "text/markdown", pick("报告.md", "report.md")),
		"patch": look(h.fileRef([]byte(playerPatch), "text/plain", pick("播放器.patch", "player.patch")), protocol.FileLook{Kind: "changes", N: 5, Add: 362, Del: 10, Files: []protocol.LookFile{
			{Path: "apps/web/src/filecard.tsx", Add: 3, Del: 1}, {Path: "apps/web/src/fileview.tsx", Add: 9, Del: 9}, {Path: "apps/web/src/i18n-fileview.ts", Add: 13}, {Path: "apps/web/src/player.tsx", Add: 337}, {Path: "apps/web/static/app.css", Add: 1}}}),
		"zip": look(h.fileRef([]byte("PK\x05\x06"+strings.Repeat("\x00", 18)), "application/zip", pick("证据.zip", "evidence.zip")), protocol.FileLook{Kind: "archive", N: 4, Files: []protocol.LookFile{
			{Path: "report.md", Bytes: 23000}, {Path: "result.json", Bytes: 246}, {Path: "player.patch", Bytes: 20100}, {Path: "eval-nightly.csv", Bytes: 38200}}}),
	}
	say := func(seq int64, text string, refs ...protocol.MediaRef) protocol.LogEvent {
		return mev(seq, time.Minute, "channel", protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: text, Media: refs})
	}
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
		mev(1, 5*time.Minute, "channel", protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: pick("把这周修好的问题整理一下给我看", "Sum up what was fixed this week")}),
		say(3, pick("哪些测试能抓到这周报的问题，都在这一页里。", "Which tests catch this week's reports, on one page."), r["page"], r["words"]),
		say(4, pick("报告、改动和跑过的证据。", "The report, the change and the evidence."), r["patch"], r["report"], r["json"], r["zip"]),
	}})
	return app, h, r
}

// pageShot is a page as the home drew it: DUCTER_LOOK_PIC for the shots, else plain paper.
func pageShot() image.Image {
	if b, err := os.ReadFile(os.Getenv("DUCTER_LOOK_PIC")); err == nil {
		if img, err := media.Decode(b); err == nil {
			return img
		}
	}
	img := image.NewRGBA(image.Rect(0, 0, 720, 446))
	draw.Draw(img, img.Bounds(), image.NewUniform(color.RGBA{240, 244, 255, 255}), image.Point{}, draw.Src)
	return img
}

func TestFileGroups(t *testing.T) {
	ref := func(typ, name string) protocol.MediaRef { return protocol.MediaRef{ID: name, Type: typ, Name: name} }
	names := func(gs [][]protocol.MediaRef) string {
		var out []string
		for _, g := range gs {
			var n []string
			for _, f := range g {
				n = append(n, f.Name)
			}
			out = append(out, strings.Join(n, "+"))
		}
		return strings.Join(out, " ")
	}
	page, data, report, zip, video := ref("text/html", "a.html"), ref("application/json", "b.json"), ref("text/markdown", "c.md"), ref("application/zip", "d.zip"), ref("video/mp4", "e.mp4")
	for _, c := range []struct {
		in   []protocol.MediaRef
		want string
	}{
		{[]protocol.MediaRef{page, data}, "a.html b.json"},
		{[]protocol.MediaRef{page, data, video, report, zip}, "a.html c.md+b.json+d.zip e.mp4"},
	} {
		if got := names(fileGroups(c.in)); got != c.want {
			t.Errorf("groups: %q, want %q", got, c.want)
		}
	}
}

// D1180: the card shows what the file is, never a page's code; an archive
// opens as its list; an older home leaves the card plain.
func TestFileLooks(t *testing.T) {
	app, h, r := fileLookApp(t, i18n.EN)
	tt := mediaTester(app, 1000, 1400)
	for i := 0; i < 8; i++ {
		tt.Advance(100 * time.Millisecond)
		tt.Frame()
	}
	got := texts(tt)
	for _, want := range []string{"The third quarter in review", "4 files", "5 files", "report.md", "evidence.zip"} {
		if !strings.Contains(got, want) {
			t.Errorf("the cards lack %q:\n%s", want, got)
		}
	}
	for _, never := range []string{"<h1>", "<script>"} {
		if strings.Contains(got, never) {
			t.Errorf("a page's code shows: %q", never)
		}
	}
	if app.med().glimpses[r["page"].ID].page == nil {
		t.Errorf("the page's picture wasn't drawn")
	}
	app.OpenFile(r["zip"], ui.Rect{})
	tt.Advance(400 * time.Millisecond)
	tt.Frame()
	if got := texts(tt); !strings.Contains(got, "eval-nightly.csv") || !strings.Contains(got, "Save a copy") {
		t.Errorf("the archive's list:\n%s", got)
	}
	delete(h.looks, r["zip"].ID)
	delete(app.med().glimpses, r["zip"].ID)
	if g := app.glimpseOf(r["zip"]); len(g.look.Files) != 0 {
		t.Errorf("an older home's answer was taken for a look: %+v", g.look)
	}
}

func TestDiffGrounds(t *testing.T) {
	add, del, hunk := ui.RGB(1, 1, 1), ui.RGB(2, 2, 2), ui.RGB(3, 3, 3)
	got := diffGrounds(playerPatch, add, del, hunk)
	if len(got) != 3 || got[0].Color != hunk || got[1].Color != del || got[2].Color != add || got[2].First != 6 || got[2].Last != 7 {
		t.Fatalf("%+v", got)
	}
}

// Shots (D75: outside git):
//
//	DUCTER_LOOK_SHOTS=../../../../.shots/preview/mac go test ./internal/views -run TestLookShots
func TestLookShots(t *testing.T) {
	dir := os.Getenv("DUCTER_LOOK_SHOTS")
	if dir == "" {
		t.Skip("DUCTER_LOOK_SHOTS not set")
	}
	os.MkdirAll(dir, 0o755)
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			for _, w := range []int{1000, 1400} {
				if dark != (w == 1400) != (lang == i18n.EN) {
					continue
				}
				app, _, r := fileLookApp(t, lang)
				tt := mediaTester(app, w, 1180)
				tt.SetScale(1.5)
				tt.SetDark(dark)
				shot := func(name string) {
					for k := 0; k < 8; k++ {
						tt.Advance(100 * time.Millisecond)
						tt.Frame()
					}
					f, err := os.Create(filepath.Join(dir, string(lang)+"-"+strconv.Itoa(w)+"-"+name+".png"))
					if err != nil {
						t.Fatal(err)
					}
					defer f.Close()
					png.Encode(f, tt.Image())
				}
				shot("cards")
				for _, k := range []string{"zip", "patch"} {
					app.OpenFile(r[k], ui.Rect{})
					shot(k)
					app.fileView.closeFile()
					app.fileView = nil
					tt.Frame()
				}
			}
		}
	}
}
