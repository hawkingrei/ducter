// D1120, D1222: was this pull request reviewed? By record: another task than the one that wrote it says,
// in its own words, that it reviewed the commit the pull request has now. Whether that review passed is
// meaning, so a model reads it (ready-go.ts's readyJudge). One answer for the places that rest on
// it: an Auto's reviewed pull requests leaving draft (D1120) and a covered step (ask-door.ts).
// Finishing one (D-PENDING-FIN, pr-finish.ts) can't be undone, so it asks more of the reviewer: `independentReview`.
import type { Bodies, HandoffBody, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { prIdentity } from "@ducter/protocol/src/owned.ts";
import { prNumbersIn } from "./decisions.ts";
import { handsOver, mayNamePr, namesPr } from "./hands-over.ts";

/** Someone put it on hold: theirs to lift, so the person is asked. */
export const HOLD = /(^|\/)hold$/i;

const sayReport = (b: Bodies["report"]) => [b.summary, ...b.questions.map((q) => q.text), ...(b.evidence ?? []).map((e) => `${e.label} ${e.ref}`), ...(b.ui ?? []).map((u) => JSON.stringify(u))].join("\n");
const say = (e: LogEvent) => (e.kind === "report" ? sayReport(e.body as Bodies["report"]) : (e.body as Bodies["checkpoint"]).text);
const taskOf = (e: LogEvent) => e.stream.slice("task:".length);

/** What a task said about pull request n, latest six. */
export function wordsOnPr(o: { log: LogStore; handoffs: () => HandoffBody[] }, taskId: string, n: string, now?: Bodies["report"]): string[] {
  const past = o.log.read({ stream: `task:${taskId}`, fromSeq: 0, limit: Number.MAX_SAFE_INTEGER, kinds: ["report", "checkpoint"] }).map(say);
  // A task that was handed only this PR needn't name it each time.
  const only = o.handoffs().filter((h) => h.taskId === taskId).every((h) => h.item.ref.endsWith(`#${n}`));
  return [...past, ...(now ? [sayReport(now)] : [])].filter((x) => only || prNumbersIn(x).includes(n)).slice(-6);
}

export interface Reviewed {
  /** The task whose review it is. */
  by: string;
  reviews: string[];
}

/**
 * The latest review of `pr` at `head` by a task that didn't write it: a task that names the pull request
 * and that commit, and is neither the first to have spoken of the pull request nor the one whose branch
 * it is. Undefined: none by record. `now`: the report being sent, not in the Log yet.
 */
export function reviewOf(o: { log: LogStore; handoffs: () => HandoffBody[]; branchOf: (taskId: string) => string | undefined }, pr: string, head: string, branch: string | undefined, now?: Bodies["report"]): Reviewed | undefined {
  const m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(pr);
  if (!m || !/^[0-9a-f]{40}$/.test(head)) return undefined;
  const n = m[3]!;
  const spoke = o.log.read({ kinds: ["report", "checkpoint"], text: n, limit: 5000 }).filter((e) => prNumbersIn(say(e)).includes(n));
  const first = spoke[0] ? taskOf(spoke[0]) : undefined;
  const named = [...new Set([...spoke.filter((e) => say(e).toLowerCase().includes(head.slice(0, 7))).map(taskOf), ...(now && sayReport(now).toLowerCase().includes(head.slice(0, 7)) ? [now.taskId] : [])])];
  const by = named.filter((id) => id !== first && !(branch && o.branchOf(id) === branch)).at(-1);
  if (!by) return undefined;
  const reviews = wordsOnPr(o, by, n, now?.taskId === by ? now : undefined);
  return reviews.length ? { by, reviews } : undefined;
}

export interface ReviewDeps {
  log: LogStore;
  handoffs: () => HandoffBody[];
  branchOf: (taskId: string) => string | undefined;
  /** The repository a task's own bare numbers are about; undefined: not known. */
  repoOf?: (taskId: string) => string | undefined;
  /** The tasks that haven't ended: words said to one may have given it the pull request too. */
  going?: () => string[];
  titleOf?: (taskId: string) => string | undefined;
}

/** One line of a task's own, a report or a note of where it stands. `old`: from before the present commit was written. */
export interface Said { at: string; text: string; old?: true }
/** Another task than the reviewer with a part in it, and every word of it since it took that up. */
export interface TaskWords {
  taskId: string;
  title: string;
  part: "wrote it, or looks after it" | "was given it" | "spoke of it";
  words: Said[];
  /** It hasn't ended. */
  live: boolean;
  /** When it was last given it. */
  askedAt?: string;
  /** It was given it, and hasn't said a word since: still at work, or it ended without one. `asked`: what it was given. */
  quiet?: "going" | "ended";
  asked?: string;
}
export interface Independent {
  /** The task whose review it is, how it was given the pull request, and all it said since. */
  by: string;
  handed: string;
  reviews: Said[];
  others: TaskWords[];
  /** Where the one who took it up first began: what the person said since is about it, or may be. */
  from: { seq: number; at: string };
  /** Git's record doesn't show who made its commits: the tasks whose copies could still say. */
  unproven?: string[];
}

/**
 * The latest review of `pr` at `head` by another task than those behind it, by record. It was given this very pull request
 * (a hand-off, or the brief it was opened with, naming it with its repository) and hadn't spoken of it before; it doesn't look
 * after it, didn't open it, made none of its commits (`commits_made`: git's own word, noted where each task works), has work on its record, and
 * neither goes on from a task that did nor was gone on from by one. Whether that was a review, and whether it passed, are
 * words. Every word goes along, the reviewer's and that of every other task with a part in it, since each took it up;
 * code picks the tasks, never the words. `commits`: the pull request's own; `written`: when its head was.
 */
export function independentReview(o: ReviewDeps, pr: string, head: string, branch: string, now?: Bodies["report"], written?: string, commits: readonly string[] = [head]): Independent | undefined {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(pr);
  if (!m || !/^[0-9a-f]{40}$/.test(head) || !branch) return undefined;
  const [, repo, n] = m as unknown as [string, string, string];
  const { log } = o;
  const ALL = Number.MAX_SAFE_INTEGER;
  const memo = <T>(f: (id: string) => T) => ((had) => (id: string): T => (had.has(id) ? had.get(id)! : (had.set(id, f(id)), had.get(id)!)))(new Map<string, T>());
  const of = (id: string, kinds: LogEvent["kind"][]) => log.read({ stream: `task:${id}`, kinds, fromSeq: 0, limit: ALL });
  const opens = memo((id) => of(id, ["task_open"]).map((e) => ({ at: e.ts, seq: e.seq, b: e.body as Bodies["task_open"] })));
  const title = (id: string) => o.titleOf?.(id) ?? opens(id)[0]?.b.title ?? id;
  /** It names it, or by a bare number in a task that isn't known to be another repository's. */
  const names = (id: string, text: string) => namesPr(text, repo, n) || (mayNamePr(text, repo, n) && ((its) => !its || its === repo.toLowerCase())(o.repoOf?.(id)?.toLowerCase()));
  const has = (text: string) => text.toLowerCase().includes(head.slice(0, 7));

  const hands = o.handoffs().filter((h) => handsOver(h, repo, n));
  const spoke = [...log.read({ kinds: ["report", "checkpoint"], text: n, fromSeq: 0, limit: ALL }).map((e) => ({ id: taskOf(e), at: e.ts, seq: e.seq, text: say(e) })), ...(now ? [{ id: now.taskId, at: "now", seq: ALL, text: sayReport(now) }] : [])].filter((x) => names(x.id, x.text));
  const made = log.read({ kinds: ["commits_made"], fromSeq: 0, limit: ALL }).filter((e) => (e.body as Bodies["commits_made"]).commits.some((c) => commits.includes(c)));
  const madeBy = (c: string) => made.filter((e) => (e.body as Bodies["commits_made"]).commits.includes(c)).map(taskOf);
  const behind = new Set([
    ...made.map(taskOf),
    ...log.read({ kinds: ["job_status"], text: "open_pr", fromSeq: 0, limit: ALL }).map((e) => e.body as Bodies["job_status"]).filter((b) => b.act === "open_pr" && b.taskId && (b.ref ?? "").toLowerCase().endsWith(`/${repo.toLowerCase()}/pull/${n}`)).map((b) => b.taskId!),
    ...log.read({ kinds: ["checkpoint"], text: '"owns"', fromSeq: 0, limit: ALL }).filter((e) => (e.body as Bodies["checkpoint"]).owns?.some((x) => prIdentity(x)?.toLowerCase() === pr.toLowerCase())).map(taskOf),
    ...[...spoke.map((x) => x.id), ...hands.flatMap((h) => [h.taskId, h.from.task])].filter((id): id is string => !!id && o.branchOf(id) === branch),
  ]);
  const wrote = (id: string) => behind.has(id) || o.branchOf(id) === branch;

  /** Each time it was given this pull request, whatever for, oldest first: its brief, a hand-off, words said to it. */
  const asked = memo((id): { at: string; text: string; seq?: number; to?: true }[] => [
    ...opens(id).slice(0, 1).map(({ at, seq, b }) => ({ at, seq, text: `${b.title}\n${b.brief}`, ...(namesPr(b.brief, repo, n) ? { to: true as const } : {}) })).filter((x) => names(id, x.text)),
    ...hands.filter((h) => h.taskId === id && !["returned", "declined", "withdrawn", "unclaimed"].includes(h.state)).map((h) => ({ at: h.givenAt, text: [h.said, h.ask, ...(h.adds ?? []).map((a) => a.text)].filter(Boolean).join("\n"), ...(h.from.task && h.from.task !== id && !h.outside?.length ? { to: true as const } : {}) })),
    ...log.read({ stream: `task:${id}`, kinds: ["task_event"], text: '"role":"user"', limit: ALL }).map((e) => ({ at: e.ts, seq: e.seq, b: e.body as Bodies["task_event"] })).filter(({ b }) => (b.from === "user" || b.conversation || b.once) && !(b.raw as { answer?: boolean } | undefined)?.answer && names(id, b.text ?? "")).map(({ at, seq, b }) => ({ at, seq, text: b.text! })),
  ].sort((a, b) => a.at.localeCompare(b.at)));
  /** The tasks it goes on from, near and far, and the session it was taken over from. */
  const line = memo((id) => {
    const seen = new Set([id]);
    for (const x of seen) for (const { b } of opens(x)) for (const y of [b.from, b.replaces, b.outside && `session:${b.outside.sessionId}`]) if (y) seen.add(y);
    return seen;
  });
  const kin = (id: string) => [...behind].some((w) => [...line(id)].some((x) => line(w).has(x) && (x === w || x === id || x.startsWith("session:"))));
  const ended = (id: string) => ((e) => ({ at: e?.ts ?? "", is: (e?.body as Bodies["task_state"] | undefined)?.attention ?? "working" }))(log.read({ stream: `task:${id}`, kinds: ["task_state"], limit: 1 })[0]);
  /** Every word of it since it took this up, a hand-off's outcome in its taker's words too; of one with no part in it, those that name it. */
  const words = memo((id): Said[] => {
    const first = [asked(id)[0]?.at, spoke.find((x) => x.id === id)?.at, made.find((e) => taskOf(e) === id)?.ts].filter((x): x is string => !!x).sort()[0] ?? opens(id)[0]?.at ?? "";
    const all = [
      ...of(id, ["report", "checkpoint"]).map((e) => ({ at: e.ts, text: say(e) })),
      ...hands.filter((h) => h.taskId === id).flatMap((h) => ((t) => (t ? [{ at: h.at, text: t }] : []))(h.state === "done" ? h.outcome : h.state === "returned" || h.state === "declined" ? h.why : undefined)),
    ].filter((x) => x.at >= first && x.text.trim() && (asked(id).length || wrote(id) || names(id, x.text))).sort((a, b) => a.at.localeCompare(b.at));
    // Before or after the head: by GitHub's time; one that names the commit, and all after it, came after.
    const from = all.findIndex((x) => has(x.text));
    return [...all.map((x, i) => ({ ...x, ...((from < 0 || i < from) && written && x.at < written ? { old: true as const } : {}) })), ...(now?.taskId === id ? [{ at: "now", text: sayReport(now) }] : [])];
  });

  for (const by of [...new Set(spoke.filter((x) => has(x.text)).map((x) => x.id))].reverse()) {
    const h = asked(by).find((x) => x.to);
    if (!h || wrote(by) || kin(by) || !log.read({ stream: `task:${by}`, kinds: ["task_event"], text: '"tool"', limit: 1 }).length || spoke.some((x) => x.id === by && (h.seq === undefined ? x.at < h.at : x.seq < h.seq))) continue;
    const ids = new Set([...spoke.map((x) => x.id), ...behind, ...hands.flatMap((x) => [x.taskId, x.from.task]), ...log.read({ kinds: ["task_open"], text: n, fromSeq: 0, limit: ALL }).map(taskOf), ...(o.going?.() ?? [])].filter((x): x is string => !!x));
    const others: TaskWords[] = [];
    for (const id of ids) {
      const last = asked(id).at(-1);
      if (!last && !wrote(id) && !spoke.some((x) => x.id === id)) continue; // no part in it
      const s = ended(id);
      const over = ["done", "done_claimed", "failed"].includes(s.is);
      const off = s.is === "dropped" || s.is === "superseded"; // taken off it: nobody waits for that
      const quiet = last && !wrote(id) && !off && !words(id).some((x) => x.at === "now" || x.at >= last.at) && !(over && h.at > s.at) ? (over ? "ended" : "going") : undefined;
      if (id === by ? !quiet : !quiet && !words(id).length) continue;
      others.push({ taskId: id, title: title(id), part: wrote(id) ? "wrote it, or looks after it" : last ? "was given it" : "spoke of it", words: words(id), live: !over && !off, ...(last ? { askedAt: last.at } : {}), ...(quiet ? { quiet, asked: last!.text } : {}) });
    }
    // Given to one of the person's helpers, and no task of it has taken it yet.
    for (const x of hands)
      if (!x.taskId && (x.state === "given" || (x.state === "unclaimed" && h.at <= x.at)))
        others.push({ taskId: x.handoffId, title: x.to?.name ?? "", part: "was given it", words: [], live: x.state === "given", askedAt: x.givenAt, quiet: x.state === "given" ? "going" : "ended", asked: [x.said, x.ask].filter(Boolean).join("\n") });
    const looked = log.read({ stream: `task:${by}`, kinds: ["commits_made"], limit: 1 }).length > 0;
    const proven = madeBy(head).length > 0 && (looked || commits.every((c) => madeBy(c).length > 0));
    const first = [...behind].flatMap((id) => opens(id).slice(0, 1)).sort((a, b) => a.seq - b.seq)[0] ?? opens(by)[0];
    return { by, handed: h.text, reviews: words(by), others, from: first ? { seq: first.seq, at: first.at } : { seq: 0, at: h.at }, ...(proven ? {} : { unproven: [...new Set([...others.filter((t) => t.part !== "spoke of it").map((t) => t.taskId), by])] }) };
  }
  return undefined;
}
