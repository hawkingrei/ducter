// D1125, D-PENDING-FIN: does a hand-off give this pull request? Shared by an Auto's reviewed pull requests leaving
// draft (ready-go.ts) and by who counts as an independent reviewer (pr-reviewed.ts).
import type { HandoffBody } from "@ducter/protocol";

/** Named with its repository (`mem#12`, `o/mem#12`, its link): a bare number could be another repository's. */
export function namesPr(text: string, repo: string, n: string): boolean {
  const [owner, name] = repo.split("/").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) as [string, string];
  return new RegExp(`(?<![\\w./-])(?:${owner}/)?${name}#${n}(?!\\d)|github\\.com/${owner}/${name}/pull/${n}(?!\\d)`, "i").test(text);
}

/** Named, or by a bare number that no other repository's name stands before. */
export function mayNamePr(text: string, repo: string, n: string): boolean {
  return namesPr(text, repo, n) || [...text.matchAll(new RegExp(`([\\w./-]*)#${n}(?!\\d)`, "g"))].some((m) => /^(pr|pull|mr|issue)?$/i.test(m[1]!));
}

/** What one pull request may be called by. */
export interface PrNames { pr: string; branch?: string; title?: string; commits?: readonly string[] }
/**
 * Whether a text may be about it: its number however it is written ("PR 41", "41 号", "＃41"), one of its commits, its branch or its
 * title. It chooses what is read, so it only errs towards more: the one number left out is one written as another repository's.
 */
export function mayMean(x: PrNames): (text: string) => boolean {
  const [repo, n] = x.pr.toLowerCase().split("#") as [string, string];
  const [owner, name] = repo.split("/") as [string, string];
  const number = new RegExp(`(?<!\\d|\\d[.:,])${n}(?!\\d|[.:,]\\d|%|[a-z])`);
  const others = /(?<![\w.-])([\w.-]+\/)?([\w.-]+)(?:#|\/pull\/)\d+/g;
  const parts = [x.branch, x.title, ...(x.commits ?? []).map((c) => c.slice(0, 7))].flatMap((s) => (s?.trim() ? [s.trim().normalize("NFKC").toLowerCase()] : []));
  return (text) => {
    const t = (/[^\x00-\x7f]/.test(text) ? text.normalize("NFKC") : text).toLowerCase();
    if (parts.some((p) => t.includes(p))) return true;
    return t.includes(n) && number.test(t.replace(others, (m, o: string | undefined, r: string) => (/^(pr|pull|mr|issue)$/.test(r) || (r === name && (!o || o === `${owner}/`)) ? m : " ")));
  };
}

/** One hand-off often gives several pull requests; its record's item is only the first. */
export function handsOver(h: HandoffBody, repo: string, n: string): boolean {
  if (h.item.kind === "pr" && h.item.ref.toLowerCase() === `${repo}#${n}`.toLowerCase()) return true;
  return [h.said, ...(h.adds ?? []).map((a) => a.text)].some((x) => namesPr(x, repo, n));
}
