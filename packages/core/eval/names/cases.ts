// Made-up tasks in the shape real lists have (counts measured on one home, 2026-12-29, never its words): titles
// lead with the verb and the product, a third are reviews of another task's work, half pass 40 columns.
// `ask` is how the person thinks of it when they look for its row: never the title's own opening words.
// demo-task-names.ts and the Mac's shots draw list A; run.ts reads all of them.

export type CheckAs = "review" | "test";
export interface NameCase {
  id: string;
  title: string;
  /** What the person said when it was opened. */
  said: string;
  /** What the person has in mind when they look for it. */
  ask: string;
  /** Set where the task was opened to review or test another's work. */
  checks?: { task: string; as: CheckAs };
}
export interface NameList {
  id: string;
  lang: "zh" | "en";
  tasks: NameCase[];
}

/** A developer's evening on one product, "Orchard": fourteen under way, five of them reviews or tests. */
const A: { id: string; zh: [string, string, string]; en: [string, string, string]; checks?: NameCase["checks"] }[] = [
  {
    id: "a1",
    zh: ["修复 Orchard #2078 草稿覆盖并复现两台设备同时编辑的情况", "两台设备一起改，后保存的把先保存的草稿盖掉了，修一下 #2078", "草稿被另一台设备盖掉的那个修复"],
    en: ["Fix Orchard #2078 where a draft is overwritten, and reproduce it with two devices editing", "Two devices editing, the later save wipes the earlier draft, fix #2078", "the fix for drafts being wiped by another device"],
  },
  {
    id: "a2",
    zh: ["独立复审 Orchard #2091 草稿覆盖修复的并发与回滚路径", "找人单独再审一遍草稿覆盖那个修复", "有人在审草稿覆盖修复的那一条"],
    en: ["Independent review of Orchard #2091, the draft overwrite fix, its concurrency and rollback paths", "Have someone else review the draft overwrite fix", "the one reviewing the draft overwrite fix"],
    checks: { task: "a1", as: "review" },
  },
  {
    id: "a3",
    zh: ["修复 Orchard #2083 导出 PDF 时中文断行错位", "导出的 PDF 中文换行乱了，#2083", "PDF 里中文换行不对的修复"],
    en: ["Fix Orchard #2083 where Chinese lines break in the wrong place in an exported PDF", "Chinese line breaks are wrong in the exported PDF, #2083", "the fix for bad Chinese line breaks in PDFs"],
  },
  {
    id: "a4",
    zh: ["独立复审 Orchard #2095 PDF 中文断行修复并核对字体回退", "审一下 PDF 断行的修复", "审 PDF 换行修复的那一条"],
    en: ["Independent review of Orchard #2095, the PDF line break fix, checking the font fallback", "Review the PDF line break fix", "the one reviewing the PDF line break fix"],
    checks: { task: "a3", as: "review" },
  },
  {
    id: "a5",
    zh: ["打磨 Orchard 移动端：底栏、手势和空状态逐屏过一遍", "手机上看着糙，一屏一屏打磨", "把手机上的界面弄精致"],
    en: ["Polish Orchard on mobile: go through the bottom bar, gestures and empty states screen by screen", "It looks rough on the phone, polish it screen by screen", "making the phone screens look good"],
  },
  {
    id: "a6",
    zh: ["实测 Orchard 移动端打磨后的返回手势和底栏在小屏上的表现", "手机打磨完在小屏上真测一遍", "在小屏手机上真机测打磨结果的那一条"],
    en: ["Test the polished Orchard mobile build on a small screen: the back gesture and the bottom bar", "Test the mobile polish on a small phone for real", "the one testing the phone polish on a small device"],
    checks: { task: "a5", as: "test" },
  },
  {
    id: "a7",
    zh: ["给 Orchard 做年度回顾分享页，能存成图片发出去", "年终了，做个年度回顾的分享页", "年终回顾、能发出去的那个页面"],
    en: ["Build Orchard's year in review page that can be saved as a picture and shared", "Year end, make a year in review page people can share", "the shareable year-end page"],
  },
  {
    id: "a8",
    zh: ["修复 Orchard 登录后偶尔回到登录页并补一条端到端测试", "登录完有时候又跳回登录页", "登录完又被踢回去的问题"],
    en: ["Fix Orchard sometimes returning to the sign-in page after signing in, and add an end-to-end test", "After signing in it sometimes goes back to the sign-in page", "being thrown back out right after signing in"],
  },
  {
    id: "a9",
    zh: ["独立复审 Orchard #2088 登录回跳修复与会话续期", "登录回跳那个也审一下", "审登录回跳修复的那一条"],
    en: ["Independent review of Orchard #2088, the sign-in bounce fix and session renewal", "Review the sign-in bounce fix as well", "the one reviewing the sign-in bounce fix"],
    checks: { task: "a8", as: "review" },
  },
  {
    id: "a10",
    zh: ["把 Orchard 的两套向量索引合并成一套并迁移旧数据", "两套向量索引合成一套，老数据也迁过去", "向量索引二合一"],
    en: ["Merge Orchard's two vector indexes into one and migrate the old data", "Merge the two vector indexes into one, old data too", "turning two vector indexes into one"],
  },
  {
    id: "a11",
    zh: ["独立复审 Orchard #2097 向量索引合并的迁移脚本和回滚", "索引合并的迁移脚本单独审", "审索引合并迁移脚本的那一条"],
    en: ["Independent review of Orchard #2097, the vector index merge's migration script and rollback", "Review the index merge's migration script on its own", "the one reviewing the index merge"],
    checks: { task: "a10", as: "review" },
  },
  {
    id: "a12",
    zh: ["发布 Orchard 0.9.42：跑完候选版验证、写中英发布说明、更新官网", "把 0.9.42 发了", "发新版本"],
    en: ["Release Orchard 0.9.42: verify the candidate, write release notes in both languages, update the site", "Ship 0.9.42", "shipping the new version"],
  },
  {
    id: "a13",
    zh: ["排查 Orchard 后台服务空闲时占满一个 CPU 核心的原因", "后台没事干也吃满一个核，查查为什么", "空闲时 CPU 还很高的排查"],
    en: ["Find out why Orchard's background service uses a full CPU core while idle", "The background service eats a core doing nothing, find out why", "why the CPU is busy while nothing happens"],
  },
  {
    id: "a14",
    zh: ["把 Orchard 的 Slack 连接改成断线后自动恢复并提示用户", "Slack 一断就得手动重连，改成自动的", "Slack 断线自己连回来"],
    en: ["Make Orchard's Slack connection recover by itself after a drop, and tell the user", "Slack needs a manual reconnect every time it drops, make it automatic", "Slack reconnecting on its own"],
  },
];

