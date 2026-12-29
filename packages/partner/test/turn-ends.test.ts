// D1224 (#980): how a turn without its answer ended, judged in one place: no answer at all, one that took
// too long, one that stopped partway, and what the person hears of each, once.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrainHold } from "../../core/src/brain-hold.ts";
import { FakeClock } from "../../core/src/clock.ts";
import type { Bodies, HarnessId } from "../../protocol/src/index.ts";
import { createPartner } from "../src/index.ts";
import { FakeClock as PartnerClock, fakeCore, fakeMemory, fakeRunner, type FakeSession } from "./fakes.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const fail = (s: FakeSession, reason: string, extra: object = {}) => s.emit({ role: "system", text: "turn failed", turnEnd: true, raw: { kind: "turn_ended", outcome: "failed", failure: "unknown", reason, ...extra } });
const think = (s: FakeSession) => s.emit({ role: "assistant", thinking: ["Weighing the plan"] } as never);
const KEY = '401: {"message":"no","type":"invalid_authentication_error"}';
const BALANCE = '429: {"message":"no","type":"exceeded_current_quota_error"}';

function world(o: { turn: (s: FakeSession, n: number) => unknown; brain?: { harness: HarnessId; model?: string }; patience?: number; dir?: string; core?: ReturnType<typeof fakeCore>; home?: HarnessId[] }) {
  const clock = new FakeClock(Date.parse("2026-12-29T01:00:00Z"));
  const fc = o.core ?? fakeCore(new PartnerClock(), o.dir ?? mkdtempSync(join(tmpdir(), "ducter-turn-ends-")));
  const brain = o.brain ?? { harness: "pi" as HarnessId, model: "moonshotai-cn/kimi-k3" };
  let ran = 0;
  const fr = fakeRunner(async (_i: string, s: FakeSession) => void (await o.turn(s, ++ran)));
  fc.core.settings = { get: () => ({ brain, memory: true }) } as unknown as typeof fc.core.settings;
  const hold = createBrainHold({ log: fc.core.log, clock, base: () => brain.harness, home: () => (o.home ?? [brain.harness]).map((harness) => ({ harness, loggedIn: true })) });
  fc.core.brainHold = hold;
  const partner = createPartner(fc.core, fr.runner, { now: () => clock.now(), persistState: !!o.dir, prewarm: false, settleMs: 0, turnTimeoutMs: o.patience ?? 30, onError: () => {}, memory: fakeMemory().memory, bridge: null });
  const stop = async () => (await partner.close(), hold.stop());
  stops.push(stop);
  const settle = async () => {
    for (let i = 0; i < 6; i++) await partner.idle(), await Bun.sleep(8);
  };
  const said = () => fc.events.filter((e) => e.kind === "ai_msg" && e.origin === "partner").map((e) => (e.body as Bodies["ai_msg"]).text);
  return {
    fc, hold, stop, settle, said, ran: () => ran, trigger: partner.onTrigger,
    ask: async (text: string) => (partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } })), settle()),
    /** A task's result, with nobody's message beside it. */
    report: async () => {
      fc.core.tasks.get = ((id: string) => (id === "tk1" ? { taskId: "tk1", title: "Book the train" } : undefined)) as never;
      partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "worker", kind: "report", body: { taskId: "tk1", state: "done", summary: "Booked for 9:40", evidence: [] } } as never));
      await settle();
    },
    /** Anything else that wakes it: an answered card, a web look's answer, Ducter's own facts. */
    wake: async (kind: string, body: object) => (partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "user", kind, body } as never)), settle()),
    /** Eight hours of the hold's tries. */
    night: async () => {
      for (let i = 0; i < 44; i++) clock.advance(11 * 60_000), await partner.idle(), await Bun.sleep(1);
      await settle();
    },
    bodies: () => fc.events.filter((e) => e.kind === "ai_msg" && e.origin === "partner").map((e) => e.body as Bodies["ai_msg"]),
    /** Ten minutes and a bit: the hold's next try. */
    later: async () => (clock.advance(11 * 60_000), settle()),
  };
}

