// Git runs (pomade:E-042): what Pomade's `pomade-git` command prints with `--json` — the structured
// result a scheduler such as `pomade-runner` keeps — and the scheduled-jobs answer Pomade reads from
// `pomade-runner` for a repo row (`jobs.forRepo`, PLATFORM rule 7: no answer, no row). Shared by
// Pomade, Runner and test stand-ins.

/** The operations `pomade-git` runs on a whole repo — what a scheduler can target. The operations on
 *  branches and worktrees are `GitBranchOp`. */
export type GitRunOp = "commit-push" | "pull" | "push" | "fetch";

export const GIT_RUN_OPS: readonly GitRunOp[] = ["commit-push", "pull", "push", "fetch"];

export type GitRunStatus = "done" | "skipped" | "failed";

export const GIT_RUN_STATUSES: readonly GitRunStatus[] = ["done", "skipped", "failed"];

/** The steps, in the order an operation runs them. */
export type GitRunStepName = "agents" | "commit" | "pull" | "push" | "fetch";

export const GIT_RUN_STEP_NAMES: readonly GitRunStepName[] = ["agents", "commit", "pull", "push", "fetch"];

export interface GitRunStep {
  step: GitRunStepName;
  outcome: GitRunStatus;
  /** What happened, in words ("nothing to commit", "got 2 commits from origin/main"). */
  detail: string;
  /** On a `pull` step whose outcome is `done`: the commits got from the remote, 0 = up to date.
   *  Absent on every other step. */
  commits?: number;
}

/** One repo's result. */
export interface GitRunResult {
  /** The repo's name as the Git panel shows it (its folder name). */
  repo: string;
  /** Its absolute path (the real path). */
  path: string;
  op: GitRunOp;
  status: GitRunStatus;
  /** Why it was skipped or failed, in words; null when done. */
  reason: string | null;
  steps: GitRunStep[];
  /** The commit this run made (full hash), or null. A failed run that took its commit back has none. */
  commit: string | null;
}

/** What `pomade-git <op> … --json` prints: one result per repo argument, in order. */
export interface GitRunOutput {
  op: GitRunOp;
  job: string | null;
  /** When the run started (ISO 8601). */
  at: string;
  results: GitRunResult[];
}

/** The longest job name `pomade-git --job` accepts (one line, trimmed, 1–100 characters). */
export const JOB_NAME_MAX_LENGTH = 100;

/** `pomade-git`'s exit codes: every repo done or skipped. */
export const GIT_RUN_EXIT_OK = 0;
/** At least one repo failed. */
export const GIT_RUN_EXIT_FAILED = 1;
/** The command line was wrong (unknown operation, no repo, a bad option); nothing ran. */
export const GIT_RUN_EXIT_USAGE = 2;

const has = <T>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isStep(s: unknown): s is GitRunStep {
  return (
    isObj(s) &&
    has(GIT_RUN_STEP_NAMES, s.step) &&
    has(GIT_RUN_STATUSES, s.outcome) &&
    typeof s.detail === "string" &&
    (s.commits === undefined || (typeof s.commits === "number" && Number.isInteger(s.commits) && s.commits >= 0))
  );
}

/** True for a well-formed `GitRunResult`. */
export function isGitRunResult(r: unknown): r is GitRunResult {
  return (
    isObj(r) &&
    typeof r.repo === "string" &&
    typeof r.path === "string" &&
    has(GIT_RUN_OPS, r.op) &&
    has(GIT_RUN_STATUSES, r.status) &&
    (r.reason === null || typeof r.reason === "string") &&
    Array.isArray(r.steps) &&
    r.steps.every(isStep) &&
    (r.commit === null || typeof r.commit === "string")
  );
}

/** True for a well-formed `--json` output. */
export function isGitRunOutput(o: unknown): o is GitRunOutput {
  return (
    isObj(o) &&
    has(GIT_RUN_OPS, o.op) &&
    (o.job === null || typeof o.job === "string") &&
    typeof o.at === "string" &&
    Array.isArray(o.results) &&
    o.results.every(isGitRunResult)
  );
}

