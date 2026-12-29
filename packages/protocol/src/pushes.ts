// D-PENDING-FIN: did this tool call send commits to GitHub, or change a branch there some other way? Read from the
// command a shell really runs (its words, its quotes, its heredocs), never from the text around it: a search for
// "git push", a path called push.ts or a prompt that forbids pushing is no push. Who reviewed a pull request without
// writing to it rests on this (core/src/pr-reviewed.ts), so the runner notes it while the call is still whole.

/** cut: the rest of the call isn't there, so nobody can say. */
export type Pushes = "yes" | "no" | "cut";

/** One simple command: its words, unquoted, and what is fed to it. */
interface Cmd {
  words: string[];
  /** Its heredocs' bodies. */
  fed: string[];
}

/** The commands a shell text runs, with those inside $(…), `…` and <(…). `open`: it ends inside something. */
function commands(src: string): { cmds: Cmd[]; open: boolean } {
  const cmds: Cmd[] = [];
  let open = false;
  let cur: Cmd = { words: [], fed: [] };
  let word: string | undefined;
  const docs: { end: string; tabs: boolean; to: Cmd }[] = [];
  const put = (s: string) => void (word = (word ?? "") + s);
  const endWord = () => {
    if (word !== undefined) cur.words.push(word);
    word = undefined;
  };
  const endCmd = () => {
    endWord();
    if (cur.words.length || cur.fed.length) cmds.push(cur);
    cur = { words: [], fed: [] };
  };
  const inner = (text: string) => {
    const r = commands(text);
    cmds.push(...r.cmds);
    open ||= r.open;
  };
  /** From an opening "(" to the one that closes it; quotes inside count. */
  const paren = (from: number): number => {
    let depth = 0;
    for (let i = from; i < src.length; i++) {
      const c = src[i];
      if (c === "\\") i++;
      else if (c === "'") {
        const e = src.indexOf("'", i + 1);
        if (e < 0) return -1;
        i = e;
      } else if (c === "(") depth++;
      else if (c === ")" && --depth === 0) return i;
    }
    return -1;
  };
  const tick = (from: number): number => {
    for (let i = from; i < src.length; i++) if (src[i] === "\\") i++;
      else if (src[i] === "`") return i;
    return -1;
  };
  /** A $(…) or `…` at i: read as commands of its own. Returns where it ends. */
  const sub = (i: number): number => {
    const dollar = src[i] !== "`";
    const at = dollar ? src.indexOf("(", i) : i;
    const e = dollar ? paren(at) : tick(i + 1);
    inner(src.slice(at + 1, e < 0 ? undefined : e));
    if (e < 0) open = true;
    put("$()");
    return e < 0 ? src.length : e;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === "\\") {
      if (src[i + 1] !== "\n") put(src[i + 1] ?? "");
      i++;
    } else if (c === "'") {
      const e = src.indexOf("'", i + 1);
      put(src.slice(i + 1, e < 0 ? undefined : e));
      if (e < 0) return (open = true), endCmd(), { cmds, open };
      i = e;
    } else if (c === '"') {
      put("");
      for (i++; i < src.length && src[i] !== '"'; i++) {
        if (src[i] === "\\") put(src[++i] ?? "");
        else if ((src[i] === "$" && src[i + 1] === "(") || src[i] === "`") i = sub(i);
        else put(src[i]!);
      }
      if (i >= src.length) open = true;
    } else if ((c === "$" && src[i + 1] === "(") || c === "`") i = sub(i);
    else if ((c === "<" || c === ">") && src[i + 1] === "(") i = sub(i);
    else if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      const m = /^<<(-?)\s*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;|&()<>]+))/.exec(src.slice(i));
      if (!m) continue;
      endWord();
      docs.push({ end: m[2] ?? m[3] ?? m[4]!, tabs: m[1] === "-", to: cur });
      i += m[0].length - 1;
    } else if (c === "#" && word === undefined) {
      const e = src.indexOf("\n", i);
      if (e < 0) break;
      i = e - 1;
    } else if (c === "\n") {
      endCmd();
      for (const d of docs.splice(0)) {
        const body: string[] = [];
        for (;;) {
          if (i + 1 > src.length) {
            open = true;
            break;
          }
          const e = src.indexOf("\n", i + 1);
          const line = src.slice(i + 1, e < 0 ? undefined : e);
          i = e < 0 ? src.length : e;
          if ((d.tabs ? line.replace(/^\t+/, "") : line) === d.end) break;
          body.push(line);
        }
        d.to.fed.push(body.join("\n"));
      }
    } else if (";|&(){}".includes(c) && !(c === "&" && (src[i - 1] === ">" || src[i + 1] === ">")) && !((c === "{" || c === "}") && word !== undefined)) endCmd();
    else if (/\s/.test(c)) endWord();
    else put(c);
  }
  if (docs.length) open = true;
  endCmd();
  return { cmds, open };
}

