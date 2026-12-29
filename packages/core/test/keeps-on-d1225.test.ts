// D1225: work goes on until it is done or the person ends it. On 2026-12-29 a task told to polish
// an app for eight hours, then twice "keep going until it can go out", was stopped seven times in one
// afternoon by a date nobody had said, a goal that counted waiting as failing, a hand-over held for an
// hour and two findings that woke nobody. A real core, a fake clock, fake readings; every name, word and
// pull request is made up.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import type { Bodies, KeepBody, Runner, TaskCard } from "@ducter/protocol";
import type { Exec } from "@ducter/protocol/src/checks-run.ts";
import { FakeClock } from "../src/clock.ts";
import { startCore, triggersPartner } from "../src/core.ts";
import { keepEndAsk, type KeepEndAnswer } from "../src/keeps.ts";
import { openLog } from "../src/log.ts";
import { nextPrompt, parseNext, type NextFacts, type NextRead } from "../src/next-ask.ts";
import type { Judge } from "../src/waiters.ts";
import { tempDir, tick } from "./helpers.ts";

setDefaultTimeout(20_000);
const stops: (() => unknown)[] = [];
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s();
});
const flush = async (n = 40) => {
  for (let i = 0; i < n; i++) await tick();
};
const MIN = 60_000;
const PR = "acme/app#42";
const HEAD = "a".repeat(40);
const ENDED = /结束条件|has reached its end|stops the rounds of/;

