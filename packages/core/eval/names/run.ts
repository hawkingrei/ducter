// D1226: can a person tell which row is which? A cheap model writes a name for each made-up task
// (cases.ts), as task_open would; naive readers then look for one task at a time in a list cut at the width
// the sidebar really has: the old titles against the names. Costs about $0.6 on haiku for everything.
//   bun packages/core/eval/names/run.ts write            the names, by each wording (results/names.json)
//   bun packages/core/eval/names/run.ts read [cond…]     the readers, on what is written (results/read.json)
//   bun packages/core/eval/names/run.ts marks            which rows only check other work, and whose (results/marks.json)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nameWidth } from "@ducter/protocol/src/names.ts";
import { cleanName, sameName, TASK_NAME_FIELD, TASK_NAME_MAX } from "@ducter/protocol/src/task-name.ts";
import { namesPrompt, readRows } from "../../src/task-names.ts";
import { LISTS, MARKS, type NameCase, type NameList } from "./cases.ts";

const DIR = join(import.meta.dir, "results");
mkdirSync(DIR, { recursive: true });
const MODEL = process.env.NAMES_MODEL ?? "haiku";

let cost = 0;
async function ask(system: string, prompt: string): Promise<string> {
  for (let n = 0; ; n++) {
    const p = Bun.spawn(["claude", "-p", "--model", MODEL, "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--tools", "", "--output-format", "json", "--system-prompt", system], { stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe", cwd: DIR });
    const out = await new Response(p.stdout).text();
    await p.exited;
    try {
      const j = JSON.parse(out) as { result?: string; total_cost_usd?: number; is_error?: boolean };
      cost += j.total_cost_usd ?? 0;
      if (j.result && !j.is_error) return j.result;
    } catch {}
    if (n >= 2) throw new Error(`claude: ${out.slice(0, 300) || (await new Response(p.stderr).text()).slice(0, 300)}`);
  }
}
const json = <T>(s: string): T | undefined => {
  const m = /\{[\s\S]*\}/.exec(s);
  try {
    return m ? (JSON.parse(m[0]) as T) : undefined;
  } catch {
    return undefined;
  }
};
/** Two at a time: this Mac is shared. */
async function each<T>(xs: T[], fn: (x: T) => Promise<void>) {
  const q = [...xs];
  await Promise.all([0, 1].map(async () => {
    for (let x = q.shift(); x !== undefined; x = q.shift()) await fn(x);
  }));
}

const BATCH = "You answer with one JSON object and nothing else. You never use tools.";

// ---------- the names ----------

/** The wordings tried for the field. */
export const WORDINGS: Record<string, string> = {
  thing: 'What lists call it: the thing it is about, first, and nothing every other row also says (the product, "fix", "review"). At most 8 Han characters or 18 letters. A PR or issue number only when nothing else tells it apart, never first.',
  talk: "Its name in lists: the few words the user would use for it tomorrow, talking to a friend who knows the project. At most 8 Han characters or 18 letters.",
  apart: "What lists call it, at most 8 Han characters or 18 letters: only what sets this task apart from the others under way. Read their names first; if yours could be mistaken for one, say the part that differs. The thing itself, not the action, the product or a number.",
  noun: "What its row in a narrow list says, at most 8 Han characters or 18 letters: the thing itself, as the user would call it (what is broken, being made or looked for), not what is done to it, and not the product other rows are about too. A number only if nothing else tells it apart.",
  shared: 'The name its row shows in a narrow list, at most 8 Han characters or 18 letters: the thing it is about, as the user would call it (what is broken, being made or looked for). Not what is done to it (fix, review, polish), and never the product or project the other rows are about too. Two about one thing: the part that differs. A PR or issue number only when nothing else tells it apart, never first.',
  plain: 'The name its row shows in a narrow list: 2 or 3 words, at most 8 Han characters or 18 letters. The thing it is about, as the user would call it (what is broken, being made or looked for). Leave out the name of the product or project it is in, and what is done to it (fix, review, polish). Two about one thing: the part that differs. A PR or issue number only when nothing else tells it apart, never first.',
  shipped: TASK_NAME_FIELD, // with two examples; the shortest, and never with the product
};

type Names = Record<string, Record<string, string>>; // wording -> "<list>:<id>" -> name
async function write() {
  const file = join(DIR, "names.json");
  const names: Names = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Names) : {};
  // The doors with no partner in them: core's own call, a list at once (task-names.ts).
  await each(LISTS.filter((l) => l.tasks.some((x) => !x.checks && names.batch?.[`${l.id}:${x.id}`] === undefined)), async (l) => {
    const list = l.tasks.filter((x) => !x.checks);
    const got = readRows(await ask(BATCH, namesPrompt(list, [])), list, []) ?? new Map();
    for (const x of list) (names.batch ??= {})[`${l.id}:${x.id}`] = got.get(x.id)?.name ?? "";
    console.log("batch", l.id, list.map((x) => got.get(x.id)?.name).join(" | "));
    writeFileSync(file, JSON.stringify(names, null, 2));
  });
  const jobs = Object.keys(WORDINGS).flatMap((w) => LISTS.map((l) => ({ w, l })));
  await each(jobs, async ({ w, l }) => {
    const has = (names[w] ??= {});
    // One task at a time, each told what the ones before it are called: as a day opens them.
    for (const x of l.tasks.filter((x) => !x.checks)) {
      const key = `${l.id}:${x.id}`;
      if (has[key]) continue;
      const others = l.tasks.flatMap((y) => (has[`${l.id}:${y.id}`] ? [has[`${l.id}:${y.id}`]!] : []));
      const a = json<{ name?: string }>(await ask(`You open tasks for a user. For the task given, write one field, "name". ${WORDINGS[w]} In ${l.lang === "zh" ? "Chinese" : "English"}, the user's language. Answer with JSON only: {"name": "..."}`, `The user said: ${x.said}\nIts title: ${x.title}\n<tasks> now, as lists call them: ${others.join(", ") || "(none)"}`));
      has[key] = a?.name?.trim() ?? "";
    }
    writeFileSync(file, JSON.stringify(names, null, 2));
    console.log(w, l.id, l.tasks.filter((x) => !x.checks).map((x) => has[`${l.id}:${x.id}`]).join(" | "));
  });
  for (const [w, of] of Object.entries(names)) {
    const v = Object.values(of);
    const same = LISTS.reduce((n, l) => n + ((xs) => xs.length - new Set(xs).size)(l.tasks.filter((x) => !x.checks).map((x) => of[`${l.id}:${x.id}`])), 0);
    console.log(`${w}: ${v.length} names, ${v.filter((x) => nameWidth(x) > TASK_NAME_MAX).length} over ${TASK_NAME_MAX} columns, ${v.filter((x) => !x).length} empty, ${Object.entries(of).filter(([k, x]) => !cleanName(x, LISTS.find((l) => k.startsWith(`${l.id}:`))!.tasks.find((t) => k.endsWith(`:${t.id}`))!.title)).length} refused by code, ${same} twice in a list, ${v.filter((x) => /orchard/i.test(x)).length} with the product`);
  }
  return names;
}

// ---------- which rows only check other work ----------

/** Three times each, on ids as opaque as real ones and in a shuffled order. What counts: a check that says so,
 *  work never called a check, and above all a review never put under the wrong work. */
async function marks() {
  const n = { checks: 0, said: 0, kind: 0, works: 0, wrongAs: 0, known: 0, ofRight: 0, ofWrong: 0, ofNone: 0, unsure: 0, guessed: 0, noAnswer: 0 };
  const wrong: string[] = [];
  const missed: string[] = [];
  const by: Record<string, string> = {};
  await each(MARKS.flatMap((m) => [0, 1, 2].map((k) => ({ m, k }))), async ({ m, k }) => {
    const all = [...m.rows, ...(m.others ?? [])];
    const real = new Map(all.map((x) => [x.id, `t_${Bun.hash(`${k}${x.id}`).toString(36).slice(0, 8)}`]));
    const mix = <T extends { id: string }>(xs: T[]) => xs.map((x) => ({ ...x, id: real.get(x.id)! })).sort((a, b) => (a.id < b.id ? -1 : 1));
    const list = mix(m.rows.map((x) => ({ id: x.id, title: x.title, ...(x.name ? { name: x.name } : {}) })));
    const others = mix(m.others ?? []);
    const got = readRows(await ask(BATCH, namesPrompt(list, others)), list, others);
    if (!got) return void n.noAnswer++;
    let right = 0;
    for (const x of m.rows) {
      const g = got.get(real.get(x.id)!);
      const of = all.find((y) => real.get(y.id) === g?.of)?.id;
      if (!x.as) (n.works++, g?.as && (n.wrongAs++, wrong.push(`${m.id}: work "${x.title}" said ${g.as}`)));
      else (n.checks++, g?.as ? n.said++ : missed.push(`${m.id}: "${x.title}"`), g?.as === x.as && n.kind++);
      if (x.of) (n.known++, of === x.of ? n.ofRight++ : of ? (n.ofWrong++, wrong.push(`${m.id}: "${x.title}" under "${all.find((y) => y.id === of)!.title}"`)) : n.ofNone++);
      else if (x.as) (n.unsure++, of && (n.guessed++, wrong.push(`${m.id}: "${x.title}" guessed "${all.find((y) => y.id === of)!.title}"`)));
      if (!!g?.as === !!x.as && of === x.of) right++;
    }
    by[m.id] = `${by[m.id] ? `${by[m.id]}, ` : ""}${right}/${m.rows.length}`;
  });
  writeFileSync(join(DIR, "marks.json"), `${JSON.stringify({ model: MODEL, ...n, by, wrong: wrong.sort(), missed: missed.sort() }, null, 2)}\n`);
  console.log(n, by, wrong.join("\n"));
}

// ---------- the readers ----------

const cut = (s: string, max: number) => {
  if (nameWidth(s) <= max) return s;
  let out = "";
  for (const ch of s) {
    if (nameWidth(out + ch) > max - 1) break;
    out += ch;
  }
  return `${out}…`;
};
const ROLE = { zh: { review: "复审", test: "实测" }, en: { review: "Review", test: "Test" } };
/** A row as the sidebar draws it. `columns`: what its title has room for. */
function rowsOf(l: NameList, cond: string, names: Names): string[] {
  const [what, columns] = cond.split("@") as [string, string];
  if (what === "titles") return l.tasks.map((x) => cut(x.title, Number(columns)));
  // What code refuses (too wide, the wrong language) leaves the title, as on a home before core's call.
  // "shipped" is the whole path: a name code refuses, or one another task has already, is core's list call's to give.
  const own = (x: NameCase, w: string) => cleanName(names[w]![`${l.id}:${x.id}`], x.title);
  const first = (x: NameCase) => l.tasks.find((y) => !y.checks && sameName(own(y, what) ?? y.title, own(x, what) ?? x.title)) === x;
  const nameOf = (x: NameCase) => (what === "shipped" && !(own(x, what) && first(x)) ? own(x, "batch") : own(x, what)) ?? x.title;
  return l.tasks.map((x) => {
    const work = x.checks ? l.tasks.find((y) => y.id === x.checks!.task)! : x;
    const role = x.checks ? `  ${ROLE[l.lang][x.checks.as]}` : "";
    return cut(nameOf(work), Number(columns) - nameWidth(role)) + role;
  });
}

interface Read {
  cond: string;
  key: string;
  right: boolean;
  could: number;
  /** The right row was not among the ones that seemed possible. */
  missed: boolean;
}
async function read(conds: string[]) {
  const names = JSON.parse(readFileSync(join(DIR, "names.json"), "utf8")) as Names;
  const file = join(DIR, "read.json");
  const all: Read[] = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Read[]) : [];
  const jobs = conds.flatMap((cond) => LISTS.flatMap((l) => l.tasks.map((x, i) => ({ cond, l, x, i })))).filter((j) => !all.some((r) => r.cond === j.cond && r.key === `${j.l.id}:${j.x.id}`));
  await each(jobs, async ({ cond, l, x, i }) => {
    const rows = rowsOf(l, cond, names);
    const a = json<{ row?: number; could?: number[] }>(await ask(
      'You glance at the left column of an app: a numbered list of work under way, each row cut off where the column ends ("…"). You are told which one the person wants. Say the one row you would press, and every row that could be the one as far as the visible words tell (at least that one; when the words are cut off before they say, list all that fit). Answer with JSON only: {"row": 3, "could": [3, 7]}',
      `${rows.map((r, n) => `${n + 1}. ${r}`).join("\n")}\n\nThe person wants: ${x.ask}`,
    ));
    const could = [...new Set([...(a?.could ?? []), ...(a?.row ? [a.row] : [])])];
    all.push({ cond, key: `${l.id}:${x.id}`, right: a?.row === i + 1, could: could.length, missed: !could.includes(i + 1) });
    if (all.length % 20 === 0) writeFileSync(file, JSON.stringify(all));
  });
  writeFileSync(file, JSON.stringify(all));
  const line = (rs: Read[]) => `${rs.filter((r) => r.right).length}/${rs.length} right, ${(rs.reduce((n, r) => n + r.could, 0) / (rs.length || 1)).toFixed(2)} seem possible`;
  for (const cond of [...new Set(all.map((r) => r.cond))]) {
    const rs = all.filter((r) => r.cond === cond);
    const checks = new Set(LISTS.flatMap((l) => l.tasks.filter((x) => x.checks).map((x) => `${l.id}:${x.id}`)));
    console.log(`${cond}: ${line(rs)}  [reviews and tests: ${line(rs.filter((r) => checks.has(r.key)))}]  ${LISTS.map((l) => `${l.id} ${line(rs.filter((r) => r.key.startsWith(`${l.id}:`)))}`).join("; ")}`);
  }
}

if (import.meta.main) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === "write") await write();
  else if (what === "read") await read(rest.length ? rest : ["titles@26", "titles@20", ...["batch", ...Object.keys(WORDINGS)].map((w) => `${w}@20`)]);
  else if (what === "marks") await marks();
  else console.log("write | read [cond…] | marks");
  console.log(`$${cost.toFixed(2)}`);
}
