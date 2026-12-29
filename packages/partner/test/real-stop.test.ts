// D1224 (#980), real processes: a home and its agent, ended the ways the system ends them. `ducter service install`
// writes a unit with no KillMode, so systemd's own holds: a stop signals the home and its agents at the same time.
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LogEvent } from "../../protocol/src/index.ts";

let dir = "";
const homes: Bun.Subprocess[] = [];
const lines = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8").trim().split("\n").filter(Boolean) : []);
const pids = () => lines("pids").map(Number);
const end = (pid: number, sig: NodeJS.Signals) => {
  try {
    process.kill(pid, sig);
  } catch {} // gone already
};
afterEach(async () => {
  for (const h of homes.splice(0)) h.kill("SIGKILL"), await h.exited;
  for (const p of pids()) end(p, "SIGKILL");
  rmSync(dir, { recursive: true, force: true });
});

/** pi over its own protocol: it starts to think about every prompt and never answers. */
const PI = `
if (process.argv.includes("--version") || process.argv.includes("-v")) { console.log("1.12.0"); process.exit(0); }
const fs = require("fs"), dir = process.env.FAKE_PI;
fs.appendFileSync(dir + "/pids", process.pid + "\\n");
fs.writeFileSync(process.env.OAR_PI_RPC_DIRECTORY + "/ready", JSON.stringify({ version: "1.12.0", modelRegistered: true }));
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const l = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!l.trim()) continue;
    const c = JSON.parse(l);
    const data = c.type === "get_state" ? { sessionId: "s1", sessionFile: dir + "/none.jsonl", model: { id: "kimi-k3", provider: "moonshotai-cn" }, thinkingLevel: "low", isStreaming: false, messageCount: 0, pendingMessageCount: 0, isCompacting: false, steeringMode: "all", followUpMode: "all", autoCompactionEnabled: true } : c.type === "get_available_models" ? { models: [] } : c.type === "get_commands" ? { commands: [] } : {};
    out({ id: c.id, type: "response", command: c.type, success: true, data });
    if (c.type !== "prompt") continue;
    out({ type: "agent_start" });
    out({ type: "turn_start" });
    out({ type: "message_start", message: { role: "assistant", content: [] } });
    out({ type: "message_update", message: { role: "assistant", content: [] }, assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta: "hmm" } });
    fs.appendFileSync(dir + "/prompts", JSON.stringify(c.message) + "\\n");
  }
});
process.stdin.on("end", () => process.exit(0));
`;
function home(ask?: string) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "pi"), `#!${process.execPath}\n${PI}`, { mode: 0o755 });
  const h = Bun.spawn([process.execPath, join(import.meta.dir, "real-stop-home.ts"), dir, ...(ask ? [ask] : [])], {
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, DUCTER_DATA_DIR: dir, DUCTER_MEMORY: "off", DUCTER_SAVED_KEY: "file" },
    stdout: "ignore",
    stderr: Bun.file(join(dir, "home.err")),
  });
  homes.push(h);
  return h;
}
const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 300; i++) {
    if (ok()) return;
    await Bun.sleep(50);
  }
  throw new Error(`never: ${what}\n${lines("home.err").slice(-20).join("\n")}`);
};
const said = () => lines("log.jsonl").map((l) => JSON.parse(l) as LogEvent).filter((e) => e.kind === "ai_msg").map((e) => (e.body as { text: string }).text);
const ASK = "Plan the move, please";

for (const order of ["together", "the agent a moment before", "the home a moment before"])
  test.skipIf(process.platform === "win32")(`A service stop under a turn (${order}): nothing is said, and the next start carries it on`, async () => {
    dir = mkdtempSync(join(tmpdir(), "ducter-real-stop-"));
    const a = home(ASK);
    await until("the first prompt", () => lines("prompts").length === 1);
    const both = [() => end(a.pid, "SIGTERM"), () => pids().forEach((p) => end(p, "SIGTERM"))];
    if (order === "the agent a moment before") both.reverse();
    both[0]!();
    if (order !== "together") await Bun.sleep(100);
    both[1]!();
    expect(await a.exited).toBe(0);
    expect(said()).toEqual([]);
    home();
    await until("the message again", () => lines("prompts").length === 2);
    expect(lines("prompts")[1]).toContain(ASK);
    expect(said()).toEqual([]);
  }, 40_000);

test.skipIf(process.platform === "win32")("Its agent killed by the system: once more, then given up by name", async () => {
  dir = mkdtempSync(join(tmpdir(), "ducter-real-stop-"));
  home(ASK);
  for (const n of [1, 2]) {
    await until(`prompt ${n}`, () => lines("prompts").length === n);
    pids().forEach((p) => end(p, "SIGKILL"));
  }
  await until("a line", () => said().length > 0);
  await Bun.sleep(500);
  expect([lines("prompts").length, ...said()]).toEqual([2, "What I was doing stopped partway. pi ran into an error. Tell me when to carry on."]);
}, 40_000);
