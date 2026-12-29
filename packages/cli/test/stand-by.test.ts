// D-PENDING (#980): a worker another process replaced stands by instead of taking the place back at once.
import { expect, test } from "bun:test";
import { liveOf, STAND_BY_BLIND_MS, STAND_BY_MS, standBy, wasReplaced } from "../src/stand-by.ts";

const run = async (answers: (boolean | undefined | "down")[]) => {
  const slept: number[] = [];
  await standBy({
    live: async () => {
      const a = answers.shift();
      if (a === "down") throw new Error("unreachable");
      return a;
    },
    sleep: async (ms) => void slept.push(ms),
  });
  return slept;
};

test("it waits while the other is connected, and goes back when it has gone", async () => {
  expect(await run([true, true, true, false])).toEqual([STAND_BY_MS, STAND_BY_MS, STAND_BY_MS]);
  expect(await run([false])).toEqual([]);
});

test("an older home can't say: one long wait; a home that is away: the usual reconnect", async () => {
  expect(await run([undefined])).toEqual([STAND_BY_BLIND_MS]);
  expect(await run([true, "down"])).toEqual([STAND_BY_MS]);
});

test("only the home's own word counts, and never a socket this side closed", () => {
  expect(wasReplaced({ code: 4000, reason: "replaced" }, undefined)).toBe(true);
  expect(wasReplaced({ code: 4000, reason: "replaced" }, "moving to another way to the home")).toBe(false);
  expect(wasReplaced({ code: 1006 }, undefined)).toBe(false);
  expect(liveOf(new Response(null, { headers: { "x-ducter-worker-live": "1" } }))).toBe(true);
  expect(liveOf(new Response(null, { headers: { "x-ducter-worker-live": "0" } }))).toBe(false);
  expect(liveOf(new Response(null))).toBeUndefined();
});
