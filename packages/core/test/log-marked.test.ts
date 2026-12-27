import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLog, type SqliteLog } from "../src/log.ts";

// D1178: what a start looks for among the task events comes from an index of just the marked ones.
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const at = () => {
  const d = mkdtempSync(join(tmpdir(), "log-marked-"));
  dirs.push(d);
  return join(d, "l.db");
};
const ev = (log: SqliteLog, task: string, raw: Record<string, unknown>) =>
  log.append({ stream: `task:${task}`, origin: "task", kind: "task_event", body: { taskId: task, role: "system", raw } as never }).seq;
const all = { fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["task_event"] as ["task_event"] };
const seqs = (evs: { seq: number }[]) => evs.map((e) => e.seq);

test("marked reads give the same events, in order, across tasks, and later ones too", () => {
  const log = openLog({ path: at(), persona: "p" });
  const a = ev(log, "a", { sessionId: "s1" });
  ev(log, "a", { note: "sessionId in words only" });
  const b = ev(log, "b", { compaction_ended: 1 });
  const r = ev(log, "b", { tool: "mcp__ducter__review_report" });
  const other = ev(log, "b", { unlisted: true });
  expect(seqs(log.read({ ...all, has: ["sessionId", "compaction_ended"] }))).toEqual([a, b]);
  expect(seqs(log.read({ ...all, has: ["sessionId"] }))).toEqual([a]);
  expect(seqs(log.read({ ...all, text: "review_report" }))).toEqual([r]);
  // A key the index doesn't hold is still found, by the walk.
  expect(seqs(log.read({ ...all, has: ["unlisted"] }))).toEqual([other]);
  expect(seqs(log.read({ ...all, has: ["sessionId", "unlisted"] }))).toEqual([a, other]);
  expect(seqs(log.read({ ...all, text: "unlisted" }))).toEqual([other]);
  const c = ev(log, "c", { sessionId: "s2" });
  expect(seqs(log.read({ ...all, has: ["sessionId"] }))).toEqual([a, c]);
  expect(seqs(log.read({ limit: 1, kinds: ["task_event"], has: ["sessionId"] }))).toEqual([c]);
  log.close();
});

test("a Log written before the index, or with an older one, gets this version's on open", () => {
  const path = at();
  const log = openLog({ path, persona: "p" });
  const a = ev(log, "a", { sessionId: "s1" });
  const b = ev(log, "a", { settled: { state: "merged" } });
  log.close();
  const sqlOf = () => {
    const db = new Database(path);
    const sql = (db.query("SELECT sql FROM sqlite_master WHERE name = 'events_marked'").get() as { sql: string } | null)?.sql;
    db.close();
    return sql;
  };
  const want = sqlOf();
  expect(want).toContain("review_report");
  for (const old of ["", "CREATE INDEX events_marked ON events(seq) WHERE kind = 'task_event' AND instr(body, 'sessionId') > 0"]) {
    const db = new Database(path);
    db.exec(`DROP INDEX events_marked; ${old}`);
    db.close();
    const again = openLog({ path, persona: "p" });
    expect(seqs(again.read({ ...all, has: ["sessionId", "settled"] }))).toEqual([a, b]);
    again.close();
    expect(sqlOf()).toBe(want);
  }
});
