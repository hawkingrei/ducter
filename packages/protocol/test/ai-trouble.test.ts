// D-PENDING (#980): a failed turn's facts read into what a person can act on. The reasons are what pi
// 1.5.1 and 1.12.0 wrote in a container of our own against a stand-in for Kimi's API (2026-12-29).
import { expect, test } from "bun:test";
import { KEY_PROVIDER_INFO, modelAfter } from "../src/api-keys.ts";
import { providerError, readTrouble } from "../src/ai-trouble.ts";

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
  expect(read("your api key is invalid and the balance is zero")).toEqual({ detail: "your api key is invalid and the balance is zero" });
});

test("a key is never in what is shown, not even half of one", () => {
  const key = ["sk", "NotARealKeyAtAllJustForThisTest00"].join("-");
  expect(providerError(`401: {"message":"Incorrect API key provided: ${key}"}`).said).not.toContain("NotAReal");
  expect(providerError('401: {"message":"Incorrect API key provided: sk-abcd****wxyz."}').said).not.toContain("wxyz");
});

test("a model Ducter started people on moves to the next; the person's own never does", () => {
  expect(modelAfter("moonshotai-cn/kimi-k2.6")).toBe("moonshotai-cn/kimi-k3.1-pro");
  expect(modelAfter("moonshotai/kimi-k3.1-pro")).toBe("moonshotai/kimi-k3");
  expect(modelAfter("moonshotai/kimi-k3")).toBeUndefined();
  expect(modelAfter("moonshotai-cn/kimi-k2.7-code")).toBeUndefined();
  for (const i of Object.values(KEY_PROVIDER_INFO)) expect(i.pi?.was ?? []).not.toContain(i.pi?.model ?? "");
});
