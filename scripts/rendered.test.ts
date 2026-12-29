// Rendered tests start Chrome one way: apps/web/test/chrome-probe.ts. A `chrome --dump-dom` of a test's
// own came back empty now and then, or was still starting when the suite's 20 s ended the test, and a
// release waited on it. The shared one starts Chrome again when it gave nothing, and keeps what it measured.
import { expect, test } from "bun:test";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const grep = async (what: string) => (await Bun.$`git -C ${ROOT} grep --untracked -lE -- ${what} -- ${"*.test.ts"} ${"*.test.tsx"}`.nothrow().text()).trim().split("\n").filter((f) => f && f !== "scripts/rendered.test.ts");

test("no test starts a headless Chrome of its own", async () => {
  // These read the flags Ducter's own browser is started with, or this rule's twin.
  const reads = ["packages/core/test/server-browser.test.ts", "scripts/chrome-keychain.test.ts"];
  expect((await grep("--dump-dom|--virtual-time-budget|--headless=(new|old)")).filter((f) => !reads.includes(f))).toEqual([]);
});

test("a test that measures in Chrome is a `rendered` one: it has the time Chrome takes", async () => {
  const bad: string[] = [];
  const files = await grep("chrome-probe.ts");
  expect(files.length).toBeGreaterThan(40);
  for (const f of files) {
    const s = await Bun.file(join(ROOT, f)).text();
    // The file cut at its tests and its own functions: one that opens Chrome makes its callers rendered too.
    const parts = [...s.matchAll(/^(?:[ \t]*(test|it|rendered)\b|(?:async )?(?:function|const) (\w+))/gm)].map((m, i, all) => ({ m, text: s.slice(m.index + m[0].length, all[i + 1]?.index) }));
    const opens = new Set(["withChrome", "drawn"]);
    const does = (text: string) => [...text.matchAll(/\b(\w+)(?:<[^>\n]*>)?\(/g)].some((c) => opens.has(c[1]!));
    for (let had = 0; had !== opens.size; ) {
      had = opens.size;
      for (const p of parts) if (p.m[2] && does(p.text)) opens.add(p.m[2]);
    }
    for (const p of parts) if (p.m[1] && p.m[1] !== "rendered" && does(p.text)) bad.push(`${f}:${s.slice(0, p.m.index).split("\n").length}`);
  }
  expect(bad).toEqual([]);
});