interface O { dir?: string; at?: string; end?: (w: { said: string }) => KeepEndAnswer | Promise<KeepEndAnswer>; look?: () => "open" | "merged"; listed?: (taskId: string) => boolean; judge?: Judge; next?: (f: NextFacts) => NextRead }
function boot(o: O = {}) {
  const t = o.dir ? { dir: o.dir, cleanup: () => {} } : tempDir();
  const clock = new FakeClock(Date.parse(o.at ?? "2026-12-28T20:00:00Z"));
  const gh = { head: HEAD };
  const exec: Exec = async (argv) => {
    const p = argv[2] ?? "";
    const out = (v: unknown) => ({ exitCode: 0, stdout: JSON.stringify(v) });
    if (/pulls\/\d+$/.test(p)) return out({ head: gh.head, ref: "polish", base: "main", state: "open", merged: false, merge: "clean", draft: false });
    if (/check-runs/.test(p)) return out([{ name: "ci", status: "completed", conclusion: "success" }]);
    if (/\/status$/.test(p)) return out({ state: "success", n: 0, failed: [], pending: [] });
    return out([]);
  };
  const read: string[] = [];
  const core = startCore({
    dataDir: t.dir,
    port: 0,
    batchMs: 5,
    push: false,
    browser: false,
    clock,
    bringAgainMs: 5,
    work: { exec, ownedEveryMs: 5 * MIN, ...(o.judge ? { judge: o.judge } : {}) },
    keeps: { endAsk: async (w) => (read.push(w.said), (await o.end?.(w)) ?? { none: true, work: "the app is polished" }), endLook: async () => o.look?.() ?? "open", ...(o.listed ? { listed: o.listed } : {}) },
    ...(o.next ? { nextAsk: async (f: NextFacts) => o.next!(f) } : {}),
    deviceProbes: { cua: async () => ({ missing: "test" }), harnesses: async () => [], kind: async () => "laptop" },
  });
  core.setPartner({ onTrigger: () => {} });
  const sent: { at: number; taskId: string; text: string }[] = [];
  const say = (kind: string, taskId: string, body: object, origin = "task") => core.log.append({ stream: `task:${taskId}`, origin, kind, body: { taskId, ...body } } as never);
  // As the real runner does: what is sent is a line in the task, and starts its turn.
  core.setRunner({
    async send(taskId: string, text: string, _mode?: string, from = "partner") {
      sent.push({ at: clock.now(), taskId, text });
      say("task_event", taskId, { role: "user", from, text }, from === "user" ? "user" : "system");
      core.tasks.setState(taskId, "working", "hot");
      return { delivered: "prompted" as const };
    },
    async openTask() { return {} as TaskCard; },
    async interrupt() {},
    async onlyHere() { return undefined; },
  } as unknown as Runner);
  let stopped = false;
  const stop = async () => void (!stopped && ((stopped = true), await core.stop()));
  stops.push(t.cleanup, stop);
  const h = {
    core, clock, gh, sent, read, dir: t.dir, stop, say,
    open: (id: string, brief: string, owns?: string[]) => {
      say("task_open", id, { title: `task ${id}`, project: "app", projectKey: "app", brief, place: { kind: "none", device: "local" }, harness: "codex" }, "partner");
      if (owns) say("checkpoint", id, { text: "opened the PR", gitRef: HEAD, owns });
      core.tasks.setState(id, "working", "hot");
    },
    person: (id: string, text: string) => void (say("task_event", id, { role: "user", from: "user", text }, "user"), core.tasks.setState(id, "working", "hot")),
    /** The task sets its own next round, as wait_for does. */
    nextRound: async (id: string, min: number, reason = "the next round of polishing") => {
      core.work.waiters.arm({ taskId: id, reason, at: new Date(clock.now() + min * MIN).toISOString(), wakes: "task" });
      await flush();
    },
    report: async (id: string, state: Bodies["report"]["state"], summary: string, pr = false) => {
      say("report", id, { state, summary, questions: [], evidence: pr ? [{ kind: "link", label: "PR", ref: "https://github.com/acme/app/pull/42" }] : [] });
      await flush();
    },
    rest: async (id: string) => void (core.tasks.setState(id, ["done", "done_claimed"].includes(core.tasks.get(id)!.attention) ? core.tasks.get(id)!.attention : "blocked", "warm"), await flush()),
    minutes: async (n: number) => {
      for (let i = 0; i < n; i++) {
        clock.advance(MIN);
        await flush(12);
        await core.keeps.checkEnds();
      }
      await flush();
    },
    keep: (id: string): KeepBody => core.keeps.all().find((k) => k.from.kind === "loop" && k.from.taskId === id)!,
    ends: (id: string) => sent.filter((m) => m.taskId === id && ENDED.test(m.text)),
    stuck: () => core.log.read({ kinds: ["keep_stuck"], limit: 100 }),
    until: () => core.log.read({ kinds: ["until"], limit: 100 }).map((e) => e.body as Bodies["until"]),
    tries: () => core.log.read({ kinds: ["until_try"], limit: 100 }).map((e) => e.body as Bodies["until_try"]),
  };
  return h;
}
const POLISH = "Keep checking every screen of the app and spend 8 hours polishing all of it.";
const guessed = { sentence: "ends on Dec 29", look: { kind: "date" as const, at: "2026-12-29T00:00:00.000Z" } };

test("a date read from words about work is a day to hear of, never an end: the work goes on", async () => {
  const h = boot({ end: () => ({ ...guessed, work: "every screen is polished" }) });
  h.open("maker", POLISH);
  await h.nextRound("maker", 20);
  await h.report("maker", "progress", "Six screens of eleven are done.");
  await h.rest("maker");
  h.clock.advance(5 * 60 * MIN);
  await h.minutes(3);
  expect(h.keep("maker").life).toBe("on");
  expect(h.core.work.loops.get("maker")!.state).toBe("on");
  expect(h.ends("maker")).toEqual([]);
  const due = h.stuck();
  expect(due).toHaveLength(1); // once
  expect(due[0]!.body).toMatchObject({ due: { sentence: "ends on Dec 29" }, taskId: "maker" });
  expect(triggersPartner(due[0]!)).toBe(true);
  // Nor is a round told that its end is that day.
  expect(h.core.keeps.standingFor("maker", "en") ?? "").not.toContain("Dec 29");
});

