// How Ducter starts a Chrome (D-PENDING-BOX): its own sandbox stays on an ordinary computer; in the container
// image, where Docker allows none, a fence of files stands in. The real thing runs in scripts/ci/image-check.sh.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { quitStale, sandboxBlocked } from "../src/browser/chrome.ts";
import { chromeRun, type RunSys } from "../src/browser/run.ts";
import { tempDir } from "./helpers.ts";

let td: ReturnType<typeof tempDir>;
beforeEach(() => void (td = tempDir()));
afterEach(() => td.cleanup());

const sys = (o: Partial<RunSys> = {}): RunSys => ({ image: true, works: () => false, exists: () => true, real: (p) => p, tmp: td.dir, env: { PATH: "/usr/bin", TZ: "Asia/Shanghai", SOME_API_KEY: "not-a-key" }, ...o });
const args = ["--mute-audio", "about:blank"];
const isFence = (argv: string[]) => argv[0] === "setpriv";

describe("an ordinary computer", () => {
  test("keeps Chrome's sandbox, whatever would work; root goes without, as before", () => {
    const here = sys({ image: false, works: () => { throw new Error("nothing is tried here"); } });
    expect(chromeRun("/c/chrome", args, { write: ["/p"], sys: here })).toEqual({ argv: ["/c/chrome", ...args] });
    expect(chromeRun("/c/chrome", args, { root: true, write: ["/p"], sys: here })).toEqual({ argv: ["/c/chrome", "--no-sandbox", ...args] });
  });
});

describe("the container image", () => {
  test("a container that allows namespaces keeps Chrome's sandbox", () => {
    const r = chromeRun("/c/chrome", args, { write: ["/p"], sys: sys({ works: (a) => a[0] === "unshare" }) });
    expect(r).toEqual({ argv: ["/c/chrome", "--disable-dev-shm-usage", ...args] });
  });

  test("Docker's default: no sandbox, inside the fence, with none of Ducter's own keys", () => {
    const r = chromeRun("/data/.ducter/browser/1/chrome-linux64/chrome", args, { write: ["/data/.ducter/browser-profiles/default"], sys: sys({ works: isFence }) });
    expect(r.argv[0]).toBe("setpriv");
    expect(r.argv.slice(r.argv.indexOf("/data/.ducter/browser/1/chrome-linux64/chrome"))).toEqual(["/data/.ducter/browser/1/chrome-linux64/chrome", "--no-sandbox", "--disable-dev-shm-usage", ...args]);
    const rules = r.argv.filter((a) => a.startsWith("path-beneath:")).map((a) => a.split(":"));
    const mine = rules.filter((x) => x[2]!.startsWith("/data"));
    expect(mine.map((x) => x[2])).toEqual(["/data/.ducter/browser/1/chrome-linux64", "/data/.ducter/browser-profiles/default"]);
    expect(mine[0]![1]).not.toContain("write-file"); // Chrome can't change its own program
    expect(rules.some((x) => x[2] === "/tmp" || x[2] === "/")).toBe(false);
    const tmp = join(td.dir, "ducter-browser");
    expect(r.env).toEqual({ PATH: "/usr/bin", TZ: "Asia/Shanghai", HOME: tmp, TMPDIR: tmp });
    expect(existsSync(tmp)).toBe(true);
  });

  test("an older kernel gets the fence it knows; one with none, the container alone", () => {
    const old = chromeRun("/c/chrome", args, { write: ["/p"], sys: sys({ works: (a) => isFence(a) && !a.join(" ").includes("truncate") }) });
    expect(old.argv.join(" ")).toContain("refer");
    expect(old.argv.join(" ")).not.toContain("truncate");
    const none = chromeRun("/c/chrome", args, { write: ["/p"], sys: sys() });
    expect(none.argv).toEqual(["/c/chrome", "--no-sandbox", "--disable-dev-shm-usage", ...args]);
    expect(none.env).not.toHaveProperty("SOME_API_KEY");
  });

  test("never the line for Ubuntu's AppArmor: there is no sudo", () => {
    expect(sandboxBlocked({ image: true, read: () => "1", exists: () => false })).toBe(false);
  });

  test("the lock of the container this one replaced goes; one of this container's stays Chrome's to judge", async () => {
    const lock = join(td.dir, "SingletonLock");
    const locked = (target: string) => (mkdirSync(td.dir, { recursive: true }), symlinkSync(target, lock));
    const here = { image: true, host: "new-box" };
    const nobody = async () => ({ code: 1, out: "" });
    locked("old-box-41");
    await quitStale(td.dir, nobody, here);
    expect(() => lstatSync(lock)).toThrow();
    locked("new-box-41");
    await quitStale(td.dir, nobody, here);
    expect(lstatSync(lock).isSymbolicLink()).toBe(true);
  });

  test("on a computer, another name in the lock is left alone", async () => {
    symlinkSync("other-mac-41", join(td.dir, "SingletonLock"));
    await quitStale(td.dir, async () => ({ code: 1, out: "" }), { image: false, host: "this-mac" });
    expect(lstatSync(join(td.dir, "SingletonLock")).isSymbolicLink()).toBe(true);
  });
});
