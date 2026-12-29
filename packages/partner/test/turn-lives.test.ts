// D1224 (#980): random short lives of a partner whose AI fails in every way, on a fake clock. Whatever happens:
// (1) every message and wake is answered or named in a line; (2) none runs more often than the rule allows;
// (3) no line says something untrue about what was told, and who waits has heard why; (4) no hold is said twice without an answer in between.
// DUCTER_LIVES=<first>-<last> runs other seeds.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrainHold } from "../../core/src/brain-hold.ts";
import { FakeClock } from "../../core/src/clock.ts";
import type { Bodies, HarnessId } from "../../protocol/src/index.ts";
import { createPartner } from "../src/index.ts";
import { FakeClock as PartnerClock, fakeCore, fakeMemory, fakeRunner, type FakeSession } from "./fakes.ts";

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const REFUSED = ['401: {"message":"no","type":"invalid_authentication_error"}', '429: {"message":"no","type":"exceeded_current_quota_error"}', "Connection error.", '403: {"message":"no"}', '400: {"message":"no"}', '429: {"message":"slow down","type":"rate_limit_reached_error"}'];
const DID = ["nothing", "thought", "looked up", "acted", "led in", "told one"] as const;
type Item = { kind: "message" | "result" | "reminder" | "card"; name: string; worked: number; last: boolean; from: number };

const HOLD = /as soon as it works|as soon as it eases|I'll keep trying|try again in a few minutes|I'll try once more|is answering you|好了我就接着回你|我过几分钟再试|过几分钟我再试一次|先用.*答你/;
const STOPPED = /stopped partway|stopped here|停了。|我先停在这里/;
const UNTOLD = /couldn't tell you about|没能讲给你听/;

