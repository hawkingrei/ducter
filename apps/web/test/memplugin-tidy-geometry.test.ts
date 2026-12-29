// D683: the remembered tidy row (上次没理成 + 看看 + 再试一次) keeps its words and both actions
// inside the card at 390 and 1180, under the real app.css. The actions sit beside the words or
// below them, never over them; the line keeps a real column; nothing runs past the card.
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawn, rendered } from "./chrome-probe.ts";

const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8");

const row = (w: number) => `<div class="set-page pushed" data-w="${w}" style="width:${w < 700 ? w - 32 : 608}px">
  <section class="set"><h3>Nowledge Mem</h3>
    <div class="set-card chat-app g-group"><div class="chat-row tiled">
      <span class="g-tile"></span>
      <span class="grow"><b>hel 上的 Codex</b><small>上次没理成：任务做完了，检查还是原样</small></span>
      <span class="g-acts"><button type="button" class="btn text sm"><span class="lbl">看看</span></button><button type="button" class="btn secondary sm"><span class="lbl">再试一次</span></button></span>
    </div></div>
  </section></div>`;

const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><style>${css}
body{margin:0;background:var(--bg);font-family:var(--font)}.shot{width:100%;padding:16px;box-sizing:border-box;display:flex;justify-content:center}
</style></head><body>${[390, 1180].map((w) => `<div class="shot" style="width:${w}px">${row(w)}</div>`).join("")}
<pre id="result"></pre><script>
{
  const bad = [];
  for (const page of document.querySelectorAll(".set-page")) {
    const w = page.dataset.w;
    const card = page.querySelector(".chat-row");
    const words = page.querySelector(".grow").getBoundingClientRect();
    const line = page.querySelector("small").getBoundingClientRect();
    const btns = [...page.querySelectorAll(".btn")].map((b) => b.getBoundingClientRect());
    if (card.scrollWidth > card.clientWidth + 1) bad.push({ w, why: "row scrolls " + card.scrollWidth + " > " + card.clientWidth });
    if (words.width < 110) bad.push({ w, why: "words squeezed to " + words.width });
    if (line.width < 100 || !line.height) bad.push({ w, why: "line squeezed to " + line.width });
    for (const b of btns) {
      const cardR = card.getBoundingClientRect();
      if (b.left < words.right - 1 && b.top < words.bottom - 1) bad.push({ w, why: "action over the words" });
      if (b.right > cardR.right + 1 || b.left < cardR.left - 1) bad.push({ w, why: "action past the card" });
      if (b.height < 36) bad.push({ w, why: "action shorter than 36" });
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) bad.push({ w, why: "page scrolls sideways" });
  }
  document.getElementById("result").textContent = JSON.stringify({ widths: [...document.querySelectorAll(".set-page")].map((p) => p.dataset.w), bad });
}
</script></body></html>`;

rendered("the remembered tidy row fits 390 and 1180 (rendered in Chrome)", async () => {
  const got = await drawn<{ widths: string[]; bad: { w: string; why: string }[] }>(html, { width: 1200, height: 900 });
  expect(got.widths).toEqual(["390", "1180"]);
  expect(got.bad).toEqual([]);
});
