// D1183: talk that never pauses still says when it is, by the two messages alone, and one thing the
// page can't read or unzip never hides what came after it.
import { expect, test } from "bun:test";
import type { LogEvent } from "@ducter/protocol";
import type { Entry } from "../src/store.ts";

const at = (hm: string) => ({ ev: { ts: `2026-12-27T${hm}:00.000Z` } }) as Entry;

test("a time line at the first message, after 15 minutes, and at each half hour's first message", async () => {
  const { timeGap } = await import("../src/views.tsx");
  expect(timeGap(undefined, at("05:05"))).toBe(true);
  expect(timeGap(at("05:05"), at("05:08"))).toBe(false);
  expect(timeGap(at("05:26"), at("05:37"))).toBe(true); // 05:30 passed
  expect(timeGap(at("05:31"), at("05:46"))).toBe(true); // 15 minutes
  expect(timeGap(at("05:46"), at("05:58"))).toBe(false);
  // Ninety minutes with a message every ten: never more than half an hour without a time.
  const rows = Array.from({ length: 10 }, (_, i) => at(new Date(Date.UTC(2026, 11, 27, 5, 5 + i * 10)).toISOString().slice(11, 16)));
  expect(rows.filter((r, i) => timeGap(rows[i - 1], r)).map((r) => r.ev.ts.slice(11, 16))).toEqual(["05:05", "05:35", "06:05", "06:35"]);
});

test("an event the page can't read never takes the ones after it with it", async () => {
  const { Store } = await import("../src/store.ts");
  const S = new Store();
  const said = console.error;
  console.error = () => {};
  try {
    const ev = (seq: number, body: unknown) => ({ seq, ts: "2026-12-27T05:05:00.000Z", stream: "channel", origin: "partner", kind: "ai_msg", body }) as LogEvent;
    S.apply({ t: "events", events: [ev(1, { text: "一" }), ev(2, null), ev(3, { text: "三" })] });
  } finally {
    console.error = said;
  }
  expect(S.channel.map((e) => e.firstSeq)).toContain(3);
  expect(S.cursor).toBe(3);
});
