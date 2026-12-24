import { describe, expect, it } from "vitest";

import {
  checkLiveIn,
  LIVE_AGENT_STATES,
  checkRepoSessions,
  SESSIONS_APP_ID,
  SESSIONS_FOR_REPO_METHOD,
  SESSIONS_LIVE_IN_METHOD,
  SESSION_STATUSES,
  type RepoSession,
} from "./index.js";

const session: RepoSession = {
  id: "7b5c3451-0370-4bf9-b6fd-617d56545a78",
  agent: "claude",
  name: "G4 agents grill",
  status: "active",
  live: "idle",
  cwd: "/ws/Projects/Pomade/.claude/worktrees/t1",
  branch: "agent/t1",
  project: "p1",
  startedAt: "2026-11-09T14:00:00Z",
  lastActiveAt: "2026-11-09T14:32:00Z",
};

describe("the agents app's session methods", () => {
  it("names the app and its methods", () => {
    expect([SESSIONS_APP_ID, SESSIONS_FOR_REPO_METHOD, SESSIONS_LIVE_IN_METHOD]).toEqual(["pomade-agents", "sessions.forRepo", "sessions.liveIn"]);
  });
});

describe("sessions.forRepo answers", () => {
  it("keeps well-formed sessions with only their fields; trims names; unnamed and Workspace are null", () => {
    const unnamed = { ...session, id: "s2", name: null, branch: null, project: null, live: "closed", status: "done-skip" };
    expect(checkRepoSessions({ sessions: [{ ...session, name: " G4 agents grill ", firstMessage: "hi" }, unnamed] })).toEqual([session, unnamed]);
    expect(checkRepoSessions({ sessions: [] })).toEqual([]);
  });

  it("knows every status, `finished` between `on-hold` and `done`", () => {
    expect(SESSION_STATUSES).toEqual(["active", "on-hold", "finished", "done", "done-skip"]);
    const sessions = SESSION_STATUSES.map((status) => ({ ...session, status }));
    expect(checkRepoSessions({ sessions })).toEqual(sessions);
  });

  it.each([
    ["an unknown live state", { live: "exited" }],
    ["an unknown status", { status: "archived" }],
    ["a relative folder", { cwd: "Projects/Pomade" }],
    ["a blank name", { name: "  " }],
    ["a missing branch", { branch: undefined }],
    ["an id with a slash", { id: "a/b" }],
    ["an agent with a line break", { agent: "a\nb" }],
    ["a bad time", { lastActiveAt: "yesterday" }],
  ])("drops a session with %s", (_what, change) => {
    expect(checkRepoSessions({ sessions: [{ ...session, ...change }, session] })).toEqual([session]);
  });

  it.each([[null], [{}], [{ sessions: {} }], [[session]]])("a malformed answer is no answer: %j", (answer) => {
    expect(checkRepoSessions(answer)).toBeNull();
  });
});

