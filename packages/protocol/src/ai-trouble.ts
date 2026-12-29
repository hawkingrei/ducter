// D-PENDING (#980): why an AI couldn't answer, as facts a person can act on. A failed turn carries
// the provider's HTTP status and its error type; this reads them into one of a few kinds, so the
// partner says what is wrong and the one thing to do, with the provider's own short reason a tap away.
//
// Only structure is read: the status, the error's own type or code, the failure class OAR gives.
// The provider's sentence is shown, never matched. pi writes a provider's error as
// `401: {"message":…,"type":…}` (OpenAI-shaped APIs, pi 1.5.1 to 1.12.0, run live) or
// `401 {"error":{…}}` (Anthropic's); OAR 0.159.1 reads only the second, so the first arrives here
// as "unknown" with its status still in the reason.
import { redact } from "./redact.ts";
import { KEY_PROVIDER_INFO, type KeyProvider } from "./api-keys.ts";

/**
 * auth: the key or sign-in isn't accepted; balance: the account has no money left; model: that
 * model isn't offered (any more, or to this account); refused: it answered no for a reason of its
 * own (403); unreachable: no connection; silent: it took the question and never said a word.
 */
export type AiTroubleKind = "auth" | "balance" | "model" | "refused" | "unreachable" | "silent";

export interface AiTrouble {
  kind: AiTroubleKind;
  /** Whose key it is (pi on a pasted key); absent: the agent's own sign-in. */
  provider?: KeyProvider;
  /** The model asked for, as the provider names it (kind "model" says it). */
  model?: string;
  status?: number;
  /** The provider's own short words, with nothing secret in them. */
  detail?: string;
}

/** What a failed turn says about itself: OAR's class, status and reason, or an open that was refused. */
export interface FailedTurn {
  failure?: string;
  status?: number;
  reason?: string;
}

/** Error types and codes that say more than their status does (Kimi answers an empty account with a 429). */
const TYPES: Record<string, AiTroubleKind | "busy"> = {
  invalid_authentication_error: "auth",
  incorrect_api_key_error: "auth",
  invalid_api_key: "auth",
  authentication_error: "auth",
  exceeded_current_quota_error: "balance",
  insufficient_quota: "balance",
  billing_error: "balance",
  credit_balance_exhausted: "balance",
  resource_not_found_error: "model",
  model_not_found: "model",
  engine_overloaded_error: "busy",
  rate_limit_reached_error: "busy",
  rate_limit_exceeded: "busy",
  rate_limit_error: "busy",
  overloaded_error: "busy",
  server_error: "busy",
  server_unavailable: "busy",
};
const STATUS: Record<number, AiTroubleKind | "busy"> = { 401: "auth", 402: "balance", 403: "refused", 404: "model", 429: "busy", 500: "busy", 502: "busy", 503: "busy", 504: "busy", 529: "busy" };
/** OAR's own classes, when it had the status or the type. */
const CLASSES: Record<string, AiTroubleKind | "busy"> = { auth: "auth", billing: "balance", model_unavailable: "model", rate_limited: "busy", overloaded: "busy", network: "unreachable", provider: "busy", silent: "silent" };
/** No status, because nothing answered: the OpenAI SDK's own fixed head (its APIConnectionError) or a system error code. */
const NO_CONNECTION = /^Connection error\.|\b(?:ENOTFOUND|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|EAI_AGAIN)\b/;

/** The same SDK's fixed head when the wait for an answer ran out (APIConnectionTimeoutError; pi after 5 minutes). */
const TIMED_OUT = /^Request timed out\./;

const DETAIL_MAX = 240;
/** Shown to the person and kept in the Log: never a key, not even one a provider half-masked. */
const shown = (s: unknown): string | undefined => {
  if (typeof s !== "string") return undefined;
  const t = redact(s.replace(/\s+/g, " ").trim()).replace(/\b(?:sk|ak|xai|gsk)[-_][\w*.…-]{4,}/gi, "…");
  return t ? (t.length > DETAIL_MAX ? `${t.slice(0, DETAIL_MAX - 1)}…` : t) : undefined;
};