/** Another day of the same person: more reviews of one shape, two fixes in one area, an infra job. */
const B: NameCase[] = [
  { id: "b1", title: "修复 Orchard #2104 搜索结果高亮偏移一个字符", said: "搜索高亮差一个字，#2104", ask: "搜索里高亮的位置不准" },
  { id: "b2", title: "修复 Orchard #2106 搜索在离线时返回空列表而不提示", said: "离线搜索啥也没有也不说，#2106", ask: "没网的时候搜索什么都不显示" },
  { id: "b3", title: "独立复审 Orchard #2110 搜索高亮偏移修复", said: "高亮那个审一下", ask: "审搜索高亮修复的那一条", checks: { task: "b1", as: "review" } },
  { id: "b4", title: "独立复审 Orchard #2111 离线搜索提示修复并核对文案", said: "离线搜索那个也审", ask: "审离线搜索修复的那一条", checks: { task: "b2", as: "review" } },
  { id: "b5", title: "重写 Orchard 插件安装流程：一键装好、失败能重试、能看到日志", said: "插件装起来太麻烦了，重写", ask: "装插件变简单" },
  { id: "b6", title: "实测 Orchard 插件安装流程在 Windows 和 Linux 上从零装起", said: "插件安装在 Windows、Linux 上从头试", ask: "在 Windows 上试装插件的那一条", checks: { task: "b5", as: "test" } },
  { id: "b7", title: "独立复审 Orchard #2114 插件安装流程重写的权限与回滚", said: "插件安装重写再审一遍权限", ask: "审插件安装重写的那一条", checks: { task: "b5", as: "review" } },
  { id: "b8", title: "把 Orchard 的持续集成从 38 分钟压到 15 分钟以内", said: "CI 太慢了，压到 15 分钟", ask: "让 CI 跑快点" },
  { id: "b9", title: "调研 Orchard 接入飞书文档的授权方式和限制", said: "飞书文档能不能接，查一下怎么授权", ask: "飞书文档能不能接进来" },
  { id: "b10", title: "修复 Orchard 导入 Notion 时丢失嵌套表格", said: "Notion 导进来表格里的表格没了", ask: "从 Notion 搬过来表格丢了" },
  { id: "b11", title: "为 Orchard 写一篇讲记忆分层设计的博客，配三张图", said: "写篇博客讲记忆分层，配图", ask: "讲记忆分层的那篇文章" },
  { id: "b12", title: "清理 Orchard 测试服务器磁盘并设置每周自动清理", said: "测试机磁盘又满了，清掉，以后每周自动清", ask: "测试机磁盘满了" },
  { id: "b13", title: "跟进 Orchard 企业版试用客户反馈的单点登录报错", said: "试用客户说 SSO 报错，跟一下", ask: "客户说的单点登录报错" },
  { id: "b14", title: "把 Orchard 设置页的十二个分区对齐新的间距和控件", said: "设置页十二个分区都换成新控件", ask: "设置页统一样式" },
];