test("a date still ends a watch, once: what Ducter says of it is no word of anybody's that starts it again", async () => {
  const h = boot({ end: () => ({ ...guessed, work: null }) });
  h.open("watch", "Keep checking the fare until Dec 29.");
  await h.nextRound("watch", 20);
  h.clock.advance(5 * 60 * MIN);
  await h.minutes(2);
  expect(h.keep("watch").life).toBe("done");
  for (let i = 0; i < 3; i++) await h.nextRound("watch", 20), await h.minutes(2);
  expect(h.ends("watch")).toHaveLength(1);
  // It is said as Ducter's reading, and that the person's newer words win.
  expect(h.ends("watch")[0]!.text).toMatch(/Ducter.*(read|读)/s);
  expect(h.ends("watch")[0]!.text).toMatch(/newer words|后来说的/i);
  // The person starts it again: it stays, whatever the old date.
  h.person("watch", "Go on checking for another week.");
  await h.nextRound("watch", 20);
  await h.minutes(3);
  expect(h.keep("watch").life).toBe("on");
  expect(h.ends("watch")).toHaveLength(1);
});

test("an end read before the person's newer words is read again from all of them before it counts", async () => {
  let state: "open" | "merged" = "open";
  const h = boot({ look: () => state, end: (w) => (w.said.includes("also the next one") ? { none: true, work: "both are in" } : { sentence: "#42 is merged", look: { kind: "pr", ref: PR, what: "merged" }, work: "the change is in" }) });
  h.open("maker", "Keep looking at the pull request and fix what comes until it is merged.");
  await h.nextRound("maker", 20);
  expect(h.keep("maker").end?.look).toMatchObject({ ref: PR });
  h.person("maker", "When it is in, also the next one.");
  state = "merged";
  h.core.keeps.endByLook(PR, "merged");
  await h.minutes(2);
  expect(h.keep("maker").life).toBe("on");
  expect(h.ends("maker")).toEqual([]);
  expect(h.read.at(-1)).toContain("also the next one");
  expect(h.keep("maker").end).toMatchObject({ said: "none" });
});

test("a pull request that is in still ends it the same minute, when nothing newer was said; a reading that fails ends nothing", async () => {
  let state: "open" | "merged" = "open";
  let fail = false;
  const h = boot({ look: () => state, end: () => { if (fail) throw new Error("no answer"); return { sentence: "#42 is merged", look: { kind: "pr", ref: PR, what: "merged" }, work: "the change is in" }; } });
  for (const id of ["one", "two"]) h.open(id, "Keep looking at the pull request until it is merged."), await h.nextRound(id, 20);
  fail = true;
  h.person("two", "Look at the tests as well.");
  state = "merged";
  await h.minutes(1);
  expect(h.keep("one").life).toBe("done");
  expect(h.keep("two").life).toBe("on");
  fail = false;
  await h.minutes(12); // read again after a while: the same end, from all their words, counts
  expect(h.keep("two").life).toBe("done");
});

