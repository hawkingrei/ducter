// D1224 (#980): which model pi would take with none named, only as far as Ducter must know: whether it is one
// its provider has retired. pi takes the person's own `defaultModel` or `enabledModels` (its settings.json, or
// the project's .pi/settings.json), else the default of the first provider it has a sign-in for (pi 1.5.1 and
// 1.12.0, model-resolver findInitialModel). So with any other provider's sign-in about, nothing is known here.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { keyProviderOf } from "@ducter/protocol/src/ai-trouble.ts";
import { KEY_PROVIDER_INFO } from "@ducter/protocol/src/api-keys.ts";
import { HARNESS_KEYS } from "@ducter/protocol/src/harnesses.ts";
import { harnessKey } from "./oar.ts";
import type { Brain } from "@ducter/protocol";

const json = (path: string): any => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
};

/** The model the partner thinks with, when pi's own default would be a retired one of the same provider; else undefined (pi's own pick stands). */
export function inPlaceOfRetired(brain: Brain | undefined, cwd: string, dataDir: string, env: Record<string, string | undefined> = process.env): string | undefined {
  const mine = brain?.harness === "pi" ? keyProviderOf(brain.model) : undefined;
  const info = mine && KEY_PROVIDER_INFO[mine];
  if (!info?.pi?.defaultGone) return undefined;
  const dir = env.PI_CODING_AGENT_DIR || join(env.HOME || homedir(), ".pi", "agent");
  for (const f of [join(dir, "settings.json"), ...(cwd ? [join(cwd, ".pi", "settings.json")] : [])]) {
    const s = json(f);
    if (s?.defaultModel || s?.enabledModels?.length) return undefined;
  }
  const signedIn = [...HARNESS_KEYS.pi.filter((k) => harnessKey(dataDir, k, env)), ...Object.keys(json(join(dir, "auth.json")) ?? {}), ...Object.keys(json(join(dir, "models.json"))?.providers ?? {})];
  const its = new Set([info.env, ...Object.values(KEY_PROVIDER_INFO).flatMap((i) => (i.env === info.env && i.pi ? [i.pi.provider] : []))]);
  return signedIn.every((x) => its.has(x)) ? brain!.model : undefined;
}
