// How a test waits: for the thing it means, never for a time that is usually enough. A sleep before an
// expectation, and the first frame of a kind that the home also sends by itself, both failed releases on a
// slow CI machine. The limit here is only for the case that it never comes, so it is long, and says what was missing.
import type { ServerFrame } from "@ducter/protocol";

/** The first truthy thing `look` gives; `what` names it in the error when it never comes. */
export async function until<T>(what: string, look: () => T | undefined | null | false, ms = 15_000): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const v = look();
    if (v) return v;
    if (performance.now() > end) throw new Error(`waited ${ms / 1000} s for ${what}`);
    await Bun.sleep(5);
  }
}

/**
 * The frame that is meant: the first of kind `t` at or after `from` for which `meant` holds. The home sends
 * settings, devices, first screens and the like of its own accord too, so say what the one awaited carries.
 */
export async function frameMeant<K extends ServerFrame["t"]>(frames: readonly ServerFrame[], t: K, meant: (f: Extract<ServerFrame, { t: K }>) => boolean, from = 0): Promise<Extract<ServerFrame, { t: K }>> {
  type F = Extract<ServerFrame, { t: K }>;
  const ofKind = () => frames.slice(from).filter((f): f is F => f.t === t);
  try {
    return await until(`the ${t} frame that is meant`, () => ofKind().find(meant));
  } catch (e) {
    throw new Error(`${(e as Error).message}; ${ofKind().length} of that kind came, the last: ${JSON.stringify(ofKind().at(-1))?.slice(0, 600)}`);
  }
}
