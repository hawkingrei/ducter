// D1224: one home for real-stop.test.ts, as its own process: the partner on the real OAR port, its Log a file,
// and SIGTERM taken as main.ts takes it (the partner first, then its session, then out).
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createBrainHold } from "../../core/src/brain-hold.ts";
import type { HarnessId, LogEvent } from "../../protocol/src/index.ts";
import { createOarHarnessPort } from "../../runner/src/index.ts";
import { createPartner } from "../src/index.ts";
import { FakeClock, fakeCore, fakeMemory, fakeRunner } from "./fakes.ts";

const [dir, ask] = process.argv.slice(2) as [string, string | undefined];
const file = join(dir, "log.jsonl");
const fc = fakeCore(new FakeClock(), dir);
if (existsSync(file)) fc.events.push(...readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as LogEvent));
const append = fc.core.log.append.bind(fc.core.log);
fc.core.log.append = ((e: never) => {
  const ev = append(e) as LogEvent;
  appendFileSync(file, `${JSON.stringify(ev)}\n`);
  return ev;
}) as never;
const brain = { harness: "pi" as HarnessId, model: "moonshotai-cn/kimi-k3" };
fc.core.settings = { get: () => ({ brain, memory: true }) } as unknown as typeof fc.core.settings;
fc.core.brainHold = createBrainHold({ log: fc.core.log, clock: { now: () => Date.now(), setTimeout: () => 0, clearTimeout: () => {} } as never, base: () => "pi", home: () => [{ harness: "pi" as HarnessId, loggedIn: true }] });
const port = createOarHarnessPort({ dataDir: dir } as never);
const { runner } = fakeRunner(() => {});
runner.harness.start = (spec) => port.start({ ...spec, cwd: dir, mcp: [], env: { PATH: process.env.PATH!, HOME: dir, FAKE_PI: dir } });
const partner = createPartner(fc.core, runner, { persistState: true, prewarm: false, settleMs: 0, memory: fakeMemory().memory, bridge: null, onError: (e) => console.error(String(e)) });
process.on("SIGTERM", async () => {
  partner.stop();
  await Promise.race([partner.close(), Bun.sleep(4000)]);
  process.exit(0);
});
if (ask) partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text: ask } }));
setInterval(() => {}, 1000);
