// D1174: what each task's scratch folder on this computer holds: its size, and the big files outside any
// working copy or build folder (built programs, disk images: 158 of haswell's 283 GB on 2026-12-26, which no
// rule reached, since nothing on disk says whether a file can be made again). Reads only.
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

export const BIG_FILE = 50 * 1024 * 1024;
const TOP = 60;
const DEPTH = 7;
const SKIP = new Set([".git", "node_modules", "target", ".next"]);

export interface BigFile {
  /** From the task's scratch folder. */
  path: string;
  bytes: number;
  idleMs: number;
}
export interface ScratchSize {
  task: string;
  bytes: number;
  /** The biggest first, at most sixty. */
  big: BigFile[];
}

async function sizes(root: string, names: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < names.length; i += 200) {
    const p = Bun.spawn(["du", "-sk", ...names.slice(i, i + 200)], { cwd: root, stdin: "ignore", stdout: "pipe", stderr: "ignore", env: { ...process.env, LC_ALL: "C" } });
    const timer = setTimeout(() => p.kill(), 10 * 60_000);
    for (const l of (await new Response(p.stdout).text()).split("\n")) {
      const m = /^(\d+)\s+(.+)$/.exec(l);
      if (m) out.set(m[2]!, Number(m[1]) * 1024);
    }
    clearTimeout(timer);
  }
  return out;
}

async function bigFiles(dir: string, now: number): Promise<BigFile[]> {
  const out: BigFile[] = [];
  const walk = async (d: string, rel: string, depth: number): Promise<void> => {
    const es = await readdir(d, { withFileTypes: true }).catch(() => []);
    if (depth > 0 && es.some((e) => e.name === ".git" || e.name === "CACHEDIR.TAG")) return;
    for (const e of es) {
      const at = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (depth < DEPTH && !SKIP.has(e.name)) await walk(join(d, e.name), at, depth + 1);
      } else if (e.isFile()) {
        const s = await lstat(join(d, e.name)).catch(() => undefined);
        const bytes = s ? Math.min(s.size, s.blocks * 512) : 0;
        if (s && bytes >= BIG_FILE) out.push({ path: at, bytes, idleMs: Math.max(0, now - s.mtimeMs) });
      }
    }
  };
  await walk(dir, "", 0);
  return out.sort((a, b) => b.bytes - a.bytes).slice(0, TOP);
}

/** Every task's scratch here of at least `min` bytes, the biggest first. */
export async function scratchSizes(dataDir: string, min: number, now = Date.now()): Promise<ScratchSize[]> {
  if (process.platform === "win32") return []; // no du
  const root = join(dataDir, "scratch");
  const names = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && /^[A-Za-z0-9_-]+$/.test(e.name) && !e.name.startsWith("-")).map((e) => e.name);
  if (!names.length) return [];
  const out: ScratchSize[] = [];
  for (const [task, bytes] of await sizes(root, names)) if (bytes >= min) out.push({ task, bytes, big: await bigFiles(join(root, task), now) });
  return out.sort((a, b) => b.bytes - a.bytes);
}

const gb = (n: number) => `${(n / 1024 ** 3).toFixed(n < 10 * 1024 ** 3 ? 1 : 0)} GB`;
/** What a task hears before its next words, when its scratch has grown big: it alone knows what it still needs. */
export function scratchNote(s: ScratchSize, on: string, free?: number): string {
  const top = s.big.slice(0, 6).map((f) => `${f.path} ${gb(f.bytes)}, ${Math.round(f.idleMs / 3600_000)} h old`);
  return `[Ducter] Your scratch folder on ${on} holds ${gb(s.bytes)}${free !== undefined ? `, and that disk has ${gb(free)} left` : ""}.${top.length ? ` The biggest files outside your working copies: ${top.join("; ")}.` : ""} Delete what this work no longer needs (builds and images a newer one replaced, copies you can make again), and from here on reuse or replace one file rather than keep one per round. Keep whatever the user was given or still has to see. This needs no reply and no mention to the user.`;
}