test("A turn that was thinking and ran out of time: said as that, run once more, then left for the person", async () => {
  const w = world({ turn: think });
  await w.ask("Plan the move, carefully");
  for (let i = 0; i < 5; i++) await w.later();
  expect(w.ran()).toBe(2);
  expect(w.said()).toEqual(["I was thinking about this for too long without finishing, so I'm starting over once.", "I tried again and it still took too long, so I've stopped here. Tell me to try once more, or pick another model in Settings › Partner."]);
  expect(w.hold.now()).toBeUndefined(); // its agent isn't broken
});

test("The second try is the last one over a hold and a restart too", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
  // Too long, then no connection: the message waits, its one more try not used up by a second long turn yet.
  const turn = (s: FakeSession, n: number) => (n === 2 ? fail(s, "Connection error.") : think(s));
  const a = world({ dir, turn });
  await a.ask("Plan the move, carefully");
  expect(a.ran()).toBe(2);
  expect(a.hold.now()?.waits).toBe(true);
  await a.stop();
  a.hold.ok("pi");
  const b = world({ dir, core: a.fc, turn: think });
  await b.settle();
  for (let i = 0; i < 4; i++) await b.later();
  expect(b.ran()).toBe(1);
  expect(b.said().at(-1)).toStartWith("I tried again and it still took too long");
});

test("pi trying again after a timeout is left to it while the turn showed any life", async () => {
  const w = world({ patience: 5000, turn: (s) => (think(s), s.emit({ role: "system", text: "retry 1", raw: { kind: "retry", reason: "Request timed out.: x" } }), s.say("the answer"), s.end()) });
  await w.ask("hello there");
  expect([w.ran(), ...w.said()]).toEqual([1, "the answer"]);
});

test("A sign of life with nothing whole yet (words still coming) is life too", async () => {
  const w = world({ turn: (s, n) => (n === 1 ? s.emit({ role: "system", raw: { kind: "alive" } }) : (s.say("the answer"), s.end())) });
  await w.ask("hello there");
  expect(w.said()).toEqual(["I was thinking about this for too long without finishing, so I'm starting over once.", "the answer"]);
});

test("A failure after a tool ran is told, and the turn isn't run twice", async () => {
  const w = world({ turn: (s) => (s.emit({ role: "tool", tool: { name: "mcp__ducter__on_hand" }, raw: { kind: "tool_call_started" } }), fail(s, BALANCE)) });
  await w.ask("first message");
  await w.ask("second message");
  expect(w.ran()).toBe(1);
  // The next message waits, and hears that it does, once.
  expect(w.said()).toEqual(["What I was doing stopped partway. Your Kimi (Moonshot) account is out of credit. Top it up. Tell me when to carry on.", "Your Kimi (Moonshot) account is out of credit. Top it up. I'll answer as soon as it works."]);
  expect(w.hold.now()).toMatchObject({ waits: true, trouble: { kind: "balance" } });
});

test("Causes that take turns are each said once until an answer gets through", async () => {
  let up = false;
  const w = world({ turn: (s, n) => (up ? (s.say("ok"), s.end()) : fail(s, [KEY, "Connection error.", BALANCE][n % 3]!)) });
  await w.ask("hello there");
  for (let i = 0; i < 9; i++) await w.later();
  const lines = w.said();
  expect(lines.length).toBe(new Set(lines).size);
  expect(lines.length).toBeLessThanOrEqual(3);
  up = true;
  await w.later();
  expect(w.said().at(-1)).toBe("ok");
  up = false;
  await w.ask("and now?");
  expect(w.said().length).toBe(lines.length + 2); // out again: news again
});

const ONCE = "No answer came from Kimi (Moonshot) within a minute. You can pick another AI in Settings › Partner. I'll try once more in a few minutes.";
const STOPPED = "I tried again and no answer came from Kimi (Moonshot) within a minute, so I've stopped here. Tell me to try once more, or pick another AI in Settings › Partner.";
const nothing = () => {};

test("A turn with no sign of life runs once more too, then waits for the person, who isn't held back", async () => {
  const w = world({ turn: nothing });
  await w.ask("Plan the quarter, please");
  for (let i = 0; i < 10; i++) await w.later();
  expect(w.ran()).toBe(2);
  expect(w.said()).toEqual([ONCE, STOPPED]);
  await w.ask("Try once more, please");
  expect(w.ran()).toBe(3);
});