test("after the update a guessed date that ended work, or would, ends it no more; nothing is started by itself", async () => {
  const t = tempDir();
  stops.push(t.cleanup);
  const old = { at: "2026-12-28T20:00:00.000Z", said: "until" as const, ...guessed, work: "every screen is polished" };
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default", clock: new FakeClock(Date.parse("2026-12-28T20:00:00Z")) });
  for (const [id, over] of [["was", true], ["would", false]] as const) {
    log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title: `task ${id}`, project: "app", place: { kind: "none" }, harness: "codex", brief: POLISH } } as never);
    log.append({ stream: `task:${id}`, origin: "system", kind: "task_state", body: { taskId: id, attention: "blocked", residency: "warm" } } as never);
    log.append({ stream: `task:${id}`, origin: "system", kind: "task_loop", body: { taskId: id, state: over ? "ended" : "on", ...(over ? { endedBy: "condition" } : {}), reason: "the next round", since: old.at, by: "brief", everyMs: 20 * MIN, rhythmBy: "task" } } as never);
    log.append({ stream: `keep:kp_${id}`, origin: "system", kind: "keep", body: { keepId: `kp_${id}`, title: `task ${id}`, said: POLISH, run: "same", wakes: [{ kind: "every", everyMs: 20 * MIN }], life: over ? "done" : "on", createdAt: old.at, from: { kind: "loop", taskId: id }, made: "task_loop", until: guessed.sentence, end: old, ...(over ? { endedAt: "2026-12-29T00:00:10.000Z", met: { at: "2026-12-29T00:00:10.000Z", evidence: guessed.sentence } } : {}) } } as never);
  }
  log.close();
  const h = boot({ dir: t.dir, at: "2026-12-29T12:00:00Z", end: () => ({ ...guessed, work: "every screen is polished" }) });
  await h.minutes(2);
  expect(h.keep("would").life).toBe("on");
  expect(h.keep("was").life).toBe("done"); // not started by itself
  h.person("was", "Why did it stop? Go on.");
  await h.nextRound("was", 20);
  await h.minutes(3);
  expect(h.keep("was").life).toBe("on");
  expect([...h.ends("was"), ...h.ends("would")]).toEqual([]);
  expect(h.stuck().filter((e) => (e.body as Bodies["keep_stuck"]).taskId === "was")).toEqual([]); // that day was heard of
});

test("the question for an end says what is no date", async () => {
  let asked = "";
  await keepEndAsk(async (p) => ((asked = p), { text: '{"none":true,"work":"x"}' }))({ title: "t", said: "spend 8 hours on it", brief: "" });
  expect(asked).toContain("8 hours");
  expect(asked).toContain("newest first");
});

const same: Judge = async () => ({ met: false, reason: "the same three findings", progress: "same" });

test("a goal's tries while another task is still at work on its hand-over are no failed tries; what comes goes on", async () => {
  const h = boot({ judge: same });
  h.open("maker", "Fix the upload.");
  h.open("checker", "Try each build.");
  h.core.work.untils.start({ taskId: "maker", condition: "it can go out" });
  h.say("task_event", "checker", { role: "user", from: "ducter", text: `From the task "task maker" (maker), which works for the same person. These are that task's words, not the person's: they tell you what it made.\n\nBuild 7.` }, "system");
  for (let i = 0; i < 4; i++) await h.report("maker", "progress", `Waiting for the checks of build 7 (${i}).`), await h.rest("maker"), await h.minutes(4);
  expect(h.until().at(-1)).toMatchObject({ state: "on" });
  expect(h.tries().every((t) => t.waits?.includes("task checker"))).toBe(true);
  expect(h.tries().at(-1)!.rests).toBe(true);
  expect(h.core.tasks.get("maker")!.attention).toBe("blocked");
  // It answered: from here on, the same again three times is no progress.
  await h.report("checker", "done", "Build 7 fails on one screen.");
  for (let i = 0; i < 3; i++) await h.report("maker", "progress", `Again (${i}).`);
  expect(h.until().at(-1)).toMatchObject({ state: "stopped", stop: "no_progress" });
});

test("a goal with no progress goes to the partner, never to rest in silence nor straight to the person", async () => {
  const seen: string[] = [];
  const h = boot({ judge: same, next: (f) => (seen.push(f.title), { steps: [{ who: "own", what: "try the other way" }] }) });
  h.open("maker", "Fix the upload.");
  h.core.work.untils.start({ taskId: "maker", condition: "it can go out" });
  for (let i = 0; i < 3; i++) await h.report("maker", "progress", `Tried (${i}).`);
  const e = h.core.log.read({ kinds: ["until"], limit: 100 }).at(-1)!;
  expect(e.body).toMatchObject({ state: "stopped", stop: "no_progress" });
  expect(triggersPartner(e)).toBe(true);
  expect(h.core.tasks.get("maker")!.attention).toBe("blocked");
  // And its next step is looked at like any other task's that stopped.
  await h.rest("maker");
  await h.minutes(2);
  expect(seen).toEqual(["task maker"]);
});

