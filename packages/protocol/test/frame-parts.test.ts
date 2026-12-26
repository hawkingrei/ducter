// D1175: a big frame goes in parts: a file on a slow uplink no longer holds the pings back.
import { expect, test } from "bun:test";
import { createPartJoiner, createPartSender, PART_SIZE, WINDOW } from "../src/frame-parts.ts";

/** Two ends of one wire that carries `rate` characters a second, whole frames in order, on a clock of its own. */
function slowWire(rate: number) {
  let now = 0;
  let free = 0;
  const queue: { at: number; run: () => void }[] = [];
  const arrivals: number[] = [];
  const got: any[] = [];
  const carry = (text: string, run: () => void) => {
    free = Math.max(free, now) + (text.length / rate) * 1000;
    queue.push({ at: free, run });
  };
  const joiner = createPartJoiner((f) => queue.push({ at: now, run: () => out.got(f as any) }));
  const out = createPartSender((text) =>
    carry(text, () => {
      arrivals.push(now);
      const f = JSON.parse(text);
      const p = joiner.take(f);
      if (!p.part) got.push(f);
      else if (p.whole) got.push(JSON.parse(p.whole));
    }),
  );
  return {
    out, got, arrivals,
    /** Runs until nothing is on its way; `every` runs each 15 s, as the pinger does. */
    run(every?: () => void) {
      let tick = 15_000;
      while (queue.length) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue.shift()!;
        while (every && tick <= next.at) (now = tick), every(), (tick += 15_000);
        now = Math.max(now, next.at);
        next.run();
      }
      return now;
    },
  };
}
const longestSilence = (at: number[]) => at.reduce((m, t, i) => Math.max(m, t - (at[i - 1] ?? 0)), 0);

test("a 25 MB file on a 4 Mbit/s uplink: whole, it silences the link past the 45 s; in parts, something always arrives", () => {
  const file = { t: "res", id: "h:1", ok: true, result: { name: "app.apk", data: "A".repeat(34_000_000) } };
  const before = slowWire(500_000);
  before.out.say(file);
  before.run();
  expect(longestSilence(before.arrivals)).toBeGreaterThan(45_000);

  const after = slowWire(500_000);
  after.out.able(true);
  after.out.say(file);
  const took = after.run(() => after.out.say({ t: "ping" }));
  expect(took).toBeGreaterThan(60_000);
  expect(longestSilence(after.arrivals)).toBeLessThan(2_000);
  expect(after.got.filter((f) => f.t === "ping").length).toBeGreaterThanOrEqual(4);
  expect(after.got.at(-1)).toEqual(file);
});

test("order: a session's words keep theirs behind a big one; an answer lets them pass; nothing is lost", () => {
  const w = slowWire(1_000_000);
  w.out.able(true);
  const big = "x".repeat(PART_SIZE * 6);
  w.out.say({ t: "res", id: 1, result: big });
  w.out.say({ t: "ev", n: 1, text: big });
  w.out.say({ t: "ev", n: 2, text: "small" });
  w.out.say({ t: "res", id: 2, result: "small" });
  w.run();
  expect(w.got.filter((f) => f.t === "ev").map((f) => f.n)).toEqual([1, 2]);
  expect(w.got.map((f) => f.id ?? `ev${f.n}`)).toEqual([2, "ev1", "ev2", 1]);
});

test("at most a window of parts is on its way; a part names the request it answers; stopped, nothing more goes", () => {
  const sent: any[] = [];
  const out = createPartSender((t) => sent.push(JSON.parse(t)));
  out.able(true);
  out.say({ t: "res", id: "h:7", result: "é\n\"".repeat(PART_SIZE * 3) });
  expect(sent).toHaveLength(WINDOW);
  expect(sent[0]).toMatchObject({ t: "part", i: 0, re: "h:7" });
  out.got({});
  expect(sent).toHaveLength(WINDOW + 1);
  out.stop();
  out.got({});
  out.say({ t: "ping" });
  expect(sent).toHaveLength(WINDOW + 1);
});

test("the other side is older: everything goes whole, as before", () => {
  const sent: string[] = [];
  const out = createPartSender((t) => sent.push(t));
  out.say({ t: "res", id: 1, result: "x".repeat(PART_SIZE * 2) });
  expect(sent).toHaveLength(1);
});
