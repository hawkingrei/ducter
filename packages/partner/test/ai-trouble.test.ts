// D1224 (#980): the partner on a pasted key that stops working says what is wrong and the one thing to
// do, and a model Ducter picked that the provider retired is replaced, with the same message answered.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrainHold } from "../../core/src/brain-hold.ts";
import { FakeClock } from "../../core/src/clock.ts";
import type { Bodies, HarnessId } from "../../protocol/src/index.ts";
import { brainAfter } from "../../protocol/src/api-keys.ts";
import { createPartner } from "../src/index.ts";
import { FakeClock as PartnerClock, fakeCore, fakeMemory, fakeRunner, type FakeSession } from "./fakes.ts";

let stops: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const s of stops.reverse()) await s();
  stops = [];
});

const ERR = {
  key: '401: {"message":"Invalid Authentication","type":"invalid_authentication_error"}',
  balance: '429: {"message":"Your account is suspended, please check your plan and billing details","type":"exceeded_current_quota_error"}',
  model: '404: {"message":"Not found the model or Permission denied","type":"resource_not_found_error"}',
  down: "Connection error.: getaddrinfo ENOTFOUND api.moonshot.cn",
  busy: '429: {"message":"The engine is currently overloaded","type":"engine_overloaded_error"}',
};

function world(o: { fails: (model: string | undefined) => string | "hang" | undefined; home?: HarnessId[]; model?: string; patience?: number }) {
  const clock = new FakeClock(Date.parse("2026-12-29T01:00:00Z"));
  const fc = fakeCore(new PartnerClock(), mkdtempSync(join(tmpdir(), "ducter-ai-trouble-")));
  const brain: { harness: HarnessId; model?: string } = { harness: "pi", model: o.model ?? "moonshotai-cn/kimi-k2.6" };
  const ran: string[] = [];
  const fr = fakeRunner(async (_input: string, s: FakeSession) => {
    ran.push(`${s.spec.harness}:${s.spec.model ?? ""}`);
    const reason = s.spec.harness === "pi" ? o.fails(s.spec.model) : undefined;
    if (reason === "hang") return;
    // pi after five silent minutes: it says it tries again, and stays silent.
    if (reason?.startsWith("Request timed out.")) return void s.emit({ role: "system", text: `retry 1: ${reason}`, raw: { kind: "retry", reason } });
    if (reason) return void s.emit({ role: "system", text: "turn failed", turnEnd: true, raw: { kind: "turn_ended", outcome: "failed", failure: "unknown", reason } });
    s.say("等于 4。");
    s.end();
  });
  const settings = {

    get: () => ({ brain, memory: true }),
    modelGone(h: string, m: string | undefined) {
      const next = brainAfter(brain, undefined, h, m)?.model;
      if (next) brain.model = next;
      return next;
    },
  };
  fc.core.settings = settings as unknown as typeof fc.core.settings;
  const hold = createBrainHold({ log: fc.core.log, clock, base: () => "pi", home: () => (o.home ?? ["pi"]).map((h) => ({ harness: h, loggedIn: true })) });
  fc.core.brainHold = hold;
  const partner = createPartner(fc.core, fr.runner, { now: () => clock.now(), persistState: false, prewarm: false, settleMs: 0, turnTimeoutMs: o.patience ?? 30, onError: () => {}, memory: fakeMemory().memory, bridge: null });
  stops.push(() => partner.close(), () => hold.stop());
  const ask = async (text: string) => {
    partner.onTrigger(fc.core.log.append({ stream: "channel", origin: "user", kind: "user_msg", body: { text } }));
    for (let i = 0; i < 5; i++) await partner.idle(), await Bun.sleep(5);
  };
  const said = () => fc.events.filter((e) => e.kind === "ai_msg" && e.origin === "partner").map((e) => e.body as Bodies["ai_msg"]);
  return { ask, said, ran, hold, brain };
}

const cases: [string, string, string, string][] = [
  ["a refused key", ERR.key, "auth", "Kimi（月之暗面）不认这个 API 密钥。去设置 › 伙伴贴一个新的。好了我就接着回你。"],
  ["no balance", ERR.balance, "balance", "Kimi（月之暗面）的账户没有余额了。去充值一下。好了我就接着回你。"],
  ["no connection", ERR.down, "unreachable", "连不上 Kimi（月之暗面）。看看运行 Ducter 的电脑能不能上网。好了我就接着回你。"],
];
for (const [name, reason, kind, line] of cases)
  test(`${name}: said in plain words, once, with the provider's own reason kept`, async () => {
    const w = world({ fails: () => reason });
    await w.ask("2+2等于几？");
    await w.ask("在吗");
    expect(w.said().map((b) => b.text)).toEqual([line]);
    expect(w.said()[0]!.trouble).toMatchObject({ kind, provider: "moonshot-cn" });
    expect(w.hold.now()).toMatchObject({ why: "error", waits: true, trouble: { kind } });
  });

test("a retired model Ducter picked: the next one, said once, and the same message is answered", async () => {
  const w = world({ fails: (m) => (m?.endsWith("kimi-k2.6") ? ERR.model : undefined) });
  await w.ask("2+2等于几？");
  expect(w.ran).toEqual(["pi:moonshotai-cn/kimi-k2.6", "pi:moonshotai-cn/kimi-k3.1-pro"]);
  expect(w.said().map((b) => b.text)).toEqual(["Kimi（月之暗面）没有 kimi-k2.6 这个模型了，我换成了 kimi-k3.1-pro，接着回你。", "等于 4。"]);
  expect(w.said()[0]!.trouble).toMatchObject({ kind: "model", next: "kimi-k3.1-pro" }); // nothing left to do: no way offered under it
  expect(w.hold.now()).toBeUndefined();
});

test("a model the person picked themselves is theirs to change", async () => {
  const w = world({ model: "moonshotai-cn/kimi-k2.7-code", fails: () => ERR.model });
  await w.ask("What is 2+2?");
  expect(w.brain.model).toBe("moonshotai-cn/kimi-k2.7-code");
  expect(w.said().map((b) => b.text)).toEqual(["Kimi (Moonshot) no longer offers kimi-k2.7-code. Pick another model in Settings › Partner. I'll answer as soon as it works."]);
});

test("an overload is a throttle, not a broken AI; another AI answers meanwhile", async () => {
  const w = world({ home: ["pi", "codex"], fails: () => ERR.busy });
  await w.ask("2+2等于几？");
  expect(w.hold.now()).toMatchObject({ why: "rate_limited", to: "codex" });
  expect(w.said().at(-1)!.text).toBe("等于 4。");
});

test("never answered: the turn failed, the person hears it, and the message still waits", async () => {
  const w = world({ fails: () => "hang" });
  await w.ask("2+2等于几？");
  expect(w.said()[0]?.trouble?.kind).toBe("silent");
  expect(w.hold.now()?.waits).toBe(true);
});

test("silent once for its whole five minutes, and trying again: told then, not after every try", async () => {
  const w = world({ patience: 60_000, fails: () => "Request timed out.: This operation was aborted (20)" });
  await w.ask("2+2等于几？");
  expect(w.said()[0]?.trouble?.kind).toBe("silent");
  expect(w.hold.now()?.waits).toBe(true);
});
