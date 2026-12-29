// D-PENDING-FIN: finishing the person's own reviewed pull requests on a permission they kept (`pr_finish`,
// design/goal-go.md): what GitHub says about one, read whole and fresh, and whether that allows it. Pure
// rules over present facts. Every fact has to be there and be right: one that is missing, cut off or can't be
// read is a no, like a wrong one. The step is a merge at a pinned commit (pr-merge.ts, `exact`), or the
// repository's own approving command, which can't name a commit and so can be taken back.
//
// What it never does: pass by a review, a check or a rule, touch a draft, a fork's or another person's
// pull request, a branch other than the default one, or guess how a repository merges.
import type { GhRun } from "./git-login.ts";
import { ghRunEnv, realGhRun } from "./git-login.ts";

export type { FinishStage, PrFinishBody } from "./ask-read.ts";

/** One thing somebody wrote on the pull request, with when it last changed. */
export interface FinishSaid {
  id: string;
  what: "review" | "comment" | "line";
  by: string;
  at: string;
  edited: string;
  text: string;
}
export interface FinishCheck {
  name: string;
  state: "ok" | "bad" | "pending" | "skipped";
  /** Who set a commit status, and what it says. */
  by?: string;
  says?: string;
  /** When it began; "" when it hasn't. */
  at: string;
}
export interface FinishFacts {
  /** As GitHub names it now: a repository that moved is another one. */
  pr: string;
  title: string;
  body: string;
  url: string;
  state: string;
  draft: boolean;
  head: string;
  branch: string;
  base: string;
  defaultBase: string;
  /** Who opened it, and who Ducter acts as. */
  author: string;
  me: string;
  /** From another repository than the one it goes into. */
  fork: boolean;
  permission: string;
  labels: string[];
  /** GitHub's reviewDecision; "" when the repository asks for none. */
  review: string;
  /** Anyone whose latest review asks for changes. */
  wantsChanges: number;
  /** People or teams still asked to review. */
  awaiting: number;
  openThreads: number;
  /** GitHub is set to merge it by itself. */
  autoMerge: boolean;
  mergeable: string;
  /** GitHub's mergeStateStatus. */
  status: string;
  /** GitHub's own word on all of the head's checks together; "" when it has none. */
  overall: string;
  /** Each check by its newest run. */
  checks: FinishCheck[];
  /** The checks its branch must have, as the base's rule names them. */
  required: string[];
  /** Everything written on it: reviews, comments, lines on the code. */
  said: FinishSaid[];
  /** The approving bot's labels put on it, newest last. */
  labelled: { name: string; by: string; at: string }[];
  /** What its commits say. */
  messages: string[];
  /** Every path it changes; `release`: those that are a workflow, a version or part of a release, or can't be told from one. */
  paths: string[];
  release: string[];
  /** When its head was written. */
  written: string;
  /** Since when it is as it is now: the latest of its opening, its last push, leaving draft, a new title or a new base. */
  since: string;
  /** When it last left draft; "" when GitHub knows of no such moment. */
  ready: string;
  /** There was more of something than was read. */
  more: boolean;
  /** The repository's own rules for changes, and its workflows, at its default branch: whole. */
  rules: { path: string; text: string }[];
  workflows: { path: string; text: string }[];
  /** Where it was lately deployed from, as GitHub keeps it. */
  deployments: string[];
  /** Merged: by whom, and the commit. */
  mergedBy: string;
  commit: string;
}

/** How this repository's pull requests get merged, from what it did with the last ones. */
export type MergeWay = { how: "hand" } | { how: "bot"; bot: string };

