// D1224 (#980): a failed turn's facts read into what a person can act on. The reasons are what pi
// 1.5.1 and 1.12.0 wrote in a container of our own against a stand-in for Kimi's API (2026-12-29).
import { expect, test } from "bun:test";
import * as keys from "../src/api-keys.ts";
import * as trouble from "../src/ai-trouble.ts";

const { KEY_PROVIDER_INFO } = keys;
const { providerError, readTrouble, troubleHere, troubleWay } = trouble;

const M = "moonshotai-cn/kimi-k2.6";
const read = (reason: string, failure = "unknown") => readTrouble("pi", { failure, reason }, M);

test("Kimi's errors as pi writes them, by status and type", () => {
  expect(read('401: {"message":"Invalid Authentication","type":"invalid_authentication_error"}').trouble).toEqual({ kind: "auth", provider: "moonshot-cn", model: "kimi-k2.6", status: 401, detail: "Invalid Authentication" });
  // An empty account comes back as a 429: the type decides, not the status.
  expect(read('429: {"message":"Your account is suspended, please check your plan and billing details","type":"exceeded_current_quota_error"}').trouble).toMatchObject({ kind: "balance", status: 429 });
  expect(read('404: {"message":"Not found the model kimi-k2.6 or Permission denied","type":"resource_not_found_error"}').trouble).toMatchObject({ kind: "model", model: "kimi-k2.6" });
  expect(read('403: {"message":"Not allowed","type":"permission_denied_error"}').trouble?.kind).toBe("refused");
  expect(read('429: {"message":"The engine is currently overloaded","type":"engine_overloaded_error"}')).toEqual({ kind: "busy", detail: "The engine is currently overloaded" });
  expect(read('500: {"message":"oops","type":"server_error"}').kind).toBe("busy");
  expect(read("Connection error.: getaddrinfo ENOTFOUND api.moonshot.cn").trouble?.kind).toBe("unreachable");
  expect(read("Request timed out.: This operation was aborted (20)").trouble?.kind).toBe("silent");
});

test("Anthropic's envelope, and OAR's own class when nothing else says", () => {
  expect(readTrouble("pi", { reason: '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}' }, "anthropic/claude-sonnet-5-5").trouble).toMatchObject({ kind: "auth", provider: "anthropic", detail: "invalid x-api-key" });
  const claude = readTrouble("claude-code", { failure: "auth", reason: "Please run /login" }, "opus").trouble;
  expect(claude).toMatchObject({ kind: "auth" });
  expect(claude?.provider).toBeUndefined();
});

test("words with no status and no type decide nothing: shown, never matched", () => {
  expect(read("the sign-in failed and the balance is zero")).toEqual({ detail: "the sign-in failed and the balance is zero" });
});

test("a key is never in what is shown, not even half of one", () => {
  const key = ["sk", "NotARealKeyAtAllJustForThisTest00"].join("-");
  expect(providerError(`401: {"message":"Incorrect API key provided: ${key}"}`).said).not.toContain("NotAReal");
  expect(providerError('401: {"message":"Incorrect API key provided: sk-abcd****wxyz."}').said).not.toContain("wxyz");
});

test("a model Ducter picked moves to the next, keeping the rest; the person's own never does", () => {
  const go = (model: string, by?: "ducter" | "you", effort?: string) => keys.brainAfter({ harness: "pi", model, ...(effort ? { effort } : {}) }, by, "pi", model);
  expect(go("moonshotai-cn/kimi-k2.6", "ducter", "low")).toEqual({ harness: "pi", model: "moonshotai-cn/kimi-k3.1-pro", effort: "low" });
  expect(go("moonshotai/kimi-k3.1-pro", "ducter")?.model).toBe("moonshotai/kimi-k3");
  expect(go("moonshotai/kimi-k3", "ducter")).toBeUndefined();
  for (const m of ["moonshotai-cn/kimi-k3.1-pro", "moonshotai-cn/kimi-k2.6"]) expect(go(m, "you")).toBeUndefined();
  // A home from before the pick was kept: only a retired start, with nothing else set.
  expect(go("moonshotai-cn/kimi-k2.6")?.model).toBe("moonshotai-cn/kimi-k3.1-pro");
  expect(go("moonshotai-cn/kimi-k2.6", undefined, "low")).toBeUndefined();
  expect(go("moonshotai-cn/kimi-k3.1-pro")).toBeUndefined();
  expect(go("moonshotai-cn/kimi-k2.7-code", "ducter")).toBeUndefined();
  for (const i of Object.values(KEY_PROVIDER_INFO)) expect(i.pi?.was ?? []).not.toContain(i.pi?.model ?? "");
});

test("D1224: OAR's class and the provider's own type come before the bare status", () => {
  const kind = (harness: string, f: { failure?: string; status?: number; reason?: string }, model?: string) => readTrouble(harness, f, model).kind;
  expect(kind("claude-code", { failure: "auth", status: 403, reason: "OAuth token has been revoked. Please run /login" }, "opus")).toBe("auth");
  expect(kind("codex", { failure: "billing", status: 429, reason: "x" }, "gpt")).toBe("balance");
  // A proxy's or a wrong address's 404 says nothing about the model.
  expect(kind("pi", { failure: "unknown", reason: "404 404 page not found" }, M)).toBeUndefined();
  expect(kind("pi", { failure: "unknown", reason: '404: {"message":"gone"}' }, M)).toBe("model");
  expect(kind("claude-code", { failure: "unknown", reason: "API Error: Connection error." }, "opus")).toBe("unreachable");
});