// ── Branches and worktrees ────────────────────────────────────────────────────

/** The operations `pomade-git` runs on branches and worktrees (pomade:T-386): `worktree` checks a
 *  branch out in a new folder, `rebase` puts a branch on top of main, `merge` lands it on main,
 *  `remove` deletes a landed branch with its worktree, `list` reads them all. */
export type GitBranchOp = "worktree" | "rebase" | "merge" | "remove" | "list";

export const GIT_BRANCH_OPS: readonly GitBranchOp[] = ["worktree", "rebase", "merge", "remove", "list"];

export type GitBranchStepName = "agents" | "worktree" | "rebase" | "merge" | "branch" | "list";

export const GIT_BRANCH_STEP_NAMES: readonly GitBranchStepName[] = ["agents", "worktree", "rebase", "merge", "branch", "list"];

export interface GitBranchStep {
  step: GitBranchStepName;
  outcome: GitRunStatus;
  /** What happened, in words. */
  detail: string;
}

/** One local branch, or a worktree on a detached HEAD, as `list` reports it. */
export interface GitBranchEntry {
  /** Null for a worktree on a detached HEAD. */
  branch: string | null;
  /** Its newest commit (full hash). */
  tip: string;
  /** Its worktree's folder (absolute); null when no worktree holds it. */
  worktree: string | null;
  /** The repo's own checkout is on it. */
  current: boolean;
  /** Commits it has that main does not. */
  ahead: number;
  /** Commits main has that it does not. */
  behind: number;
  /** Uncommitted changes in the checkout that holds it, untracked files included (0 with none). */
  uncommitted: number;
  /** Its work is in main by a verified landing: `remove` takes it. True also for a branch that has
   *  no commit of its own yet. */
  landed: boolean;
  /** Ids of the agents that hold it now, not counting the one that asked: `merge`, `rebase` and
   *  `remove` wait for them. */
  agents: string[];
}

/** What `list` found in one repo. */
export interface GitBranchList {
  /** The branch work lands on: `main`, else `master`; null when the repo has neither. */
  main: string | null;
  /** The repo's own checkout, where `merge` lands: its branch (null = detached), its uncommitted
   *  changes and the ids of the agents working in it, not counting the one that asked. */
  checkout: { branch: string | null; uncommitted: number; agents: string[] };
  /** Every local branch (main only when a worktree besides the checkout holds it), and every
   *  worktree on a detached HEAD, most recent first. */
  branches: GitBranchEntry[];
}

/** One repo's result of a `GitBranchOp`. */
export interface GitBranchResult {
  /** The repo's name (its own checkout's folder name, also when a worktree of it was named). */
  repo: string;
  /** Its own checkout's absolute path (the real path); "" when the argument is no repo. */
  path: string;
  op: GitBranchOp;
  status: GitRunStatus;
  /** Why it was skipped or failed, in words; null when done. */
  reason: string | null;
  steps: GitBranchStep[];
  /** `merge`: the commit that landed the branch on main (full hash). Null otherwise. */
  commit: string | null;
  /** The local branch the run was for; null for `list`. */
  branch: string | null;
  /** The branch's worktree folder: the one `worktree` made, the one `remove` removed, the one that
   *  holds the branch for `merge` and `rebase`. Null when there is none. */
  worktree: string | null;
  /** The files that conflicted (relative to the repo's root), when that is why it failed. */
  conflicts: string[];
  /** What `list` found; null for the others, and when it failed. */
  list: GitBranchList | null;
}

/** What `pomade-git <GitBranchOp> … --json` prints: one result (`list`: one per repo argument). */
export interface GitBranchOutput {
  op: GitBranchOp;
  job: string | null;
  /** When the run started (ISO 8601). */
  at: string;
  results: GitBranchResult[];
}

const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

function isBranchStep(s: unknown): s is GitBranchStep {
  return isObj(s) && has(GIT_BRANCH_STEP_NAMES, s.step) && has(GIT_RUN_STATUSES, s.outcome) && isText(s.detail);
}