test("Its one more try is counted over a restart, and over a try that failed for another reason", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
  const a = world({ dir, turn: (s, n) => (n === 2 ? fail(s, "Connection error.") : undefined) });
  await a.ask("Plan the quarter, please");
  await a.later();
  expect(a.ran()).toBe(2);
  await a.stop();
  a.hold.ok("pi");
  const b = world({ dir, core: a.fc, turn: nothing });
  await b.settle();
  for (let i = 0; i < 5; i++) await b.later();
  expect(b.ran()).toBe(1);
  expect(b.said().at(-1)).toBe(STOPPED);
});

test("A new message beside one already cut off keeps its own second try", async () => {
  let w: ReturnType<typeof world>;
  const turn = (s: FakeSession, n: number) => {
    if (n === 1) void w.ask("A quick one: 2+2?");
    return think(s);
  };
  w = world({ turn });
  await w.ask("Plan the move, carefully");
  for (let i = 0; i < 12 && w.ran() < 4; i++) await w.settle();
  expect(w.ran()).toBe(4); // twice each
  expect(w.said().filter((l) => l.startsWith("I tried again")).length).toBe(2);
});

const used = (s: FakeSession, name: string) => s.emit({ role: "tool", tool: { name }, raw: { kind: "tool_call_started" } });
for (const [name, tool, cut] of [["an empty account", "task_send", false], ["too long", "task_send", true]] as const)
  test(`A task's result it couldn't tell after doing something (${name}): the task is named, nothing is promised`, async () => {
    const w = world({ turn: (s) => (used(s, `mcp__ducter__${tool}`), cut ? undefined : fail(s, BALANCE)) });
    await w.report();
    for (let i = 0; i < 3; i++) await w.later();
    expect(w.ran()).toBe(1);
    expect(w.bodies()).toHaveLength(1);
    expect(w.bodies()[0]!.aboutTask).toBe("tk1");
    expect(w.said()[0]).toStartWith("「Book the train」的结果出来了，我没能讲给你听，点开任务就能看。");
  });

test("A task's result it had only looked something up for is told once the account works", async () => {
  const w = world({ turn: (s, n) => (n === 1 ? (used(s, "mcp__ducter__task_read"), fail(s, BALANCE)) : (s.say("Booked for 9:40."), s.end())) });
  await w.report();
  await w.later();
  expect(w.ran()).toBe(2);
  expect(w.said().at(-1)).toBe("Booked for 9:40.");
});

/**
 * D1224, the contract: every way a turn can end without its answer × who it was for × whether the partner
 * spoke in it × whether the second try fails too. Each cell: turns in eight hours ("many": the hold's tries),
 * then the lines the person sees, in order. It follows from three rules: what did anything at all runs again by
 * itself once at most; a hold is owed until it was said to the person or an answer got through; nothing meant for
 * the person ends without a word (turn-lives.test.ts holds the same three to random lives).
 */
