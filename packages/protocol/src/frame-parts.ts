// D1175: a big frame travels in parts. One socket joins a computer to its home, and a socket delivers
// whole frames only: while a 34 MB answer (a 25 MB file, as base64) crossed a laptop's slow uplink,
// nothing else could arrive, not even a ping, so after 45 s each side called the other dead and cut
// the link, and with it the file, every time (research/327: 7 of the person's 8 Go's on hel).
//
// A frame over PART_SIZE is cut into parts; the other side says it has each one, and at most WINDOW
// of them are on their way. So a part is always arriving, small frames slip in between, and how long
// a file takes is only a matter of time. Order: what a session says and what it is asked keep their
// order (a frame behind a big one waits for it); an answer, a ping and a receipt depend on nothing
// before them and may overtake.
// Used only when the other side said it can (hello and welcome carry `parts`).

/** The version both sides must say before either sends parts. */
export const PARTS = 1;
/** Characters of JSON in one part. */
export const PART_SIZE = 256 * 1024;
/** Parts on their way at once (1 MB: under 45 s down to about 0.2 Mbit/s). */
export const WINDOW = 4;
/** The most one frame may add up to, joined: a file of 50 MB (BRING_LIMITS.bytes) as base64, with room. */
export const JOINED_MAX = 80 * 1024 * 1024;

type Frame = { t?: string; id?: unknown };
type Part = { t: "part"; f: number; i: number; of: number; d: string; re?: string | number };

/** Frames whose place among the others matters: a session's words, and what is asked of a computer. */
const ordered = (f: Frame) => f.t === "ev" || f.t === "end" || f.t === "perm" || f.t === "cdp" || f.t === "req";

export interface PartSender {
  /** Sends the frame, whole when it is small. */
  say(f: object): void;
  /** The other side has a part. */
  got(f: { f?: unknown }): void;
  /** The other side reads parts (its hello or welcome said so). */
  able(on: boolean): void;
  /** The socket is gone: nothing more is sent. */
  stop(): void;
}

export function createPartSender(send: (text: string) => void, o: { size?: number; window?: number } = {}): PartSender {
  const size = o.size ?? PART_SIZE;
  const window = o.window ?? WINDOW;
  type Item = { text: string; n: number; i: number; of: number; re?: string | number };
  const inOrder: Item[] = [];
  const answers: Item[] = [];
  let on = false;
  let flying = 0;
  let nextFrame = 0;
  let over = false;
  const pump = () => {
    while (!over && flying < window) {
      const q = inOrder.length ? inOrder : answers;
      const it = q[0];
      if (!it) return;
      if (it.of === 1) {
        // A small one that waited its turn behind a big one.
        q.shift();
        send(it.text);
        continue;
      }
      const part: Part = { t: "part", f: it.n, i: it.i, of: it.of, d: it.text.slice(it.i * size, (it.i + 1) * size), ...(it.re !== undefined ? { re: it.re } : {}) };
      if (++it.i >= it.of) q.shift();
      flying++;
      send(JSON.stringify(part));
    }
  };
  return {
    say(f) {
      if (over) return;
      const text = JSON.stringify(f);
      const line = ordered(f as Frame);
      const big = on && text.length > size;
      if (!big && !(line && inOrder.length)) return send(text);
      const { t, id } = f as Frame;
      (line ? inOrder : answers).push({ text, n: ++nextFrame, i: 0, of: big ? Math.ceil(text.length / size) : 1, ...(t === "res" && (typeof id === "string" || typeof id === "number") ? { re: id } : {}) });
      pump();
    },
    got() {
      if (flying) flying--;
      pump();
    },
    able: (x) => void (on = x),
    stop() {
      over = true;
      inOrder.length = answers.length = 0;
    },
  };
}

/** The receiving side: takes a parsed frame, answers each part, and gives back whole frames only. */
export function createPartJoiner(send: (f: object) => void) {
  const open = new Map<number, { parts: string[]; chars: number }>();
  return {
    /** A part (true): kept, and `whole` is the joined frame's text when it was the last. Anything else: false. */
    take(f: any): { part: boolean; whole?: string; re?: string | number } {
      if (f?.t !== "part" || typeof f.f !== "number" || typeof f.d !== "string") return { part: false };
      send({ t: "part_got", f: f.f, i: f.i });
      const had = open.get(f.f) ?? { parts: [], chars: 0 };
      // Parts come in order on one socket; one that doesn't fit (or a frame past the limit) is dropped whole.
      if (f.i !== had.parts.length || had.chars + f.d.length > JOINED_MAX) {
        open.delete(f.f);
        return { part: true };
      }
      had.parts.push(f.d);
      had.chars += f.d.length;
      const re = typeof f.re === "string" || typeof f.re === "number" ? { re: f.re } : {};
      if (had.parts.length < f.of) {
        open.set(f.f, had);
        return { part: true, ...re };
      }
      open.delete(f.f);
      return { part: true, whole: had.parts.join(""), ...re };
    },
  };
}