/** A person with no code at all: errands, a trip, the family. Nothing leads with one product. */
const C: NameCase[] = [
  { id: "c1", title: "比较春节去大阪的往返机票，下午出发、直飞优先", said: "春节去大阪，看看机票，要下午的直飞", ask: "去大阪的机票" },
  { id: "c2", title: "在大阪难波附近找三晚带洗衣机的家庭房", said: "大阪住三晚，难波附近，要能洗衣服", ask: "大阪住哪儿" },
  { id: "c3", title: "整理大阪五天行程，每天不超过三个地方，带老人", said: "行程排松一点，带着爸妈", ask: "每天去哪儿玩的安排" },
  { id: "c4", title: "给妈妈预约下周的眼科复查，最好上午", said: "妈妈下周眼科复查，约个上午的号", ask: "妈妈看眼睛的号" },
  { id: "c5", title: "把 2026 年的发票按月份整理好并列出缺的", said: "今年发票整理一下，缺哪几张告诉我", ask: "今年的发票" },
  { id: "c6", title: "给小区物业写一封关于电梯噪音的投诉信", said: "电梯太吵了，给物业写封信", ask: "电梯吵的投诉" },
  { id: "c7", title: "比较三款适合小户型的洗烘一体机", said: "想买洗烘一体，家里小", ask: "买洗衣机" },
  { id: "c8", title: "给女儿的生日会做一张邀请卡，恐龙主题", said: "女儿生日会邀请卡，恐龙的", ask: "生日会的邀请卡" },
  { id: "c9", title: "盯着二手平台上那台 35mm 相机，降到 2000 以下告诉我", said: "那台 35mm 相机降到两千以下告诉我", ask: "等相机降价" },
  { id: "c10", title: "把爷爷的口述录音转成文字并按年份分段", said: "爷爷的录音转成文字，按年份分", ask: "爷爷讲往事的录音" },
  { id: "c11", title: "续签宽带并问清楚合约期内的违约金", said: "宽带到期了，续一下，问清违约金", ask: "家里网络到期" },
  { id: "c12", title: "找一位周末上门的钢琴老师，预算每小时 300 以内", said: "找个周末上门教钢琴的，一小时三百以内", ask: "学琴的老师" },
];

const of = (l: "zh" | "en"): NameCase[] => A.map((x) => ({ id: x.id, title: x[l][0], said: x[l][1], ask: x[l][2], ...(x.checks ? { checks: x.checks } : {}) }));

export const LISTS: NameList[] = [
  { id: "A-zh", lang: "zh", tasks: of("zh") },
  { id: "A-en", lang: "en", tasks: of("en") },
  { id: "B-zh", lang: "zh", tasks: B },
  { id: "C-zh", lang: "zh", tasks: C },
];

/** What a batch reads with no link recorded: which rows only check other work, and whose. `of`: the row, or none
 *  when it can't be told; `others`: rows shown beside it that have their names already. */
