// D1226: what lists call a task: a name kept beside its title, the work's own for a review or a test of it,
// the Auto's for a round; core's one cheap call for the tasks that came with none.
import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { PastMark } from "@ducter/protocol";
import { nameWidth } from "@ducter/protocol/src/names.ts";
import { cleanName, nameSaid, ownName } from "@ducter/protocol/src/task-name.ts";
import { createHarnessAsk, wholeAnswer } from "../src/judge.ts";
import { startCore } from "../src/core.ts";
import { openLog } from "../src/log.ts";
import { createRegistry } from "../src/registry.ts";
import { createTaskNames, NAMES_PER_CALL, readRows } from "../src/task-names.ts";
import { tempDir } from "./helpers.ts";

let cleanup: (() => void)[] = [];
afterEach(() => (cleanup.forEach((f) => f()), (cleanup = [])));

function boot() {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default" });
  cleanup.push(() => (log.close?.(), t.cleanup()));
  const tasks = createRegistry(log);
  const open = (taskId: string, title: string, more: object = {}, persona = "default") => {
    log.append({ persona, stream: `task:${taskId}`, origin: "partner", kind: "task_open", body: { taskId, title, project: "", place: { kind: "none" }, harness: "codex", brief: "b", ...more } as never });
    tasks.setState(taskId, "working", "hot");
  };
  const name = (taskId: string, n: string) => log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_named", body: { taskId, name: n, by: "partner" } });
  /** What core's own reading left in the Log. */
  const read = (taskId: string, more: object) => log.append({ stream: `task:${taskId}`, origin: "system", kind: "task_named", body: { taskId, by: "ducter", ...more } });
  return { log, tasks, open, name, read };
}
const rows = (r: Record<string, unknown>) => JSON.stringify({ rows: r });
/** The ids a prompt asks about. */
const asks = (p: string) => p.split("NAME THESE:\n")[1]!.split("\n").map((l) => l.split("\t")[0]!);

describe("the guard", () => {
  test("a name is short, whole and in the person's language; what it means is the writer's", () => {
    expect(cleanName(" 「草稿覆盖」。", "修复草稿")).toBe("草稿覆盖");
    expect(cleanName("一二三四五六七八九十一", "标题")).toBeUndefined(); // 22 columns
    expect(cleanName("Draft over…", "Fix")).toBeUndefined();
    expect(cleanName("", "Fix")).toBeUndefined();
    expect(cleanName("草稿覆盖", "Fix the draft")).toBeUndefined();
    expect(cleanName("Slack", "修 Slack 重连")).toBe("Slack");
    for (const own of ["「继续」按钮", "点了没反应的「继续」", '"Go" and "Stop"']) expect(cleanName(own, "修")).toBe(own); // its own quotes
    expect(cleanName("ログイン画面のリダイレクト不具合の件", "x")).toBeUndefined();
  });
  test("two tasks under way are never called the same", () => {
    expect(ownName("登录页", ["登录 页", "登录页 2"])).toBe("登录页 3");
    expect(ownName("Sign-in", ["sign-in"])).toBe("Sign-in 2");
    const wide = "一二三四五六七八九十";
    expect(ownName(wide, [wide])).toBe("一二三四五六七八九 2");
    expect(nameWidth(ownName(wide, [wide, "一二三四五六七八九 2"]))).toBeLessThanOrEqual(20);
  });
});

