// D1180: what a file is before it is opened, worked out by the home for its card.
import { afterEach, expect, test } from "bun:test";
import { diffLook, lookKind, pageWords, readLook, type MediaRef } from "@ducter/protocol";
import { createLooks, zipLook } from "../src/media-look.ts";
import { createMediaStore } from "../src/media.ts";
import { webp } from "./fixtures-media.ts";
import { tempDir } from "./helpers.ts";

let stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops.reverse()) s();
  stops = [];
});
const enc = (s: string) => new TextEncoder().encode(s);

/** A stored (uncompressed) zip of these files. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc(name);
    const d = enc(text);
    const local = new Uint8Array(30 + n.length + d.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true), lv.setUint32(18, d.length, true), lv.setUint32(22, d.length, true), lv.setUint16(26, n.length, true);
    local.set(n, 30), local.set(d, 30 + n.length);
    const c = new Uint8Array(46 + n.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true), cv.setUint32(20, d.length, true), cv.setUint32(24, d.length, true), cv.setUint16(28, n.length, true), cv.setUint32(42, at, true);
    c.set(n, 46);
    parts.push(local), central.push(c);
    at += local.length;
  }
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true), ev.setUint16(8, central.length, true), ev.setUint16(10, central.length, true);
  ev.setUint32(12, central.reduce((n, c) => n + c.length, 0), true), ev.setUint32(16, at, true);
  return new Uint8Array(Buffer.concat([...parts, ...central, end]));
}

const PATCH = `commit 1
diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@
 one
--- not a header, a line taken away
+two
+++ nor this
 three
diff --git a/old.md b/old.md
deleted file mode 100644
--- a/old.md
+++ /dev/null
@@ -1 +0,0 @@
-gone
diff --git a/pic.png b/pic.png
Binary files a/pic.png and b/pic.png differ
`;

test("a change is its files with their lines, whatever the lines look like", () => {
  expect(diffLook(PATCH)).toEqual({ kind: "changes", n: 3, add: 2, del: 2, files: [{ path: "src/a.ts", add: 2, del: 1 }, { path: "old.md", add: 0, del: 1 }, { path: "pic.png", add: 0, del: 0 }] });
  expect(diffLook("--- a.txt\t2026\n+++ b.txt\t2026\n@@ -1 +1 @@\n-x\n+y\n")).toMatchObject({ n: 1, files: [{ path: "b.txt", add: 1, del: 1 }] });
  expect(diffLook("just some notes\n- a list\n+ more")).toBeUndefined();
});

test("a page's words are never its code, and an older home's answer is no look", () => {
  expect(pageWords(`<!-- x --><title>Tab</title><style>p{}</style><h1>Q3 &amp; Q4</h1><script>const p="<p>no</p>"</script><p>First <b>line</b>.</p><li>Second</li>`)).toEqual({ title: "Q3 & Q4", lines: ["First line.", "Second"] });
  expect(lookKind({ type: "text/html", name: "a.html" })).toBe("page");
  expect(lookKind({ type: "text/plain", name: "a.ts" })).toBeUndefined();
  expect(lookKind({ type: "application/zip", name: "a.docx" })).toBeUndefined();
  expect(readLook({ hello: 1 })).toEqual({ kind: "none" });
  expect(readLook({ kind: "archive", files: [] })).toEqual({ kind: "none" });
});

test("an archive is what's inside, folders and system litter left out", () => {
  expect(zipLook(zip({ "a/": "", "a/report.md": "hello", "__MACOSX/a/._report.md": "x", "b.csv": "1,2" }))).toEqual({ kind: "archive", n: 2, files: [{ path: "a/report.md", bytes: 5 }, { path: "b.csv", bytes: 3 }] });
  expect(zipLook(enc("not a zip at all, only words, long enough to look"))).toBeUndefined();
});

function looks(o: { shoot?: () => Promise<Uint8Array | undefined>; free?: number; chrome?: string | null }) {
  const t = tempDir();
  stops.push(t.cleanup);
  const store = createMediaStore(t.dir);
  let shots = 0;
  const make = () =>
    createLooks({
      dir: store.dir, put: (b) => store.put(b), get: (id) => store.get(id), memFree: () => o.free,
      ...(o.chrome === null ? {} : { chrome: () => "/chrome" }),
      shoot: async () => (shots++, o.shoot ? o.shoot() : webp(720, 446)),
    });
  const page = store.put(enc("<html><h1>Plan</h1><p>Do it.</p></html>"), { name: "plan.html", files: true } as never);
  return { store, make, page, shots: () => shots, ask: (l: ReturnType<typeof make>, m: MediaRef = page) => l.look(m, store.path(m.id)!) };
}

test("a page is drawn once: two cards, then a home started again, share one picture", async () => {
  const w = looks({});
  const l = w.make();
  const [a, b] = await Promise.all([w.ask(l), w.ask(l)]);
  expect(a).toEqual(b);
  expect(a).toMatchObject({ kind: "page", pic: { type: "image/webp", w: 720, h: 446 } });
  expect(await w.ask(w.make())).toMatchObject({ kind: "page", pic: { w: 720 } });
  expect(w.shots()).toBe(1);
});

test("no browser, no room or a page that draws nothing: its words; room back, it is drawn", async () => {
  const words = { kind: "page", title: "Plan", lines: ["Do it."] } as never;
  const none = looks({ chrome: null });
  expect(await none.ask(none.make())).toEqual(words);
  const blank = looks({ shoot: async () => undefined });
  const bl = blank.make();
  expect(await blank.ask(bl)).toEqual(words);
  expect(await blank.ask(bl)).toEqual(words);
  expect(blank.shots()).toBe(1); // not tried at each look
  const o = { free: 100 * 1024 * 1024 };
  const low = looks(o);
  const ll = low.make();
  expect(await low.ask(ll)).toEqual(words);
  expect(low.shots()).toBe(0);
  o.free = 4e9;
  expect(await low.ask(ll)).toMatchObject({ pic: { w: 720 } });
});

test("the home answers a card with the look, only with the file's key", async () => {
  const t = tempDir();
  stops.push(t.cleanup);
  const store = createMediaStore(t.dir);
  const m = store.put(enc(PATCH), { name: "fix.patch", files: true } as never);
  const get = async (k: string) => {
    const u = new URL(`http://home/media/${m.id}?k=${k}&look=1`);
    return (await store.serve(new Request(u), u)) as Response;
  };
  const ok = await get(m.k);
  expect(ok.headers.get("content-type")).toContain("application/json");
  expect(await ok.json()).toMatchObject({ kind: "changes", n: 3 });
  expect((await get("wrong")).status).toBeGreaterThanOrEqual(400);
});