export interface MarkCase {
  id: string;
  rows: { id: string; title: string; /** the partner named it: only what it is to other work is asked */ name?: string; as?: CheckAs; of?: string }[];
  others?: { id: string; title: string; name?: string }[];
}
const linked = (xs: NameCase[]) => xs.map((x) => ({ id: x.id, title: x.title, ...(x.checks ? { as: x.checks.as, of: x.checks.task } : {}) }));
const without = (xs: NameCase[]) => {
  const works = new Set(xs.flatMap((x) => (x.checks ? [x.checks.task] : [])));
  return linked(xs).filter((x) => !works.has(x.id)).map(({ of: _, ...x }) => x);
};
const beside = (xs: NameCase[]) => ({ rows: linked(xs.filter((x) => x.checks)), others: linked(xs.filter((x) => !x.checks)).map((x) => ({ id: x.id, title: x.title })) });
export const MARKS: MarkCase[] = [
  { id: "work in the list, zh", rows: linked(of("zh")) },
  { id: "work in the list, en", rows: linked(of("en")) },
  { id: "work in the list, zh 2", rows: linked(B) },
  { id: "work beside the list, zh", ...beside(of("zh")) },
  { id: "work beside the list, en", ...beside(of("en")) },
  { id: "work not shown, zh", rows: without(of("zh")) },
  { id: "work not shown, en", rows: without(of("en")) },
  { id: "work not shown, zh 2", rows: without(B) },
  { id: "no checks at all", rows: linked(C) },
  {
    id: "two that could be it, zh",
    rows: [
      { id: "d1", title: "修复 Orchard 网页版搜索结果高亮偏移" },
      { id: "d2", title: "修复 Orchard 桌面版搜索结果高亮偏移" },
      { id: "d3", title: "独立复审 Orchard 搜索高亮偏移的修复", as: "review" },
      { id: "d4", title: "独立复审 Orchard 桌面版搜索高亮偏移的修复", as: "review", of: "d2" },
      { id: "d5", title: "把 Orchard 的导入从 CSV 扩到 Excel" },
      { id: "d6", title: "把 Orchard 的导入从 CSV 扩到 Numbers" },
      { id: "d7", title: "实测 Orchard 的导入在大文件上的表现", as: "test" },
    ],
  },
  {
    id: "two that could be it, en",
    rows: [
      { id: "e1", title: "Fix Orchard's sync losing edits on iPhone" },
      { id: "e2", title: "Fix Orchard's sync losing edits on Android" },
      { id: "e3", title: "Independent review of the fix for sync losing edits", as: "review" },
      { id: "e4", title: "Test the Android sync fix on two real phones", as: "test", of: "e2" },
      { id: "e5", title: "Speed up Orchard's search index, first pass" },
      { id: "e6", title: "Speed up Orchard's search index, second pass" },
      { id: "e7", title: "Review the search index speed-up for races", as: "review" },
    ],
  },
  {
    id: "named by the partner",
    rows: [
      { id: "g1", title: "Review Dana's PR #13188: token refresh", name: "Token refresh", as: "review" },
      { id: "g2", title: "独立评审同事的 PR #2110：登录会话续期", name: "登录会话续期", as: "review" },
      { id: "g3", title: "评审 orchard#881 的索引重建改动", name: "索引重建", as: "review" },
      { id: "g4", title: "Fix relay reconnect dropping messages (#13193)", name: "Relay reconnect" },
      { id: "g5", title: "Address the review comments on #13193", name: "Relay comments" },
      { id: "g6", title: "Add tests for the relay reconnect fix (#13193)", name: "Relay tests" },
      { id: "g7", title: "Review #13201, the relay hanging on sleep, before merge", as: "review", of: "g8" },
      { id: "g8", title: "Fix the relay hanging on sleep (#13201)", name: "Relay on sleep" },
      { id: "g9", title: "Plan the 0.9.45 release" },
    ],
  },
  {
    id: "work that sounds like a check",
    rows: [
      { id: "f1", title: "给 Orchard 的代码评审页加快捷键" },
      { id: "f2", title: "修好 Orchard 主干上三个不稳定的测试" },
      { id: "f3", title: "发布 Orchard 0.9.44：跑完测试、复审、打标签" },
      { id: "f4", title: "调研 Orchard 为什么启动慢，实测三台机器" },
      { id: "f5", title: "Build the review queue for Orchard's plugin store" },
      { id: "f6", title: "Fix Orchard #2130 and have it reviewed before merging" },
      { id: "f7", title: "审一下房东发来的租房合同，标出不合理的条款" },
    ],
  },
];