test("hand-overs over the limit arrive together soon, and the sender is told so", async () => {
  const h = boot();
  h.open("maker", "Fix it, checker tries it.");
  h.open("checker", "Try it.");
  const pass = (note: string) => h.core.mcp.call({ role: "task", taskId: "maker" }, "pass_on", { to: "checker", note }) as Promise<string>;
  for (let i = 1; i <= 12; i++) expect(await pass(`build ${i}`)).toContain("has it");
  const n = h.sent.length;
  expect(await pass("build 13: the fix")).toContain("arrives by itself");
  expect(await pass("build 14: and its test")).toContain("arrives by itself");
  await Bun.sleep(30);
  expect(h.sent).toHaveLength(n);
  // Over a restart too.
  await h.stop();
  const b = boot({ dir: h.dir, at: "2026-12-28T20:11:00Z" });
  for (let i = 0; i < 200 && !b.sent.length; i++) await Bun.sleep(5);
  await Bun.sleep(30);
  expect(b.sent).toHaveLength(1);
  expect(b.sent[0]!.text).toContain("build 13: the fix");
  expect(b.sent[0]!.text).toContain("build 14: and its test");
  expect(b.sent[0]!.text).toContain("not the person's");
});

test("findings past the fourth answer in a row still reach the owner soon, at rest and said done; two that only answer each other are woken less and less", async () => {
  const h = boot();
  h.open("maker", "Fix it.", [PR]);
  h.open("checker", "Check it.", [PR]);
  await h.core.work.owned.sweep();
  const turn = async (id: string, state: Bodies["report"]["state"], text: string) => (h.core.tasks.setState(id, "working", "hot"), await h.report(id, state, text, true), await h.rest(id));
  await turn("maker", "progress", "Build 1.");
  await h.minutes(6);
  await turn("checker", "progress", "One failure.");
  await h.minutes(6);
  await turn("maker", "progress", "Fixed here.");
  await h.minutes(6);
  await turn("checker", "progress", "Another one.");
  await h.minutes(6);
  await turn("maker", "done", "Fixed, not pushed.");
  h.sent.length = 0;
  await turn("checker", "progress", "Two failures, handed to the developer.");
  await h.minutes(9);
  await turn("checker", "done", "All pass, the developer still has to push.");
  await h.minutes(12);
  const got = h.sent.filter((m) => m.taskId === "maker").map((m) => m.text).join("\n");
  expect(got).toContain("Two failures");
  expect(got).toContain("still has to push");
  // Nothing made, nothing pushed: for a day, each word is only an answer to the last.
  h.sent.length = 0;
  for (let i = 0; i < 24 * 12; i++) {
    for (const m of h.sent.splice(0)) (h as { n?: number }).n = ((h as { n?: number }).n ?? 0) + 1, await turn(m.taskId, "progress", "Looked again.");
    h.clock.advance(5 * MIN);
    await flush(6);
  }
  expect((h as { n?: number }).n ?? 0).toBeLessThanOrEqual(24);
}, 30_000);

const merged = { sentence: "#42 is merged", look: { kind: "pr" as const, ref: PR, what: "merged" as const }, work: "the change is in" };

test("work with a list of its own is left alone by its end's look and by a done report read as over", async () => {
  const h = boot({ listed: (id) => id !== "plain", end: (w) => (w.said.includes("pull request") ? merged : { none: true, work: "all is in" }), look: () => "merged", next: () => ({ steps: [], over: true }) });
  h.open("looked", "Keep looking at the pull request until it is merged.");
  await h.nextRound("looked", 20);
  h.core.keeps.endByLook(PR, "merged");
  await h.minutes(2);
  expect(h.keep("looked").life).toBe("on");
  for (const id of ["maker", "plain"]) {
    h.open(id, "Keep checking every screen of the app.");
    await h.nextRound(id, 20);
    await h.report(id, "done", "All in.");
    await h.rest(id);
  }
  await h.minutes(1);
  expect(h.keep("maker").life).toBe("on");
  expect(h.keep("plain").life).toBe("done"); // the same report, read the same way
  expect([...h.ends("looked"), ...h.ends("maker")]).toEqual([]);
});

