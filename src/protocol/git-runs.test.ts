import { describe, expect, it } from "vitest";

import {
  checkRepoJobs,
  GIT_RUN_EXIT_FAILED,
  GIT_RUN_EXIT_OK,
  GIT_RUN_EXIT_USAGE,
  GIT_BRANCH_OPS,
  GIT_RUN_OPS,
  isGitBranchOutput,
  isGitBranchResult,
  isGitRunOutput,
  isGitRunResult,
  JOB_NAME_MAX_LENGTH,
  REPO_JOBS_APP_ID,
  REPO_JOBS_METHOD,
  type GitBranchResult,
  type GitRunResult,
} from "./index.js";

const result: GitRunResult = {
  repo: "Knowledge",
  path: "/ws/Knowledge",
  op: "commit-push",
  status: "skipped",
  reason: "agent working",
  steps: [{ step: "agents", outcome: "skipped", detail: "claude in /ws/Knowledge (a Pomade terminal)" }],
  commit: null,
};

describe("pomade-git limits and exit codes", () => {
  it("a job name is at most 100 characters", () => {
    expect(JOB_NAME_MAX_LENGTH).toBe(100);
  });

  it("exit 0 done or skipped, 1 a repo failed, 2 usage", () => {
    expect([GIT_RUN_EXIT_OK, GIT_RUN_EXIT_FAILED, GIT_RUN_EXIT_USAGE]).toEqual([0, 1, 2]);
  });
});

describe("pomade-git --json output", () => {
  it("accepts a well-formed result and output", () => {
    expect(isGitRunResult(result)).toBe(true);
    expect(isGitRunResult({ ...result, status: "done", reason: null, commit: "a".repeat(40) })).toBe(true);
    expect(isGitRunOutput({ op: "commit-push", job: "Knowledge twice daily", at: "2026-11-09T13:00:00Z", results: [result] })).toBe(true);
    expect(isGitRunOutput({ op: "fetch", job: null, at: "2026-11-09T13:00:00Z", results: [] })).toBe(true);
  });

  it("accepts a pull step with or without its commit count", () => {
    const pull = (commits?: number) => ({ ...result, steps: [{ step: "pull", outcome: "done", detail: "got 2 commits from origin/main", ...(commits === undefined ? {} : { commits }) }] });
    expect(isGitRunResult(pull())).toBe(true);
    expect(isGitRunResult(pull(0))).toBe(true);
    expect(isGitRunResult(pull(2))).toBe(true);
  });

  it.each([
    [null],
    [{ ...result, op: "merge" }],
    [{ ...result, steps: [{ step: "pull", outcome: "done", detail: "x", commits: -1 }] }],
    [{ ...result, steps: [{ step: "pull", outcome: "done", detail: "x", commits: "2" }] }],
    [{ ...result, steps: [{ step: "pull", outcome: "done", detail: "x", commits: 1.5 }] }],
    [{ ...result, steps: [{ step: "pull", outcome: "done", detail: "x", commits: null }] }],
    [{ ...result, status: "ok" }],
    [{ ...result, reason: 1 }],
    [{ ...result, steps: [{ step: "rebase", outcome: "done", detail: "" }] }],
    [{ ...result, steps: [{ step: "agents", outcome: "done" }] }],
    [{ ...result, commit: undefined }],
  ])("refuses a malformed result: %j", (r) => {
    expect(isGitRunResult(r)).toBe(false);
  });

  it("refuses a malformed output", () => {
    expect(isGitRunOutput({ op: "commit-push", job: null, at: "x", results: [{ ...result, op: "merge" }] })).toBe(false);
    expect(isGitRunOutput({ op: "commit-push", job: 3, at: "x", results: [] })).toBe(false);
    expect(isGitRunOutput({ op: "commit-push", job: null, results: [] })).toBe(false);
  });
});