test("D1224: Gemini's own shape, as it is and as Google's SDK wraps it", () => {
  const e = { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }] } };
  for (const reason of [JSON.stringify(e), JSON.stringify({ error: { message: JSON.stringify(e), code: 400, status: "Bad Request" } })])
    expect(readTrouble("pi", { reason }, "google/gemini-4-argon").trouble).toMatchObject({ kind: "auth", provider: "google", detail: expect.stringContaining("Please pass a valid API key") });
  expect(readTrouble("pi", { reason: '{"error":{"code":400,"message":"API key not valid.","status":"INVALID_ARGUMENT"}}' }, "google/gemini-4-argon").trouble).toMatchObject({ kind: "refused" });
});

test("D1224: an error too long to keep whole keeps its type", () => {
  const long = `429: ${JSON.stringify({ message: "Your account is suspended. " + "please recharge ".repeat(60), type: "exceeded_current_quota_error" })}`;
  const kept = trouble.keepReason(long);
  expect(kept.length).toBeLessThan(500);
  expect(readTrouble("pi", { reason: kept }, M).kind).toBe("balance");
  expect(trouble.keepReason("x".repeat(2000)).length).toBe(800);
});

test("D1224: with no model named, the line names none", () => {
  const t = readTrouble("codex", { failure: "model_unavailable", status: 404, reason: "unexpected status 404 Not Found" }).trouble!;
  expect(troubleHere(t, "Codex")).toEqual({ zh: "Codex 用不了现在选的模型。换一个模型。\n好了就按顺序回你。", en: "Codex can't use the model it's set to. Pick another model.\nMessages are answered in order once it works." });
});

test("D1224: a secret or an address never gets out, whatever its shape; the rest still reads", () => {
  const sk = "sk-";
  const body = (message: string) => `401: ${JSON.stringify({ message, type: "invalid_authentication_error" })}`;
  const cases = [
    body(`Incorrect API key provided: ${sk}Fake0Fake0Fake0Fake0FakeTAIL`),
    body(`Incorrect API key provided: ${sk}Fake0Fake0Fake0\nFake1Fake1FakeTAIL`),
    body("Incorrect API key provided: 0f0f0f0fmadeup0f0f0f0f.MadeUpTAIL"),
    body("Invalid api key: madeup0123456789madeupTAIL"),
    body("bad api_key=madeup0123456789madeupTAIL"),
    body("bad header Authorization: Bearer madeupTAIL"),
    body("header x-api-key: madeup0123456789TAIL"),
    body(`Incorrect API key provided: ${sk} Fake0Fake0Fake0TAIL`),
    body("Incorrect API key provided: 0f0f****TAIL"),
    body("Your account org-made-up <someone.TAIL@example.test> is suspended"),
    body("request 0a1b2c3d4e5fTAIL failed"),
    "Connection error.: https://llm.example.test/v1/chat?key=madeup0123456789madeupTAIL ECONNREFUSED",
    "Connection error.: https://x.test/v1?api-key=madeup0123456789TAIL ECONNREFUSED",
    "Connection error.: http://me:hunter2longTAIL@proxy.test:8080 ECONNREFUSED",
    "Connection error.: http://me:hunt@r2TAIL@proxy.test:8080 ECONNREFUSED",
    "Connection error.: http://me:hu/ntTAIL@proxy.test:8080 ECONNREFUSED",
    "Connection error.: http://madeuptoken0123456789TAIL@proxy.test:8080",
  ];
  for (const reason of cases) {
    const d = readTrouble("pi", { reason }, M).detail ?? "";
    expect(`${reason} -> ${d}`.split(" -> ").at(-1)).not.toContain("TAIL");
  }
  expect(readTrouble("pi", { reason: "Connection error.: http://me:pw@proxy.test:8080 ECONNREFUSED" }, M).detail).toBe("Connection error.: proxy.test ECONNREFUSED");
  expect(readTrouble("pi", { reason: body("0a1b2c3d4e5f6a7b") }, M).detail).toBe("Unauthorized");
});

test("D1224: an address with a key for its user is only its host, and a body cut short by its sender isn't shown raw", () => {
  expect(readTrouble("pi", { reason: "Connection error.: http://madeuptoken0123456789TAIL@proxy.test:8080" }, M).detail).toBe("Connection error.: proxy.test");
  const cut = readTrouble("pi", { reason: `401 {"error":{"message":"${"x ".repeat(300)}` }, M);
  expect([cut.kind, cut.detail]).toEqual(["auth", "Unauthorized"]);
});

test("D1224: the way to mend it: the partner's page, Your devices for a sign-in, none where Ducter has none", () => {
  expect(troubleWay({ kind: "auth", provider: "moonshot-cn" })).toBe("thinks");
  expect(troubleWay({ kind: "auth" })).toBe("devices");
  for (const kind of ["model", "silent", "refused"] as const) expect(troubleWay({ kind })).toBe("thinks");
  for (const kind of ["balance", "unreachable"] as const) expect(troubleWay({ kind })).toBeUndefined();
  // Ducter already moved to another model: nothing left to do.
  expect(troubleWay({ kind: "model", next: "kimi-k3.1-pro" })).toBeUndefined();
});