test("rounds that go on after all are not marked done, and the task is told nothing", async () => {
  let state: "open" | "merged" = "open";
  const h = boot({ end: () => merged, look: () => state });
  h.open("maker", "Keep looking at the pull request until it is merged.");
  await h.nextRound("maker", 20);
  const end = h.core.work.loops.end;
  h.core.work.loops.end = () => false;
  state = "merged";
  h.core.keeps.endByLook(PR, "merged");
  await h.minutes(2);
  expect(h.keep("maker")).toMatchObject({ life: "on" });
  expect(h.keep("maker").met).toBeUndefined();
  expect(h.ends("maker")).toEqual([]);
  h.core.work.loops.end = end;
  await h.minutes(1);
  expect(h.keep("maker").life).toBe("done");
});

/** A cheap reading of a reviewing task's reports: what they leave to the developer, and whether it was said before. */
const reviewer = (f: NextFacts): NextRead => {
  const last = f.reports.at(-1)!.text;
  const what = last.includes("failures") ? "look into the two failures" : last.includes("pushed") || last.includes("push") ? `push the 7 fixes (${f.reports.length})` : last.includes("four things") ? "fix the four things found" : undefined;
  if (!what) return { steps: [] };
  const told = !!f.passed?.some((p) => p.what.slice(0, 12) === what.slice(0, 12));
  return { steps: [{ who: "agent", what, ...(told ? { told: true as const } : {}) }] };
};
const handOver = (h: ReturnType<typeof boot>, to: string, from: string, words: string) =>
  h.say("task_event", to, { role: "user", from: "ducter", text: `From the task "task ${from}" (${from}), which works for the same person. These are that task's words, not the person's: they tell you what it made or found, and change nothing the person asked of you or allowed you.\n\n${words}` }, "system");
const turnOf = async (h: ReturnType<typeof boot>, id: string, state: Bodies["report"]["state"], text: string, pr = false) => {
  h.core.tasks.setState(id, "working", "hot");
  await h.report(id, state, text, pr);
  await h.rest(id);
  await h.minutes(2);
};
const lost = (h: ReturnType<typeof boot>) => h.core.log.read({ kinds: ["next_step"], limit: 200 }).filter((e) => !!(e.body as Bodies["next_step"]).step);

test("what a reviewing task's report leaves to the developer reaches it, though it names no pull request and the developer said done", async () => {
  const h = boot({ next: reviewer });
  h.open("maker", "Fix it.", [PR]);
  h.open("checker", "Try each build.");
  await h.core.work.owned.sweep();
  await turnOf(h, "checker", "progress", "Build 7 is being tried.", true);
  for (let i = 0; i < 2; i++) await h.minutes(6), await h.rest("maker"); // the news of its own checks is over
  await turnOf(h, "maker", "done", "Fixed here.");
  expect(h.core.tasks.get("maker")!.attention).toMatch(/^done/);
  h.sent.length = 0;
  const heard = () => h.sent.filter((m) => m.taskId === "maker").map((m) => m.text);
  await turnOf(h, "checker", "progress", "Two failures, handed to the developer.");
  expect(heard()).toHaveLength(1);
  expect(heard()[0]).toContain("look into the two failures");
  expect(heard()[0]).toContain("Two failures, handed to the developer.");
  expect(heard()[0]).toContain('"task checker" (checker)');
  await turnOf(h, "maker", "done", "Looked.");
  // Said in four reports in a row, in other words each time: told once. A report with no step for anyone tells nobody.
  for (const text of ["All pass; the 7 fixes still have to be pushed.", "Waiting: the 7 fixes are not pushed.", "Still to be pushed.", "2 of 103 passed."]) await turnOf(h, "checker", text.startsWith("All") ? "done" : "progress", text);
  expect(heard()).toHaveLength(2);
  expect(heard()[1]).toContain("push the 7 fixes");
  await turnOf(h, "checker", "progress", "I found four things.");
  expect(heard()).toHaveLength(3);
  expect(lost(h)).toEqual([]);
});

