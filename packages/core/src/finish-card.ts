// D-PENDING-FIN: the one way `pr_finish` is ever kept. The person says it; the partner names the owners or
// repositories in their words, and a card goes up whose scope this file writes, never the model. Their own tap on
// that card's Go keeps exactly what it said. No words, no other card and no relayed yes keeps it.
import { words, type Bodies, type LangTag, type LogEvent, type StandingView } from "@ducter/protocol";
import type { LogStore } from "@ducter/protocol/src/internal.ts";
import { channelOf, DEFAULT_PARTNER } from "@ducter/protocol/src/partners.ts";
import type { StandingStore } from "./standing.ts";

const CARD = {
  zh: {
    ask: "以后 {where} 里你自己的 PR 由我收尾，不再问你？\n\n我会发 /lgtm；没有自动合并的仓库，我直接合并。\n\n只限你或你的任务开的 PR，而且另一个任务独立复查过当前提交并通过，检查全绿，没人要求等。\n\n草稿、别人的 PR、发版和部署，照旧问你。每一个都记在「替你做过的」里，随时能在设置里收回。",
    go: "以后不用问我", hold: "先不要", join: "、",
  },
  en: {
    ask: "Finish your own pull requests in {where} from now on, without asking you?\n\nI post /lgtm. Where the repository has no auto-merge, I merge directly.\n\nOnly ones you or your tasks opened, once another task has independently reviewed the present commit and passed it, every check is green and nobody asks to wait.\n\nDrafts, other people's pull requests, releases and deployments still ask you. Each one is in Done for you, and you can take this back in Settings any time.",
    go: "Don't ask me again", hold: "Not now", join: ", ",
  },
};
/** A Go given right before Ducter stopped is kept at the next start; an older one was, or was taken back since. */
const REPLAY_MS = 24 * 3_600_000;

/** Whole owners or repositories, each said by its whole name; undefined when one isn't. */
export function ownersIn(orgs: readonly string[], said: string): string[] | undefined {
  const all = [...new Set(orgs.map((x) => x.trim().toLowerCase().replace(/^@|^(?:https:\/\/)?github\.com\/|\/+$/g, "")))];
  const named = (x: string) => {
    if (!/^[\w.-]+(\/[\w.-]+)?$/.test(x)) return false;
    // `acme` is not in "acme-corp", "acme.dev" or "acme/app": that names only the repository.
    return new RegExp(`(?<![\\w./-])${x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w/-]|\\.\\w)`, "iu").test(said.replace(/https:\/\/github\.com\/|github\.com\//gi, " "));
  };
  return all.length && all.every(named) ? all : undefined;
}

export interface FinishCard {
  /** Puts the card up (or finds the one that is up already). Undefined: the words don't name one of them whole. */
  ask(a: { orgs: readonly string[]; said: string; persona?: string; seq?: number }): { orgs: string[]; already?: true } | undefined;
  stop(): void;
}

export function createFinishCard(o: { log: LogStore; standing: Pick<StandingStore, "keepFinish" | "list">; open: () => Bodies["decision"][]; lang: () => LangTag | undefined; now?: () => number; kept?: (s: StandingView) => void }): FinishCard {
  const cardOf = (id: string) => o.log.read({ kinds: ["decision"], text: id, limit: 50 }).find((e) => (e.body as Bodies["decision"]).decisionId === id && e.origin === "partner")?.body as Bodies["decision"] | undefined;
  const heard = (e: LogEvent) => {
    const r = e.body as Bodies["decision_resolved"];
    if (r.option !== "go" || r.by !== "user" || r.relayed || e.origin !== "user") return;
    const f = cardOf(r.decisionId)?.finish;
    if (!f) return;
    const s = o.standing.keepFinish({ card: r.decisionId, orgs: f.orgs, quote: f.said, at: e.ts, ...(f.seq !== undefined ? { seq: f.seq } : {}) });
    if (s) o.kept?.(s);
  };
  const since = (o.now ?? Date.now)() - REPLAY_MS;
  for (const e of o.log.read({ kinds: ["decision_resolved"], limit: 2000 })) if (Date.parse(e.ts) > since) heard(e);
  const off = o.log.subscribe((e: LogEvent) => void (e.kind === "decision_resolved" && heard(e)));
  return {
    ask(a) {
      const orgs = ownersIn(a.orgs, a.said);
      if (!orgs) return undefined;
      const same = (x: readonly string[] | undefined) => x?.length === orgs.length && orgs.every((y) => x.includes(y));
      if (o.open().some((d) => same(d.finish?.orgs))) return { orgs, already: true };
      const w = words(CARD, o.lang());
      const persona = a.persona && a.persona !== DEFAULT_PARTNER ? a.persona : undefined;
      o.log.append({
        stream: channelOf(persona), origin: "partner", kind: "decision", ...(persona ? { persona } : {}),
        body: { decisionId: `d_${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`, question: w.ask.replace("{where}", () => orgs.join(w.join)), goLabel: w.go, holdLabel: w.hold, defaultOption: "hold", reversible: false, finish: { orgs, said: a.said, ...(a.seq !== undefined ? { seq: a.seq } : {}) } },
      });
      return { orgs };
    },
    stop: off,
  };
}
