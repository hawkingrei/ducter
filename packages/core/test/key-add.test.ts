// D298: a key pasted in an app reaches the home once, is checked against a fake network, kept,
// and made what the partner thinks with when nothing could think before. No frame carries it back.
import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ServerFrame } from "@ducter/protocol";
import { startCore } from "../src/core.ts";
import { tempDir } from "./helpers.ts";

const DS = "sk-fedcba9876543210fedcba9876543210";

test("key_add: checked, kept, the partner thinks with it; the answer never carries the key", async () => {
  const t = tempDir();
  const calls: string[] = [];
  const keyFetch = (async (u: string | URL) => {
    calls.push(String(u));
    return new Response(JSON.stringify({ is_available: true }), { status: 200 });
  }) as typeof fetch;
  const core = startCore({
    dataDir: t.dir,
    port: 0,
    batchMs: 5,
    keyFetch,
    keyCanRun: (h) => h === "pi",
    deviceProbes: { cua: async () => null, harnesses: async () => [{ harness: "claude-code", installed: true, loggedIn: false }], kind: async () => "laptop" },
  });
  core.setPartner({ onTrigger: () => {} });
  try {
    const frames: ServerFrame[] = [];
    const raw: string[] = [];
    const ws = new WebSocket(core.url);
    ws.onmessage = (m) => (raw.push(String(m.data)), frames.push(JSON.parse(String(m.data))));
    await new Promise<void>((res) => (ws.onopen = () => res()));
    ws.send(JSON.stringify({ t: "hello", locale: "zh", client: "web" }));
    for (let i = 0; i < 300 && !frames.some((f) => f.t === "first_screen" && f.first.noBrain); i++) await Bun.sleep(10);
    expect(frames.some((f) => f.t === "first_screen" && f.first.noBrain === true)).toBe(true);
    ws.send(JSON.stringify({ t: "key_add", key: DS, clientId: "k1" }));
    for (let i = 0; i < 300 && !frames.some((f) => f.t === "key_add_result"); i++) await Bun.sleep(10);
    ws.close();
    const r = frames.find((f) => f.t === "key_add_result") as Extract<ServerFrame, { t: "key_add_result" }>;
    expect(r).toMatchObject({ clientId: "k1", result: { ok: true, provider: "deepseek", harness: "pi", model: "deepseek/deepseek-flash" } });
    expect(calls).toEqual(["https://api.deepseek.com/user/balance"]);
    expect(raw.join("\n")).not.toContain(DS);
    expect(readFileSync(join(t.dir, "keys.env"), "utf8")).toContain(`DEEPSEEK_API_KEY=${DS}`);
    expect(JSON.parse(readFileSync(join(t.dir, "settings.json"), "utf8")).brain).toEqual({ harness: "pi", model: "deepseek/deepseek-flash" });
    // Nothing of it in the Log.
    expect(JSON.stringify(core.log.read({ limit: 1000 }))).not.toContain(DS);
  } finally {
    core.stop();
    t.cleanup();
  }
});

