// D1180: what a file is, before it is opened, worked out once by the home and asked for by its card:
// GET /media/<id>?k=&look=1. A page (HTML) is a picture of itself, a change is the files it touches, an
// archive is what's inside. The clients only draw it, the same on the web, the phone and the Mac; an
// older home answers with the file itself, which is no look (the card stays plain, never a page's code).
import type { MediaRef } from "./media.ts";

export interface ChangedFile {
  path: string;
  add: number;
  del: number;
}

export type FileLook =
  | { kind: "page"; pic?: Pick<MediaRef, "id" | "type" | "bytes" | "w" | "h" | "k">; title?: string; lines?: string[] }
  | { kind: "changes"; files: ChangedFile[]; n: number; add: number; del: number }
  | { kind: "archive"; files: { path: string; bytes: number }[]; n: number }
  | { kind: "none" };

/** How many files a look names (a card shows the first few, the viewer all of these). */
export const LOOK_FILES = 200;

const extIs = (name: string | undefined, re: RegExp) => re.test(name ?? "");

/** Which files have a look the home works out. */
export function lookKind(m: Pick<MediaRef, "type" | "name">): "page" | "changes" | "archive" | undefined {
  if (m.type === "text/html") return "page";
  if (m.type === "text/plain" && extIs(m.name, /\.(diff|patch)$/i)) return "changes";
  if (m.type === "application/zip" && (!m.name || extIs(m.name, /\.zip$/i))) return "archive";
  return undefined;
}

/** The files a unified diff touches, each with its lines added and removed; undefined when it isn't one. */
export function diffLook(text: string): Extract<FileLook, { kind: "changes" }> | undefined {
  const files: ChangedFile[] = [];
  let now: ChangedFile | undefined;
  let from = "";
  let git = false; // the file came from a "diff --git" line: its ---/+++ say the same file again
  let old = 0;
  let neu = 0;
  const clean = (s: string) => s.replace(/\t.*$/, "").replace(/^"|"$/g, "").replace(/^[ab]\//, "").trim();
  const open = (path: string) => files.push((now = { path, add: 0, del: 0 }));
  for (const l of text.split(/\r?\n/)) {
    if (old > 0 || neu > 0) {
      const c = l[0];
      if (c === "+") neu--, now && now.add++;
      else if (c === "-") old--, now && now.del++;
      else if (c !== "\\") old--, neu--;
      continue;
    }
    const g = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/.exec(l);
    if (g) {
      open(clean(g[2]!));
      git = true;
      continue;
    }
    if (l.startsWith("--- ")) {
      from = clean(l.slice(4));
      continue;
    }
    if (l.startsWith("+++ ")) {
      const to = clean(l.slice(4));
      const path = to === "/dev/null" ? from : to;
      if (git && now) now.path = path;
      else open(path);
      git = false;
      continue;
    }
    const h = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(l);
    if (h && now) (old = h[1] === undefined ? 1 : Number(h[1])), (neu = h[2] === undefined ? 1 : Number(h[2]));
  }
  if (!files.length) return undefined;
  const sum = (k: "add" | "del") => files.reduce((n, f) => n + f[k], 0);
  return { kind: "changes", files: files.slice(0, LOOK_FILES), n: files.length, add: sum("add"), del: sum("del") };
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", middot: "\u00b7" };
const words = (s: string) =>
  s
    .replace(/<\/?(?:a|abbr|b|code|em|i|mark|small|span|strong|sub|sup|u)\b[^>]*>/gi, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] !== "#") return ENTITY[e.toLowerCase()] ?? all;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
const short = (s: string) => ([...s].length > 200 ? [...s].slice(0, 200).join("") : s);

/** A page in words, for a home with no browser to draw it: its title and its first lines, never its code. */
export function pageWords(html: string, max = 3): { title?: string; lines: string[] } {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|svg|noscript|template)\b[^>]*>[\s\S]*?(<\/\1\s*>|$)/gi, " ");
  const first = (re: RegExp) => short(words(re.exec(body)?.[1] ?? ""));
  const title = first(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i) || first(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  const lines: string[] = [];
  for (const m of body.matchAll(/<(p|li|h2|h3|blockquote)\b[^>]*>([\s\S]*?)(?=<\/\1\s*>|<(?:p|li|h[1-6]|div|section|table)\b)/gi)) {
    const w = short(words(m[2]!));
    if (w && w !== title) lines.push(w);
    if (lines.length >= max) break;
  }
  return { ...(title ? { title } : {}), lines };
}

/** What a home answered, checked: anything else (an older home sends the file) is no look. */
export function readLook(v: unknown): FileLook {
  const o = v as { kind?: unknown; files?: unknown } | null;
  if (o && typeof o === "object") {
    if (o.kind === "page") return o as FileLook;
    if ((o.kind === "changes" || o.kind === "archive") && Array.isArray(o.files) && o.files.length) return o as FileLook;
  }
  return { kind: "none" };
}
