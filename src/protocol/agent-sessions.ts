// Agent sessions an agents app serves to Pomade (PLATFORM rule 7; pomade-agents DESIGN §5): which
// sessions worked in a repository or worktree (`sessions.forRepo`, the Git panel's branch ↔ session
// link) and whether an agent is live in a folder (`sessions.liveIn`, what merge blocking and
// `pomade-git` ask). Pomade falls back to its own terminals when the app is absent, not answering
// or answers malformed. Shared by Pomade, the agents app and test stand-ins.

/** The app Pomade asks about agent sessions, and the methods it calls. */
export const SESSIONS_APP_ID = "pomade-agents";
export const SESSIONS_FOR_REPO_METHOD = "sessions.forRepo";
export const SESSIONS_LIVE_IN_METHOD = "sessions.liveIn";

/** A session's live state: on a turn, waiting at a prompt for the user, waiting for the next
 *  prompt, or not running anywhere. */
export type SessionLiveState = "working" | "needs-you" | "idle" | "closed";

export const SESSION_LIVE_STATES: readonly SessionLiveState[] = ["working", "needs-you", "idle", "closed"];

/** What a running agent is doing: a session's live state short of `closed`. */
export type LiveAgentState = Exclude<SessionLiveState, "closed">;

export const LIVE_AGENT_STATES: readonly LiveAgentState[] = ["working", "needs-you", "idle"];

/** A session's status, set by the user in the agents app; `finished`: its work is over and it is not
 *  looked through yet, before `done`. */
export type SessionStatus = "active" | "on-hold" | "finished" | "done" | "done-skip";

export const SESSION_STATUSES: readonly SessionStatus[] = ["active", "on-hold", "finished", "done", "done-skip"];

/** `sessions.forRepo` — the sessions whose start folder is `folder` or inside it, and, with
 *  `branch`, whose recorded branch is that one. */
export interface SessionsForRepoParams {
  /** A repository's or worktree's folder: absolute, symlinks resolved. */
  folder: string;
  /** A local branch name (`feature/login`). */
  branch?: string;
}

/** One session, as `sessions.forRepo` lists it. */
export interface RepoSession {
  /** The provider's session id. */
  id: string;
  /** The agent's roster id. */
  agent: string;
  /** The session's name; `null` = unnamed. */
  name: string | null;
  status: SessionStatus;
  live: SessionLiveState;
  /** The start folder: absolute, symlinks resolved. */
  cwd: string;
  /** The branch recorded when the session started; `null` when the provider records none. */
  branch: string | null;
  /** The session's project (stable id); `null` = the Workspace. */
  project: string | null;
  /** First and last activity (ISO 8601). */
  startedAt: string;
  lastActiveAt: string;
}

export interface SessionsForRepoResult {
  /** Newest activity first; `[]` when none. */
  sessions: RepoSession[];
}

/** `sessions.liveIn` — what runs at or below `folder` now. */
export interface SessionsLiveInParams {
  /** Absolute, symlinks resolved. */
  folder: string;
}

/** One agent running at or below the folder, or a session that changes no folder (`cwd: null`), whatever
 *  folder was asked. */
export interface LiveSession {
  /** The session; `null` for an agent tab that has no session yet (not prompted). */
  sessionId: string | null;
  /** The agent's roster id. */
  agent: string;
  /** Where it runs: absolute, symlinks resolved. `null`, only with `pids`: it changes no folder. It is then no
   *  answer to "is an agent live here?": all it says is that its processes, wherever they stand, are not to
   *  be waited for. */
  cwd: string | null;
  source: LiveSessionSource;
  /** The Runner job of a run; `null` for every other source. */
  job: string | null;
  /** What the agent is doing, when the app knows. A run is never `idle` (it ends when its turn
   *  does); Pomade does not take `idle` from one. Absent = not known — Pomade counts it as working. */
  state?: LiveAgentState;
  /** Root processes of the session, when the app knows them: a process descended from one of them is
   *  this session's, whatever its program is called. A process is the root of one session only. */
  pids?: number[];
}

/** Where a live session runs. `tab`: an agent tab in Pomade; `run`: an unattended Runner run;
 *  `provider`: an app that runs agents itself, without a terminal (`ProviderSession.live`); `other`:
 *  what a checked answer says of a source this kit does not know, never sent by an agents app. */
export type LiveSessionSource = "tab" | "run" | "provider" | "other";

