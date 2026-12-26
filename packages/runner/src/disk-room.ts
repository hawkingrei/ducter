// D1174: every computer that runs tasks keeps a tenth of its disk free, and Ducter answers for it. The disk's own
// reading (each computer's, every 15 s) decides when, not the hourly clock: a clear-out starts within a minute of
// it running low, at most every half hour; when even that leaves nearly nothing, the person hears it once.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { diskKeep, diskLow, diskShort } from "@ducter/protocol/src/room.ts";

export interface DiskSeen {
  id: string;
  name: string;
  free?: number;
  total?: number;
}
export interface DiskRoomDeps {
  /** Every computer with tasks on it that answers now, with its latest reading. */
  seen: () => DiskSeen[];
  /** Clears what may go there. */
  clear: (id: string) => Promise<void>;
  /** What tasks' own files take there; undefined: it can't tell. */
  ours: (id: string) => Promise<number | undefined>;
  say: (d: { name: string; free: number; ours?: number }) => void;
  now?: () => number;
  /** Keeps who was told, so a restart says nothing twice. */
  path?: string;
}
const AGAIN_MS = 30 * 60_000;
/** A reading is taken after a clear-out before anything is said. */
const SETTLE_MS = 60_000;

export function createDiskRoom(d: DiskRoomDeps) {
  const now = d.now ?? Date.now;
  const cleared = new Map<string, number>();
  let told = new Set<string>();
  try {
    if (d.path && existsSync(d.path)) told = new Set((JSON.parse(readFileSync(d.path, "utf8")) as string[]).map(String));
  } catch {}
  const keep = () => {
    if (!d.path) return;
    try {
      writeFileSync(`${d.path}.tmp`, JSON.stringify([...told]), { mode: 0o600 });
      renameSync(`${d.path}.tmp`, d.path);
    } catch {}
  };
  let going = false;
  return {
    async tick() {
      if (going) return;
      going = true;
      try {
        for (const s of d.seen()) {
          const r = { diskFree: s.free, diskTotal: s.total };
          if (s.free === undefined) continue;
          if (!diskLow(r)) {
            // Well clear of the line again, so one task's build doesn't make it a second message.
            if (s.free > diskKeep(s.total ?? 0) * 1.2 && told.delete(s.id)) keep();
            continue;
          }
          const at = cleared.get(s.id);
          if (at === undefined || now() - at >= AGAIN_MS) {
            await d.clear(s.id).catch(() => {});
            cleared.set(s.id, now());
            continue;
          }
          if (now() - at < SETTLE_MS || !diskShort(r) || told.has(s.id)) continue;
          told.add(s.id);
          keep();
          const ours = await d.ours(s.id).catch(() => undefined);
          d.say({ name: s.name, free: s.free, ...(ours !== undefined ? { ours } : {}) });
        }
      } finally {
        going = false;
      }
    },
  };
}

const size = (n: number) => `${(n / 1024 ** 3).toFixed(n < 10 * 1024 ** 3 ? 1 : 0)} GB`;
export function diskShortWords(lang: string | undefined, d: { name: string; free: number; ours?: number }): string {
  if (/^zh/i.test(lang ?? ""))
    return `${d.name} 的硬盘只剩 ${size(d.free)} 了，能清的我都清了。${d.ours !== undefined ? `任务留下的文件占 ${size(d.ours)}，都还用得上；其余是别的东西，我不动。` : ""}再少下去，那边就开不了新任务，得你来腾点地方。`;
  return `${d.name} has only ${size(d.free)} of disk left, and I've cleared everything I can. ${d.ours !== undefined ? `Files from tasks take ${size(d.ours)} and are still needed; the rest isn't mine to touch. ` : ""}If it drops further, no new task can start there, so it needs you to make some room.`;
}
