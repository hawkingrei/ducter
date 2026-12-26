import { expect, test } from "bun:test";
import { MARKED_KEYS } from "@ducter/core";
import { RECOVERY_KEYS } from "../src/owed.ts";

// D1178: a key recovery reads that the Log's index doesn't hold sends every start back to walking every event.
test("every key recovery reads is one the Log marks", () => {
  expect(RECOVERY_KEYS.filter((k) => !(MARKED_KEYS as readonly string[]).includes(k))).toEqual([]);
});