const RULE_FILES = ["AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md", ".github/CONTRIBUTING.md", "docs/CONTRIBUTING.md", ".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"];
const FILE = "{... on Blob{text isTruncated isBinary}}";
const QUERY = `query($o:String!,$n:String!,$p:Int!){viewer{login} repository(owner:$o,name:$n){nameWithOwner viewerPermission defaultBranchRef{name} ${RULE_FILES.map((f, i) => `f${i}:object(expression:"HEAD:${f}")${FILE}`).join(" ")} workflows:object(expression:"HEAD:.github/workflows"){... on Tree{entries{name object${FILE}}}} deployments(last:20){nodes{environment ref{name}}} pullRequest(number:$p){title body url state isDraft headRefOid headRefName baseRefName isCrossRepository mergeable mergeStateStatus reviewDecision author{login} autoMergeRequest{enabledAt} mergedBy{login} mergeCommit{oid} baseRef{refUpdateRule{requiredStatusCheckContexts}} labels(first:100){totalCount nodes{name}} latestOpinionatedReviews(first:100){totalCount nodes{state}} reviewRequests(first:1){totalCount} reviews(last:100){totalCount nodes{id author{login} createdAt updatedAt body}} reviewThreads(first:50){totalCount nodes{isResolved comments(first:50){totalCount nodes{id author{login} createdAt updatedAt body}}}} comments(last:100){totalCount nodes{id author{login} createdAt updatedAt body}} timelineItems(last:50,itemTypes:[LABELED_EVENT]){nodes{... on LabeledEvent{createdAt label{name} actor{login}}}} every:commits(first:100){totalCount nodes{commit{message}}} files(first:100){totalCount nodes{path changeType}} changedFiles createdAt turns:timelineItems(last:50,itemTypes:[READY_FOR_REVIEW_EVENT,RENAMED_TITLE_EVENT,BASE_REF_CHANGED_EVENT,AUTOMATIC_BASE_CHANGE_SUCCEEDED_EVENT,HEAD_REF_FORCE_PUSHED_EVENT,REOPENED_EVENT]){nodes{__typename ... on ReadyForReviewEvent{createdAt} ... on RenamedTitleEvent{createdAt} ... on BaseRefChangedEvent{createdAt} ... on AutomaticBaseChangeSucceededEvent{createdAt} ... on HeadRefForcePushedEvent{createdAt} ... on ReopenedEvent{createdAt}}} commits(last:1){nodes{commit{oid committedDate statusCheckRollup{state contexts(first:100){totalCount nodes{__typename ... on CheckRun{name status conclusion startedAt checkSuite{app{slug} workflowRun{event workflow{name}}}} ... on StatusContext{context state description createdAt creator{login}}}}}}}}}}}`;
const WAY = `query($o:String!,$n:String!){viewer{login} repository(owner:$o,name:$n){autoMergeAllowed mergeQueue{id} pullRequests(last:20,states:MERGED,orderBy:{field:UPDATED_AT,direction:ASC}){nodes{author{login} mergedBy{login __typename} comments(last:50){nodes{author{login} createdAt body}} timelineItems(last:50,itemTypes:[LABELED_EVENT]){nodes{... on LabeledEvent{createdAt label{name} actor{login}}}}}}}}`;
const REF = /^([\w.-]+)\/([\w.-]+)#(\d+)$/;

/** The command that approves where a bot merges (Prow's own word, the same in every repository that has one), and the one that takes it back. */
export const APPROVE = "/lgtm";
export const UNAPPROVE = "/lgtm cancel";
const says = (text: string, command: string) => text.split("\n").some((l) => l.trim().toLowerCase() === command);
const APPROVED = /^(lgtm|approved)$/i;

const gh = (run: GhRun | undefined) => (args: string[]) => (run ?? realGhRun)(args, { env: ghRunEnv(undefined, true), timeoutMs: 60_000 });

type Json = Record<string, any>;
/** A value GitHub must have given, of its kind; anything else makes the whole reading worthless. */
const str = (x: unknown): string => {
  if (typeof x !== "string" || !x) throw new Error("missing");
  return x;
};
const bool = (x: unknown): boolean => {
  if (typeof x !== "boolean") throw new Error("missing");
  return x;
};
const list = (x: unknown): Json[] => {
  if (!Array.isArray(x)) throw new Error("missing");
  return x;
};
const total = (x: Json): number => {
  if (typeof x?.totalCount !== "number") throw new Error("missing");
  return x.totalCount;
};
const file = (path: string, b: Json): { path: string; text: string } => {
  if (b.isTruncated !== false || b.isBinary !== false) throw new Error("cut");
  return { path, text: typeof b.text === "string" ? b.text : str(b.text) };
};