/** Words that stand before the command they run, with how many of the words after them are theirs. */
const BEFORE = new Set(["sudo", "env", "command", "builtin", "exec", "time", "nohup", "nice", "stdbuf", "setsid", "caffeinate", "rtk", "proxy", "xargs", "if", "then", "elif", "else", "do", "while", "until", "!", "eval"]);
const SHELLS = /^(?:.*\/)?(?:ba|z|da|k|fi)?sh$/;
const CODE = /^(?:.*\/)?(?:python[\d.]*|node|bun|deno|ruby|perl|php|osascript)$/;
/** A program's own text that runs git push or writes to a branch: read loosely, since it is no shell. */
const CODE_PUSHES = /\bgit\b[\s"',\]\[]+(?:-C[\s"',]+\S+[\s"',]+)?push\b|createCommitOnBranch|updatePullRequestBranch/;
/** Global options of git that take the next word. */
const GIT_TAKES = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env", "--super-prefix"]);
/** Where a write to GitHub's API changes a branch. */
const API = /(?:^|\/)repos\/[^/\s]+\/[^/\s]+\/(?:contents\/|git\/(?:refs|commits|trees|blobs|tags)|merges\b|branches\/|pulls\/\d+\/(?:merge|update-branch)\b)/;
const MUTATIONS = /\b(?:createCommitOnBranch|updatePullRequestBranch|mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|updateRefs?|createRef|deleteRef|mergeBranch|createPullRequest|revertPullRequest)\b/;

function gitPushes(args: string[]): boolean {
  let alias = false;
  let i = 0;
  for (; i < args.length && args[i]!.startsWith("-"); i++) {
    if (GIT_TAKES.has(args[i]!)) alias ||= /^alias\..*push/.test(args[++i] ?? "");
    else alias ||= /alias\..*push/.test(args[i]!);
  }
  const rest = args.slice(i + 1);
  if (args[i] === "subtree") return rest.includes("push");
  return alias || ((args[i] === "push" || args[i] === "send-pack") && !rest.some((x) => x === "--dry-run" || x === "-n" || x === "--help" || x === "-h"));
}

function apiWrites(args: string[]): boolean {
  const text = args.join("\n");
  if (args.some((x) => /(?:^|\/)graphql$/.test(x))) return MUTATIONS.test(text);
  if (!args.some((x) => API.test(x))) return false;
  const how = args.map((x, i) => (x === "-X" || x === "--method" || x === "--request" ? args[i + 1] : /^(?:-X|--method=|--request=)(\w+)$/.exec(x)?.[1])).find(Boolean);
  return how ? !/^(?:GET|HEAD)$/i.test(how) : args.some((x) => /^(?:-f|-F|--field|--raw-field|--input|-d|--data|--data-\w+|--json|-T|--upload-file)(?:$|=|.)/.test(x) && !x.startsWith("--jq"));
}

function runs(c: Cmd, depth: number): boolean {
  let w = c.words;
  for (;;) {
    const a = w[0];
    if (a === undefined) return false;
    if (/^\w+\+?=/.test(a)) w = w.slice(1);
    else if (a === "timeout" || a === "gtimeout") {
      const n = w.findIndex((x, i) => i > 0 && /^\d/.test(x));
      w = w.slice(n < 0 ? 1 : n + 1);
    } else if (a === "eval") return pushesIn(w.slice(1).join(" "), depth + 1);
    else if (BEFORE.has(a)) {
      w = w.slice(1);
      while (w[0]?.startsWith("-")) w = w.slice(/^-[uInPLds]$/.test(w[0]) ? 2 : 1);
    } else break;
  }
  const [cmd, ...args] = w as [string, ...string[]];
  const name = cmd.split("/").at(-1)!;
  if (SHELLS.test(cmd)) {
    const at = args.findIndex((x) => /^-\w*c$/.test(x));
    return (at >= 0 && pushesIn(args[at + 1] ?? "", depth + 1)) || c.fed.some((x) => pushesIn(x, depth + 1));
  }
  if (CODE.test(cmd)) return [...args, ...c.fed].some((x) => CODE_PUSHES.test(x) || (MUTATIONS.test(x) && /mutation/.test(x)));
  if (name === "git") return gitPushes(args);
  if (name === "gh") {
    if (args[0] === "pr") return ["create", "merge", "update-branch", "revert"].includes(args.slice(1).find((x) => !x.startsWith("-")) ?? "");
    return (args[0] === "api" && apiWrites([...args.slice(1), ...c.fed])) || (args[0] === "repo" && args[1] === "sync");
  }
  if (name === "curl" || name === "http" || name === "wget") return apiWrites([...args.map((x) => x.replace(/^https?:\/\/api\.github\.com/, "")), ...c.fed]);
  if (["gt", "git-spice", "gs", "hub", "jj", "sl", "ghstack", "spr", "av"].includes(name)) return args.some((x) => x === "push" || x === "submit" || x === "land") || (name === "ghstack" && !args.length);
  // A command in a variable: what it is isn't known, what it is told is.
  return /^\$/.test(cmd) && args[0] === "push";
}