/** The rule of a `pids` list. Process 1 is an ancestor of every process, so it names no session. */
export const PIDS_RULE = "must be a list of process ids, whole numbers above 1";

/** True for a list of process ids (`PIDS_RULE`). */
export function isPids(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((pid) => Number.isSafeInteger(pid) && (pid as number) > 1);
}

export interface SessionsLiveInResult {
  /** True exactly when a session of `sessions` has a folder. */
  live: boolean;
  sessions: LiveSession[];
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const isId = (v: unknown): v is string => typeof v === "string" && /^[^\s/\\][^/\\\r\n]{0,127}$/.test(v);
const isAbs = (v: unknown): v is string => typeof v === "string" && v.startsWith("/");
const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isNullableText = (v: unknown): v is string | null => v === null || (typeof v === "string" && v.trim() !== "");

function isRepoSession(v: unknown): v is RepoSession {
  return (
    isObj(v) &&
    isId(v.id) &&
    isId(v.agent) &&
    isNullableText(v.name) &&
    (SESSION_STATUSES as readonly unknown[]).includes(v.status) &&
    (SESSION_LIVE_STATES as readonly unknown[]).includes(v.live) &&
    isAbs(v.cwd) &&
    isNullableText(v.branch) &&
    isNullableText(v.project) &&
    isIso(v.startedAt) &&
    isIso(v.lastActiveAt)
  );
}

/** Check an agents app's `sessions.forRepo` answer: its sessions with only `RepoSession`'s fields
 *  (a malformed session is dropped); `null` when the answer is not `{ sessions: [...] }` — Pomade
 *  then shows no link, as for an absent app. */
export function checkRepoSessions(v: unknown): RepoSession[] | null {
  if (!isObj(v) || !Array.isArray(v.sessions)) return null;
  return v.sessions.filter(isRepoSession).map((s) => ({
    id: s.id,
    agent: s.agent,
    name: s.name === null ? null : s.name.trim(),
    status: s.status,
    live: s.live,
    cwd: s.cwd,
    branch: s.branch,
    project: s.project,
    startedAt: s.startedAt,
    lastActiveAt: s.lastActiveAt,
  }));
}

/** One entry of the answer with only `LiveSession`'s fields, or null when it is malformed. */
function readLiveSession(v: unknown): LiveSession | null {
  if (!isObj(v)) return null;
  const { sessionId, agent, cwd, source, job, state, pids } = v;
  if (!(sessionId === null || isId(sessionId)) || !isId(agent) || !(cwd === null || isAbs(cwd))) return null;
  if (typeof source !== "string" || source === "") return null;
  if (!(pids === undefined || isPids(pids))) return null;
  if (cwd === null && !pids?.length) return null;
  const known = { sessionId, agent, cwd, ...(pids === undefined ? {} : { pids: [...pids] }) };
  // A newer agents app's source: what its other fields mean is not known, so the agent counts as working.
  if (source !== "tab" && source !== "run" && source !== "provider") return { ...known, source: "other", job: null, state: "working" };
  if (!(state === undefined || isLiveAgentState(state))) return null;
  const stated = { ...known, ...(state === undefined ? {} : { state }) };
  if (source === "run") return typeof job === "string" && job.trim() !== "" ? { ...stated, source, job } : null;
  return job === null ? { ...stated, source, job } : null;
}

const isLiveAgentState = (v: unknown): v is LiveAgentState => (LIVE_AGENT_STATES as readonly unknown[]).includes(v);

/** Check an agents app's `sessions.liveIn` answer. A malformed answer is refused whole (a bad
 *  entry, or `live` that disagrees with `sessions`) — Pomade then answers from its own terminals,
 *  exactly as for an absent app. A session with a source this kit does not know is no bad entry: it
 *  is read as `other`, `working`. */
export function checkLiveIn(v: unknown): { ok: true; result: SessionsLiveInResult } | { ok: false; message: string } {
  if (!isObj(v) || typeof v.live !== "boolean" || !Array.isArray(v.sessions)) {
    return { ok: false, message: "expected { live: boolean, sessions: [...] }" };
  }
  const sessions: LiveSession[] = [];
  for (const [i, s] of v.sessions.entries()) {
    const session = readLiveSession(s);
    if (!session) return { ok: false, message: `sessions[${i}]` };
    sessions.push(session);
  }
  if (v.live !== sessions.some((s) => s.cwd !== null)) return { ok: false, message: '"live" must be true exactly when a session has a folder' };
  return { ok: true, result: { live: v.live, sessions } };
}
