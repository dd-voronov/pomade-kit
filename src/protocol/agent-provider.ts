// What an app that runs agents (a provider) tells the agents app (`SESSIONS_APP_ID`) about its agent
// and its sessions: the names, shapes and checks of `provider.reportAgent` and
// `provider.reportSessions`. The agents app publishes and serves both through the broker
// (`apps.call`); whose report it is comes from the broker's caller, so no shape names the app.
// Shared by the agents app, the providers and test stand-ins. Pure.
//
// A newer provider never breaks an older reader: a field the reader does not know is dropped, at
// every level, and a live state it does not know is read as none.

import { AGENT_PROMPT_MAX } from "./agent-tabs.js";
import { isPids, LIVE_AGENT_STATES, PIDS_RULE, SESSION_LIVE_STATES, SESSIONS_APP_ID, type LiveAgentState, type SessionLiveState } from "./agent-sessions.js";
import { checkAppPage } from "./app-page.js";
import { attempt, fail, foreignId, id, isId, isObj, LABEL_MAX, line, list, obj, place, ReportError } from "./report-fields.js";
import type { AppPage } from "./types.js";

/** The methods a provider calls on the agents app. */
export const PROVIDER_REPORT_AGENT_METHOD = "provider.reportAgent";
export const PROVIDER_REPORT_SESSIONS_METHOD = "provider.reportSessions";

/** The agents app's event, as a provider subscribes to it (payload `{}`): the agents app has begun to serve
 *  its calls and knows of no live session. A provider reports its agent and all its sessions again each time,
 *  and stays subscribed for as long as it runs. */
export const PROVIDER_READY_EVENT = `${SESSIONS_APP_ID}:provider.ready`;

/** The most sessions one `provider.reportSessions` call takes; a call with more is refused whole. */
export const REPORT_SESSIONS_MAX = 200;

/** The largest `ProviderAgent.icon`, in UTF-8 bytes. */
export const AGENT_ICON_MAX_BYTES = 16 * 1024;

/** The longest name, label, title, model or effort in a report, in characters; each is one line. */
export const REPORT_LABEL_MAX = LABEL_MAX;

/** How much of a first or last message a report keeps, in characters; the rest is cut off. */
export const REPORT_MESSAGE_MAX = AGENT_PROMPT_MAX;

/** The length of a `UsageQuarter` in milliseconds: a quarter of an hour. Every time zone in use is a
 *  whole number of quarters from UTC, so whole quarters sum to the calendar days of any zone. */
export const USAGE_QUARTER_MS = 900_000;

/** Quarters below this are plausible (it is in the year 2255); today's time in seconds or
 *  milliseconds is far above it. */
const QUARTER_LIMIT = 10_000_000;

/** `provider.reportAgent`: a provider's one agent. */
export interface ProviderAgent {
  id: string;
  name: string;
  /** The role line: what the agent does, in one line. */
  role: string;
  /** The icon as SVG text: starts with `<svg`, at most `AGENT_ICON_MAX_BYTES`. The kit does not
   *  sanitise it: show it only as an image (an `<img>` with a data URL), never put it into a page
   *  as markup, where its scripts and links would work. */
  icon: string;
  /** The page of the agent's settings in the reporting app; absent = there is none. */
  settings?: AppPage;
  /** The agent folder that is the provider's own, by its name under the workspace's `Agents/`
   *  (`"Harbor-agent"`): where its sessions sign in and leave their transcripts, and no agent of the
   *  roster. Absent = it has none. */
  folder?: string;
}

/** The role a session was started in: the provider's own, never one of a fixed list. */
export interface SessionRole {
  id: string;
  /** One of them: "Crewmate". */
  label: string;
  /** Several of them: "Crewmates". */
  labelMany: string;
}

/** The task a session works on. */
export interface SessionTask {
  id: string;
  /** The short mark a list shows: "QUIZ-3". */
  label: string;
  title?: string;
  /** Whether the task is closed; one that opens again is reported with `false`. */
  closed: boolean;
}

/** Where a session belongs, by Pomade's ids: a project (`WORKSPACE_PROJECT_ID` = no project) or a
 *  group, exactly one. */
export type SessionPlace = { project: string } | { group: string };

/**
 * One session of a provider's agent. A report is the whole of the session's facts and replaces the
 * one before: a field left out is cleared, and the same report again changes nothing. The one
 * exception is `own.usage`, which replaces only the quarters it names (`mergeUsageQuarters`). A
 * report without `own` clears it, its usage included.
 */
