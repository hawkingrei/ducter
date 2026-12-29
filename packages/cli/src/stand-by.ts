// D-PENDING (#980): two `ducter worker` processes with one identity (one started by hand beside the
// background one, or worker.json copied to another computer) used to take the home's one place from
// each other about every second, for ever (run live: 17 times in 25 s), dropping each other's tasks.
// The newest keeps it; the one it replaced stands by, and takes over when the other has gone.

/** The home's answer to a worker's plain GET /worker: "1" while a connection of this identity is open. */
export const LIVE_HEADER = "x-ducter-worker-live";
export const STAND_BY_MS = 30_000;
/** A home from before the header can't say: try again this rarely. */
export const STAND_BY_BLIND_MS = 5 * 60_000;

/** The home's word, from that answer: another is live, none is, or it can't say (an older home). */
export const liveOf = (r: { headers: { get(name: string): string | null } }): boolean | undefined => {
  const v = r.headers.get(LIVE_HEADER);
  return v === null ? undefined : v === "1";
};

/** Was this socket closed because another process with the same identity connected? */
export const wasReplaced = (e: { code?: number; reason?: string }, ours: string | undefined) => !ours && e.code === 4000 && e.reason === "replaced";

/** Waits until the other has gone (or the home can't be asked: the loop's own reconnect takes over). */
export async function standBy(o: { live(): Promise<boolean | undefined>; sleep(ms: number): Promise<unknown> }): Promise<void> {
  for (;;) {
    let on: boolean | undefined;
    try {
      on = await o.live();
    } catch {
      return;
    }
    if (on === undefined) return void (await o.sleep(STAND_BY_BLIND_MS));
    if (!on) return;
    await o.sleep(STAND_BY_MS);
  }
}
