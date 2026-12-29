// D1120, D1222: was this pull request reviewed? By record: another task than the one that wrote it says,
// in its own words, that it reviewed the commit the pull request has now. Whether that review passed is
// meaning, so a model reads it (ready-go.ts's readyJudge). One answer for the places that rest on
// it: an Auto's reviewed pull requests leaving draft (D1120) and a covered step (ask-door.ts).
// Finishing one (D-PENDING-FIN, pr-finish.ts) can't be undone, so it asks more of the reviewer: `independentReview`.
import type { Bodies, HandoffBody, LogEvent } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { prIdentity } from "@ducter/protocol/src/owned.ts";
import { toolPushes } from "@ducter/protocol/src/pushes.ts";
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

/** Did it push, by its own record? Undefined: its record holds no work at all, or a command that wasn't kept whole (one from before the runner noted it). */
function pushed(log: LogStore, id: string): boolean | undefined {
  let known = false;
  let unsure = false;
  for (const e of log.read({ stream: `task:${id}`, kinds: ["task_event"], limit: Number.MAX_SAFE_INTEGER })) {
    const b = e.body as Bodies["task_event"];
    if ((b.raw as { kind?: string } | undefined)?.kind === "sub_pushed") return true; // a subagent of its own did
    if (!b.tool) continue;
    known = true;
    const p = toolPushes(b.tool);
    if (p === "yes") return true;
    if (p === "cut") unsure = true;
  }
  if (log.read({ stream: "asks", kinds: ["ask_read"], text: id, limit: 500 }).some((e) => ((b) => b.taskId === id && b.done && (b.acts ?? []).some((a) => a === "push_own_branch" || a === "open_pr"))(e.body as Bodies["ask_read"]))) return true;
  return known && !unsure ? false : undefined;
}

/** What another task than the reviewer says about it as it is now. */
export interface TaskWords {
  taskId: string;
  part: "wrote it, or looks after it" | "was given it" | "spoke of it";
  /** Each with when it was said, oldest first. */
  words: { at: string; text: string }[];
  /** Its silence isn't enough: it was given it to review, or it spoke after the review passed. The reading has to clear it by name. */
  must: boolean;
  title: string;
  /** It hasn't ended. */
  live: boolean;
  /** It was given it, and hasn't said what came of that: still under way, or it ended without a word. `asked`: what it was given. */
  quiet?: "going" | "ended";
  asked?: string;
}

export interface Independent extends Reviewed {
  /** How it was given the pull request, in the giver's words. */
  handed: string;
  /** Every other task's words about the pull request as it is now. */
  others: TaskWords[];
}

/**
 * The latest review of `pr` at `head` that is independent by record. Its task was given this very pull request
 * (a hand-off from another task here, or the brief it was opened with, naming it with its repository); before that it
 * never spoke of it; it never looked after it; it isn't the one whose branch it is or who opened it; it never pushed; and
 * it neither goes on from a task that did nor was gone on from by one. Whether it was given it to review, and whether the
 * review passed, are words: a model reads them. With it comes what every other task says of the pull request as it is now
 * (`since`: when its head was written): the writer's own words, other reviewers', and whoever spoke later; and every
 * task that was given it and hasn't said what came of that.
 */
