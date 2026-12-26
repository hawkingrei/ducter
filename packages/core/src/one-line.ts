// The one short line a cheap model answers with (a round's, a task report's). Its words are the answer, with or
// without the JSON around them: hel, 2026-12-26, two answers in three came as the plain line, were thrown away,
// asked for twice more, and the person was left with the report's own words.
const LINE_MAX = 140;

/** Every complete `{...}` in an answer, outermost only, in the order they appear (D519). */
function jsonObjects(text: string): string[] {
  const out: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"' && depth) inString = true;
    else if (c === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (c === "}" && depth) {
      depth--;
      if (depth === 0 && start >= 0) out.push(text.slice(start, i + 1));
    }
  }
  return out;
}

/** A model sometimes puts a raw newline or tab inside its JSON string; make just those legal. */
function legalJsonStrings(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const c of text) {
    if (inString) {
      if (escaped) {
        out += c;
        escaped = false;
      } else if (c === "\\") {
        out += c;
        escaped = true;
      } else if (c === '"') {
        out += c;
        inString = false;
      } else if (c === "\n") out += "\\n";
      else if (c === "\r") out += "\\r";
      else if (c === "\t") out += "\\t";
      else out += c;
    } else {
      out += c;
      if (c === '"') inString = true;
    }
  }
  return out;
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, LINE_MAX) : "");

/**
 * The line in an answer: the last JSON object that carries one, whatever stands around it; with no JSON at all,
 * the answer itself when it is one line of a line's length. Anything else is no line, never a guess.
 */
export function oneLineOf(text: string): string {
  for (const raw of jsonObjects(text).reverse()) {
    for (const candidate of [raw, legalJsonStrings(raw)]) {
      try {
        const l = clean((JSON.parse(candidate) as { line?: unknown }).line);
        if (l) return l;
      } catch {
        // try the relaxed form, then an earlier object
      }
    }
  }
  const bare = text.trim();
  return bare.length <= LINE_MAX && !/\n|[{}]|^\[|^```/.test(bare) ? clean(bare) : "";
}
