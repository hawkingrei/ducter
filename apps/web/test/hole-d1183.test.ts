// D1183: a stretch of the conversation this page didn't get is noticed and asked for again. The
// author's iPad, 2026-12-27: its newest message was a question from 13:05 (fetched on its own, the
// only one open), then new messages came, and what lay between was never asked for.
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { LogEvent, ServerFrame } from "@ducter/protocol";
import { keepEvents } from "../src/glance.ts";
import { Store } from "../src/store.ts";

const ts = "2026-12-27T05:05:00.000Z";
const say = (seq: number) => ({ seq, ts, stream: "channel", origin: "partner", kind: "ai_msg", body: { text: `第 ${seq} 条` } }) as LogEvent;
const ask = (seq: number) => ({ seq, ts, stream: "channel", origin: "system", kind: "decision", body: { decisionId: "d_1", question: "先让它停下？", goLabel: "停下", defaultOption: "hold", reversible: true } }) as LogEvent;
const work = (seq: number) => ({ seq, ts, stream: "task:t1", origin: "system", kind: "task_state", body: { taskId: "t1", attention: "working", residency: "hot" } }) as LogEvent;
const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => say(a + i));
const events = (evs: LogEvent[], prev?: number): ServerFrame => ({ t: "events", events: evs, ...(prev != null ? { prev } : {}) });

let A: any;
let had: Record<string, unknown>;
beforeAll(async () => {
  ({ A } = await import("../src/app.ts"));
  had = { S: A.S, conn: A.conn, kept: A.kept, partners: A.partners, switchTo: A.switchTo };
});
afterAll(() => void Object.assign(A, had));

function page() {
  const conn = { helloOwed: 0, notTaken: "", hellos: [] as number[], rehello: () => void (conn.hellos.push(A.S.heldTo), conn.helloOwed++), send() {} };
  Object.assign(A, { S: new Store(), conn, kept: new Map(), partners: undefined, switchTo: undefined, filling: false, filledAt: -1, missedWhat: "" });
  const welcome = () => ((conn.helloOwed = Math.max(0, conn.helloOwed - 1)), A.receive({ t: "welcome", persona: "default", personaName: "Ducter", headSeq: 99 }));
  welcome();
  A.receive(events(span(1, 10), 0));
  return { conn, welcome };
}
const seqs = () => A.S.channel.map((e: { firstSeq: number }) => e.firstSeq);

test("a lost frame: the next one is held off, the page asks from what it holds, and all of it comes", () => {
  const { conn, welcome } = page();
  // 11..20 never came; the question among them is fetched on its own and moves nothing.
  A.receive(events([ask(15)]));
  expect(A.S.heldTo).toBe(10);
  A.receive(events([work(20), say(21)], 20));
  expect(conn.hellos).toEqual([10]);
  expect(seqs()).not.toContain(21);
  expect(A.S.tasks.has("t1")).toBe(true); // a task's own event still counts
  A.receive(events([say(22)], 21)); // still before that hello's answer: once is enough
  expect(conn.hellos).toEqual([10]);
  welcome();
  A.receive(events([...span(11, 14), ask(15), ...span(16, 19), say(21), say(22)], 10));
  expect(seqs()).toEqual([...Array.from({ length: 19 }, (_, i) => i + 1), 21, 22]);
  A.receive(events([say(23)], 22));
  expect(conn.hellos).toEqual([10]);
  expect(A.missedWhat).toContain("from 10 to 20");
});

test("a home that can't fill it is asked once, never in a loop", () => {
  const { conn, welcome } = page();
  A.receive(events([say(21)], 20));
  welcome();
  A.receive(events([say(21)], 20));
  A.receive(events([say(22)], 21));
  expect(conn.hellos).toEqual([10]);
  expect(seqs()).toContain(22);
});

test("a task's live event never says the conversation was heard; an older home's frames still do", () => {
  const S = new Store();
  S.apply(events(span(1, 3), 0));
  S.apply(events([work(50)], 3));
  expect([S.heldTo, S.cursor]).toEqual([3, 50]);
  const old = new Store();
  old.apply(events(span(1, 3)));
  old.apply(events([say(4)]));
  expect(old.heldTo).toBe(4);
});

test("an old question fetched on its own leaves what lies between to be loaded, and stands in its place", () => {
  const S = new Store();
  S.apply({ t: "welcome", persona: "default", personaName: "Ducter", headSeq: 40 });
  S.apply(events(span(31, 40), 0));
  S.apply(events([ask(15)]));
  expect(S.older.from).toBe(31);
  S.older.asked = 31;
  S.apply({ t: "channel_history", beforeSeq: 31, events: [...span(11, 14), ask(15), ...span(16, 30)], more: true } as ServerFrame);
  expect(S.channel.map((e) => e.firstSeq)).toEqual(Array.from({ length: 30 }, (_, i) => i + 11));
  expect(S.older.from).toBe(11);
});

test("the kept screen holds only what is whole", () => {
  expect(keepEvents([ask(5), ...span(31, 35), ask(38)], 400, { from: 31, to: 35 }).map((e) => e.seq)).toEqual([31, 32, 33, 34, 35]);
});