describe("sessions.liveIn answers", () => {
  const tab = { sessionId: "s1", agent: "claude", cwd: "/ws/repo", source: "tab", job: null };
  const run = { sessionId: null, agent: "claude-pm", cwd: "/ws/repo/docs", source: "run", job: "Morning summary" };
  const provider = { sessionId: "s2", agent: "harbor-crew", cwd: "/ws/repo", source: "provider", job: null };

  it("accepts tabs (prompted or not) and Runner runs, with only their fields", () => {
    expect(checkLiveIn({ live: true, sessions: [{ ...tab, extra: 1 }, { ...tab, sessionId: null }, run] })).toEqual({
      ok: true,
      result: { live: true, sessions: [tab, { ...tab, sessionId: null }, run] },
    });
    expect(checkLiveIn({ live: false, sessions: [] })).toEqual({ ok: true, result: { live: false, sessions: [] } });
  });

  it("accepts a session's state absent or as working, needs-you or idle", () => {
    for (const state of LIVE_AGENT_STATES) {
      expect(checkLiveIn({ live: true, sessions: [{ ...tab, state }] })).toEqual({
        ok: true,
        result: { live: true, sessions: [{ ...tab, state }] },
      });
    }
    expect(LIVE_AGENT_STATES).toEqual(["working", "needs-you", "idle"]);
    const checked = checkLiveIn({ live: true, sessions: [tab, { ...run, state: "working" }] });
    expect(checked).toEqual({ ok: true, result: { live: true, sessions: [tab, { ...run, state: "working" }] } });
    expect(checked.ok && Object.keys(checked.result.sessions[0] ?? {})).not.toContain("state");
  });

  it("accepts a session an app runs itself, with its state and its processes", () => {
    const working = { ...provider, state: "working", pids: [412, 977] };
    expect(checkLiveIn({ live: true, sessions: [provider, { ...working, extra: 1 }, { ...tab, pids: [5] }] })).toStrictEqual({
      ok: true,
      result: { live: true, sessions: [provider, working, { ...tab, pids: [5] }] },
    });
  });

  it("accepts a session that changes no folder, by its processes; alone it is nobody live", () => {
    const mate = { ...provider, cwd: null, state: "working", pids: [412] };
    expect(checkLiveIn({ live: false, sessions: [mate] })).toStrictEqual({ ok: true, result: { live: false, sessions: [mate] } });
    expect(checkLiveIn({ live: true, sessions: [mate, tab] })).toStrictEqual({ ok: true, result: { live: true, sessions: [mate, tab] } });
  });

  it("reads a source it does not know as working, whatever its other fields say", () => {
    const cloud = { ...tab, source: "cloud", job: { id: 3 }, state: "asleep", pids: [412] };
    expect(checkLiveIn({ live: true, sessions: [cloud, { ...tab, source: "cloud", state: "idle" }, run] })).toStrictEqual({
      ok: true,
      result: {
        live: true,
        sessions: [{ ...tab, source: "other", state: "working", pids: [412] }, { ...tab, source: "other", state: "working" }, run],
      },
    });
  });

  it.each([
    [null],
    [{ live: true }],
    [{ live: "yes", sessions: [] }],
    [{ live: true, sessions: [] }],
    [{ live: false, sessions: [tab] }],
    [{ live: true, sessions: [{ ...tab, cwd: "repo" }] }],
    [{ live: true, sessions: [{ ...tab, source: "" }] }],
    [{ live: true, sessions: [{ ...tab, source: undefined }] }],
    [{ live: true, sessions: [{ ...tab, source: "cloud", cwd: "repo" }] }],
    [{ live: true, sessions: [{ ...provider, cwd: undefined }] }],
    [{ live: false, sessions: [{ ...provider, cwd: null }] }],
    [{ live: false, sessions: [{ ...provider, cwd: null, pids: [] }] }],
    [{ live: true, sessions: [{ ...provider, cwd: null, pids: [412] }] }],
    [{ live: false, sessions: [{ ...provider, cwd: null, pids: [412] }, tab] }],
    [{ live: true, sessions: [{ ...provider, job: "x" }] }],
    [{ live: true, sessions: [{ ...provider, pids: 412 }] }],
    [{ live: true, sessions: [{ ...provider, pids: [1] }] }],
    [{ live: true, sessions: [{ ...provider, pids: ["412"] }] }],
    [{ live: true, sessions: [{ ...tab, job: "x" }] }],
    [{ live: true, sessions: [{ ...run, job: null }] }],
    [{ live: true, sessions: [tab, { ...tab, agent: "" }] }],
    [{ live: true, sessions: [{ ...tab, state: "closed" }] }],
    [{ live: true, sessions: [{ ...tab, state: "busy" }] }],
    [{ live: true, sessions: [{ ...run, state: null }] }],
  ])("refuses a malformed answer whole: %j", (answer) => {
    expect(checkLiveIn(answer)).toMatchObject({ ok: false });
  });
});