/** The newest run of each check. One that hasn't started is newer than any that has; the same name in another app, or for another event, is another check. */
function checksOf(nodes: Json[]): FinishCheck[] {
  const last = new Map<string, FinishCheck>();
  for (const c of nodes) {
    const run = c.__typename === "CheckRun";
    const name = str(run ? c.name : c.context);
    const flow = c.checkSuite?.workflowRun;
    const key = run ? `r:${c.checkSuite?.app?.slug ?? "?"}/${flow?.workflow?.name ?? ""}/${flow?.event ?? ""}/${name}` : `s:${name}`;
    const at: string = (run ? c.startedAt : c.createdAt) || "~"; // "~" sorts after every time
    const had = last.get(key);
    if (had && had.at > at) continue;
    const state: FinishCheck["state"] = run
      ? c.status !== "COMPLETED" ? "pending" : c.conclusion === "SUCCESS" ? "ok" : c.conclusion === "NEUTRAL" || c.conclusion === "SKIPPED" ? "skipped" : "bad"
      : c.state === "SUCCESS" ? "ok" : c.state === "PENDING" || c.state === "EXPECTED" ? "pending" : "bad";
    if (had && had.at === at && had.state !== "ok" && had.state !== "skipped") continue; // which came last isn't known: the worse one
    last.set(key, { name, state, at, ...(c.creator?.login ? { by: c.creator.login } : {}), ...(c.description ? { says: c.description } : {}) });
  }
  return [...last.values()].map((c) => ({ ...c, at: c.at === "~" ? "" : c.at }));
}

