// D-PENDING-NAME: what lists call a task, and what it is to the work it is about. A list shows the name and
// this one small word; the whole title is one hover (the tooltip) or one press (the opened task) away.
// The Mac's views/taskname.go says the same.
import { A } from "./app.ts";
import { clock, day } from "./format.ts";
import { title, type Task } from "./store.ts";

/** Its name: the person's, else the one it was given, else its title. */
export const nameOf = (x: Task) => x.card?.mark?.name || x.card?.name || title(x);

/** The whole line that says the work, for a tooltip: under a name of the person's, the title it had. */
export const wholeTitle = (x: Task) => x.card?.original || x.open?.title || title(x);

/** The word beside the name: 复审 / Review, 实测 / Test (numbered from the second on), or an Auto's round by when it ran. */
export function roleWord(x: Task, now = Date.now()): string {
  const r = x.card?.role;
  if (!r) return "";
  if (r.as === "round") return A.L.t("task.role.round", day(A.L, r.at, now) === day(A.L, new Date(now).toISOString(), now) ? clock(r.at) : day(A.L, r.at, now));
  const word = A.L.t(`task.role.${r.as}`);
  return r.n ? A.L.t("task.role.nth", word, r.n) : word;
}

/** The name and its word as one string: a menu's line, a label, a toast. */
export const nameWords = (x: Task) => ((w) => (w ? A.L.t("task.role.of", nameOf(x), w) : nameOf(x)))(roleWord(x));

/** The word beside a name: small, muted and never cut. */
export const RoleWord = ({ word }: { word?: string }) => (word ? <span class="t-role">{word}</span> : null);
