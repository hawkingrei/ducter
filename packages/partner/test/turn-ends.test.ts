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
    fc, hold, stop, settle, said, ran: () => ran,
    ask: async (text: string) => (partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } })), settle()),
    /** A task's result, with nobody's message beside it. */
    report: async () => {
      fc.core.tasks.get = ((id: string) => (id === "tk1" ? { taskId: "tk1", title: "Book the train" } : undefined)) as never;
      partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "worker", kind: "report", body: { taskId: "tk1", state: "done", summary: "Booked for 9:40", evidence: [] } } as never));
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