describe("the card", () => {
  test("the title stays; the name moves no row; a retitle keeps it, the newest wins", () => {
    const { tasks, open, name, log } = boot();
    open("t1", "修复草稿被另一台设备的旧内容覆盖");
    const at = tasks.get("t1")!.updatedAt;
    name("t1", "草稿覆盖");
    expect(tasks.get("t1")).toMatchObject({ title: "修复草稿被另一台设备的旧内容覆盖", name: "草稿覆盖", updatedAt: at });
    open("t1", "修复草稿覆盖，加上离线的情况");
    expect(tasks.get("t1")!.name).toBe("草稿覆盖");
    name("t1", "离线草稿");
    expect(tasks.get("t1")!.name).toBe("离线草稿");
    expect(createRegistry(log).get("t1")!.name).toBe("离线草稿"); // after a restart
  });

  test("a review has the work's name and its word, numbered from the second on; a review of a review is of the same work", () => {
    const { tasks, open, name } = boot();
    open("w", "修复草稿被覆盖");
    name("w", "草稿覆盖");
    open("r1", "独立复审 #1", { checks: { task: "w", as: "review" } });
    open("t", "实测 #1", { checks: { task: "w", as: "test" } });
    open("r2", "再审 #1", { checks: { task: "r1", as: "review" } });
    expect(tasks.get("r1")).toMatchObject({ name: "草稿覆盖", role: { as: "review", of: "w" } });
    expect(tasks.get("r1")!.role!.n).toBeUndefined();
    expect(tasks.get("t")!.role).toEqual({ as: "test", of: "w" });
    expect(tasks.get("r2")).toMatchObject({ name: "草稿覆盖", role: { as: "review", of: "w", n: 2 } });
    expect(nameSaid(tasks.get("r2")!, "zh")).toBe("草稿覆盖（复审 2）");
    name("w", "草稿合并"); // it follows the work
    expect(tasks.get("r1")!.name).toBe("草稿合并");
    open("lost", "复审不存在的", { checks: { task: "nope", as: "review" } });
    expect(tasks.get("lost")!.role).toBeUndefined();
  });

  test("a check of itself, a loop, or of another partner's task is no check", () => {
    const { tasks, open } = boot();
    open("a", "A", { checks: { task: "a", as: "review" } });
    expect(tasks.get("a")!.role).toBeUndefined();
    open("b", "B", { checks: { task: "a", as: "review" } });
    open("a", "A", { checks: { task: "b", as: "review" } });
    expect([tasks.get("a")!.role?.of, tasks.get("b")!.role?.of]).toEqual([undefined, undefined]);
    open("theirs", "离婚律师的预约材料", {}, "p2");
    open("mine", "看看", { checks: { task: "theirs", as: "review" } });
    expect(tasks.get("mine")!.role).toBeUndefined();
  });

  test("a mark read from the titles draws the row, gives way to what was recorded, and says it was only read", () => {
    const { log, tasks, open, name, read } = boot();
    open("w", "修复草稿被覆盖");
    name("w", "草稿覆盖");
    open("r", "独立复审 #2091 草稿覆盖修复");
    open("lost", "复审别人的一处改动");
    const at = tasks.get("r")!.updatedAt;
    read("r", { name: "草稿修复", as: "review", of: "w" });
    read("lost", { name: "别人的改动", as: "review" });
    expect(tasks.get("r")).toMatchObject({ name: "草稿覆盖", updatedAt: at, role: { as: "review", of: "w", read: true } });
    expect(tasks.get("lost")).toMatchObject({ name: "别人的改动", role: { as: "review", read: true } });
    expect(tasks.get("lost")!.role!.of).toBeUndefined();
    // A reading that puts work under another partner's, or under itself, keeps its word alone.
    open("theirs", "别人的", {}, "p2");
    open("x", "复审");
    read("x", { name: "那一处", as: "review", of: "theirs" });
    expect(tasks.get("x")!.role).toEqual({ as: "review", read: true });
    // The opener's word wins, whichever came first; a check of what turns out to be a check goes to the work.
    open("r", "独立复审 #2091 草稿覆盖修复", { checks: { task: "w", as: "test" } });
    expect(tasks.get("r")!.role).toEqual({ as: "test", of: "w" });
    open("rr", "再审一遍", { checks: { task: "mid", as: "review" } });
    open("mid", "独立复审草稿");
    open("rr", "再审一遍", { checks: { task: "mid", as: "review" } });
    // What was recorded stays under what it was recorded for, whatever a reading says of that; a reading goes on to the work.
    read("mid", { name: "草稿", as: "review", of: "w" });
    expect(tasks.get("rr")!.role).toEqual({ as: "review", of: "mid" });
    // The partner's own name for it stands over the one it would borrow; the word stays. A later reading can take it back.
    name("lost", "别处的改动");
    name("mid", "草稿初审");
    expect(tasks.get("lost")).toMatchObject({ name: "别处的改动", role: { as: "review", read: true } });
    expect(tasks.get("mid")).toMatchObject({ name: "草稿初审", role: { as: "review", of: "w", read: true } });
    read("lost", { none: true });
    expect(tasks.get("lost")!.role).toBeUndefined();
    expect(createRegistry(log).get("rr")!.role).toEqual(tasks.get("rr")!.role); // after a restart
  });

  test("the person's name wins over every other, on the work and on its review", () => {
    const { tasks, open, name } = boot();
    const marks: Record<string, PastMark> = {};
    tasks.setMarks((_p, id) => marks[id]);
    open("w", "修复草稿被覆盖");
    name("w", "草稿覆盖");
    open("r", "独立复审 #1", { checks: { task: "w", as: "review" } });
    marks.w = { name: "我的草稿" } as PastMark;
    name("w", "别的");
    expect(tasks.get("w")).toMatchObject({ name: "我的草稿", title: "我的草稿", original: "修复草稿被覆盖" });
    expect(tasks.get("r")!.name).toBe("我的草稿");
    marks.r = { name: "最后一遍" } as PastMark;
    expect(tasks.get("r")).toMatchObject({ name: "最后一遍", role: { as: "review", of: "w" } });
  });

  test("an Auto's round is called by its Auto and when it ran; one opened once at its time is a task like any other", () => {
    const { tasks, open, log } = boot();
    const routine = (routineId: string, name: string, trigger: object) => log.append({ stream: "channel", origin: "user", kind: "routine", body: { routineId, name, trigger, triggerWords: "", brief: "", by: "partner", state: "active" } as never });
    const ran = (routineId: string, taskId: string) => log.append({ stream: "channel", origin: "system", kind: "routine_run", body: { routineId, runId: `run-${taskId}`, scheduledFor: "2026-12-29T09:00:00Z", state: "started", taskId } as never });
    routine("r1", "早报", { kind: "time", every: "day", at: "09:00" });
    open("t1", "12 月 29 日的早报");
    ran("r1", "t1");
    expect(tasks.get("t1")).toMatchObject({ name: "早报", role: { as: "round" } });
    routine("r2", "周五发合同", { kind: "time", every: "once", at: "09:00" });
    open("t2", "周五发合同");
    ran("r2", "t2");
    expect(tasks.get("t2")!.role).toBeUndefined();
    expect(tasks.toName().map((x) => x.taskId)).toEqual(["t2"]);
  });
});