export interface ProviderSession {
  id: string;
  /** Who is at work: one Group Leader, or one crewmate on a task. It stays the same when the
   *  session's id changes (after `/clear` or a resume). */
  member: string;
  role: SessionRole;
  task?: SessionTask;
  place: SessionPlace;
  /** The id of the session that started this one, so a chain has any length; absent = unknown, or the user did. */
  startedBy?: string;
  /** The page of the reporting app that shows the session. */
  page?: AppPage;
  /**
   * The session runs now, in the provider's own process and not in a terminal; with a transcript or
   * without one. A report without it means the session is not running, from the moment
   * `provider.reportSessions` has answered. So a provider that wants git to work in a session's folder
   * ends the session, reports it, waits for the answer, and then starts git.
   */
  live?: LiveRun;
  /**
   * Present exactly when the session has no transcript the agents app can read. Tokens and cost are
   * the agents app's to count, from the transcript, whenever there is one: if both exist, the
   * transcript counts and `own.usage` is ignored.
   */
  own?: OwnSession;
}

/** A session at work now (`ProviderSession.live`). */
export interface LiveRun {
  /** A state the reader does not know is read as working. */
  state: LiveAgentState;
  /** The folder it changes files in: absolute, symlinks resolved. Absent = it changes none (it only
   *  reads): people see that it is live, and git never waits for it. Name its `pids` then: `pomade-git` finds
   *  `claude` and `codex` processes by itself, and only by `pids` knows one as this session's. */
  cwd?: string;
  /** Root processes of the session, one is enough: a command it runs knows its own session by an
   *  ancestor among them. The session's own child process, never the backend all sessions descend from: a
   *  process is the root of one session only. They change when the program restarts; the provider then reports again. */
  pids?: number[];
}

/** What the agents app cannot read for itself, for a session without a transcript. */
export interface OwnSession {
  title: string;
  /** First and last activity (ISO 8601 with a time zone). */
  startedAt: string;
  lastActiveAt: string;
  /** Absent = not known. Whether the session runs is `ProviderSession.live`'s to say, and its state wins. */
  state?: SessionLiveState;
  model?: string;
  effort?: string;
  /** The account it runs on, an id of the agents app's `limits.list`. */
  account?: string;
  /** The agent that ran it, a roster id; absent = the provider's own agent. */
  agent?: string;
  /** How full the context is, in tokens; absent when either number is unknown. */
  context?: { used: number; window: number };
  /** At most `REPORT_MESSAGE_MAX` characters are kept of each. */
  firstMessage?: string;
  lastMessage?: string;
  /** What it spent, by quarter of an hour. The quarters named replace the known ones and the others
   *  stay, so `[]` leaves all of them alone. */
  usage: UsageQuarter[];
}

/** What a session spent in one quarter of an hour, its sub-agents included. */
export interface UsageQuarter {
  /** The quarter, counted from the UTC epoch (`usageQuarterAt`). */
  quarter: number;
  /** One entry per model; `[]` = active, nothing spent. */
  spent: ModelSpend[];
}

/** What one model spent in a quarter. */
export interface ModelSpend {
  model: string;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  /** The provider's own figure in US dollars; `null` = not known. */
  costUsd: number | null;
}

/** `provider.reportAgent` takes the agent itself and answers `{}`. */
export type ReportAgentParams = ProviderAgent;
export type ReportAgentResult = Record<string, never>;

/** `provider.reportSessions` — any of the provider's sessions, past ones too, at most `REPORT_SESSIONS_MAX`. */
export interface ReportSessionsParams {
  sessions: ProviderSession[];
}

/** The sessions that were not taken; every other one was. */
export interface ReportSessionsResult {
  refused: RefusedSession[];
}

export interface RefusedSession {
  /** Its place in the call's `sessions`, from 0. */
  index: number;
  /** Its id, when that could be read. */
  id?: string;
  /** What is wrong, naming the field. */
  message: string;
}

/** The quarter of an hour an instant (ms since the UTC epoch) falls in: a `UsageQuarter.quarter`. */
export function usageQuarterAt(ms: number): number {
  return Math.floor(ms / USAGE_QUARTER_MS);
}

/** A session's usage after a report: the reported quarters replace the known ones of the same
 *  number, the others stay. Oldest first; neither list is changed. */
export function mergeUsageQuarters(known: readonly UsageQuarter[], reported: readonly UsageQuarter[]): UsageQuarter[] {
  const byQuarter = new Map([...known, ...reported].map((q) => [q.quarter, q]));
  return [...byQuarter.values()].sort((a, b) => a.quarter - b.quarter);
}

/** A message, cut to `REPORT_MESSAGE_MAX` characters and never inside one; a blank one is none. */
function message(v: unknown, field: string): string | undefined {
  if (typeof v !== "string") return fail(field, "must be a string");
  if (v.trim() === "") return undefined;
  return v.length <= REPORT_MESSAGE_MAX ? v : v.slice(0, REPORT_MESSAGE_MAX).replace(/[\uD800-\uDBFF]$/, "");
}

function flag(v: unknown, field: string): boolean {
  return typeof v === "boolean" ? v : fail(field, "must be true or false");
}

