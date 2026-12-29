// D1184: an answer in the person's own words is one shared box inside its card. It catches what the
// type check and the class names can't: a rule meant for another part (the composer's quote strip)
// landing on the card's row and pushing the field to the card's edge, seen only once laid out.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { drawn, rendered } from "./chrome-probe.ts";

const root = join(import.meta.dir, "..");
const css = readFileSync(join(root, "static/app.css"), "utf8");
const src = readdirSync(join(root, "src")).filter((f) => f.endsWith(".tsx"));

test("no view builds its own reply field", () => {
  const own = src.filter((f) => f !== "composer.tsx" && /class="[^"]*\b(dk-reply|ho-reply|answer-box)\b/.test(readFileSync(join(root, "src", f), "utf8")));
  expect(own).toEqual([]);
  expect(readFileSync(join(root, "src/views.tsx"), "utf8")).not.toMatch(/`dk[^`]*replying/);
});

rendered("the box keeps the card's padding on both sides, its send inside it, at 320 to 1000", async () => {
  const box = `<div class="answer-box"><div class="composer bare inset"><textarea rows="1">Hold off until tonight.</textarea><button class="btn accent icon send"><svg width="20" height="20"></svg></button></div><div class="dk-quiet"><button class="btn text sm">Cancel</button></div></div>`;
  const card = (w: number, inner: string) => `<div style="width:${w}px" data-w="${w}">${inner}</div>`;
  const cards = [320, 390, 1000].flatMap((w) => [
    card(w, `<div class="decision"><p class="q">Try again later?</p><div class="dk">${box}</div></div>`),
    card(w, `<div class="askq"><div class="tray dk-card"><div class="dk">${box}</div></div></div>`),
  ]);
  const got = await drawn<{ w: string; left: number; right: number; send: number; words: number }[]>(
    `<!doctype html><meta charset="utf-8"><style>${css}</style><style>*{animation:none!important}</style><body>${cards.join("")}<pre id="result"></pre><script>
const r = (e) => e.getBoundingClientRect();
result.textContent = JSON.stringify([...document.querySelectorAll("[data-w]")].map((d) => {
  const c = d.querySelector(".tray") ?? d.firstElementChild, f = d.querySelector(".composer"), s = d.querySelector(".send"), b = getComputedStyle(c);
  return { w: d.dataset.w, left: r(f).left - r(c).left - parseFloat(b.paddingLeft) - parseFloat(b.borderLeftWidth), right: r(c).right - r(f).right - parseFloat(b.paddingRight) - parseFloat(b.borderRightWidth),
    send: Math.min(r(s).left - r(f).left, r(f).right - r(s).right, r(s).top - r(f).top, r(f).bottom - r(s).bottom), words: r(s).left - r(d.querySelector("textarea")).right };
}));
</script>`,
    { width: 1100, height: 1400 },
  );
  expect(got).toHaveLength(6);
  for (const g of got) {
    expect({ ...g, left: Math.abs(g.left) < 1, right: Math.abs(g.right) < 1 }).toMatchObject({ left: true, right: true });
    expect(g.send).toBeGreaterThanOrEqual(5);
    expect(g.words).toBeGreaterThanOrEqual(0);
  }
});