test("D1224 (#980): a new key pasted while the partner's own is refused: it thinks with the new one at once, and the hold ends", async () => {
  const t = tempDir();
  const keyFetch = (async (u: string | URL) => new Response(JSON.stringify({ data: { available_balance: 5 }, is_available: true }), { status: String(u).includes("moonshot.cn") ? 401 : 200 })) as typeof fetch;
  const core = startCore({
    dataDir: t.dir,
    port: 0,
    batchMs: 5,
    keyFetch,
    keyCanRun: (h) => h === "pi",
    deviceProbes: { cua: async () => null, harnesses: async () => [{ harness: "pi", installed: true, loggedIn: true }], kind: async () => "laptop" },
  });
  core.setPartner({ onTrigger: () => {} });
  try {
    core.settings!.brainToKey("pi", "moonshotai-cn/kimi-k2.6");
    // A model Ducter picked and the provider retired: the next one; the same report twice changes nothing more.
    expect(core.settings!.modelGone("pi", "moonshotai-cn/kimi-k2.6")).toBe("moonshotai-cn/kimi-k3.1-pro");
    expect(core.settings!.modelGone("pi", "moonshotai-cn/kimi-k2.6")).toBeUndefined();
    await core.brainHold!.hit({ harness: "pi", failure: "error", trouble: { kind: "auth", provider: "moonshot-cn", status: 401, detail: "Invalid Authentication" } });
    expect(core.brainHold!.now()).toMatchObject({ waits: true, trouble: { kind: "auth" }, say: { en: expect.stringContaining("didn't accept the API key") } });
    const frames: ServerFrame[] = [];
    const ws = new WebSocket(core.url);
    ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)));
    await new Promise<void>((res) => (ws.onopen = () => res()));
    ws.send(JSON.stringify({ t: "hello", locale: "en", client: "web" }));
    ws.send(JSON.stringify({ t: "key_add", key: ["sk", "NotRealAtAllForThisTestOnly0000000000000000000000000"].join("-"), clientId: "k2" }));
    for (let i = 0; i < 300 && !frames.some((f) => f.t === "key_add_result"); i++) await Bun.sleep(10);
    ws.close();
    const r = frames.find((f) => f.t === "key_add_result") as Extract<ServerFrame, { t: "key_add_result" }>;
    expect(r.result).toMatchObject({ ok: true, harness: "pi" });
    expect(core.settings!.get().brain).toEqual({ harness: "pi", model: r.result.model! });
    expect(r.result.model).not.toContain("moonshotai-cn/");
    expect(core.brainHold!.now()).toBeUndefined();
    // Another model chosen in Settings while its turns fail: tried now, not in ten minutes. The same one again is no change.
    await core.brainHold!.hit({ harness: "pi", failure: "error", trouble: { kind: "model", provider: "moonshot", status: 404 } });
    core.settings!.set({ brain: { harness: "pi", model: r.result.model! } });
    expect(core.brainHold!.now()).toMatchObject({ waits: true });
    core.settings!.set({ brain: { harness: "pi", model: "moonshotai/kimi-k3" } });
    expect(core.brainHold!.now()).toBeUndefined();
  } finally {
    core.stop();
    t.cleanup();
  }
});

// D1224 (#980): whose choice it is, and when a pasted key changes it.
const KIMI = "moonshotai-cn/kimi-k3.1-pro";
const HOME = ["claude-code", "codex", "pi"];
async function home(all: string[] | (() => string[]), go: (x: { core: ReturnType<typeof startCore>; dir: string; paste: (key: string) => Promise<{ ok: boolean; say?: { zh: string; en: string } }> }) => Promise<void>, takes?: string) {
  const agents = () => (typeof all === "function" ? all() : all);
  const t = tempDir();
  const core = startCore({
    dataDir: t.dir,
    port: 0,
    batchMs: 5,
    keyFetch: (async (u: string | URL) => new Response(JSON.stringify({ is_available: true, data: { available_balance: 5 } }), { status: takes && !String(u).includes(takes) ? 401 : 200 })) as unknown as typeof fetch,
    keyCanRun: () => true,
    deviceProbes: { cua: async () => null, harnesses: async () => agents().map((harness) => ({ harness: harness as "pi", installed: true, loggedIn: true })), kind: async () => "laptop" },
  });
  core.setPartner({ onTrigger: () => {} });
  const paste = async (key: string) => {
    const frames: ServerFrame[] = [];
    const ws = new WebSocket(core.url);
    ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)));
    await new Promise<void>((res) => (ws.onopen = () => res()));
    ws.send(JSON.stringify({ t: "hello", locale: "en", client: "web" }));
    for (let i = 0; i < 300 && !frames.length; i++) await Bun.sleep(10);
    ws.send(JSON.stringify({ t: "key_add", key, clientId: "k" }));
    for (let i = 0; i < 300 && !frames.some((f) => f.t === "key_add_result"); i++) await Bun.sleep(10);
    ws.close();
    return (frames.find((f) => f.t === "key_add_result") as Extract<ServerFrame, { t: "key_add_result" }>).result as never;
  };
  try {
    await go({ core, dir: t.dir, paste });
  } finally {
    core.stop();
    t.cleanup();
  }
}
const DEEPSEEK = ["sk", "fedcba9876543210fedcba9876543210"].join("-");