/** Whether a shell text ends inside something it opened (a quote, a heredoc). */
const endsInside = (text: string): boolean => commands(text).open;

/** Whether a shell text sends commits. */
export function pushesIn(text: string, depth = 0): boolean {
  if (depth > 6) return true;
  const { cmds } = commands(text);
  if (cmds.some((c) => runs(c, depth))) return true;
  // A script written here and run here.
  const runsFile = cmds.some((c) => SHELLS.test(c.words[0] ?? "") || /^(?:\.|source|chmod)$/.test(c.words[0] ?? "") || /^\.{0,2}\/.*/.test(c.words[0] ?? ""));
  return runsFile && cmds.some((c) => !SHELLS.test(c.words[0] ?? "") && c.fed.some((x) => pushesIn(x, depth + 1)));
}

const SHELL_TOOL = /bash|shell|exec|command|terminal|stdin/i;
/** A tool of GitHub's own (an MCP server's) that writes commits, a branch or a pull request's state of being merged. */
const TOOL_WRITES = /(?:push_files|create_or_update_file|delete_file|create_commit|(?:create|update|delete)_(?:ref|branch)|merge_pull_request|update_pull_request_branch|create_pull_request|update_file|git_push|\bpush)$/i;
const CUT = /\n…\[truncated \d+ chars\]\s*$/;

/** The command in what a tool was given: an object's, a list's words, or the JSON text of one, whole or cut. */
function commandIn(input: unknown): string | undefined {
  if (typeof input === "string") {
    const m = /"(?:command|cmd|script|chars|input)"\s*:\s*"/.exec(input);
    if (!/^\s*\{/.test(input) || !m) return input;
    const from = m.index + m[0].length;
    let out = "";
    for (let i = from; i < input.length && input[i] !== '"'; i++) {
      if (input[i] !== "\\") out += input[i];
      else {
        const e = input[++i];
        if (e === "u") (out += String.fromCharCode(parseInt(input.slice(i + 1, i + 5), 16) || 32)), (i += 4);
        else out += e === "n" ? "\n" : e === "t" ? "\t" : e === "r" ? "" : (e ?? "");
      }
    }
    return out;
  }
  const o = input as Record<string, unknown> | undefined;
  const c = o && (o.command ?? o.cmd ?? o.script ?? o.chars);
  if (Array.isArray(c)) return c.length === 3 && SHELLS.test(String(c[0])) ? String(c[2]) : c.map((x) => `'${String(x).replaceAll("'", `'\\''`)}'`).join(" ");
  return typeof c === "string" ? c : undefined;
}

/** One tool call. `pushes`: what the runner noted while it was whole. */
export function toolPushes(t: { name: string; input?: unknown; pushes?: boolean }): Pushes {
  if (t.pushes !== undefined) return t.pushes ? "yes" : "no";
  const mcp = t.name.startsWith("mcp__") || /github|gitlab|gitea/i.test(t.name);
  if (mcp && TOOL_WRITES.test(t.name)) return "yes";
  if (!SHELL_TOOL.test(t.name) || (mcp && !/(?:shell|exec|command|terminal|bash)/i.test(t.name))) return "no";
  const whole = commandIn(t.input);
  if (whole === undefined) return "no";
  const cut = typeof t.input === "string" && CUT.test(t.input);
  const text = whole.replace(CUT, "");
  if (pushesIn(text)) return "yes";
  // Cut off in the middle of a file it writes or a text it quotes, what is missing is that; cut off between commands, git may go on.
  return cut && /\bg(it|h)\b/.test(text) && !endsInside(text) ? "cut" : "no";
}