async function life(seed: number): Promise<string[]> {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const dir = mkdtempSync(join(tmpdir(), "ducter-life-"));
  const clock = new FakeClock(Date.parse("2026-12-29T01:00:00Z"));
  const fc = fakeCore(new PartnerClock(), dir);
  const brain = { harness: "pi" as HarnessId, model: "moonshotai-cn/kimi-k3" };
  fc.core.settings = { get: () => ({ brain, memory: true }) } as unknown as typeof fc.core.settings;
  const titles = new Map<string, string>();
  fc.core.tasks.get = ((id: string) => (titles.has(id) ? { taskId: id, title: titles.get(id) } : undefined)) as never;
  const both = r() < 0.4;
  const bad: string[] = [];
  const story: string[] = [];
  const items: Item[] = [];
  const answers: number[] = [0]; // how many lines there were when an answer got through
  let sick = 0.75;
  const said = () => fc.events.filter((e) => e.kind === "ai_msg" && e.origin === "partner").map((e) => (e.body as Bodies["ai_msg"]).text);
  const fail = (s: FakeSession) => s.emit({ role: "system", text: "turn failed", turnEnd: true, raw: { kind: "turn_ended", outcome: "failed", failure: "unknown", reason: pick(REFUSED) } });
  const script = (input: string, s: FakeSession) => {
    // What it was woken with, never the background: each item's own trigger line.
    const mine = items.filter((i) => input.replace(/<conversation_so_far>[^]*<\/conversation_so_far>/, "").split("\n").some((l) => l.includes(i.name) && !/^#\d|^\[\d\d:\d\d|^\[Ducter told|^\[system\]|^\[note\]/.test(l)));
    for (const i of mine) {
      if (i.last) bad.push(`${i.name} ran again after its last run`);
      i.from = said().length;
    }
    if (r() >= sick) {
      if (/^\[system\] You told the user .*\[\[later\]\]/m.test(input)) return s.say("OK"), s.end(), void answers.push(said().length + 1); // it needed no tool: the held line goes out
      story.push(`answers ${mine.map((i) => i.name)}`);
      const text = `Answer to ${mine.map((i) => i.name).join(" and ") || "that"}.`;
      s.say(mine.length && r() < 0.15 ? `${text} I'll look further. [[later]]` : mine.length && r() < 0.1 ? `${text} Tap Go to keep it.` : text);
      s.end();
      answers.push(said().length + 1);
      for (const i of mine) i.last = true;
      return;
    }
    const did = pick(DID);
    const cut = r() < 0.3;
    story.push(`${did}, then ${cut ? "out of time" : "refused"} (${mine.map((i) => i.name)})`);
    if (did === "thought") s.emit({ role: "assistant", thinking: ["Weighing it"] } as never);
    if (did === "led in") s.say("Let me check the details.");
    if (did === "told one") s.say(`Told: ${mine[0]?.name ?? "it"}.`);
    if (did === "looked up" || did === "led in") s.emit({ role: "tool", tool: { name: "mcp__ducter__task_read" }, raw: { kind: "tool_call_started" } });
    if (did === "acted") s.emit({ role: "tool", tool: { name: "mcp__ducter__task_send" }, raw: { kind: "tool_call_started" } });
    const theirs = mine.some((i) => i.kind === "message" || i.kind === "card");
    for (const i of mine) {
      if (did !== "nothing" || cut) i.worked++;
      if (i.worked > 2) bad.push(`${i.name} did something in ${i.worked} runs`);
      if (did === "acted" || did === "led in" || did === "told one" || (did === "looked up" && theirs)) i.last = true;
    }
    if (!cut) fail(s);
  };
  let hold: ReturnType<typeof createBrainHold>;
  let partner: ReturnType<typeof createPartner>;
  const start = () => {
    const fr = fakeRunner(async (input: string, s: FakeSession) => script(input, s));
    const open = fr.runner.harness.start.bind(fr.runner.harness);
    fr.runner.harness.start = async (spec) => {
      if (r() >= sick * 0.15) return open(spec);
      story.push("wouldn't start");
      throw new Error("spawn failed");
    };
    hold = createBrainHold({ log: fc.core.log, clock, base: () => "pi", home: () => (both ? ["pi", "codex"] : ["pi"]).map((harness) => ({ harness, loggedIn: true })) });
    fc.core.brainHold = hold;
    partner = createPartner(fc.core, fr.runner, { now: () => clock.now(), persistState: true, prewarm: false, settleMs: 0, turnTimeoutMs: 12, onError: () => {}, memory: fakeMemory().memory, bridge: null });
  };
  const settle = async () => {
    for (let i = 0; i < 3; i++) await partner.idle(), await Bun.sleep(1);
    // Nobody can answer now: whoever waits for an answer has been told why.
    if (!hold.now()?.waits) return;
    for (const i of items.filter((x) => (x.kind === "message" || x.kind === "card") && !x.last))
      if (!said().some((l) => l.includes(i.name)) && !said().slice(i.from).some((l) => STOPPED.test(l)) && !said().slice(answers.at(-1)).some((l) => HOLD.test(l))) bad.push(`${i.name} waits and nobody said why`);
  };
  const later = async (tries: number) => {
    for (let i = 0; i < tries; i++) clock.advance(11 * 60_000), await partner.idle(), await Bun.sleep(0);
    await settle();
  };
  const add = (kind: Item["kind"]) => {
    const n = items.length + 1;
    const name = { message: `question ${n}q`, result: `Errand ${n}e`, reminder: `Call number ${n}c`, card: `Plan ${n}p` }[kind];
    items.push({ kind, name, worked: 0, last: false, from: said().length });
    story.push(`+ ${name}`);
    const put = (origin: string, k: string, body: object) => partner.onTrigger(fc.core.log.append({ stream: "channel", origin, kind: k, body } as never));
    if (kind === "message") put("user", "user_msg", { text: `Please answer my ${name}` });
    if (kind === "reminder") put("system", "waiter", { waiterId: `w${n}`, at: "2026-12-29T01:00:00.000Z", reason: name, state: "fired" });
    if (kind === "result") titles.set(`tk${n}`, name), put("worker", "report", { taskId: `tk${n}`, state: "done", summary: `${name} is done`, evidence: [] });
    if (kind === "card") {
      fc.core.log.append({ stream: "channel", origin: "partner", kind: "decision", body: { decisionId: `d${n}`, question: name, goLabel: "Go", defaultOption: "hold" } } as never);
      put("user", "decision_resolved", { decisionId: `d${n}`, option: "go", by: "user" });
    }
  };
  start();
  for (let i = 0, n = 3 + Math.floor(r() * 6); i < n; i++) {
    const x = r();
    if (x < 0.65) {
      add(pick(["message", "message", "result", "reminder", "card"] as const));
      if (r() < 0.6) await settle();
    } else if (x < 0.85) story.push("(time)"), await later(pick([1, 2, 6]));
    else {
      story.push("(restart)");
      await partner!.close();
      hold!.stop();
      start();
      await settle();
    }
  }
  if (r() < 0.3) story.push("(8 h more of it)"), await settle(), await later(44);
  sick = 0;
  story.push("(all well)");
  await settle();
  await later(6);
  const all = said();
  for (const i of items) {
    const named = all.some((l) => l.includes(i.name));
    const theirs = i.kind === "message" || i.kind === "card";
    if (!named && !(theirs && all.slice(i.from).some((l) => STOPPED.test(l)))) bad.push(`${i.name} ended without a word`);
  }
  all.forEach((l, n) => {
    if (UNTOLD.test(l)) for (const i of items) if (l.includes(i.name) && all.slice(0, n).some((x) => x.includes(i.name))) bad.push(`"${l}" but ${i.name} was told`);
    if (!HOLD.test(l)) return;
    const before = all.lastIndexOf(l, n - 1);
    if (n > 0 && before >= 0 && !answers.some((a) => a > before && a <= n)) bad.push(`said twice with no answer between: "${l}"`);
  });
  await partner!.close();
  hold!.stop();
  rmSync(dir, { recursive: true, force: true });
  return bad.length ? [`seed ${seed}`, ...bad, "--", ...story, "--", ...all] : [];
}

test("Random lives: nothing meant for the person ends without a word, runs too often, or is said untrue", async () => {
  const [first, last] = (process.env.DUCTER_LIVES ?? "1-300").split("-").map(Number) as [number, number];
  const broken: string[][] = [];
  for (let a = first; a <= last; a += 25) broken.push(...(await Promise.all(Array.from({ length: Math.min(25, last - a + 1) }, (_, i) => life(a + i)))).filter((x) => x.length));
  if (broken.length) console.log(`${broken.length} broken\n` + broken.sort((a, b) => a.length - b.length).slice(0, 3).map((b) => b.join("\n")).join("\n\n"));
  expect(broken.map((b) => b[0])).toEqual([]);
}, 240_000);
