// The opened task's bar in a foldable's half (the author's 2026-12-04 report: opened flat like a
// book, the fill at the bar's right end was cut in half). The real TaskView in headless Chrome, at
// the widths of a half (340, 360, 400, 450: Galaxy Z Fold, Honor Magic V / vivo X Fold / OPPO Find N,
// Pixel Fold, with and without a hinge), beside the conversation and at the whole screen, for the
// most crowded tasks (a ready PR with +1 and 到 GitHub 合并, a failing six-figure PR in conflict, a
// running one, a branch with no PR, whose 开草稿 PR is by its result (D1159); long titles, one with no spaces), in zh and en. D635: the
// bar is one ‹ Tasks, one ⋯ and one fill: ⋯ and the fill sit wholly inside the pane, the bar never
// spills, and the PR and its verb are still on the screen (in the head when the bar has no room).
import { describe, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawn, rendered } from "./chrome-probe.ts";

const web = join(import.meta.dir, "..");
const css = readFileSync(join(web, "static/app.css"), "utf8");

type Row = { w: number; id: string; full: boolean; more: boolean; fill: boolean; spill: boolean; chip: boolean; verb: boolean; moreR: number | null; fillR: number | null };

/** The probe, bundled once for both languages. */
let probe: Promise<string> | undefined;
async function bundle(): Promise<string> {
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "fold-bar-probe.tsx")],
    target: "browser",
    format: "esm",
    tsconfig: join(web, "tsconfig.json"),
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!built.success) throw new AggregateError(built.logs, "the probe didn't build");
  return (await built.outputs[0]!.text()).replace(/<\/script/gi, "<\\/script");
}

async function run(lang: "zh" | "en"): Promise<Row[]> {
  const js = await (probe ??= bundle());
  const got = await drawn<Row[] | { error: string }>(`<!doctype html><html lang="${lang === "zh" ? "zh-CN" : "en"}"><head><meta charset="utf-8"><style>${css}</style></head><body style="margin:0"><div id="app"></div><script type="module">${js}</script></body></html>`, { width: 1400, height: 900, hash: lang });
  if (!Array.isArray(got)) throw new Error(`the probe failed: ${got.error}`);
  return got;
}

describe("an opened task's bar in a foldable's half", () => {
  for (const lang of ["zh", "en"] as const)
    rendered(`${lang}: ⋯ and the fill inside the pane, the bar never spills, the PR and its verb still shown`, async () => {
      const rows = await run(lang);
      expect(rows.length).toBe(4 * 4 * 2);
      const bad = rows
        .filter((r) => !r.more || !r.fill || r.spill || (r.id !== "draft" && !r.chip) || !r.verb === (r.id === "ready"))
        .map((r) => `${r.w}${r.full ? " full" : ""} ${r.id}: ⋯ ${r.more ? "in" : `out (${r.moreR})`}, fill ${r.fill ? "in" : `out (${r.fillR})`}${r.spill ? ", spills" : ""}${r.chip ? "" : ", no PR chip"}${r.verb ? "" : ", no verb"}`);
      expect(bad).toEqual([]);
    });
});
