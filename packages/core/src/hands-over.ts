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

/** One hand-off often gives several pull requests; its record's item is only the first. */
export function handsOver(h: HandoffBody, repo: string, n: string): boolean {
  if (h.item.kind === "pr" && h.item.ref.toLowerCase() === `${repo}#${n}`.toLowerCase()) return true;
  return [h.said, ...(h.adds ?? []).map((a) => a.text)].some((x) => namesPr(x, repo, n));
}