function count(v: unknown, field: string): number {
  return Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : fail(field, "must be a whole number, 0 or more");
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function time(v: unknown, field: string): string {
  return typeof v === "string" && ISO_RE.test(v) && !Number.isNaN(Date.parse(v))
    ? v
    : fail(field, 'must be an ISO 8601 time with its time zone, like "2026-03-02T09:30:00Z"');
}

/** `{ [key]: read(o[key]) }`, or `{}` when the field is absent (or read as none). */
function optional<K extends string, T>(o: Record<string, unknown>, key: K, at: string, read: (v: unknown, field: string) => T | undefined): { [P in K]?: T } {
  const value = o[key] === undefined ? undefined : read(o[key], at + key);
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: T };
}

function page(v: unknown, field: string): AppPage {
  const checked = checkAppPage(v);
  if (!checked.ok) throw new ReportError(`"${field}": ${checked.message}`);
  return checked.value;
}

function icon(v: unknown): string {
  if (typeof v !== "string") return fail("icon", "must be SVG text");
  const svg = v.trimStart();
  if (!/^<svg[\s/>]/.test(svg)) fail("icon", 'must be SVG text that starts with "<svg"');
  if (new TextEncoder().encode(svg).length > AGENT_ICON_MAX_BYTES) fail("icon", `must be at most ${AGENT_ICON_MAX_BYTES} bytes`);
  return svg;
}

function role(v: unknown): SessionRole {
  const o = obj(v, "role");
  return { id: id(o.id, "role.id"), label: line(o.label, "role.label"), labelMany: line(o.labelMany, "role.labelMany") };
}

function task(v: unknown): SessionTask {
  const o = obj(v, "task");
  return { id: id(o.id, "task.id"), label: line(o.label, "task.label"), ...optional(o, "title", "task.", line), closed: flag(o.closed, "task.closed") };
}

/** One folder's name. */
function folder(v: unknown, field: string): string {
  return isId(v) && v !== "." && v !== ".." ? v : fail(field, 'must be the name of a folder under "Agents/": 1 to 128 characters, no slashes');
}

/** An unknown state counts as working, so nothing is taken from under it. "closed" is refused: a
 *  session that ended has no `live`. */
function live(v: unknown): LiveRun {
  const o = obj(v, "live");
  if (typeof o.state !== "string" || o.state === "" || o.state === "closed") {
    fail("live.state", `must be one of ${LIVE_AGENT_STATES.join(", ")}; a session that does not run has no "live"`);
  }
  return {
    state: LIVE_AGENT_STATES.find((known) => known === o.state) ?? "working",
    ...optional(o, "cwd", "live.", (cwd, field) => (typeof cwd === "string" && cwd.startsWith("/") ? cwd : fail(field, "must be an absolute path"))),
    ...optional(o, "pids", "live.", (pids, field) => (isPids(pids) ? [...pids] : fail(field, PIDS_RULE))),
  };
}

function spend(v: unknown, at: string): ModelSpend {
  const o = obj(v, at);
  const model = line(o.model, `${at}.model`);
  const t = obj(o.tokens, `${at}.tokens`);
  const tokens = {
    input: count(t.input, `${at}.tokens.input`),
    output: count(t.output, `${at}.tokens.output`),
    cacheRead: count(t.cacheRead, `${at}.tokens.cacheRead`),
    cacheWrite: count(t.cacheWrite, `${at}.tokens.cacheWrite`),
  };
  const { costUsd } = o;
  if (costUsd !== null && !(typeof costUsd === "number" && Number.isFinite(costUsd) && costUsd >= 0)) {
    return fail(`${at}.costUsd`, "must be a number, 0 or more, or null when it is not known");
  }
  return { model, tokens, costUsd };
}

function usage(v: unknown): UsageQuarter[] {
  const quarters = new Set<number>();
  return list(v, "own.usage").map((entry, i) => {
    const at = `own.usage[${i}]`;
    const o = obj(entry, at);
    const quarter = count(o.quarter, `${at}.quarter`);
    if (quarter >= QUARTER_LIMIT) {
      fail(`${at}.quarter`, `must be a quarter of an hour counted from the UTC epoch, floor(ms / ${USAGE_QUARTER_MS}), not a time in seconds or milliseconds`);
    }
    if (quarters.has(quarter)) fail(`${at}.quarter`, `names quarter ${quarter} a second time`);
    quarters.add(quarter);
    const models = new Set<string>();
    const spent = list(o.spent, `${at}.spent`).map((s, j) => {
      const one = spend(s, `${at}.spent[${j}]`);
      if (models.has(one.model)) fail(`${at}.spent[${j}].model`, `names ${JSON.stringify(one.model)} a second time in one quarter`);
      models.add(one.model);
      return one;
    });
    return { quarter, spent };
  });
}

