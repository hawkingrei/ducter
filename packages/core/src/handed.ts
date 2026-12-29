// D1225: which task handed something to which (pass_on, bring-files.ts), read from the one line such a
// hand-over leaves in the task that got it. A task's stream is read once, when first asked about, then kept as it grows.
import type { Bodies, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";

/** How every hand-over from a task begins. */
export const fromTaskHead = (by: { taskId: string; title: string }) => `From the task "${by.title}" (${by.taskId}), ${MARK}.`;
const MARK = "which works for the same person";
const LATELY_MS = 24 * 3_600_000;

export function createHanded(log: LogStore, now: () => number) {
  /** to -> from -> the last one, and to's last report. */
  const got = new Map<string, Map<string, { seq: number; at: number }>>();
  const note = (m: Map<string, { seq: number; at: number }>, e: LogEvent) => {
    const b = e.body as Bodies["task_event"];
    if (b.role !== "user" || b.from !== "ducter") return;
    const from = new RegExp(`^From the task "[\\s\\S]*?" \\(([^()\\s]+)\\), ${MARK}\\.`).exec(String(b.text ?? ""))?.[1];
    if (from) m.set(from, { seq: e.seq, at: Date.parse(e.ts) });
  };
  const of = (to: string) => {
    let m = got.get(to);
    if (m) return m;
    got.set(to, (m = new Map()));
    for (const e of log.read({ stream: `task:${to}`, kinds: ["task_event"], text: MARK, limit: 50 })) note(m, e);
    return m;
  };
  const stop = log.subscribe((e) => {
    if (e.kind !== "task_event") return;
    const m = got.get((e.body as { taskId: string }).taskId);
    if (m) note(m, e);
  });
  return {
    /** The one handed the other something in the last day, either way. */
    lately: (a: string, b: string) => [of(a).get(b), of(b).get(a)].some((x) => !!x && now() - x.at < LATELY_MS),
    /** `to` has something of `from`'s and hasn't reported since. */
    unanswered: (from: string, to: string) => ((x) => !!x && now() - x.at < LATELY_MS && !log.read({ stream: `task:${to}`, kinds: ["report"], limit: 1 }).some((e) => e.seq > x.seq))(of(to).get(from)),
    stop,
  };
}