export function independentReview(o: ReviewDeps, pr: string, head: string, branch: string, now?: Bodies["report"], since?: string): Independent | undefined {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(pr);
  if (!m || !/^[0-9a-f]{40}$/.test(head) || !branch) return undefined;
  const [, repo, n] = m as unknown as [string, string, string];
  const { log } = o;
  const named = (x: string) => x.toLowerCase().includes(head.slice(0, 7));
  const spoke = log.read({ kinds: ["report", "checkpoint"], text: n, limit: Number.MAX_SAFE_INTEGER }).filter((e) => prNumbersIn(say(e)).includes(n));
  const openOf = (id: string) => log.read({ stream: `task:${id}`, kinds: ["task_open"], fromSeq: 0, limit: Number.MAX_SAFE_INTEGER });
  const opened = new Set(log.read({ kinds: ["job_status"], text: "open_pr", limit: Number.MAX_SAFE_INTEGER }).map((e) => e.body as Bodies["job_status"]).filter((b) => b.act === "open_pr" && b.taskId && (b.ref ?? "").toLowerCase().endsWith(`/${repo.toLowerCase()}/pull/${n}`)).map((b) => b.taskId!));
  const owns = log.read({ kinds: ["checkpoint"], text: '"owns"', limit: Number.MAX_SAFE_INTEGER }).filter((e) => (e.body as Bodies["checkpoint"]).owns?.some((x) => prIdentity(x)?.toLowerCase() === pr.toLowerCase()));

  /** When it was given this pull request, and how. */
  const given = (id: string): { at: string; seq?: number; said: string } | undefined => {
    const h = o.handoffs().filter((x) => x.taskId === id && !!x.from.task && x.from.task !== id && !x.outside?.length && !["returned", "declined", "withdrawn", "unclaimed"].includes(x.state) && handsOver(x, repo, n)).sort((a, b) => a.givenAt.localeCompare(b.givenAt))[0];
    if (h) return { at: h.givenAt, said: [h.said, h.ask, ...(h.adds ?? []).map((a) => a.text)].filter(Boolean).join("\n") };
    const e = openOf(id)[0];
    const b = e?.body as Bodies["task_open"] | undefined;
    return e && b && namesPr(b.brief, repo, n) ? { at: e.ts, seq: e.seq, said: b.brief } : undefined;
  };
  const before = (id: string, g: { at: string; seq?: number }) => spoke.some((e) => taskOf(e) === id && (g.seq === undefined ? e.ts < g.at : e.seq < g.seq));
  /** Wrote to it, or looks after it, as far as the record can tell. */
  const wrote = (id: string) => opened.has(id) || owns.some((e) => taskOf(e) === id) || o.branchOf(id) === branch || pushed(log, id) === true;
  const kin = (id: string): string[] => {
    const all = log.read({ kinds: ["task_open"], fromSeq: 0, limit: Number.MAX_SAFE_INTEGER }).map((e) => e.body as Bodies["task_open"]);
    const links = all.flatMap((b) => [b.from, b.replaces, ...all.filter((x) => b.outside && x.taskId !== b.taskId && x.outside?.sessionId === b.outside.sessionId).map((x) => x.taskId)].filter((x): x is string => !!x).map((x) => [b.taskId, x] as const));
    const seen = new Set([id]);
    for (const x of seen) for (const [a, b] of links) if (a === x) seen.add(b); else if (b === x) seen.add(a);
    seen.delete(id);
    return [...seen];
  };

  const ids = [...new Set([...spoke.filter((e) => named(say(e))).map(taskOf), ...(now && prNumbersIn(sayReport(now)).includes(n) && named(sayReport(now)) ? [now.taskId] : [])])].reverse();
  for (const by of ids) {
    const h = given(by);
    if (!h || before(by, h) || wrote(by) || pushed(log, by) !== false || kin(by).some((k) => wrote(k) || before(k, h))) continue;
    const reviews = wordsOnPr(o, by, n, now?.taskId === by ? now : undefined);
    if (reviews.length) return { by, reviews, handed: h.said, others: others(by, h.at) };
  }
  return undefined;

  function others(by: string, givenAt: string): TaskWords[] {
    // Every task with a link to it that code knows, and every one that ever named its number.
    const ids = new Set([...spoke.map(taskOf), ...opened, ...owns.map(taskOf), ...o.handoffs().filter((h) => handsOver(h, repo, n)).flatMap((h) => [h.taskId, h.from.task]).filter((x): x is string => !!x)]);
    const all = [...ids].flatMap((id) => log.read({ stream: `task:${id}`, kinds: ["report", "checkpoint"], limit: Number.MAX_SAFE_INTEGER, fromSeq: 0 })).sort((a, b) => a.seq - b.seq);
    const reviewedAt = all.filter((e) => taskOf(e) === by && prNumbersIn(say(e)).includes(n) && named(say(e))).at(-1)?.seq ?? Infinity;
    // Words are about it as it is now when they name its commit, or came since that was written; GitHub's time not known, since anyone named it.
    const from = all.find((e) => prNumbersIn(say(e)).includes(n) && named(say(e)))?.seq ?? Infinity;
    const isNow = (e: LogEvent) => named(say(e)) || (since ? e.ts >= since : e.seq >= from);
    const out = new Map<string, Pick<TaskWords, "taskId" | "part" | "words" | "must"> & { last: number }>();
    const parts = new Map<string, TaskWords["part"] | undefined>();
    const part = (id: string): TaskWords["part"] | undefined => {
      if (!parts.has(id)) parts.set(id, opened.has(id) || owns.some((e) => taskOf(e) === id) || o.branchOf(id) === branch ? "wrote it, or looks after it" : asked(id).length || o.handoffs().some((h) => h.taskId === id && handsOver(h, repo, n)) ? "was given it" : undefined);
      return parts.get(id);
    };
    /** It names it, or by a bare number that isn't known to be another repository's. */
    const names = (id: string, text: string, its = o.repoOf?.(id)?.toLowerCase()) => namesPr(text, repo, n) || (mayNamePr(text, repo, n) && (!its || its === repo.toLowerCase()));
    /** Each time it was given this pull request, whatever for: its brief, a hand-off it holds or held, words said to it. */
    const asks = new Map<string, { at: string; text: string }[]>();
    function asked(id: string): { at: string; text: string }[] {
      if (!asks.has(id))
        asks.set(id, [
          ...openOf(id).slice(0, 1).map((e) => ({ at: e.ts, text: ((b) => `${b.title}\n${b.brief}`)(e.body as Bodies["task_open"]) })).filter((x) => names(id, x.text)),
          ...o.handoffs().filter((h) => h.taskId === id && !["returned", "declined", "withdrawn", "settled"].includes(h.state) && handsOver(h, repo, n)).map((h) => ({ at: [h.givenAt, ...(h.adds ?? []).map((a) => a.at)].sort().at(-1)!, text: [h.said, h.ask, ...(h.adds ?? []).map((a) => a.text)].filter(Boolean).join("\n") })),
          ...log.read({ stream: `task:${id}`, kinds: ["task_event"], text: '"role":"user"', limit: Number.MAX_SAFE_INTEGER }).map((e) => ({ at: e.ts, b: e.body as Bodies["task_event"] })).filter(({ b }) => (b.from === "user" || b.conversation || b.once) && !(b.raw as { answer?: boolean } | undefined)?.answer && names(id, b.text ?? "")).map(({ at, b }) => ({ at, text: b.text! })),
        ].sort((a, b) => a.at.localeCompare(b.at)));
      return asks.get(id)!;
    }
    /** Said of it: it names it, or it is a task of this one, and names no other. */
    const about = (id: string, text: string) => {
      const p = part(id);
      return namesPr(text, repo, n) || (p ? mayNamePr(text, repo, n) || !prNumbersIn(text).length : names(id, text));
    };
    const add = (id: string, x: { at: string; text: string }, seq: number) => {
      const p = part(id);
      if (!about(id, x.text)) return;
      const had = out.get(id) ?? { taskId: id, part: p ?? "spoke of it", words: [], must: p === "was given it", last: 0 };
      had.words.push(x);
      had.last = seq;
      out.set(id, had);
    };
    for (const e of all) if (taskOf(e) !== by && isNow(e)) add(taskOf(e), { at: e.ts, text: say(e) }, e.seq);
    if (now && now.taskId !== by) add(now.taskId, { at: "now", text: sayReport(now) }, Infinity);
    // What a hand-off came to, in its taker's words, is its word too.
    const fromAt = all.find((e) => e.seq === from)?.ts ?? "~";
    for (const h of o.handoffs()) {
      const text = h.state === "done" ? h.outcome : h.state === "returned" || h.state === "declined" ? h.why : undefined;
      if (text && h.taskId && h.taskId !== by && handsOver(h, repo, n) && (named(text) || h.at >= (since ?? fromAt)) && !out.get(h.taskId)?.words.some((w) => w.text.includes(text))) add(h.taskId, { at: h.at, text }, 0);
    }

    // Who was given it and hasn't said what came of that. Silence is no pass: one under way is waited for.
    const title = (id: string) => o.titleOf?.(id) ?? (openOf(id)[0]?.body as Bodies["task_open"] | undefined)?.title ?? id;
    const state = (id: string) => ((e) => ({ at: e?.ts ?? "", is: (e?.body as Bodies["task_state"] | undefined)?.attention ?? "working" }))(log.read({ stream: `task:${id}`, kinds: ["task_state"], limit: 1 })[0]);
    const ENDED = ["done", "done_claimed", "failed"];
    const done = [...out.values()].map(({ last, ...t }): TaskWords => ({ ...t, must: t.must || last > reviewedAt, title: title(t.taskId), live: ![...ENDED, "dropped", "superseded"].includes(state(t.taskId).is) }));
    const briefed = log.read({ kinds: ["task_open"], text: n, fromSeq: 0, limit: Number.MAX_SAFE_INTEGER }).map(taskOf);
    for (const id of new Set([...ids, ...briefed, ...(o.going?.() ?? [])])) {
      const last = asked(id).at(-1);
      const s = state(id);
      if (!last || part(id) !== "was given it" || s.is === "dropped" || s.is === "superseded") continue; // taken off it: nobody waits for that
      const said = [...log.read({ stream: `task:${id}`, kinds: ["report", "checkpoint"], fromSeq: 0, limit: Number.MAX_SAFE_INTEGER }).map((e) => ({ at: e.ts, text: say(e) })), ...(now?.taskId === id ? [{ at: "now", text: sayReport(now) }] : [])].filter((x) => about(id, x.text));
      const since1 = said.filter((x) => x.at === "now" || x.at >= last.at);
      const ended = ENDED.includes(s.is);
      // One under way whose words were all about an earlier commit may be about to look again: its last ones are shown.
      if (ended ? since1.length || givenAt > s.at : since1.length && (id === by || out.has(id))) continue;
      const had = done.find((t) => t.taskId === id);
      const quiet: Partial<TaskWords> = { must: true, quiet: ended ? "ended" : "going", asked: last.text };
      if (had) Object.assign(had, quiet);
      else done.push({ taskId: id, part: "was given it", words: said.slice(-2), title: title(id), live: !ended, must: true, ...quiet });
    }
    // Given to one of the person's helpers, and no task of it has taken it yet.
    for (const h of o.handoffs())
      if (!h.taskId && (h.state === "given" || h.state === "unclaimed") && handsOver(h, repo, n) && !(h.state === "unclaimed" && givenAt > h.at))
        done.push({ taskId: h.handoffId, part: "was given it", words: [], title: h.to?.name ?? "", live: h.state === "given", must: true, quiet: h.state === "given" ? "going" : "ended", asked: [h.said, h.ask].filter(Boolean).join("\n") });
    return done;
  }
}
