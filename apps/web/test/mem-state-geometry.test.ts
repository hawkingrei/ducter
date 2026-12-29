// D646: a Mem problem is a title and a line (never a bold sentence with a newline), and its
// one action stays at the row's edge on a phone (390) and a laptop (1000): nothing runs past the
// card, the words keep a real column, and the action never sits on top of them.
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawn, rendered } from "./chrome-probe.ts";

const css = readFileSync(join(import.meta.dir, "../static/app.css"), "utf8");

const TITLE = "Nowledge Mem 那边暂时接不了";
const LINE = "不是你这边的问题，记忆照常能用。过一阵再点「再试一次」，不会多出一个连接。";
const row = (w: number) =>
  `<div class="set-page pushed" data-width="${w}" style="width:${w}px">` +
  `<section class="set-card chat-app g-group"><div class="chat-row tiled">` +
  `<span class="g-tile"></span>` +
  `<span class="grow"><b>${TITLE}</b><small>${LINE}</small></span>` +
  `<button type="button" class="btn secondary sm"><span class="lbl">再看一次</span></button>` +
  `</div></section></div>`;

const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><style>${css}</style></head><body>` +
  [390, 1000].map(row).join("") +
  `<pre id="result"></pre><script>
{
  const bad = [];
  for (const page of document.querySelectorAll(".set-page")) {
    const box = page.getBoundingClientRect();
    const card = page.querySelector(".chat-row");
    if (card.scrollWidth > card.clientWidth + 1) bad.push({ w: page.dataset.width, why: "row scrolls " + card.scrollWidth + " > " + card.clientWidth });
    const words = page.querySelector(".grow").getBoundingClientRect();
    const btn = page.querySelector(".btn").getBoundingClientRect();
    const b = page.querySelector("b").getBoundingClientRect();
    const small = page.querySelector("small").getBoundingClientRect();
    if (words.width < 120) bad.push({ w: page.dataset.width, why: "words squeezed to " + words.width });
    if (btn.left < words.right - 1) bad.push({ w: page.dataset.width, why: "action over the words" });
    if (btn.right > box.right + 1) bad.push({ w: page.dataset.width, why: "action past the card" });
    if (!b.height || !small.height || small.top < b.bottom - 1) bad.push({ w: page.dataset.width, why: "title and line not one above the other" });
    if (small.width < 120) bad.push({ w: page.dataset.width, why: "line squeezed to " + small.width });
  }
  document.getElementById("result").textContent = JSON.stringify({ widths: [...document.querySelectorAll(".set-page")].map((p) => p.dataset.width), bad });
}
</script></body></html>`;

rendered("a Mem problem fits 390 and 1000 (rendered in Chrome)", async () => {
  const got = await drawn<{ widths: string[]; bad: { w: string; why: string }[] }>(html, { width: 1100, height: 900 });
  expect(got.widths).toEqual(["390", "1000"]);
  expect(got.bad).toEqual([]);
});