test("D1224: a model the person picked never moves; Ducter's own does, keeping how hard it thinks", () =>
  home(["pi"], async ({ core }) => {
    const s = core.settings!;
    s.set({ brain: { harness: "pi", model: KIMI, effort: "low" } });
    expect(s.modelGone("pi", KIMI)).toBeUndefined();
    expect(s.get().brain).toEqual({ harness: "pi", model: KIMI, effort: "low" });
    s.brainToKey("pi", KIMI);
    s.set({ brain: { harness: "pi", model: KIMI, effort: "high" } }); // only how hard: still Ducter's model
    expect(s.modelGone("pi", KIMI)).toBe("moonshotai-cn/kimi-k3");
    expect(s.get().brain).toEqual({ harness: "pi", model: "moonshotai-cn/kimi-k3", effort: "high" });
  }));

for (const [name, trouble] of [["signed out", { kind: "auth" }], ["refused", { kind: "refused", status: 403 }]] as const)
  test(`D1224: a key pasted while Claude Code is ${name} and another AI answers: the choice stays, and the reply says how to switch`, () =>
    home(HOME, async ({ core, paste }) => {
      core.settings!.set({ brain: { harness: "claude-code", model: "opus", effort: "high" } });
      await core.brainHold!.hit({ harness: "claude-code", failure: "error", trouble });
      const r = await paste(DEEPSEEK);
      expect(core.settings!.get().brain).toEqual({ harness: "claude-code", model: "opus", effort: "high" });
      expect(core.brainHold!.now()?.from).toBe("claude-code");
      expect(r.say?.en).toContain("I still think with Claude Code; to switch to DeepSeek, go to Settings › Partner.");
    }));

test("D1224: a key for the agent that is signed out: tried now, with the model and effort it had", () =>
  home(HOME, async ({ core, paste }) => {
    core.settings!.set({ brain: { harness: "claude-code", model: "sonnet", effort: "high" } });
    await core.brainHold!.hit({ harness: "claude-code", failure: "error", trouble: { kind: "auth", model: "sonnet" } });
    await paste(["sk-ant-api03", "NotReal0000000000000000000000000000000000000"].join("-"));
    expect(core.settings!.get().brain).toEqual({ harness: "claude-code", model: "sonnet", effort: "high" });
    expect(core.brainHold!.now()).toBeUndefined();
  }));

test("D1224: another provider's key takes over from a pasted one with no balance only when nobody else answers", async () => {
  const run = (agents: string[]) =>
    new Promise<string | undefined>((done, no) =>
      home(agents, async ({ core, paste }) => {
        core.settings!.set({ brain: { harness: "pi", model: KIMI } });
        await core.brainHold!.hit({ harness: "pi", failure: "error", trouble: { kind: "balance", provider: "moonshot-cn" } });
        for (let i = 0; i < 300 && agents.length > 1 && !core.brainHold!.now()?.to; i++) await Bun.sleep(10);
        await paste(DEEPSEEK);
        done(JSON.stringify(core.settings!.get().brain));
      }).catch(no),
    );
  expect(await run(["pi"])).toContain("deepseek");
  expect(await run(["pi", "codex"])).toContain(KIMI);
});

test("D1224: a second partner's retired model moves by the same rule, on its own record", () =>
  home(["pi"], async ({ core, dir }) => {
    const model = "moonshotai-cn/kimi-k2.6";
    const file = join(dir, "partners.json");
    core.settings!.set({ brain: { harness: "claude-code", model: "opus" } });
    const gone = (brainBy?: string) => {
      writeFileSync(file, JSON.stringify({ others: [{ id: "mochi", name: "Mochi", look: "sage", createdAt: "2026-12-01T00:00:00Z", brain: { harness: "pi", model }, ...(brainBy ? { brainBy } : {}) }] }));
      return core.partnerView("mochi").settings!.modelGone!("pi", model);
    };
    expect(gone("you")).toBeUndefined();
    expect(gone()).toBe(KIMI);
    expect(core.partnerView("mochi").settings!.get().brain).toEqual({ harness: "pi", model: KIMI });
    expect(JSON.parse(readFileSync(file, "utf8")).others[0]).toMatchObject({ brain: { model: KIMI }, brainBy: "ducter" });
    expect(core.settings!.get().brain).toEqual({ harness: "claude-code", model: "opus" });
  }));

