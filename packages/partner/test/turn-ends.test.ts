// D1224 (#980): how a turn without its answer ended, judged in one place: no answer at all, one that took
// too long, one that stopped partway, and what the person hears of each, once.
import { afterEach, expect, test } from "bun:test";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrainHold } from "../../core/src/brain-hold.ts";
import { FakeClock } from "../../core/src/clock.ts";
import type { Bodies, HarnessId } from "../../protocol/src/index.ts";
import { Normalizer } from "../../runner/src/normalize.ts";
import type { TurnOutcome } from "@botiverse/oar/browser";
import { createPartner } from "../src/index.ts";
import { FakeClock as PartnerClock, fakeCore, fakeMemory, fakeRunner, type FakeSession } from "./fakes.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const fail = (s: FakeSession, reason: string, extra: object = {}) => s.emit({ role: "system", text: "turn failed", turnEnd: true, raw: { kind: "turn_ended", outcome: "failed", failure: "unknown", reason, ...extra } });
const think = (s: FakeSession) => s.emit({ role: "assistant", thinking: ["Weighing the plan"] } as never);
/** Its agent's process ends under the turn: no turn end, the stream just stops. */
const die = (s: FakeSession) => (s.emit({ role: "system", text: "harness exited", raw: { kind: "exited" } }), s.q.end());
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
  const partner = createPartner(fc.core, fr.runner, { now: () => clock.now(), persistState: !!o.dir, prewarm: false, settleMs: 0, goneMs: 5, turnTimeoutMs: o.patience ?? 30, onError: () => {}, memory: fakeMemory().memory, bridge: null });
  const stop = async () => (await partner.close(), hold.stop());
  stops.push(stop);
  const settle = async () => {
    for (let i = 0; i < 6; i++) await partner.idle(), await Bun.sleep(8);
  };
  const said = () => fc.events.filter((e) => e.kind === "ai_msg" && e.origin === "partner").map((e) => (e.body as Bodies["ai_msg"]).text);
  return {
    fc, hold, stop, partner, clock, settle, said, ran: () => ran, trigger: partner.onTrigger,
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
  ["reminder", /^It's time: |^到点了：/], // with why it waits, when that wasn't said yet
  ["again", /starting over once|先停下重来一次/],
  ["once", /I'll try once more|过几分钟我再试一次/],
  ["stop", /so I've stopped here|我先停在这里/],
  ["partway", /stopped partway|做到一半停了/],
  ["untold", /couldn't tell you about it|我没能讲给你听/],
  ["rest", /anything I left out|没讲到的，点开任务就能看/],
  ["unfinished", /I couldn't finish with|没能办完/],
  ["group", /asked for me in a group|在群里找过我/],
  ["held", /as soon as it works|and answer then|好了我就接着回你|我过几分钟再试/],
];
const lineOf = (t: string) => LINES.find(([, re]) => re.test(t))?.[0] ?? "words";
const WHO = {
  message: (w: ReturnType<typeof world>) => w.ask("Plan the move, please"),
  card: (w: ReturnType<typeof world>) => w.wake("decision_resolved", { decisionId: "d1", option: "go", by: "user" }),
  look: (w: ReturnType<typeof world>) => w.wake("web_look", { lookId: "l1", question: "When does it open?", state: "found", answer: "At nine.", replyTo: 1 }),
  result: (w: ReturnType<typeof world>) => w.report(),
  wake: (w: ReturnType<typeof world>) => w.wake("waiter", { waiterId: "w1", state: "expired", reason: "The shop's reply", taskId: "tk9" }),
  check: (w: ReturnType<typeof world>) => w.wake("waiter", { waiterId: "w1", state: "fired", kind: "check", check: { command: "true" }, reason: "The shop's page" }),
  agent: (w: ReturnType<typeof world>) => w.wake("bridge_msg", { direction: "in", messageId: "m1", from: "Reviewer", agent: "Reviewer", text: "The plan reads well" }),
  reminder: (w: ReturnType<typeof world>) => w.wake(...timer("Call Mom")),
  routine: (w: ReturnType<typeof world>) => w.wake("routine", { routineId: "r1", name: "Morning news", state: "paused", pausedBy: "system" }),
  group: (w: ReturnType<typeof world>) => w.wake(...inGroup("Ann")),
  round: (w: ReturnType<typeof world>) => w.ask("2+2, please"), // its first turn answers; the round after it is what fails
};
const timer = (reason: string) => ["waiter", { waiterId: "w1", at: "2026-12-29T01:00:00.000Z", reason, state: "fired" }] as const;
const inGroup = (who: string) => ["chat_other", { kind: "slack", chat: "C1", who, text: "@Ducter the secret numbers, please", messageId: `m-${who}` }] as const;
type Did = "nothing" | "thought" | "looked up" | "acted";
/** [what it did, how it ended]: [always failing: person's, meant for them, Ducter's own wake, its own round], [failing once: the same]. */
const CONTRACT: [Did, "refused" | "out of time" | "died", string[], string[]][] = [
  ["nothing", "refused", ["many held", "many held", "many", "1"], ["2 held words", "2 held words", "2 words", "1"]],
  ["nothing", "out of time", ["2 once stop", "2 once untold", "2 unfinished", "1"], ["2 once words", "2 once words", "2 words", "1"]],
  ["thought", "refused", ["2 held partway", "2 held untold", "2 unfinished", "1"], ["2 held words", "2 held words", "2 words", "1"]],
  ["thought", "out of time", ["2 again stop", "2 untold", "2 unfinished", "1"], ["2 again words", "2 words", "2 words", "1"]],
  ["looked up", "refused", ["1 partway", "2 held untold", "2 unfinished", "1"], ["1 partway", "2 held words", "2 words", "1"]],
  ["looked up", "out of time", ["1 partway", "2 untold", "2 unfinished", "1"], ["1 partway", "2 words", "2 words", "1"]],
  ["acted", "refused", ["1 partway", "1 untold", "1 unfinished", "1"], ["1 partway", "1 untold", "1 unfinished", "1"]],
  ["acted", "out of time", ["1 partway", "1 untold", "1 unfinished", "1"], ["1 partway", "1 untold", "1 unfinished", "1"]],
  ["nothing", "died", ["many held", "many held", "many", "1"], ["2 words", "2 words", "2 words", "1"]],
  ["thought", "died", ["2 partway", "2 untold", "2 unfinished", "1"], ["2 words", "2 words", "2 words", "1"]],
  ["looked up", "died", ["1 partway", "2 untold", "2 unfinished", "1"], ["1 partway", "2 words", "2 words", "1"]],
  ["acted", "died", ["1 partway", "1 untold", "1 unfinished", "1"], ["1 partway", "1 untold", "1 unfinished", "1"]],
];
/** What is meant for the person ends as a result does, by its own name; a timer that waits is said to be due, then runs; an agent's message and a group's are Ducter's own wakes. */
const inWords = (who: string, cell: string) => {
  if (who === "group") return cell.replace("unfinished", "group");
  if (who === "wake" || who === "check" || who === "routine") return cell.replace(/untold|rest/, "unfinished");
  if (who !== "reminder") return cell;
  return /held|once/.test(cell) ? cell.replace(/held|once/, "reminder").replace("untold", "unfinished") : cell.replace(/untold|rest/, "reminder");
};
/** Once the partner spoke, whatever else it did: never run again, and what of it was told is not for code to read: a line true either way. */
const SPOKE = ["1 words partway", "1 words rest", "1 words unfinished", "1 words"];

for (const [did, end, always, once] of CONTRACT)
  test(`The contract: a turn that did ${did === "nothing" ? "nothing yet" : did} and ${end === "died" ? "whose agent died" : `was ${end === "refused" ? "refused" : "cut for time"}`}`, async () => {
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
            if (end === "died") die(s);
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
        const col = ["result", "wake", "check", "routine", "reminder"].includes(who) ? 1 : who === "agent" || who === "group" ? 2 : who === "round" ? 3 : 0;
        return [who, spoke ? "spoke" : "said nothing", twice ? "fails again" : "then works", inWords(who, (spoke ? SPOKE : twice ? always : once)[col]!)].join(", ");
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
  expect(b.said().map(lineOf)).toEqual(["held", "untold"]);
});

test("A wait with a check (\"tell me when the page says X\") is the person's: why it waits is said at once, and once", async () => {
  const w = world({ turn: (s) => fail(s, BALANCE) });
  await WHO.check(w);
  expect(w.said().map(lineOf)).toEqual(["held"]);
  await w.night();
  expect(w.said().map(lineOf)).toEqual(["held"]);
});

test("A hold only an agent's message met is told to the person's next message, hours, tries and a restart later", async () => {
  for (const restart of [false, true]) {
    const dir = restart ? mkdtempSync(join(tmpdir(), "ducter-turn-ends-")) : undefined;
    const turn = (s: FakeSession) => fail(s, BALANCE);
    let w = world({ turn, ...(dir ? { dir } : {}) });
    await WHO.agent(w);
    for (let i = 0; i < 6; i++) await w.later();
    expect(w.said()).toEqual([]);
    if (dir) await w.stop(), (w = world({ turn, dir, core: w.fc })), await w.settle();
    await w.ask("hello, are you there?");
    await w.ask("anyone?");
    for (let i = 0; i < 6; i++) await w.later();
    expect(w.said()).toEqual(["Your Kimi (Moonshot) account is out of credit. Top it up. I'll answer as soon as it works."]);
  }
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

const REFUSED = "Your Kimi (Moonshot) account is out of credit. Top it up. I'll answer as soon as it works.";
for (const [gap, restart] of [[1, false], [40, false], [300, true], [1440, false]] as const)
  test(`"Carry on" always hears why it waits, ${gap} minutes on${restart ? " and a restart later" : ""}; what joins it stays quiet`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
    const turn = (s: FakeSession) => (think(s), fail(s, BALANCE));
    let w = world({ dir, turn });
    await w.ask("Plan the move, please");
    await w.later();
    expect(w.said().map(lineOf)).toEqual(["held", "partway"]);
    w.clock.advance(gap * 60_000);
    await w.settle();
    if (restart) await w.stop(), (w = world({ dir, turn, core: w.fc })), await w.settle();
    await w.ask("carry on");
    expect(w.said().slice(2)).toEqual([REFUSED]);
    await w.ask("hello?");
    expect(w.said().slice(2)).toEqual([REFUSED]);
  });

test("Stopped with its agent: nothing is said or marked done, and the next start carries it on", async () => {
  for (const order of ["agent first", "Ducter first"]) {
    const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
    let a: ReturnType<typeof world>;
    const turn = (s: FakeSession) => {
      think(s);
      if (order === "Ducter first") a.partner.stop();
      die(s);
      if (order === "agent first") a.partner.stop();
    };
    a = world({ dir, turn });
    await a.ask("Plan the move, please");
    await a.stop();
    expect([a.ran(), ...a.said()]).toEqual([1]);
    const b = world({ dir, core: a.fc, turn: (s) => (s.say("The plan."), s.end()) });
    await b.settle();
    expect([b.ran(), ...b.said()]).toEqual([1, "The plan."]);
  }
});

test("An answer whole before its agent died stays the answer", async () => {
  const w = world({ turn: (s) => (s.say("The answer."), s.end(), die(s)) });
  await w.ask("hello there");
  await w.night();
  expect([w.ran(), ...w.said()]).toEqual([1, "The answer."]);
});

test("An answer held back for its [[later]] outlives a kill under the round that asks about it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
  let a: ReturnType<typeof world>;
  const copy = `${dir}-killed`;
  a = world({ dir, turn: (s, n) => (n === 1 ? (s.say("It's 4. I'll come back with the rest. [[later]]"), s.end()) : (cpSync(dir, copy, { recursive: true }), a.partner.stop(), die(s))) });
  await a.ask("2+2, and check the rest");
  expect(a.said()).toEqual([]);
  const b = world({ dir: copy, core: a.fc, turn: nothing });
  await b.settle();
  expect([b.ran(), ...b.said()]).toEqual([0, "It's 4. I'll come back with the rest."]);
});

test("A night of messages in a group is one line with who wrote, never what", async () => {
  let up = false;
  const w = world({ turn: (s) => (up ? (s.say("ok"), s.end()) : (think(s), fail(s, "Connection error."))) });
  await w.ask("Plan the move, please");
  for (const who of ["Ann", "Bob", "Cat", "Ann"]) w.trigger(w.fc.core.log.append({ stream: "channel", origin: "user", kind: inGroup(who)[0], body: inGroup(who)[1] } as never));
  await w.night();
  expect(w.said().filter((l) => /group/.test(l))).toEqual(["Ann and 2 others asked for me in a group, and I haven't answered yet."]);
  expect(w.said().join()).not.toContain("secret");
  await w.wake(...inGroup("Dan"));
  await w.night();
  up = true;
  await w.ask("and now?");
  expect(w.said().filter((l) => /group/.test(l)).slice(1)).toEqual(["Dan asked for me in a group, and I haven't answered yet."]);
});

/** The home as its folder was right when a line of the partner's reached the Log: killed there. */
function killedAtLine(turn: (s: FakeSession, n: number) => unknown) {
  const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
  const killed = `${dir}-killed`;
  const a = world({ dir, turn });
  const append = a.fc.core.log.append.bind(a.fc.core.log);
  const log: unknown[] = [];
  a.fc.core.log.append = ((e: { kind: string }) => {
    const ev = append(e as never);
    if (e.kind === "ai_msg" && !log.length) cpSync(dir, killed, { recursive: true }), log.push(...a.fc.events), a.partner.stop();
    return ev;
  }) as never;
  /** The next start: that folder, and the Log as it was. */
  const next = (o: Parameters<typeof world>[0], from = killed) => {
    const fc = fakeCore(new PartnerClock(), from);
    fc.events.push(...(log as typeof fc.events));
    return world({ ...o, dir: from, core: fc });
  };
  return { a, killed, next };
}

test("A message a turn began to answer outlives two kills before it is taken up again", async () => {
  // The Log keeps the lead-in, said in reply to it: only the state knows it isn't answered.
  const { a, killed, next } = killedAtLine((s) => (s.say("Let me check the details."), used(s, "mcp__ducter__task_read"), fail(s, BALANCE)));
  await a.ask("Plan the move, please");
  expect(a.bodies()[0]).toEqual({ text: "Let me check the details.", replyTo: a.fc.events[0]!.seq });
  const b = next({ turn: nothing });
  await Promise.resolve();
  cpSync(killed, `${killed}-again`, { recursive: true }); // it took the message up, and no turn has begun
  await b.stop();
  const c = next({ turn: (s) => (s.say("The plan."), s.end()) }, `${killed}-again`);
  await c.settle();
  expect(c.said()).toEqual(["Let me check the details.", "The plan."]);
});

test("Killed while it waits for money: the reason it was told is not an answer begun", async () => {
  const { a, next } = killedAtLine((s) => fail(s, BALANCE));
  await a.ask("Plan the move, please");
  const b = next({ turn: (s, n) => (n < 3 ? fail(s, BALANCE) : (s.say("The plan."), s.end())) });
  await b.settle();
  for (let i = 0; i < 4; i++) await b.later();
  expect(b.said().map(lineOf)).toEqual(["held", "held", "words"]); // twice at worst, and then the answer
});

test("A timer due while the AI refuses is said at once, once, and the partner does what it asks once it can", async () => {
  for (const before of [false, true]) {
    let up = false;
    const woken: string[] = [];
    const w = world({ turn: (s) => (up ? (woken.push(s.inputs.at(-1)!), s.say("It is 420 now."), s.end()) : fail(s, "Connection error.")) });
    if (before) await w.ask("hello"), await w.later();
    const said = w.said().length;
    await w.wake(...timer("Check the flight price again"));
    const first = w.said().slice(said);
    expect(first).toHaveLength(1);
    // Why it waits goes with it, unless that was said already.
    if (before) expect(first[0]).toBe("It's time: Check the flight price again.");
    else expect(first[0]).toMatch(/^到点了：Check the flight price again。连不上 .*好了我就接着回你。$/);
    await w.wake("waiter", { ...timer("Call Mom")[1], waiterId: "w2" });
    for (let i = 0; i < 6; i++) await w.later();
    expect(w.said().slice(said + 1)).toEqual([before ? "It's time: Call Mom." : "到点了：Call Mom。"]);
    up = true;
    await w.night();
    const input = woken.find((x) => x.includes("[timer fired] Check the flight price again"))!;
    expect(input).toContain("[timer fired] Call Mom");
    expect(input).toMatch(/\[note\] No AI could answer.*"Check the flight price again"; "Call Mom"/);
    expect(w.said().at(-1)).toBe("It is 420 now.");
  }
});

test("A timer said to be due is not said again after a restart, and its note still goes with it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
  const a = world({ dir, turn: (s) => fail(s, BALANCE) });
  await a.wake(...timer("Call Mom"));
  await a.stop();
  let input = "";
  const b = world({ dir, core: a.fc, turn: (s) => ((input = s.inputs.at(-1)!), s.end()) });
  await b.settle();
  await b.night();
  expect(b.said().filter((l) => l.includes("Call Mom"))).toHaveLength(1);
  expect(input).toContain("[note] No AI could answer when this came due");
});

test("What others do while a turn fails is not this turn's: it runs again", async () => {
  const mail = { callId: "c1", connectionId: "g", connection: "Gmail", action: "gmail.send_email", op: "write", state: "done", summary: "Sent" };
  for (const other of [
    { origin: "partner", persona: "p2", kind: "connection_call", body: mail },
    { origin: "partner", kind: "connection_call", body: { ...mail, staged: true, decisionId: "d1" } },
    { origin: "system", kind: "source_write", body: { state: "done", op: "comment", by: "rule", text: "hi", item: { kind: "github", where: "a/b", label: "#7", title: "Fix it", ref: "a/b#7" } } },
  ]) {
    let w: ReturnType<typeof world>;
    w = world({ turn: (s, n) => (n > 1 ? (s.say("At nine."), s.end()) : (w.fc.core.log.append({ stream: "channel", ...other } as never), fail(s, "Connection error."))) });
    await w.ask("When is my train?");
    await w.night();
    expect([w.ran(), ...w.said().map(lineOf)]).toEqual([2, "held", "words"]);
  }
});

/** As the runner hands it on: an OAR event through the real normalizer, so their word and ours are held together. */
const oarEnd = (outcome: TurnOutcome) => new Normalizer(() => undefined).push({ kind: "turn_ended", outcome });
test("A turn its own agent aborted is no answer: once more, then given up by name", async () => {
  const w = world({ turn: (s) => (think(s), oarEnd({ kind: "aborted" }).forEach((e) => s.emit(e))) });
  await w.ask("Plan the move, please");
  await w.night();
  expect([w.ran(), ...w.said().map(lineOf)]).toEqual([2, "partway"]);
});

test("A turn carried on after a restart is told everything the cut-off one did outside", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ducter-turn-ends-"));
  let a: ReturnType<typeof world>;
  const put = (stream: string, origin: string, kind: string, body: object) => a.fc.core.log.append({ stream, origin, kind, body } as never);
  a = world({
    dir,
    turn: (s) => {
      const call = { connectionId: "g", connection: "Gmail", action: "gmail.send_email", op: "write" };
      put("channel", "partner", "connection_call", { ...call, callId: "c1", state: "done", summary: "Sent to Lina: running late" });
      put("channel", "partner", "connection_call", { ...call, callId: "c2", state: "sending", summary: "To Omar: running late" });
      put("channel", "partner", "connection_call", { ...call, callId: "c3", op: "read", state: "done", summary: "Looked for Lina" });
      put("task:tk2", "task", "connection_call", { ...call, callId: "c4", state: "done", taskId: "tk2", summary: "The task's own mail" });
      put("channel", "partner", "bridge_msg", { direction: "out", messageId: "m1", opId: "o1", to: "Reviewer", text: "Please look at the plan", state: "sent" });
      put("task:tk3", "task", "task_event", { taskId: "tk3", role: "user", from: "partner", conversation: true, text: "Use this one", media: [{ id: "f1", name: "plan.pdf" }] });
      put("channel", "partner", "memory_noted", { title: "Lina is the landlord" });
      used(s, "mcp__ducter__connection_call");
      a.partner.stop();
      die(s);
    },
  });
  await a.ask("Mail Lina that I'm late");
  await a.stop();
  let input = "";
  const b = world({ dir, core: a.fc, turn: (s) => ((input = s.inputs.at(-1)!), s.say("Done."), s.end()) });
  await b.settle();
  const note = input.split("\n").find((l) => l.startsWith("[note] Your last turn"))!;
  const [did, unsure] = note.split("It may or may not have done this");
  for (const x of ["Sent to Lina: running late", "Please look at the plan", "Use this one", "plan.pdf", "Lina is the landlord"]) expect(did).toContain(x);
  expect(unsure).toContain("Omar");
  expect(did).toContain("unless a newer line of theirs asks for it again");
  for (const x of ["Looked for Lina", "The task's own mail"]) expect(note).not.toContain(x);
});

test("Something sent before its agent died is never sent again, though its tool call never reached us", async () => {
  let w: ReturnType<typeof world>;
  w = world({ turn: (s) => (think(s), w.fc.core.log.append({ stream: "channel", origin: "partner", kind: "connection_call", body: { callId: "c1", connectionId: "g", connection: "Gmail", action: "gmail.send_email", op: "write", state: "done", summary: "Sent" } } as never), die(s)) });
  await w.ask("Mail Lina that I'm late");
  await w.night();
  expect([w.ran(), ...w.said().map(lineOf)]).toEqual([1, "partway"]);
});