const LINES: [string, RegExp][] = [
  ["again", /starting over once|先停下重来一次/],
  ["once", /I'll try once more|过几分钟我再试一次/],
  ["stop", /so I've stopped here|我先停在这里/],
  ["partway", /stopped partway|做到一半停了/],
  ["untold", /couldn't tell you about it|我没能讲给你听/],
  ["rest", /anything I left out|没讲到的，点开任务就能看/],
  ["unfinished", /I couldn't finish with|这件事我没能办完/],
  ["held", /as soon as it works|好了我就接着回你/],
];
const lineOf = (t: string) => LINES.find(([, re]) => re.test(t))?.[0] ?? "words";
const WHO = {
  message: (w: ReturnType<typeof world>) => w.ask("Plan the move, please"),
  card: (w: ReturnType<typeof world>) => w.wake("decision_resolved", { decisionId: "d1", option: "go", by: "user" }),
  look: (w: ReturnType<typeof world>) => w.wake("web_look", { lookId: "l1", question: "When does it open?", state: "found", answer: "At nine.", replyTo: 1 }),
  result: (w: ReturnType<typeof world>) => w.report(),
  wake: (w: ReturnType<typeof world>) => w.wake("waiter", { waiterId: "w1", state: "expired", reason: "The shop's reply", taskId: "tk9" }),
  round: (w: ReturnType<typeof world>) => w.ask("2+2, please"), // its first turn answers; the round after it is what fails
};
type Did = "nothing" | "thought" | "looked up" | "acted";
/** [what it did, how it ended]: [always failing: person's, result, another wake, Ducter's own round], [failing once: the same]. */
const CONTRACT: [Did, "refused" | "out of time", string[], string[]][] = [
  ["nothing", "refused", ["many held", "many held", "many", "1"], ["2 held words", "2 held words", "2 words", "1"]],
  ["nothing", "out of time", ["2 once stop", "2 untold", "2 unfinished", "1"], ["2 once words", "2 words", "2 words", "1"]],
  ["thought", "refused", ["2 held partway", "2 untold", "2 unfinished", "1"], ["2 held words", "2 words", "2 words", "1"]],
  ["thought", "out of time", ["2 again stop", "2 untold", "2 unfinished", "1"], ["2 again words", "2 words", "2 words", "1"]],
  ["looked up", "refused", ["1 partway", "2 untold", "2 unfinished", "1"], ["1 partway", "2 words", "2 words", "1"]],
  ["looked up", "out of time", ["1 partway", "2 untold", "2 unfinished", "1"], ["1 partway", "2 words", "2 words", "1"]],
  ["acted", "refused", ["1 partway", "1 untold", "1 unfinished", "1"], ["1 partway", "1 untold", "1 unfinished", "1"]],
  ["acted", "out of time", ["1 partway", "1 untold", "1 unfinished", "1"], ["1 partway", "1 untold", "1 unfinished", "1"]],
];
/** Once the partner spoke, whatever else it did: never run again, and what of it was told is not for code to read: a line true either way. */
const SPOKE = ["1 words partway", "1 words rest", "1 words unfinished", "1 words"];

for (const [did, end, always, once] of CONTRACT)
  test(`The contract: a turn that did ${did === "nothing" ? "nothing yet" : did} and was ${end === "refused" ? "refused" : "cut for time"}`, async () => {
    const cells = Object.keys(WHO).flatMap((who) => [false, true].flatMap((spoke) => (spoke && did === "nothing" ? [] : [false, true].map((twice) => ({ who: who as keyof typeof WHO, spoke, twice })))));
    const got = await Promise.all(
      cells.map(async ({ who, spoke, twice }) => {
        const round = who === "round" ? 1 : 0;
        const w = world({
          patience: 60,
          turn: (s, n) => {
            if (n <= round) return s.say("It's 4. Tap Go to keep it."), s.end();
            if (n > round + 1 && !twice) return s.say("Here it is."), s.end();
            if (spoke) s.say("Your train leaves at 9:40.");
            if (did === "thought") think(s);
            if (did === "looked up") used(s, "mcp__ducter__task_read");
            if (did === "acted") used(s, "mcp__ducter__task_send");
            if (end === "refused") fail(s, BALANCE);
          },
        });
        await WHO[who](w);
        await w.night();
        const n = w.ran() - round;
        return [who, spoke ? "spoke" : "said nothing", twice ? "fails again" : "then works", [n > 9 ? "many" : n, ...w.said().slice(round).map(lineOf)].join(" ")].join(", ");
      }),
    );
    expect(got).toEqual(
      cells.map(({ who, spoke, twice }) => {
        const col = who === "result" ? 1 : who === "wake" ? 2 : who === "round" ? 3 : 0;
        return [who, spoke ? "spoke" : "said nothing", twice ? "fails again" : "then works", (spoke ? SPOKE : twice ? always : once)[col]].join(", ");
      }),
    );
  }, 20_000);

test("An answer held back for its [[later]] is said when the round that asks about it fails", async () => {
  const w = world({ turn: (s, n) => (n === 1 ? (s.say("It's 4. I'll come back with the rest. [[later]]"), s.end()) : fail(s, BALANCE)) });
  await w.ask("2+2, and check the rest");
  await w.night();
  expect(w.said()).toEqual(["It's 4. I'll come back with the rest."]);
});

test("A result's one more run is counted over a restart, whatever stopped the first", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
  const turn = (s: FakeSession) => (used(s, "mcp__ducter__task_read"), fail(s, "Connection error."));
  const a = world({ dir, turn });
  await a.report();
  expect(a.ran()).toBe(1);
  await a.stop();
  a.hold.ok("pi");
  const b = world({ dir, core: a.fc, turn });
  await b.settle();
  await b.night();
  expect(b.ran()).toBe(1);
  expect(b.said().map(lineOf)).toEqual(["untold"]);
});

const timer = (reason: string) => ["waiter", { waiterId: "w1", at: "2026-12-29T01:00:00.000Z", reason, state: "fired" }] as const;

test("A hold only a reminder met is told to the person's next message, hours, tries and a restart later", async () => {
  for (const restart of [false, true]) {
    const dir = restart ? mkdtempSync(join(tmpdir(), "ducter-turn-ends-")) : undefined;
    const turn = (s: FakeSession) => fail(s, BALANCE);
    let w = world({ turn, ...(dir ? { dir } : {}) });
    await w.wake(...timer("Call Mom"));
    for (let i = 0; i < 6; i++) await w.later();
    expect(w.said()).toEqual([]);
    if (dir) await w.stop(), (w = world({ turn, dir, core: w.fc })), await w.settle();
    await w.ask("hello, are you there?");
    await w.ask("anyone?");
    for (let i = 0; i < 6; i++) await w.later();
    expect(w.said()).toEqual(["Your Kimi (Moonshot) account is out of credit. Top it up. I'll answer as soon as it works."]);
  }
});

test("A reminder given up is named by its own reason", async () => {
  const w = world({ turn: (s) => (think(s), fail(s, "Connection error.")) });
  await w.wake(...timer("Call Mom"));
  await w.night();
  expect(w.ran()).toBe(2);
  expect(w.said()).toEqual(["「Call Mom」，这件事我没能办完。连不上 Kimi（月之暗面）。看看运行 Ducter 的电脑能不能上网。"]);
});

for (const [name, words, ids] of [["one of two results told", "Your train is booked: 9:40.", ["tk1", "tk2"]], ["only a lead-in said", "Let me check the details.", ["tk1"]]] as const)
  test(`A result turn that spoke and failed (${name}): the line is true either way`, async () => {
    const w = world({ turn: (s) => (s.say(words), used(s, "mcp__ducter__task_read"), fail(s, "Connection error.")) });
    const evs = ids.map((taskId) => w.fc.core.log.append({ stream: "channel", origin: "worker", kind: "report", body: { taskId, state: "done", summary: "Done", evidence: [] } } as never));
    for (const e of evs) w.trigger(e);
    await w.settle();
    await w.night();
    expect(w.ran()).toBe(1);
    expect(w.said()).toEqual([words, `说${ids.map((x) => `「${x}」`).join("、")}的时候我停在了半路，没讲到的，点开任务就能看。连不上 Kimi（月之暗面）。看看运行 Ducter 的电脑能不能上网。`]);
  });

test("A result held back for its language is said as it was when the round that asks again fails", async () => {
  const result = "您的火车票已经订好了，明天上午九点四十分出发，座位在八号车厢。";
  const w = world({ turn: (s, n) => (n === 1 ? (s.say("Hi."), s.end()) : n === 2 ? (s.say(result), s.end()) : fail(s, BALANCE)) });
  await w.ask("Please answer me in English from now on, thank you very much");
  await w.report();
  await w.night();
  expect([w.ran(), ...w.said()]).toEqual([3, "Hi.", result]);
});

test("Two answers each held back by a [[later]] both go out, in order", async () => {
  // The round is the only turn that says OK; the second message waits behind it.
  const w = world({ turn: (s, n) => (n % 2 ? (s.say(`Answer ${n}. I'll look further. [[later]]`), n === 1 && void w.ask("And the second?"), s.end()) : (s.say("OK"), s.end())) });
  await w.ask("The first?");
  await w.settle();
  expect(w.said()).toEqual(["Answer 1. I'll look further.", "Answer 3. I'll look further."]);
});
