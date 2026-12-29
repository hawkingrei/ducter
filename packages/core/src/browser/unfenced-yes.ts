// 仍然打开 / Turn it on anyway (run.ts): the person's yes to a Chrome with the container as its only wall.
// It holds for the computer it was given on. The file names that computer and its own place on that disk, so
// a folder copied to another machine, or put back from a copy, asks again; a new container on the same
// folder, a restart or an update doesn't. Moves and backups leave it out (NOT_CARRIED).
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { UNFENCED_YES } from "../move-state.ts";

/** This computer as a container sees it: the container's own name and id change with every update. */
export function computerSeen(read: (p: string) => string = (p) => readFileSync(p, "utf8")): string {
  const board = ["sys_vendor", "product_name", "board_vendor", "board_name"].map((n) => {
    try {
      return read(`/sys/class/dmi/id/${n}`).trim();
    } catch {
      return ""; // ARM boards have none
    }
  });
  let model = "";
  try {
    model = read("/proc/device-tree/model").replace(/\0/g, "").trim();
  } catch {
    /* a PC has none */
  }
  return createHash("sha256").update(JSON.stringify([process.arch, cpus()[0]?.model ?? "", ...board, model])).digest("hex").slice(0, 32);
}

const placeOf = (p: string) => String(statSync(p, { bigint: true }).ino);

export function unfencedYes(dataDir: string, computer = computerSeen()): boolean {
  const p = join(dataDir, UNFENCED_YES);
  try {
    const j = JSON.parse(readFileSync(p, "utf8")) as { computer?: unknown; place?: unknown };
    return j.computer === computer && j.place === placeOf(p);
  } catch {
    return false;
  }
}

export function keepUnfencedYes(dataDir: string, yes: boolean, computer = computerSeen()): void {
  const p = join(dataDir, UNFENCED_YES);
  if (!yes) return rmSync(p, { force: true });
  const tmp = `${p}.${process.pid}.tmp`;
  rmSync(tmp, { force: true });
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeSync(fd, JSON.stringify({ computer, place: placeOf(tmp), at: new Date().toISOString() }) + "\n");
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, p); // the same file under its name: its place stays
}