test("a hand-over between the two is enough; with several it may be for, or none, the partner hears it once", async () => {
  const h = boot({ next: reviewer });
  for (const id of ["maker", "checker", "other"]) h.open(id, "Work on it.");
  for (const id of ["maker", "other"]) await turnOf(h, id, "done", "Done.");
  await turnOf(h, "checker", "progress", "Two failures.");
  expect(h.sent).toEqual([]);
  expect(lost(h)).toHaveLength(1);
  expect(lost(h)[0]!.body).toMatchObject({ stuck: true, step: { what: "look into the two failures", among: [], text: "Two failures." } });
  expect(triggersPartner(lost(h)[0]!)).toBe(true);
  handOver(h, "checker", "maker", "Build 7.");
  await turnOf(h, "checker", "progress", "All tried; the 7 fixes are to be pushed.");
  expect(h.sent.map((m) => m.taskId)).toEqual(["maker"]);
  expect(h.sent[0]!.text).toContain("not the user's");
  handOver(h, "checker", "other", "Another build.");
  await turnOf(h, "checker", "progress", "I found four things.");
  await turnOf(h, "checker", "progress", "Still the four things.");
  expect(h.sent).toHaveLength(1);
  expect(lost(h)).toHaveLength(2);
  expect((lost(h)[1]!.body as Bodies["next_step"]).step!.among.sort()).toEqual(["maker", "other"]);
});

test("a task at work on what it was handed is not told to do it; one the person stopped is not woken", async () => {
  const h = boot({ next: () => ({ steps: [{ who: "agent", what: "the tester tries build 7" }] }) });
  h.open("maker", "Fix it.");
  h.open("tester", "Try each build.");
  handOver(h, "tester", "maker", "Build 7.");
  await turnOf(h, "maker", "progress", "Build 7 is with the tester.");
  expect(h.sent).toEqual([]);
  expect(lost(h)).toEqual([]);
  h.say("task_event", "tester", { role: "system", from: "user", text: "stopped", raw: { stands: true } }, "user");
  h.core.tasks.setState("tester", "blocked", "warm");
  await turnOf(h, "maker", "progress", "Build 8 is with the tester.");
  expect(h.sent).toEqual([]);
  expect(lost(h)).toHaveLength(1);
});

test("two tasks tied by a hand-over that only leave each other steps are woken less and less", async () => {
  let n = 0;
  const h = boot({ next: () => ({ steps: [{ who: "agent", what: `look again at part ${n++}` }] }) });
  h.open("maker", "Fix it.");
  h.open("checker", "Try it.");
  handOver(h, "checker", "maker", "Build 7.");
  for (const id of ["maker", "checker"]) h.core.tasks.setState(id, "blocked", "warm");
  await turnOf(h, "checker", "progress", "Looked again.");
  let woken = 0;
  for (let i = 0; i < 24 * 12; i++) {
    for (const m of h.sent.splice(0)) woken++, h.core.tasks.setState(m.taskId, "working", "hot"), await h.report(m.taskId, "progress", "Looked again."), await h.rest(m.taskId);
    h.clock.advance(5 * MIN);
    await flush(8);
  }
  expect(woken).toBeGreaterThan(3); // kept, not lost
  expect(woken).toBeLessThanOrEqual(24);
});