function isBranchEntry(b: unknown): b is GitBranchEntry {
  return (
    isObj(b) &&
    isTextOrNull(b.branch) &&
    isText(b.tip) &&
    isTextOrNull(b.worktree) &&
    typeof b.current === "boolean" &&
    isCount(b.ahead) &&
    isCount(b.behind) &&
    isCount(b.uncommitted) &&
    typeof b.landed === "boolean" &&
    isTexts(b.agents)
  );
}

function isBranchList(l: unknown): l is GitBranchList {
  return (
    isObj(l) &&
    isTextOrNull(l.main) &&
    isObj(l.checkout) &&
    isTextOrNull(l.checkout.branch) &&
    isCount(l.checkout.uncommitted) &&
    isTexts(l.checkout.agents) &&
    Array.isArray(l.branches) &&
    l.branches.every(isBranchEntry)
  );
}

/** True for a well-formed `GitBranchResult`. */
export function isGitBranchResult(r: unknown): r is GitBranchResult {
  return (
    isObj(r) &&
    isText(r.repo) &&
    isText(r.path) &&
    has(GIT_BRANCH_OPS, r.op) &&
    has(GIT_RUN_STATUSES, r.status) &&
    isTextOrNull(r.reason) &&
    Array.isArray(r.steps) &&
    r.steps.every(isBranchStep) &&
    isTextOrNull(r.commit) &&
    isTextOrNull(r.branch) &&
    isTextOrNull(r.worktree) &&
    isTexts(r.conflicts) &&
    (r.list === null || isBranchList(r.list))
  );
}

/** True for a well-formed `--json` output of a `GitBranchOp`. */
export function isGitBranchOutput(o: unknown): o is GitBranchOutput {
  return (
    isObj(o) &&
    has(GIT_BRANCH_OPS, o.op) &&
    isTextOrNull(o.job) &&
    isText(o.at) &&
    Array.isArray(o.results) &&
    o.results.every(isGitBranchResult)
  );
}

// ── Scheduled jobs: pomade-runner's answer ────────────────────────────────────

/** The app Pomade asks for the jobs that target a repo, and the method it calls. */
export const REPO_JOBS_APP_ID = "pomade-runner";
export const REPO_JOBS_METHOD = "jobs.forRepo";

/** `jobs.forRepo` — the jobs whose repos include this one. */
export interface RepoJobsParams {
  /** The repo by the identity `pomade-git` accepts (`name`, the Git panel's) and its real path. */
  repo: { name: string; path: string };
}

export interface RepoJob {
  id: string;
  name: string;
  operation: GitRunOp;
  /** When it runs, in words: "13:00, 20:00", "weekdays at 9:00". */
  schedule: string;
  /** The next run (ISO 8601), or null when none is planned. */
  nextRun: string | null;
  lastResult: { status: GitRunStatus; at: string } | null;
  /** Runner's tab route that opens the job. */
  route: string;
}

export interface RepoJobsResult {
  /** `[]` when no job targets the repo. */
  jobs: RepoJob[];
}

function isRepoJob(j: unknown): j is RepoJob {
  return (
    isObj(j) &&
    typeof j.id === "string" &&
    typeof j.name === "string" &&
    has(GIT_RUN_OPS, j.operation) &&
    typeof j.schedule === "string" &&
    (j.nextRun === null || typeof j.nextRun === "string") &&
    (j.lastResult === null || (isObj(j.lastResult) && has(GIT_RUN_STATUSES, j.lastResult.status) && typeof j.lastResult.at === "string")) &&
    typeof j.route === "string"
  );
}

/** Runner's answer → its jobs, with only `RepoJob`'s fields; null when the answer is not
 *  `{ jobs: [...] }` (no row then). A malformed job in a valid list is dropped. */
export function checkRepoJobs(answer: unknown): RepoJob[] | null {
  if (!isObj(answer) || !Array.isArray(answer.jobs)) return null;
  return answer.jobs.filter(isRepoJob).map((j) => ({
    id: j.id,
    name: j.name,
    operation: j.operation,
    schedule: j.schedule,
    nextRun: j.nextRun,
    lastResult: j.lastResult ? { status: j.lastResult.status, at: j.lastResult.at } : null,
    route: j.route,
  }));
}
