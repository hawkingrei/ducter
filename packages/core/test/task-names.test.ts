// D-PENDING-NAME: what lists call a task: a name kept beside its title, the work's own for a review or a test of it,
// the Auto's for a round; core's one cheap call for the tasks that came with none.
import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { PastMark } from "@ducter/protocol";
import { cleanName, nameSaid, ownName } from "@ducter/protocol/src/task-name.ts";
import { openLog } from "../src/log.ts";
import { createRegistry } from "../src/registry.ts";
import { createTaskNames, namesFrom } from "../src/task-names.ts";
import { tempDir } from "./helpers.ts";

let cleanup: (() => void)[] = [];
afterEach(() => (cleanup.forEach((f) => f()), (cleanup = [])));

function boot() {
  const t = tempDir();
  const log = openLog({ path: join(t.dir, "ducter.db"), persona: "default" });
  cleanup.push(() => (log.close?.(), t.cleanup()));
  const tasks = createRegistry(log);
  const open = (taskId: string, title: string, more: object = {}) => {
    log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_open", body: { taskId, title, project: "", place: { kind: "none" }, harness: "codex", brief: "b", ...more } as never });
    tasks.setState(taskId, "working", "hot");
  };
  const name = (taskId: string, n: string) => log.append({ stream: `task:${taskId}`, origin: "partner", kind: "task_named", body: { taskId, name: n, by: "partner" } });
  return { log, tasks, open, name };
}

describe("the guard", () => {
  test("a name is short, whole and in the person's language; what it means is the writer's", () => {
    expect(cleanName(" 「草稿覆盖」。", "修复草稿")).toBe("草稿覆盖");
    expect(cleanName("一二三四五六七八九十一", "标题")).toBeUndefined(); // 22 columns
    expect(cleanName("Draft over…", "Fix")).toBeUndefined();
    expect(cleanName("", "Fix")).toBeUndefined();
    expect(cleanName("草稿覆盖", "Fix the draft")).toBeUndefined();
    expect(cleanName("Slack", "修 Slack 重连")).toBe("Slack");
  });
  test("two tasks under way are never called the same", () => {
    expect(ownName("登录页", ["登录 页", "登录页 2"])).toBe("登录页 3");
    expect(ownName("Sign-in", ["sign-in"])).toBe("Sign-in 2");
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
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async (p) => (asked.push(p), '好的：{"names":{"a":"向量索引合并","b":"登录页"}}') });
    n.look();
    await n.whenIdle();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("already called: 登录页");
    expect(asked[0]).not.toContain("很久以前");
    expect([tasks.get("a")!.name, tasks.get("b")!.name, tasks.get("old")!.name]).toEqual(["向量索引合并", "登录页 2", undefined]);
    expect(log.read({ stream: "task:a", kinds: ["task_named"] }).map((e) => (e.body as { by: string }).by)).toEqual(["ducter"]);
    n.look();
    await n.whenIdle();
    expect(asked).toHaveLength(1);
  });

  test("a call that fails, or a name that can't be one, leaves the title and is not asked again", async () => {
    const { log, tasks, open } = boot();
    let calls = 0;
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async () => (++calls === 1 ? Promise.reject(new Error("offline")) : '{"names":{"b":"一个长得哪一行都放不下的名字"}}') });
    log.subscribe((e) => n.onEvent(e));
    open("a", "第一件");
    await n.whenIdle();
    open("b", "第二件");
    await n.whenIdle();
    open("b", "第二件，改了说法");
    await n.whenIdle();
    expect(calls).toBe(2);
    expect([tasks.get("a")!.name, tasks.get("b")!.name]).toEqual([undefined, undefined]);
  });

  test("a name the person or the partner gave while the call was out stays", async () => {
    const { log, tasks, open, name } = boot();
    open("a", "第一件");
    const n = createTaskNames({ log, tasks, settleMs: 0, ask: async () => (name("a", "先来的"), '{"names":{"a":"后来的"}}') });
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

  test("an answer that is no answer names nothing", () => {
    expect(namesFrom("sorry", [{ id: "a", title: "A" }], []).size).toBe(0);
    expect(namesFrom('{"names":[1]}', [{ id: "a", title: "A" }], []).size).toBe(0);
  });
});