/** A workflow or another CI's own file; what a release is made of. */
const FLOW = /(^|\/)\.(github\/(workflows|actions)|circleci|buildkite|tekton|prow|gitea|forgejo|woodpecker)\/|(^|\/)(\.gitlab-ci|\.travis|\.drone|\.woodpecker|azure-pipelines|bitbucket-pipelines|cloudbuild|appveyor)[^/]*\.ya?ml$|(^|\/)jenkinsfile[^/]*$/i;
const IN_RELEASE = /(^|\/)(\.changeset|\.?releases?|changelogs?)\//i;
const RELEASE = /(^|\/)(\.?version([._-][^/]*)?|changelog[^/]*|release[-_ ]?notes?[^/]*|what-?s-?new[^/]*|\.?goreleaser[^/]*|appcast[^/]*|\.releaserc[^/]*|release-please[^/]*|\.release-please[^/]*)$|(^|\/)(\.changeset|\.?releases?|changelogs?)\/|(^|\/)release[-_.][^/]*\.(sh|ts|js|mjs|py|rb|ya?ml|toml|json|go)$|(^|\/)release\.(sh|ts|js|mjs|py|rb|ya?ml|toml|json|go|config\.[^/]+)$/i;
/** These hold a version among other things: which line changed says whether this is one. */
const MANIFEST = /(^|\/)(package\.json|deno\.jsonc?|jsr\.json|Cargo\.toml|pyproject\.toml|setup\.(py|cfg)|__init__\.py|__version__\.py|[^/]+\.gemspec|version\.[a-z]+|pom\.xml|build\.gradle(\.kts)?|gradle\.properties|pubspec\.yaml|composer\.json|mix\.exs|Chart\.yaml|[^/]+\.(csproj|nuspec|podspec|cabal)|Directory\.Build\.props|Info\.plist|[^/]*\.pbxproj|manifest\.json|tauri\.conf\.json|app\.json)$/i;
const VERSION_LINE = /^[+-](?![+-]{2} )\s*["'<]?(\w+\.)?(version|version_?(code|name|string|prefix|suffix)|__version__|marketing_version|current_project_version)\b|CFBundle(Short)?Version/im;
/** A changelog in prose. In many repositories every fix adds a line to it; a release is a version's heading. */
const CHANGES = /(^|\/)(changelog|changes|history|news|release[-_ ]?notes?|what-?s-?new)(([-_.][\w.-]+)?\.(md|mdx|markdown|rst|txt|adoc))?$/i;
/** Headings that group what changed, or stand for what isn't released yet; any other one may be a version, by number, date or name. */
const PLAIN_HEADING = /^(unreleased|next|upcoming|changelog|change log|changes|history|added|new|changed|improved|improvements?|fixed|fix(es)?|bug ?fix(es)?|removed|deprecated|deprecations|security|features?|enhancements?|performance|docs|documentation|internal|other|misc(ellaneous)?|chores?|refactor(ing)?|tests?|breaking( changes)?)$/i;
const NUMBERED = /\d+\.\d+|\d{4}-\d\d|^\W*(version|release|v)?\s*\d+\b/i;
/** Does one of the changed lines set a version's heading? Seen from the lines themselves; a heading it can't place counts. */
const setsVersion = (patch: string): boolean =>
  patch.split("\n").filter((l) => /^[+-]/.test(l)).map((l) => l.slice(1).trim()).some((l) => {
    const heading = /^(?:#{1,6}|={1,6})\s+(.+)$/.exec(l)?.[1] ?? /^<h[1-6][^>]*>(.+)$/i.exec(l)?.[1];
    if (heading) return NUMBERED.test(heading) || !PLAIN_HEADING.test(heading.replace(/[^\p{L}\s]+/gu, " ").trim());
    // Underlined, bold, a bare number at the start of a line, a list item that is one, or a version's own link.
    return /^(={3,}|-{3,}|~{3,}|\^{3,})$/.test(l) || /^([-*+]\s+)?[*_[(<]*(version\s+|release\s+|v)?\d+\.\d+/i.test(l) || /^[*_]{2}[^*_]*\d+\.\d+[^*_]*[*_]{2}:?$/.test(l) || /^\[(unreleased|v?\d+\.\d+[^\]]*)\]:/i.test(l) || /^[\w.@/-]+ \(v?\d+\.\d[^)]*\)/.test(l) || VERSION_LINE.test(`+${l}`);
  });
export const isFlow = (path: string): boolean => FLOW.test(path);
/** patch: the lines this change makes in that file, when they were read. */
export const isRelease = (path: string, patch?: string): boolean => CHANGES.test(path) && !IN_RELEASE.test(path) ? !patch || setsVersion(patch) : RELEASE.test(path) || (MANIFEST.test(path) && (patch === undefined || VERSION_LINE.test(patch)));

/** GitHub's answer as facts; it throws when any of it isn't there. `patches`: read on its own, for the files that need it. */
function factsFrom(pr: string, d: Json, patches: ReadonlyMap<string, { patch?: string; was?: string }>): FinishFacts {
  const r = d.repository;
  const p = r.pullRequest;
  const commit = list(p.commits.nodes)[0]!.commit;
  if (str(commit.oid) !== str(p.headRefOid)) throw new Error("moved");
  const roll = commit.statusCheckRollup;
  const contexts = roll ? list(roll.contexts.nodes) : [];
  const said = (what: FinishSaid["what"]) => (c: Json): FinishSaid => ({ id: str(c.id), what, by: c.author?.login ?? "?", at: str(c.createdAt), edited: str(c.updatedAt), text: String(c.body ?? "") });
  const threads = list(p.reviewThreads.nodes);
  const [labels, opinions, reviews, comments] = [p.labels, p.latestOpinionatedReviews, p.reviews, p.comments].map((x) => list(x.nodes)) as [Json[], Json[], Json[], Json[]];
  const cut = (x: Json) => total(x) > list(x.nodes).length;
  const [files, every, turns] = [p.files, p.every, p.turns].map((x) => list(x.nodes)) as [Json[], Json[], Json[]];
  const checks = checksOf(contexts);
  const turn = (type?: string) => turns.filter((t) => !type || t.__typename === type).map((t) => str(t.createdAt)).sort().at(-1) ?? "";
  const ready = turn("ReadyForReviewEvent");
  const written = str(commit.committedDate);
  // GitHub keeps no time of a plain push. What was pushed was written before it, and its first check began after it.
  const began = checks.map((c) => c.at).filter(Boolean).sort()[0] ?? "";
  if (typeof p.changedFiles !== "number") throw new Error("missing");
  return {
    pr: `${str(r.nameWithOwner)}#${pr.split("#")[1]}`,
    title: str(p.title), body: String(p.body ?? ""), url: str(p.url), state: str(p.state), draft: bool(p.isDraft), head: str(p.headRefOid), branch: str(p.headRefName), base: str(p.baseRefName),
    defaultBase: str(r.defaultBranchRef?.name), author: p.author?.login ?? "", me: str(d.viewer?.login), fork: bool(p.isCrossRepository), permission: r.viewerPermission ?? "",
    labels: labels.map((l) => str(l.name)),
    review: p.reviewDecision ?? "",
    wantsChanges: opinions.filter((x) => x.state === "CHANGES_REQUESTED").length,
    awaiting: total(p.reviewRequests),
    openThreads: threads.filter((t) => t.isResolved !== true).length,
    autoMerge: !!p.autoMergeRequest,
    mergeable: str(p.mergeable), status: str(p.mergeStateStatus),
    overall: roll ? str(roll.state) : "",
    checks,
    required: (p.baseRef?.refUpdateRule?.requiredStatusCheckContexts ?? []).filter((x: unknown) => typeof x === "string"),
    said: [...reviews.map(said("review")), ...threads.flatMap((t) => list(t.comments.nodes).map(said("line"))), ...comments.map(said("comment"))].filter((x) => x.text.trim()).sort((a, b) => a.at.localeCompare(b.at)),
    labelled: list(p.timelineItems.nodes).filter((l) => APPROVED.test(l.label?.name ?? "")).map((l) => ({ name: str(l.label.name), by: l.actor?.login ?? "", at: str(l.createdAt) })),
    messages: every.map((c) => String(c.commit?.message ?? "")),
    paths: files.map((f) => str(f.path)),
    release: files.filter((f) => ((x) => [f.path, ...(x?.was ? [x.was] : [])].some((n) => isFlow(n) || isRelease(n, x?.patch)) || (f.changeType === "RENAMED" && !x?.was))(patches.get(f.path))).map((f) => f.path),
    written, ready, since: [str(p.createdAt), written, began, turn()].sort().at(-1)!,
    more: p.changedFiles !== files.length || [p.files, p.every, p.labels, p.latestOpinionatedReviews, p.reviews, p.reviewThreads, p.comments, ...threads.map((t) => t.comments), ...(roll ? [roll.contexts] : [])].some(cut),
    rules: RULE_FILES.flatMap((f, i) => (r[`f${i}`] ? [file(f, r[`f${i}`])] : [])),
    workflows: r.workflows ? list(r.workflows.entries).filter((e) => /\.ya?ml$/.test(e.name)).map((e) => file(`.github/workflows/${e.name}`, e.object)) : [],
    deployments: [...new Set(list(r.deployments.nodes).map((x) => `${x.environment ?? "?"} from ${x.ref?.name ?? "?"}`))],
    mergedBy: p.mergedBy?.login ?? "", commit: p.mergeCommit?.oid ?? "",
  };
}

/** The pull request as GitHub has it now; undefined when any of it can't be read. */
export async function finishFacts(pr: string, run?: GhRun): Promise<FinishFacts | undefined> {
  const m = REF.exec(pr);
  if (!m) return undefined;
  try {
    const r = await gh(run)(["api", "graphql", "-f", `query=${QUERY}`, "-f", `o=${m[1]}`, "-f", `n=${m[2]}`, "-F", `p=${m[3]}`]);
    if (r.code !== 0) return undefined;
    const d = JSON.parse(r.out).data;
    const unsure = list(d.repository.pullRequest.files.nodes).filter((f) => f.changeType === "RENAMED" || MANIFEST.test(f.path) || CHANGES.test(f.path));
    const patches = new Map<string, { patch?: string; was?: string }>();
    if (unsure.length) {
      const x = await gh(run)(["api", `repos/${m[1]}/${m[2]}/pulls/${m[3]}/files?per_page=100`]);
      if (x.code !== 0) return undefined;
      for (const f of list(JSON.parse(x.out))) patches.set(str(f.filename), { ...(typeof f.patch === "string" ? { patch: f.patch } : {}), ...(f.previous_filename ? { was: f.previous_filename } : {}) });
    }
    return factsFrom(pr, d, patches);
  } catch {
    return undefined;
  }
}

interface MergedPr {
  author?: { login: string } | null;
  mergedBy?: { login: string; __typename: string } | null;
  comments: { nodes: { author?: { login: string } | null; createdAt: string; body: string }[] };
  timelineItems: { nodes: { createdAt?: string; label?: { name: string }; actor?: { login: string } | null }[] };
}
const ROBOT = /(^|[-_.])(bot|robot|ci|automation|merge|mergify)([-_.]|\[|$)/i;

/** Read from the repository's last merges; undefined when they don't tell one way plainly. */
export async function mergeWay(repo: string, run?: GhRun): Promise<MergeWay | undefined> {
  const [o, n] = repo.split("/");
  try {
    const r = await gh(run)(["api", "graphql", "-f", `query=${WAY}`, "-f", `o=${o}`, "-f", `n=${n}`]);
    if (r.code !== 0) return undefined;
    const d = JSON.parse(r.out).data;
    return wayOf(d.repository.pullRequests.nodes, str(d.viewer.login), { queue: !!d.repository.mergeQueue, auto: bool(d.repository.autoMergeAllowed) });
  } catch {
    return undefined;
  }
}

/**
 * A bot merges: one account, not the person's, merged at least four in five of the last ones, and answered the
 * person's own /lgtm on their own pull request with its label on two or more. By hand: the person merged two or
 * more of them, nobody who merged is a robot, and GitHub merges nothing by itself there. Anything else tells nothing.
 */
export function wayOf(prs: readonly MergedPr[], me: string, o: { queue: boolean; auto: boolean }): MergeWay | undefined {
  if (prs.length < 3 || o.queue || !me) return undefined;
  const who = prs.map((p) => p.mergedBy?.login ?? "");
  const labelled = (p: MergedPr, by: string, since: string) => p.timelineItems.nodes.some((l) => l.actor?.login === by && APPROVED.test(l.label?.name ?? "") && (l.createdAt ?? "") >= since);
  const most = [...new Set(who)].sort((a, b) => who.filter((x) => x === b).length - who.filter((x) => x === a).length)[0]!;
  if (most && most !== me && who.filter((x) => x === most).length >= prs.length * 0.8) {
    const took = prs.filter((p) => p.author?.login === me && p.comments.nodes.some((c) => c.author?.login === me && says(c.body, APPROVE) && labelled(p, most, c.createdAt)));
    if (took.length >= 2) return { how: "bot", bot: most };
  }
  const robot = (p: MergedPr) => p.mergedBy?.__typename !== "User" || ROBOT.test(p.mergedBy.login) || prs.some((x) => x.timelineItems.nodes.some((l) => l.actor?.login === p.mergedBy!.login && p.mergedBy!.login !== me && APPROVED.test(l.label?.name ?? "")));
  return !o.auto && !prs.some(robot) && who.filter((x) => x === me).length >= 2 ? { how: "hand" } : undefined;
}

/** The one status a merging bot of this kind (Prow's Tide) says its own state in. */
const BOT_STATUS = "tide";
const botLine = (c: FinishCheck, way: MergeWay) => way.how === "bot" && c.name === BOT_STATUS && c.by === way.bot;
/** That line, when it waits for nothing but the approval ("Not mergeable. Needs approved label."):
 *  it stays pending until the command is given, and GitHub's word on them all with it. */
const onlyApproval = (c: FinishCheck, way: MergeWay) =>
  botLine(c, way) && c.state === "pending" && /^Not mergeable\. Needs (?:(?:approved|lgtm)(?:, | and )?)+ labels?\.?$/.test(c.says ?? "");

/** A label that says "not yet", in the ways people write it. Others are words for the reading to judge. */
export const isHold = (label: string): boolean =>
  /(^|[^a-z])(hold|holding|dnm|wip|blocked|blocking|freeze|frozen|paused?|waiting|stop)([^a-z]|$)|do[\W_]*not[\W_]*(merge|land|submit)|don.?t[\W_]*(merge|land)|no[\W_]*merge|needs?[\W_]|work[\W_]*in[\W_]*progress/i.test(label);

/** A title or a commit that says itself it isn't to be merged. What the longer texts say is for the reading. */
export const saysNotYet = (text: string): boolean =>
  /\b(do[\W_]*not|don.?t)[\W_]*(yet[\W_]*)?(merge|land|submit)(?=\s*($|[:.,;!)\]\n(-]|yet\b|until\b|before\b|this\b|it\b))|\bdnm\b|\bdo-not-merge\b|[[(](wip|hold|draft|no[ -]?merge)[\])]|^\W*(wip|hold)\b\s*[:-]|(请勿|不要|先别|别)合(并|入)?/im.test(text);

/** Why Ducter doesn't finish it. */
export type FinishWhy =
  | "renamed" | "paths" | "objects"
  | "over" | "draft" | "author" | "fork" | "access" | "base" | "hold" | "changes" | "awaiting" | "threads" | "review" | "cut" | "auto" | "way"
  | "conflict" | "failing" | "unchecked" | "blocked"
  | "not_reviewed" | "held" | "asks" | "named" | "ships" | "refused" | "failed" | "taken_back" | "unsaid"
  // These pass by themselves: Ducter looks again.
  | "checks" | "pushed" | "moved" | "bot" | "question" | "unread" | "unanswered" | "reviewing";
const PASSES: readonly FinishWhy[] = ["checks", "pushed", "moved", "bot", "question", "unread", "unanswered", "reviewing"];
export const passes = (why: FinishWhy): boolean => PASSES.includes(why);

/**
 * GitHub's side of the question, one rule a fact. Undefined: every fact is there and allows it. pr, head: the
 * pull request asked about, and the commit that was reviewed. left: when Ducter itself saw it leave draft.
 */
export function finishNo(f: FinishFacts | undefined, way: MergeWay | undefined, a: { pr: string; head: string; left?: string }): FinishWhy | undefined {
  if (!f) return "unread";
  if (f.pr.toLowerCase() !== a.pr.toLowerCase()) return "renamed";
  if (f.state !== "OPEN") return "over";
  if (f.draft !== false) return "draft";
  if (!f.author || f.author !== f.me) return "author";
  if (f.fork !== false) return "fork";
  if (!["WRITE", "MAINTAIN", "ADMIN"].includes(f.permission)) return "access";
  if (!f.defaultBase || f.base !== f.defaultBase) return "base";
  if (f.head !== a.head) return "not_reviewed";
  if (f.more !== false) return "cut";
  if (f.labels.some(isHold)) return "hold";
  if ([f.title, ...f.messages].some(saysNotYet)) return "asks";
  if (f.wantsChanges !== 0 || f.review === "CHANGES_REQUESTED") return "changes";
  if (f.awaiting !== 0) return "awaiting";
  if (f.openThreads !== 0) return "threads";
  if (f.review !== "" && f.review !== "APPROVED") return "review";
  if (!way) return "way";
  if (f.autoMerge !== false) return "auto";
  if (f.mergeable === "CONFLICTING" || f.status === "DIRTY") return "conflict";
  // Each check, GitHub's own word on them all, and those the branch must have.
  if (f.checks.some((c) => c.state === "bad")) return "failing";
  // One left out while it was a draft, and not run since it left it, is still to come.
  const left = [f.ready, a.left ?? ""].sort().at(-1)!;
  if (f.checks.some((c) => (c.state === "pending" && !onlyApproval(c, way)) || (c.state === "skipped" && left && c.at <= left))) return "checks";
  const forApproval = f.checks.some((c) => c.state === "pending");
  if (f.overall !== "SUCCESS" && !(f.overall === "PENDING" && forApproval)) return f.overall === "PENDING" || f.overall === "EXPECTED" ? "checks" : f.overall ? "failing" : "unchecked";
  if (!f.checks.some((c) => c.state === "ok")) return "unchecked";
  if (f.required.some((r) => !f.checks.some((c) => c.name === r && (c.state === "ok" || c.state === "skipped" || onlyApproval(c, way))))) return "unchecked";
  if (f.mergeable === "UNKNOWN") return "checks";
  if (f.mergeable !== "MERGEABLE") return "unread";
  // Merged by hand, GitHub's own word on it stands: behind its base it would need a commit nobody reviewed.
  // Where a bot merges, it is blocked exactly until the command is given.
  if (way.how === "hand" ? !["CLEAN", "HAS_HOOKS"].includes(f.status) : !["CLEAN", "HAS_HOOKS", "BLOCKED", "UNSTABLE", "BEHIND"].includes(f.status)) return f.status === "UNKNOWN" ? "checks" : "blocked";
  return undefined;
}

/** What of it is a workflow, a version or a release: read, and always the person's. */
export const pathsNo = (f: FinishFacts): FinishWhy | undefined => (f.release.length ? "paths" : undefined);

/**
 * After the approval, until it is merged: what of GitHub's side now says no. The bot's own line and labels are what the
 * approval changed, so they say nothing here; what passes by itself (a check run again) keeps the bot waiting too.
 */
export function finishNoSince(f: FinishFacts, bot: string, a: { pr: string; head: string }): FinishWhy | undefined {
  const way: MergeWay = { how: "bot", bot };
  const checks = f.checks.filter((c) => !botLine(c, way));
  const bad = checks.some((c) => c.state === "bad");
  const no = finishNo({ ...f, checks, overall: bad ? "FAILURE" : "SUCCESS", required: [], mergeable: f.mergeable === "CONFLICTING" ? f.mergeable : "MERGEABLE", status: f.status === "DIRTY" ? f.status : "BLOCKED" }, way, a);
  return no && !passes(no) ? no : undefined;
}

/** Approved at this commit already, not by Ducter: the bot's line waits for no approval, and its label or the person's own command is there. */
export const approvedAlready = (f: FinishFacts, way: MergeWay): boolean =>
  way.how === "bot" && !f.checks.some((c) => onlyApproval(c, way)) && (f.labels.some((l) => APPROVED.test(l)) || approvals(f).some((c) => c.at >= f.written));

/** The words the reading is given after an approval: without the command itself and what the bot answered to it. */
export const withoutOurs = (f: FinishFacts, bot: string | undefined, since: string | undefined): FinishFacts =>
  ({ ...f, labels: f.labels.filter((l) => !APPROVED.test(l)), said: f.said.filter((c) => !since || c.at < since || !(c.by === bot || (c.by === f.me && c.what === "comment" && (c.text.trim() === APPROVE || c.text.trim() === UNAPPROVE)))) });

/** A command as a comment, read back from GitHub: its link. */
async function comment(pr: string, body: string, run?: GhRun): Promise<string | undefined> {
  const m = REF.exec(pr);
  if (!m) return undefined;
  const r = await gh(run)(["api", `repos/${m[1]}/${m[2]}/issues/${m[3]}/comments`, "-f", `body=${body}`, "--jq", ".html_url"]);
  const url = r.out.trim();
  return r.code === 0 && /^https:\/\/\S+#issuecomment-\d+$/.test(url) ? url : undefined;
}
export const approvePr = (pr: string, run?: GhRun) => comment(pr, APPROVE, run);
export const unapprovePr = (pr: string, run?: GhRun) => comment(pr, UNAPPROVE, run);

/** The person's account's own approving comments on it now. */
export const approvals = (f: FinishFacts): FinishSaid[] => f.said.filter((c) => c.what === "comment" && c.by === f.me && says(c.text, APPROVE));
/** The bot put its label on after that comment: it took the approval. */
export const accepted = (f: FinishFacts, bot: string, since: string): boolean => f.labelled.some((l) => l.by === bot && l.at >= since);
