import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// This repo is public. The author's and their colleagues' addresses once stood in hundreds of its
// fixtures and saved eval runs. Made-up people use example.com or an `.example` domain.
const REAL = /[a-z0-9._+-]+@nowledge(-labs)?\.(ai|co)\b|\bweyl?[a-z._+-]*@gmail\.com|\bweyl?[a-z-]*-(gmail-com|nowledge(-labs)?-(ai|co))\b/i; // the last: an account's id made of one
/** Every match holds one of these. git finds plain words in over 100 MB in a moment; the pattern itself takes it more than 20 s on a small machine. */
const HOLDS = ["@nowledge", "@gmail.com", "-gmail-com", "-nowledge-"];

test("no tracked file holds an address of the author or their team", () => {
  const root = join(import.meta.dir, "..");
  const r = Bun.spawnSync(["git", "grep", "-IliFz", ...HOLDS.flatMap((w) => ["-e", w]), "--", ".", ":!scripts/no-real-emails.test.ts"], { cwd: root });
  // 1: nothing found. Anything else but a list is git failing, never a pass.
  expect([0, 1]).toContain(r.exitCode);
  const files = r.stdout.toString().split("\0").filter(Boolean);
  expect(files.filter((f) => REAL.test(readFileSync(join(root, f), "utf8")))).toEqual([]);
});

test("what it looks for, and that the plain words miss none of it", () => {
  const caught = ["someone@nowledge" + "-labs.ai", "Some.One@Nowledge" + ".co", "wey.x@gmail" + ".com", "WEYL-x-gmail" + "-com", "wey-x-nowledge" + "-labs-ai", "weyl-nowledge" + "-co"];
  for (const a of caught) expect([a, REAL.test(`by ${a}, `), HOLDS.some((w) => a.toLowerCase().includes(w))]).toEqual([a, true, true]);
  for (const a of ["ana@gmail.com", "ana@example.com", "github.com/nowledge-co/mem", "mem.nowledge.co"]) expect([a, REAL.test(a)]).toEqual([a, false]);
});