describe("the tasks that came with no name", () => {
  test("one call names all of them once, with what the others are called; the finished and the named are left alone", async () => {
    const { log, tasks, open, name } = boot();
    open("a", "把两套向量索引合并成一套");
    open("b", "修复登录后回到登录页");
    open("c", "修复登录页的错字");
    name("c", "登录页");
    open("old", "很久以前做完的");
    tasks.setState("old", "done", "parked");
    const asked: string[] = [];
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async (p) => (asked.push(p), `好的：${rows({ a: { name: "向量索引合并" }, b: { name: "登录页" } })}`) });
    n.look();
    await n.whenIdle();
    expect(asked).toHaveLength(1);
    expect(asks(asked[0]!)).toEqual(["a", "b", "c"]);
    expect(asked[0]).toContain('c\t修复登录页的错字\t(has its name, "登录页"');
    expect(asked[0]).not.toContain("很久以前");
    expect([tasks.get("a")!.name, tasks.get("b")!.name, tasks.get("old")!.name]).toEqual(["向量索引合并", "登录页 2", undefined]);
    expect(log.read({ stream: "task:a", kinds: ["task_named"] }).map((e) => (e.body as { by: string }).by)).toEqual(["ducter"]);
    n.look();
    await n.whenIdle();
    expect(asked).toHaveLength(1);
  });

  test("reviews nobody recorded get their word, and their work where the titles say whose; a wrong one is not taken", async () => {
    const { log, tasks, open } = boot();
    open("w", "修复 #2078 草稿覆盖");
    open("r1", "独立复审草稿覆盖修复");
    open("r2", "再审草稿覆盖修复");
    open("r3", "复审一处找不到的改动");
    open("theirs", "别的伙伴的", {}, "p2");
    const n = createTaskNames({
      log,
      tasks,
      settleMs: 0,
      ask: async (_p, who) => (who === "p2" ? rows({ theirs: { name: "别的" } }) : rows({ w: { name: "草稿覆盖" }, r1: { name: "草稿", as: "review", of: "w" }, r2: { name: "草稿覆盖", as: "review", of: "r1" }, r3: { name: "那处改动", as: "review", of: "theirs" } })),
    });
    n.look();
    await n.whenIdle();
    expect(tasks.get("r1")).toMatchObject({ name: "草稿覆盖", role: { as: "review", of: "w", read: true } });
    // Under a review: no. It keeps its word, and a name its work has too tells no two rows alike.
    expect(tasks.get("r2")).toMatchObject({ name: "草稿覆盖", role: { as: "review", read: true } });
    expect(tasks.get("r2")!.role!.of).toBeUndefined();
    expect(tasks.get("r3")).toMatchObject({ name: "那处改动", role: { as: "review", read: true } });
  });

  test("each partner's tasks are asked about alone, and no name of another's is told or counted", async () => {
    const { log, tasks, open } = boot();
    open("b", "离婚律师的预约材料", {}, "p2");
    open("a", "找律师的事");
    const asked: [string, string][] = [];
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async (p, who) => (asked.push([who, p]), rows({ [asks(p)[0]!]: { name: "律师" } })) });
    n.look();
    await n.whenIdle();
    expect(asked.map(([who, p]) => [who, asks(p)])).toEqual([["p2", ["b"]], ["default", ["a"]]]);
    expect(asked[1]![1]).not.toContain("离婚");
    expect([tasks.get("a")!.name, tasks.get("b")!.name]).toEqual(["律师", "律师"]);
    expect(log.read({ stream: "task:b", kinds: ["task_named"] })[0]!.persona).toBe("p2");
    expect([tasks.namesNow("default"), tasks.namesNow("default", "a")]).toEqual([["律师"], []]);
  });

  test("on a real home: a second partner is asked about by itself and is told only its own names", async () => {
    const t = tempDir();
    const asked: [string, string][] = [];
    const core = startCore({ dataDir: t.dir, port: 0, partners: true, names: { settleMs: 0, ask: async (p, who) => (asked.push([who, p]), rows({ [asks(p)[0]!]: { name: `的 ${who}` } })) } });
    cleanup.push(() => (void core.stop(), t.cleanup()));
    core.setPartner({ onTrigger: () => {} });
    core.setPartnerFactory(() => ({ onTrigger: () => {} }));
    core.partners.add({ name: "小新" });
    const theirs = core.partnerView("p2");
    for (const [log, id, title] of [[theirs.log, "b", "离婚律师的预约材料"], [core.log, "a", "整理发布计划"]] as const) {
      log.append({ stream: `task:${id}`, origin: "partner", kind: "task_open", body: { taskId: id, title, project: "", place: { kind: "none" }, harness: "codex", brief: "b" } });
      core.tasks.setState(id, "working", "hot");
    }
    for (let i = 0; i < 400 && !(core.tasks.get("a")?.name && core.tasks.get("b")?.name); i++) await Bun.sleep(5);
    expect(asked.map(([who, p]) => `${who} ${asks(p)}`).sort()).toEqual(["default a", "p2 b"]);
    expect(theirs.tasks.namesNow!("default")).toEqual(["的 p2"]); // whatever is asked for, its own
    expect(core.tasks.namesNow!("default")).toEqual(["的 default"]);
  });

  test("the first failure ends the run; it is tried again spaced out, then by whatever opens or moves next", async () => {
    const { log, tasks, open } = boot();
    for (let i = 0; i < 50; i++) open(`t${i}`, `Task number ${i}`);
    let calls = 0;
    let up = false;
    const n = createTaskNames({ log, tasks, settleMs: 0, retryMs: [15, 15, 15], ask: async (p) => {
      calls++;
      if (!up) throw new Error("529");
      expect(asks(p).length).toBeLessThanOrEqual(NAMES_PER_CALL);
      return rows(Object.fromEntries(asks(p).map((x) => [x, { name: `N ${x}` }])));
    } });
    cleanup.push(() => n.stop());
    log.subscribe((e) => n.onEvent(e));
    n.look();
    await n.whenIdle();
    expect(calls).toBe(1);
    await Bun.sleep(150);
    expect(calls).toBe(4); // and no more by itself
    up = true;
    tasks.setState("t1", "blocked", "parked");
    await n.whenIdle();
    expect(calls).toBe(7);
    expect(tasks.toName()).toEqual([]);
  });

  test("what no name comes of is asked about three times, also across restarts; a new title begins again", async () => {
    const { log, open, tasks } = boot();
    open("a", "第一件");
    open("b", "第二件");
    let asked: string[][] = [];
    const start = async (answer: string) => {
      const n = createTaskNames({ log, tasks: createRegistry(log), settleMs: 0, retryMs: [60_000], ask: async (p) => (asked.push(asks(p)), answer) });
      n.look();
      await n.whenIdle();
      n.stop();
    };
    log.append({ stream: "task:a", origin: "system", kind: "task_named", body: { taskId: "a", by: "ducter" } }); // how a failed call was once written: no try
    for (let i = 0; i < 4; i++) await start("You've hit your usage limit · resets 5pm");
    expect(log.read({ stream: "task:b", kinds: ["task_named"] })).toEqual([]);
    expect(asked).toHaveLength(4);
    asked = [];
    await start(rows({ a: { name: "一个长得哪一行都放不下的名字" }, b: { name: "第二" } }));
    for (let i = 0; i < 4; i++) await start(rows({}));
    expect(asked).toEqual([["a", "b"], ["a"], ["a"]]);
    expect(tasks.get("a")!.name).toBeUndefined();
    asked = [];
    open("a", "第一件，换了做法");
    await start(rows({ a: { name: "换了做法" } }));
    expect(asked).toEqual([["a"]]);
    expect(tasks.get("a")!.name).toBe("换了做法");
  });

  test("a limit's own words, or a call cut short, are no answer", async () => {
    const t = tempDir();
    cleanup.push(t.cleanup);
    const ends = (raw: object) => ({ start: async () => ({ send: async () => {}, interrupt: async () => {}, close: async () => {}, events: async function* () { yield { role: "assistant", text: '{"rows":{}}' }; yield { role: "system", turnEnd: true, raw: { kind: "turn_ended", ...raw } }; } }) }) as never;
    const ask = (raw: object) => createHarnessAsk({ harness: () => ends(raw), pick: () => ({ harness: "claude-code" }), dataDir: t.dir, cheap: true })("q");
    expect(wholeAnswer(await ask({ outcome: "completed" }))).toBe('{"rows":{}}');
    for (const outcome of ["failed", "aborted"]) {
      const r = await ask({ outcome, failure: "quota" });
      expect(() => wholeAnswer(r)).toThrow("failed");
    }
    expect(() => wholeAnswer({ text: '{"rows":{}}', tokens: 1, cut: true })).toThrow("time");
  });

  test("one partner's agent that fails keeps no other partner's tasks waiting", async () => {
    const { log, tasks, open } = boot();
    open("b", "hers", {}, "p2");
    open("a", "mine");
    const who: string[] = [];
    const n = createTaskNames({ log, tasks, settleMs: 0, retryMs: [60_000], ask: async (p, id) => {
      who.push(id);
      if (id === "p2") throw new Error("not signed in");
      return rows(Object.fromEntries(asks(p).map((x) => [x, { name: `N ${x}` }])));
    } });
    cleanup.push(() => n.stop());
    log.subscribe((e) => n.onEvent(e));
    n.look();
    await n.whenIdle();
    open("c", "mine too");
    await n.whenIdle();
    expect(who).toEqual(["p2", "default", "default"]);
    expect([tasks.get("a")!.name, tasks.get("b")!.name, tasks.get("c")!.name]).toEqual(["N a", undefined, "N c"]);
  });

  test("a task the partner named is read once for whether it is a check, and keeps its name", async () => {
    const { log, tasks, open, name } = boot();
    open("r", "Review Dana's PR #13188: token refresh");
    name("r", "Token refresh");
    open("w", "Fix the flaky sync test");
    name("w", "Flaky sync test");
    open("said", "Second look at the sync test", { checks: { task: "w", as: "review" } });
    const asked: string[][] = [];
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async (p) => (asked.push(asks(p)), rows({ r: { name: "Dana's PR", as: "review" }, w: { name: "Other" } })) });
    cleanup.push(() => n.stop());
    for (let i = 0; i < 2; i++) {
      n.look();
      await n.whenIdle();
    }
    expect(asked).toEqual([["r", "w"]]);
    expect(tasks.get("r")).toMatchObject({ name: "Token refresh", role: { as: "review", read: true } });
    expect(tasks.get("w")!.name).toBe("Flaky sync test");
    expect(tasks.get("w")!.role).toBeUndefined();
    expect(createRegistry(log).toName()).toEqual([]); // nor at the next start
    open("w", "Review the flaky sync test"); // another title is another question
    expect(tasks.toName().map((x) => [x.taskId, x.name])).toEqual([["w", "Flaky sync test"]]);
  });

  test("a new title while the call is out: the name of the old one is dropped and it is asked anew", async () => {
    const { log, tasks, open } = boot();
    open("a", "修复登录页");
    let calls = 0;
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async () => (++calls === 1 ? (open("a", "重做整个支付流程"), rows({ a: { name: "登录页" } })) : rows({ a: { name: "支付流程" } })) });
    n.look();
    await n.whenIdle();
    expect([calls, tasks.get("a")!.name]).toEqual([2, "支付流程"]);
  });

  test("a name the person or the partner gave while the call was out stays", async () => {
    const { log, tasks, open, name } = boot();
    open("a", "第一件");
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async () => (name("a", "先来的"), rows({ a: { name: "后来的" } })) });
    n.look();
    await n.whenIdle();
    expect(tasks.get("a")!.name).toBe("先来的");
  });

  test("the work of a review under way is named, never the review", () => {
    const { tasks, open } = boot();
    open("w", "修复草稿被覆盖");
    tasks.setState("w", "done", "parked");
    open("r", "独立复审", { checks: { task: "w", as: "review" } });
    expect(tasks.toName().map((x) => x.taskId)).toEqual(["w"]);
  });

  test("an answer that is no answer is told from one that has nothing for a row", () => {
    const list = [{ id: "a", title: "A" }];
    for (const cut of ["sorry", '{"rows":[1]}', '{"rows":{"a":{"name":"Hal']) expect(readRows(cut, list, [])).toBeUndefined();
    expect(readRows('{"rows":{}}', list, [])!.size).toBe(0);
  });

  test("whose work it checks is only a row it was shown that does work of its own", () => {
    const list = [{ id: "r", title: "Review the fix" }, { id: "w", title: "Fix" }];
    const others = [{ id: "o", title: "Other" }, { id: "oc", title: "Another review", as: "review" }];
    const of = (x: string) => readRows(rows({ r: { name: "Fix", as: "review", of: x }, w: { name: "Fix" } }), list, others)!.get("r");
    expect(of("w")).toEqual({ name: "Fix", as: "review", of: "w" });
    expect(of("o")!.of).toBe("o");
    for (const bad of ["r", "oc", "made-up"]) expect(of(bad)).toEqual({ name: "Fix", as: "review" });
  });
});
