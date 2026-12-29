// D-PENDING-NAME: Tasks as a developer's evening leaves it: fourteen under way on one product, five of them
// reviews or tests of another's work, three finished. Every name is made up (cases.ts).
//   DUCTER_PORT=7991 DUCTER_DATA_DIR=$(mktemp -d) DEMO_LANG=zh bun apps/web/demo-task-names.ts
// DEMO_NAMES=0: no task has a name, as before. DEMO_OUT=<file>: writes the first on_hand frame there (the Mac's shots).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LISTS } from "../../packages/core/eval/names/cases.ts";
import names from "../../packages/core/eval/names/results/names.json";
import { startCore, stubRunner } from "./demo-core.ts";
import { noOo } from "./demo-oo.ts";

const zh = (process.env.DEMO_LANG ?? "zh") === "zh";
const named = process.env.DEMO_NAMES !== "0";
const w = (z: string, e: string) => (zh ? z : e);
const dataDir = process.env.DUCTER_DATA_DIR!;
mkdirSync(dataDir, { recursive: true });
const persona = { id: "default", name: "Ducter", identity: "" };
const MIN = 60_000;
const HOUR = 60 * MIN;
const now = Date.now();
const iso = (ms: number) => new Date(now + ms).toISOString();
const list = LISTS.find((l) => l.id === (zh ? "A-zh" : "A-en"))!;
/** What core's one call wrote for them (packages/core/eval/names), and the finished three by hand. */
const WROTE = names.batch as Record<string, string>;
const NAMES: Record<string, [string, string]> = {
  ...Object.fromEntries(list.tasks.filter((x) => WROTE[`A-zh:${x.id}`]).map((x) => [x.id, [WROTE[`A-zh:${x.id}`]!, WROTE[`A-en:${x.id}`]!]])),
  d1: ["导出按钮被遮", "Hidden Export button"],
  d2: ["数据库比价", "Database prices"],
  d3: ["搜索中文样例", "Search samples"],
};

let shift = 0;
const clock = { now: () => Date.now() + shift, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
const work = { exec: async () => ({ exitCode: 1, stdout: "" }), ownedEveryMs: HOUR, holdingsEveryMs: 0 };
const seed = startCore({ dataDir, port: 0, push: false, persona, ooSource: noOo, clock, work: work as never });
seed.setRunner(stubRunner(seed));
seed.setPartner({ onTrigger() {} });
seed.settings.set({ language: zh ? "zh" : "en" });
const log = seed.log;
const at = async (ago: number) => {
  await Bun.sleep(12);
  shift = -ago;
};
async function open(id: string, title: string, ago: number, checks?: { task: string; as: string }) {
  await at(ago);
  log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title, project: "orchard", projectKey: "github.com/orchard/orchard", projectName: "orchard", place: { kind: "repo", device: "local", repoPath: "/Users/demo/code/orchard", branch: `ducter/${id}`, baseBranch: "main" }, harness: "claude-code", model: "opus", brief: title, ...(named && checks ? { checks } : {}) } as never });
  if (named && NAMES[id]) log.append({ stream: `task:${id}`, origin: "partner", kind: "task_named", body: { taskId: id, name: w(...NAMES[id]!), by: "partner" } } as never);
  seed.tasks.setState(id, "working", "hot");
}
const say = (id: string, text: string) => log.append({ stream: `task:${id}`, origin: "task", kind: "task_event", body: { taskId: id, role: "assistant", text } });
const done: [string, string, string, number, string][] = [
  ["d1", w("修复 Orchard #2061 窄窗口下导出按钮被底栏盖住", "Fix Orchard #2061 where the Export button hides under the footer in a narrow window"), "", 3 * HOUR, w("按钮挪到底栏上面了，320 宽也能点到。", "The button sits above the footer now.")],
  ["d2", w("比较三家托管数据库按现在用量的月费", "Compare three hosted databases at today's usage"), "", 5 * HOUR, w("第一家最便宜，每月差 40 美元。", "The first is cheapest, by $40 a month.")],
  ["d3", w("给 Orchard 搜索补一组中文样例并跑一遍", "Add Chinese samples to Orchard's search and run them"), "", 7 * HOUR, w("加了 12 条，都搜得到。", "Added 12; all are found.")],
];
for (const [id, title, , ago, said] of done) {
  await open(id, title, ago + 40 * MIN);
  await at(ago);
  log.append({ stream: `task:${id}`, origin: "task", kind: "report", body: { taskId: id, state: "done", summary: said, questions: [], evidence: [] } });
  seed.tasks.setState(id, "done", "parked");
}
const n = list.tasks.length;
for (const [i, x] of list.tasks.entries()) await open(x.id, x.title, (n - i) * 22 * MIN, x.checks);
const lines: Record<string, string> = {
  a1: w("两台设备的复现脚本跑通了，正在改合并的顺序。", "The two-device script reproduces it; changing the merge order."),
  a5: w("底栏好了，正在过空状态。", "The bottom bar is done; on the empty states."),
  a12: w("候选版在验证，发布说明写到一半。", "The candidate is being verified; the notes are half written."),
};
for (const [id, text] of Object.entries(lines)) {
  await at(4 * MIN);
  say(id, text);
}
const wait = async (id: string, reason: string, ago: number) => {
  await at(ago);
  seed.work.waiters.arm({ reason, taskId: id, check: { argv: ["test", "-f", `/nonexistent/${id}`], succeedWhen: { exitCode: 0 } }, everyMs: 30 * MIN, until: iso(48 * HOUR) });
  seed.tasks.setState(id, "blocked", "parked");
};
await wait("a3", w("#2095 的检查跑完", "#2095's checks finish"), 12 * MIN);
await wait("a7", w("候选版的截图", "the candidate's screenshots"), 9 * MIN);
await at(6 * MIN);
log.append({ stream: "task:a8", origin: "task", kind: "report", body: { taskId: "a8", state: "needs_input", summary: w("改好了，测试都过了。", "Done, and the tests pass."), evidence: [], questions: [{ id: "q1", text: w("会话保留 7 天还是 30 天？", "Keep a session 7 days or 30?"), blocking: true, reversible: true, options: [w("7 天", "7 days"), w("30 天", "30 days")] }] } } as never);
seed.tasks.setState("a8", "needs_you", "hot");
shift = 0;
await Bun.sleep(200);
await seed.stop();
writeFileSync(join(dataDir, "sidebar.json"), JSON.stringify({ pins: [{ kind: "task", id: "a5" }, { kind: "task", id: "a12" }, { kind: "task", id: "a2" }], order: {}, folded: [], todos: [] }));

const core = startCore({ dataDir, persona, push: false, ooSource: noOo, hostname: process.env.DUCTER_HOST || "127.0.0.1", work: work as never });
core.setRunner(stubRunner(core));
core.setPartner({ onTrigger() {} });
if (process.env.DEMO_OUT) writeFileSync(process.env.DEMO_OUT, JSON.stringify({ t: "on_hand", onHand: core.tasks.onHand() }));
console.log(`[demo] task names (${zh ? "zh" : "en"}) at http://127.0.0.1:${core.port}/app#onhand/full`);
process.on("SIGINT", async () => {
  await core.stop();
  process.exit(0);
});