const MOONSHOT = ["sk", "NotRealAtAllForThisTestOnly0000000000000000000000000"].join("-");
for (const [name, agents, held] of [["works", ["pi"], false], ["is refused, nobody else answers", ["pi"], true], ["is refused, Codex answers", ["pi", "codex"], true]] as const)
  test(`D1224: a key from Kimi's other site while the old one ${name}: the same model there, and the reply says which site`, () =>
    home([...agents], async ({ core, dir, paste }) => {
      core.settings!.set({ brain: { harness: "pi", model: KIMI, effort: "low" } });
      writeFileSync(join(dir, "partners.json"), JSON.stringify({ others: [{ id: "mochi", name: "Mochi", look: "sage", createdAt: "2026-12-01T00:00:00Z", brain: { harness: "pi", model: "moonshotai-cn/kimi-k3" } }] }));
      if (held) await core.brainHold!.hit({ harness: "pi", failure: "error", trouble: { kind: "auth", provider: "moonshot-cn" } });
      const r = await paste(MOONSHOT);
      expect(core.settings!.get().brain).toEqual({ harness: "pi", model: "moonshotai/kimi-k3.1-pro", effort: "low" });
      expect(JSON.parse(readFileSync(join(dir, "partners.json"), "utf8")).others[0].brain.model).toBe("moonshotai/kimi-k3");
      expect(core.brainHold!.now()).toBeUndefined();
      expect(r.say?.en).toContain("Kimi (platform.kimi.ai)");
      expect(core.settings!.modelGone("pi", "moonshotai/kimi-k3.1-pro")).toBeUndefined(); // still the person's pick
    }, "moonshot.ai"));

test("D1224: a new agent that can answer wakes what waits at once, not at the hold's next try", async () => {
  let agents = ["claude-code"];
  await home(() => agents, async ({ core, paste }) => {
    core.settings!.set({ brain: { harness: "claude-code", model: "opus" } });
    for (let i = 0; i < 300 && core.brainHold!.blind(); i++) await Bun.sleep(10);
    await Bun.sleep(50);
    await core.brainHold!.hit({ harness: "claude-code", failure: "error", trouble: { kind: "auth" } });
    expect(core.brainHold!.now()?.waits).toBe(true);
    let woke = 0;
    core.brainHold!.onChange(() => woke++);
    agents = ["claude-code", "pi"];
    await paste(DEEPSEEK);
    for (let i = 0; i < 200 && !woke; i++) await Bun.sleep(10);
    expect([woke > 0, core.brainHold!.now()?.to]).toEqual([true, "pi"]);
  });
});

test("D1224: another model for a second partner is tried now too", () =>
  home(["pi"], async ({ core, dir }) => {
    core.settings!.set({ brain: { harness: "pi", model: "deepseek/deepseek-flash" } });
    writeFileSync(join(dir, "partners.json"), JSON.stringify({ others: [{ id: "mochi", name: "Mochi", look: "sage", createdAt: "2026-12-01T00:00:00Z", brain: { harness: "pi", model: KIMI } }] }));
    core.partners.set("mochi", { brain: { harness: "pi", model: "moonshotai-cn/kimi-k3" } } as never);
    await core.brainHold!.hit({ harness: "pi", failure: "error", trouble: { kind: "model" } });
    expect(core.brainHold!.now()?.waits).toBe(true);
    core.partners.set("mochi", { brain: { harness: "pi", model: KIMI } } as never);
    expect(core.brainHold!.now()).toBeUndefined();
  }));

test("D1224: the same model picked in Settings is the person's from then on", () =>
  home(["pi"], async ({ core, dir }) => {
    const s = core.settings!;
    s.brainToKey("pi", KIMI);
    s.set({ brain: { harness: "pi", model: KIMI } });
    expect(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).brainBy).toBe("you");
    expect(s.modelGone("pi", KIMI)).toBeUndefined();
  }));