/** The status, type and sentence out of the envelope an agent puts a provider's error in. */
export function providerError(reason: string | undefined): { status?: number; types: string[]; said?: string } {
  const m = /^\s*(?:(\d{3}):?\s+)?([\s\S]*)$/.exec(reason ?? "")!;
  const rest = m[2]!.trim();
  let body: any;
  try {
    body = rest.startsWith("{") ? JSON.parse(rest) : undefined;
  } catch {
    body = undefined;
  }
  const e = body && typeof body.error === "object" && body.error ? body.error : body;
  const types = [e?.code, e?.type].filter((x): x is string => typeof x === "string");
  const said = shown(body ? e?.message : rest);
  return { ...(m[1] ? { status: Number(m[1]) } : {}), types, ...(said ? { said } : {}) };
}

/** Whose key a pi model runs on ("moonshotai-cn/kimi-k3" is Kimi's). */
export const keyProviderOf = (model: string | undefined): KeyProvider | undefined => {
  const p = model?.includes("/") ? model.split("/")[0] : undefined;
  return p ? Object.values(KEY_PROVIDER_INFO).find((i) => i.pi?.provider === p)?.id : undefined;
};

/**
 * What a failed turn's facts come to. busy: a throttle or an overload, which passes by itself (the
 * hold's own "too busy"). Undefined kind: nothing structured says; `detail` still carries its words.
 */
export function readTrouble(harness: string, f: FailedTurn, model?: string): { kind?: AiTroubleKind | "busy"; trouble?: AiTrouble; detail?: string } {
  const p = providerError(f.reason);
  const status = f.status ?? p.status;
  const typed = p.types.map((t) => TYPES[t]).find(Boolean);
  const kind = typed ?? (status !== undefined ? STATUS[status] : undefined) ?? CLASSES[f.failure ?? ""] ?? (status !== undefined ? undefined : TIMED_OUT.test(f.reason ?? "") ? "silent" : NO_CONNECTION.test(f.reason ?? "") ? "unreachable" : undefined);
  const detail = p.said;
  if (!kind || kind === "busy") return { ...(kind ? { kind } : {}), ...(detail ? { detail } : {}) };
  const provider = harness === "pi" ? keyProviderOf(model) : undefined;
  return {
    kind,
    ...(detail ? { detail } : {}),
    trouble: {
      kind,
      ...(provider ? { provider } : {}),
      ...(model ? { model: model.split("/").slice(1).join("/") || model } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(detail ? { detail } : {}),
    },
  };
}

/** A Latin name beside Chinese gets its space (D78). */
const spaced = (s: string) => s.replace(/([A-Za-z0-9.])(?=\p{Script=Han})/gu, "$1 ").replace(/(\p{Script=Han})(?=[A-Za-z0-9])/gu, "$1 ");

/**
 * The line under what the partner thinks with, in Settings › Partner, where the fix is at hand: what
 * went wrong, the one thing to do here, and who answers meanwhile. Said by the home, so the web, the
 * phone and the Mac all show the same words. `from`, `to`: the agents' names.
 */
export function troubleHere(t: AiTrouble, from: string, to?: string): { zh: string; en: string } {
  const who = (l: "zh" | "en") => (t.provider ? KEY_PROVIDER_INFO[t.provider].name[l] : from);
  const zh = who("zh");
  const en = who("en");
  const model = t.model ?? "";
  const why: Record<AiTroubleKind, [string, string]> = {
    auth: t.provider ? [`${zh}不认这个 API 密钥。贴一个新的。`, `${en} didn't accept the API key. Paste a new one.`] : [`${zh}的登录失效了。去「你的设备」重新登录一下。`, `${en} is signed out. Sign in again in Your devices.`],
    balance: [`${zh}的账户没有余额了。去充值一下。`, `Your ${en} account is out of credit. Top it up.`],
    model: [`${zh}没有 ${model} 这个模型了。换一个模型。`, `${en} no longer offers ${model}. Pick another model.`],
    refused: [`${zh}拒绝了这次请求。`, `${en} refused the request.`],
    unreachable: [`连不上${zh}。看看运行 Ducter 的电脑能不能上网。`, `Can't reach ${en}. Check that the computer running Ducter is online.`],
    silent: [`${zh}收到了消息，一直没有回应。`, `${en} got the message but never answered.`],
  };
  const [z, e] = why[t.kind];
  return to ? { zh: spaced(`${z}\n这会儿先用${to}答你。`), en: `${e}\n${to} is answering for now.` } : { zh: spaced(`${z}\n好了就按顺序回你。`), en: `${e}\nMessages are answered in order once it works.` };
}

/** Something only the person can mend (a key, a balance, a model); else it may pass by itself. */
export const troubleIsYours = (t: AiTrouble) => t.kind !== "unreachable" && t.kind !== "silent";