describe("pomade-git branches and worktrees", () => {
  const merged: GitBranchResult = {
    repo: "QuizLab",
    path: "/ws/QuizLab",
    op: "merge",
    status: "done",
    reason: null,
    steps: [
      { step: "agents", outcome: "done", detail: "no agent working here" },
      { step: "merge", outcome: "done", detail: "landed on main as 1 commit" },
    ],
    commit: "a".repeat(40),
    branch: "fix",
    worktree: "/ws/QuizLab/.pomade/worktrees/QuizLab/fix",
    conflicts: [],
    list: null,
  };
  const entry = { branch: "fix", tip: "b".repeat(40), worktree: null, current: false, ahead: 1, behind: 0, uncommitted: 0, landed: false, agents: ["claude"] };
  const list = { main: "main", checkout: { branch: "main", uncommitted: 0, agents: [] as string[] }, branches: [entry, { ...entry, branch: null }] };
  const listed = { ...merged, op: "list", steps: [], commit: null, branch: null, worktree: null, list };

  it("a scheduler's operations stay the whole-repo ones", () => {
    expect(GIT_RUN_OPS).toEqual(["commit-push", "pull", "push", "fetch"]);
    expect(GIT_RUN_OPS.filter((op) => (GIT_BRANCH_OPS as readonly string[]).includes(op))).toEqual([]);
  });

  it("accepts well-formed results and outputs", () => {
    expect(isGitBranchResult(merged)).toBe(true);
    expect(isGitBranchResult({ ...merged, status: "failed", reason: "conflict", commit: null, conflicts: ["notes.md"] })).toBe(true);
    expect(isGitBranchResult(listed)).toBe(true);
    expect(isGitBranchOutput({ op: "merge", job: null, at: "2026-11-09T13:00:00Z", results: [merged] })).toBe(true);
    expect(isGitBranchOutput({ op: "list", job: null, at: "2026-11-09T13:00:00Z", results: [listed] })).toBe(true);
  });

  it.each([
    [null],
    [{ ...merged, op: "pull" }],
    [{ ...merged, status: "ok" }],
    [{ ...merged, reason: undefined }],
    [{ ...merged, steps: [{ step: "push", outcome: "done", detail: "" }] }],
    [{ ...merged, steps: [{ step: "merge", outcome: "done" }] }],
    [{ ...merged, commit: undefined }],
    [{ ...merged, branch: 1 }],
    [{ ...merged, worktree: undefined }],
    [{ ...merged, conflicts: [1] }],
    [{ ...merged, conflicts: undefined }],
    [{ ...merged, list: undefined }],
    [{ ...listed, list: { ...list, main: undefined } }],
    [{ ...listed, list: { ...list, checkout: { branch: "main", uncommitted: -1, agents: [] } } }],
    [{ ...listed, list: { ...list, checkout: { branch: "main", uncommitted: 0 } } }],
    [{ ...listed, list: { ...list, branches: [{ ...entry, ahead: 1.5 }] } }],
    [{ ...listed, list: { ...list, branches: [{ ...entry, landed: "yes" }] } }],
    [{ ...listed, list: { ...list, branches: [{ ...entry, agents: undefined }] } }],
  ])("refuses a malformed result: %j", (r) => {
    expect(isGitBranchResult(r)).toBe(false);
  });

  it("the two families never pass for each other", () => {
    expect(isGitRunResult(merged)).toBe(false);
    expect(isGitBranchResult(result)).toBe(false);
    expect(isGitBranchOutput({ op: "pull", job: null, at: "x", results: [] })).toBe(false);
    expect(isGitBranchOutput({ op: "merge", job: null, at: "x", results: [result] })).toBe(false);
    expect(isGitBranchOutput({ op: "merge", job: 3, at: "x", results: [] })).toBe(false);
  });
});

describe("jobs.forRepo answers", () => {
  const job = { id: "j1", name: "Knowledge twice daily", operation: "commit-push", schedule: "13:00, 20:00", nextRun: null, lastResult: null, route: "jobs/j1" };

  it("names Runner's method", () => {
    expect([REPO_JOBS_APP_ID, REPO_JOBS_METHOD]).toEqual(["pomade-runner", "jobs.forRepo"]);
  });

  it("keeps valid jobs with only their fields; drops malformed ones", () => {
    const last = { ...job, nextRun: "2026-11-09T20:00:00Z", lastResult: { status: "failed", at: "2026-11-09T13:00:00Z", extra: 1 }, extra: true };
    expect(checkRepoJobs({ jobs: [job, last, { ...job, operation: "merge" }, { ...job, lastResult: { status: "ok", at: "x" } }, null] })).toEqual([
      job,
      { ...job, nextRun: "2026-11-09T20:00:00Z", lastResult: { status: "failed", at: "2026-11-09T13:00:00Z" } },
    ]);
    expect(checkRepoJobs({ jobs: [] })).toEqual([]);
  });

  it.each([[null], [{}], [{ jobs: {} }], ["jobs"]])("a malformed answer is no answer: %j", (answer) => {
    expect(checkRepoJobs(answer)).toBeNull();
  });
});