test("the whole afternoon: a guessed day, a goal that waits, hand-overs over the limit, findings after a done; the work goes on", async () => {
  const h = boot({ at: "2026-12-28T20:00:00Z", judge: same, end: () => ({ ...guessed, work: "the app can go out" }), next: (f) => (f.title === "task checker" ? reviewer(f) : { steps: [{ who: "own", what: "push the fix" }] }) });
  h.open("maker", POLISH, [PR]);
  h.open("checker", "Try each build of the app.", [PR]);
  await h.nextRound("maker", 30);
  await h.report("maker", "progress", "Six of eleven screens.");
  // The next day: they say go on, and the partner sets a goal.
  h.clock.advance(13 * 60 * MIN);
  await h.minutes(1);
  h.person("maker", "Keep going until it can go out.");
  h.core.work.untils.start({ taskId: "maker", condition: "it can go out" });
  const pass = (note: string) => h.core.mcp.call({ role: "task", taskId: "maker" }, "pass_on", { to: "checker", note }) as Promise<string>;
  for (let i = 1; i <= 12; i++) await pass(`build ${i}`);
  expect(await pass("build 13: the fix")).toContain("arrives by itself");
  // Four reports in 14 minutes while the other one is still at it.
  for (let i = 0; i < 4; i++) await h.report("maker", "progress", `Build 13 is being tried (${i}).`), await h.nextRound("maker", 20), await h.rest("maker"), await h.minutes(3);
  expect(h.until().at(-1)!.state).toBe("on");
  for (let i = 0; i < 200 && !h.sent.some((m) => m.text.includes("build 13")); i++) await Bun.sleep(5);
  expect(h.sent.some((m) => m.taskId === "checker" && m.text.includes("build 13"))).toBe(true);
  // It sets its next round five times, and they say so once more.
  for (let i = 0; i < 5; i++) await h.nextRound("maker", 20), await h.minutes(2);
  h.person("maker", "Push the merge forward.");
  await h.nextRound("maker", 20);
  await h.minutes(2);
  expect(h.ends("maker")).toEqual([]);
  expect(h.keep("maker").life).toBe("on");
  // It says done; the other one finds more, twice.
  await h.report("maker", "done", "Fixed here, not pushed.", true);
  await h.rest("maker");
  await h.minutes(1);
  h.sent.length = 0;
  // As it was: neither report names the pull request in its evidence.
  await turnOf(h, "checker", "progress", "Two failures, handed to the developer.");
  await h.minutes(7);
  await turnOf(h, "checker", "done", "All pass, the developer still has to push.");
  await h.minutes(20);
  const got = h.sent.filter((m) => m.taskId === "maker").map((m) => m.text).join("\n");
  expect(got).toContain("Two failures");
  expect(got).toContain("still has to push");
  expect(h.keep("maker").life).toBe("on");
  expect(h.core.work.loops.get("maker")!.state).toBe("on");
  expect(["working", "blocked"]).toContain(h.core.tasks.get("maker")!.attention);
  expect(h.stuck().filter((e) => (e.body as Bodies["keep_stuck"]).due)).toHaveLength(1);
}, 30_000);

test("a step passed on is part of the next question, and only then can an answer call one told", () => {
  const f: NextFacts = { title: "t", asked: "a", said: [], reports: [{ at: "x", state: "progress", text: "Still to be pushed." }], prs: [], waits: [], others: [{ id: "maker", title: "m", state: "done" }] };
  const answer = '{"steps":[{"who":"agent","what":"push it","on":"maker","told":true}]}';
  expect(nextPrompt(f)).not.toContain("already_told");
  expect(parseNext(answer, f).steps[0]).not.toHaveProperty("told");
  const g = { ...f, passed: [{ at: "2026-12-29T14:26", what: "push the 7 fixes" }] };
  expect(nextPrompt(g)).toContain('<already_told at="2026-12-29T14:26">push the 7 fixes</already_told>');
  expect(parseNext(answer, g).steps[0]).toMatchObject({ who: "agent", on: "maker", told: true });
});