function context(v: unknown, field: string): { used: number; window: number } {
  const o = obj(v, field);
  const window = count(o.window, `${field}.window`);
  if (window === 0) fail(`${field}.window`, "must be more than 0");
  return { used: count(o.used, `${field}.used`), window };
}

function own(v: unknown): OwnSession {
  const o = obj(v, "own");
  return {
    title: line(o.title, "own.title"),
    startedAt: time(o.startedAt, "own.startedAt"),
    lastActiveAt: time(o.lastActiveAt, "own.lastActiveAt"),
    ...optional(o, "state", "own.", (state) => SESSION_LIVE_STATES.find((known) => known === state)),
    ...optional(o, "model", "own.", line),
    ...optional(o, "effort", "own.", line),
    ...optional(o, "account", "own.", (account, field) => foreignId(account, field, "an account id")),
    ...optional(o, "agent", "own.", id),
    ...optional(o, "context", "own.", context),
    ...optional(o, "firstMessage", "own.", message),
    ...optional(o, "lastMessage", "own.", message),
    usage: usage(o.usage),
  };
}

function session(v: unknown): ProviderSession {
  if (!isObj(v)) throw new ReportError("a session must be an object");
  const sessionId = id(v.id, "id");
  const startedBy = optional(v, "startedBy", "", id);
  if (startedBy.startedBy === sessionId) fail("startedBy", "must be another session");
  return {
    id: sessionId,
    member: id(v.member, "member"),
    role: role(v.role),
    ...optional(v, "task", "", task),
    place: place(v.place),
    ...startedBy,
    ...optional(v, "page", "", page),
    ...optional(v, "live", "", live),
    ...optional(v, "own", "", own),
  };
}

/** Check `provider.reportAgent` params: the agent with only `ProviderAgent`'s fields, its texts
 *  trimmed, or why the call is refused (`invalid-params`). Whether the id is free is the agents app's check. */
export function checkReportAgentParams(params: unknown): { ok: true; value: ReportAgentParams } | { ok: false; message: string } {
  return attempt(() => {
    if (!isObj(params)) throw new ReportError("params must be an object");
    return {
      id: id(params.id, "id"),
      name: line(params.name, "name"),
      role: line(params.role, "role"),
      icon: icon(params.icon),
      ...optional(params, "settings", "", page),
      ...optional(params, "folder", "", folder),
    };
  });
}

/**
 * Check `provider.reportSessions` params: the good sessions, in the call's order, with only the
 * known fields, and the refused ones for the answer — one bad session never refuses the others. A
 * session whose id an earlier good one of the call has is refused: which of the two is the later
 * report cannot be told. `ok: false` (`invalid-params`) only for a call that is not `{ sessions: [...] }`
 * or has more than `REPORT_SESSIONS_MAX`. Whether a project, group, account or agent exists is the
 * agents app's check.
 */
export function checkReportSessionsParams(
  params: unknown,
): { ok: true; value: { sessions: ProviderSession[]; refused: RefusedSession[] } } | { ok: false; message: string } {
  if (!isObj(params) || !Array.isArray(params.sessions)) return { ok: false, message: "expected { sessions: [...] }" };
  if (params.sessions.length > REPORT_SESSIONS_MAX) {
    return { ok: false, message: `"sessions" takes at most ${REPORT_SESSIONS_MAX} sessions, not ${params.sessions.length}` };
  }
  const sessions: ProviderSession[] = [];
  const refused: RefusedSession[] = [];
  const indexOf = new Map<string, number>();
  for (const [index, entry] of (params.sessions as unknown[]).entries()) {
    const checked = attempt(() => {
      const one = session(entry);
      const earlier = indexOf.get(one.id);
      if (earlier !== undefined) fail("id", `is the id of sessions[${earlier}] too: a call takes a session once`);
      return one;
    });
    if (checked.ok) {
      indexOf.set(checked.value.id, index);
      sessions.push(checked.value);
    } else {
      refused.push({ index, ...(isObj(entry) && isId(entry.id) ? { id: entry.id } : {}), message: checked.message });
    }
  }
  return { ok: true, value: { sessions, refused } };
}

/** Check the agents app's `provider.reportSessions` answer: the refused sessions with only
 *  `RefusedSession`'s fields (a malformed entry is dropped); `null` when the answer is not
 *  `{ refused: [...] }` — nothing is then known of what was taken. */
export function checkReportSessionsResult(v: unknown): RefusedSession[] | null {
  if (!isObj(v) || !Array.isArray(v.refused)) return null;
  return (v.refused as unknown[]).flatMap((r) =>
    isObj(r) && Number.isSafeInteger(r.index) && (r.index as number) >= 0 && typeof r.message === "string"
      ? [{ index: r.index as number, ...(isId(r.id) ? { id: r.id } : {}), message: r.message }]
      : [],
  );
}
