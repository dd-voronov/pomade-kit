// Agent tabs (HOST-API §4 `agentTabs`, pomade:E-033): the agent tabs Pomade runs — which session
// each one is bound to, its title, its live state — and the calls that focus one, launch an agent
// or resume a session in a tab, hand its agent a text, interrupt its turn or close it. Also the
// roster an agents app serves to Pomade (`roster.list`, PLATFORM rule 7: Pomade falls back to its
// own folder scan). Shared by Pomade and the fake host.

import { isPomadeFolderPath, isPomadeWorktreePath, normalizeWorkspacePath, pomadeFolderMessage } from "./paths.js";
import type { ErrorPayload } from "./types.js";

/** What the agent in a tab is doing. `working`: on a turn; `needs-you`: waiting at a permission,
 *  folder-trust or question prompt, or at a screen Pomade does not know; `idle`: its turn is over and it
 *  waits for the next prompt (also before its first output says otherwise) — the person's unsent text may
 *  stand in its input box; `exited`: no agent process runs in the tab (it ended, or the tab was not revived). */
export type AgentTabState = "working" | "needs-you" | "idle" | "exited";

export const AGENT_TAB_STATES: readonly AgentTabState[] = ["working", "needs-you", "idle", "exited"];

/** Who gave the tab its title: Pomade's default (the agent's name), the user (renamed the tab), or an app (`agentTabs.setTitle`). */
export type AgentTabTitleSource = "default" | "user" | "app";

export const AGENT_TAB_TITLE_SOURCES: readonly AgentTabTitleSource[] = ["default", "user", "app"];

/** One agent tab, bound to a session or not yet. */
export interface AgentTabInfo {
  tabId: string;
  /** The tab's project (`"__workspace__"` for the Workspace scope, and for a group's session). */
  projectId: string;
  /** Present on a group's session only (`launch` / `resume` with `groupId`): the group it belongs to.
   *  Such a session has no project and is in no tab strip; an app shows it in its screen's popups. */
  groupId?: string;
  /** The agent's roster id. */
  agentId: string;
  /** The folder the agent was launched in: absolute, symlinks resolved — the key of the agent's
   *  own session store. `null` until the launch has been seen. */
  cwd: string | null;
  /** When the agent was launched in this tab (ISO 8601); `null` until the launch has been seen. */
  launchedAt: string | null;
  /** The session bound to the tab; `null` when none is bound (not prompted yet, or the binding is unsure). */
  sessionId: string | null;
  /** The title the tab shows. */
  title: string;
  titleSource: AgentTabTitleSource;
  /** An app marked the tab's session unnamed: the tab shows its default title in italics with an "unnamed" dot. */
  unnamed: boolean;
  state: AgentTabState;
  /** Whether the person saw the end of the agent's last turn. `false`: a turn ended while the tab was not
   *  in front in Pomade's window in focus, and it has not been there since — also while a new turn runs.
   *  `true`: nothing ended unseen. Absent: not known — a group's session, which is in no tab strip, or a
   *  Pomade that does not say. */
  seen?: boolean;
}

/** What changed in an `agentTab.changed` event. `opened`: the tab joined the list (launched,
 *  resumed, or a shell became an agent); `closed`: it left the list (closed, or its agent handed
 *  the shell back); `session`: the bound session; `title`: the title, its source or the unnamed
 *  mark; `state`: the live state; `project`: the tab moved to another project; `seen`: whether the end of
 *  its last turn was seen. `seen` always comes in an event of its own (`splitAgentTabChanges`). */
export type AgentTabChange = "opened" | "closed" | "session" | "title" | "state" | "project" | "seen";

export const AGENT_TAB_CHANGES: readonly AgentTabChange[] = ["opened", "closed", "session", "title", "state", "project", "seen"];

/** The events one set of changes goes out as: `seen` alone, after the others. An app on a kit that does
 *  not know `seen` drops an event that names it whole, so beside another change it would take that along. */
export function splitAgentTabChanges(changes: readonly AgentTabChange[]): AgentTabChange[][] {
  const others = changes.filter((change) => change !== "seen");
  return [...(others.length > 0 ? [others] : []), ...(changes.includes("seen") ? [["seen" as const]] : [])];
}

/** Why a tab's session changed. `first`: the first session of an agent launched in the tab;
 *  `clear`: the person started a new, empty session in the tab (claude `/clear`, codex `/clear` or
 *  `/new`); `fork`: the tab moved to a copy of its session (claude `/branch`, codex `/fork`, or a
 *  transcript that records its parent); `resume`: the tab took up an existing session (a resume
 *  launch, or an in-session `/resume`); `unknown`: Pomade cannot tell — always when the binding
 *  goes to `null`. */
export type AgentTabSessionCause = "first" | "clear" | "fork" | "resume" | "unknown";

export const AGENT_TAB_SESSION_CAUSES: readonly AgentTabSessionCause[] = ["first", "clear", "fork", "resume", "unknown"];

/** How a tab's session changed: why, and the session the tab was bound to just before (`null`: none). */
export interface AgentTabSessionChange {
  cause: AgentTabSessionCause;
  previousSessionId: string | null;
}

/** `agentTab.changed` — the tab as it is now, and what changed. `session` is there exactly when
 *  `changes` holds `"session"`. */
export interface AgentTabChangedPayload {
  tab: AgentTabInfo;
  changes: AgentTabChange[];
  session?: AgentTabSessionChange;
}

/** `agentTab.promptDropped` — the launch prompt of a tab opened in the background
 *  (`agentTabs.launch` with `prompt` and `background`) was not handed over, and will not be: the
 *  agent showed neither its input box nor a prompt of its own within the time Pomade waits for it.
 *  The tab stays, and its agent may still start: `agentTabs.sendText` hands the text over once it
 *  takes one. Delivered only to the app whose launch opened the tab. */
export interface AgentTabPromptDroppedPayload {
  tabId: string;
  /** The tab's project (`"__workspace__"` for the Workspace scope). */
  projectId: string;
  /** The agent's roster id. */
  agentId: string;
}

// ── Methods ─────────────────────────────────────────────────────────────────

/** `agentTabs.list` — every agent tab, or one project's. */
export interface AgentTabsListParams {
  projectId?: string;
}

export interface AgentTabsListResult {
  tabs: AgentTabInfo[];
}

/** `agentTabs.setTitle` — name the tab (`title`), or mark its session unnamed (`null`). */
export interface AgentTabsSetTitleParams {
  tabId: string;
  /** Trimmed, 1–200 characters, one line; `null` = the session is unnamed. */
  title: string | null;
}

/** `agentTabs.focus` — bring the tab to the front: its project becomes active. */
export interface AgentTabsFocusParams {
  tabId: string;
}

/** `agentTabs.launch` — start an agent in a new tab. */
export interface AgentTabsLaunchParams {
  /** The roster id. */
  agentId: string;
  /** The project whose tab strip gets the tab; default the active project. Pomade switches to it, unless `background`. */
  projectId?: string;
  /** A folder, workspace-relative; default the project's folder (the workspace root for the Workspace
   *  scope). A git worktree Pomade made under the workspace's `.pomade/worktrees` is accepted too. */
  cwd?: string;
  /** A mode the roster lists for the agent; default `"normal"`. */
  mode?: string;
  /** The first prompt, submitted once the agent is ready. */
  prompt?: string;
  /** The model the agent runs on, as its CLI names it (`"opus"`, `"gpt-5.5"`): Pomade adds
   *  `--model <model>` to the agent's command and does not check that the model exists. Trimmed, one
   *  word (no blanks or control characters), not starting with `-`. Default the agent's own (its
   *  settings, or a model its command or mode names). */
  model?: string;
  /** The effort level the agent works at, as its CLI names it (Claude `"low"` … `"max"`): Pomade adds
   *  `--effort <effort>` to a Claude agent's command and `-c model_reasoning_effort=<effort>` to a
   *  Codex agent's, and does not check the level. The same form as `model`. Default the agent's own. */
  effort?: string;
  /** `true`: the tab opens without coming to the front — the active project, the active tab and the
   *  keyboard focus stay as they are. Default `false`. */
  background?: boolean;
  /** `true`: the tab is a crewmate — an agent the app runs on the person's behalf. Its tab keeps its
   *  own unread dot, but does not add to its project's unread count; at quit, Pomade says how many
   *  crewmates are at work. Kept with the tab while its agent runs, a revive included. Default `false`.
   *  Not with `groupId`. */
  crewmate?: boolean;
  /** A top-level group's id (`project.list` `groups`, `parentId: null`): the session belongs to that
   *  group, not to a project — a group's session, such as Crew's Group Leader. It is in no tab strip and
   *  never comes to the front; the app shows it in its screen's popups. `cwd` defaults to the workspace
   *  root, and every roster agent may run there. Not with `projectId` or `crewmate`. */
  groupId?: string;
}

/** `agentTabs.resume` — resume a session in a new tab, or focus the tab it is already bound to (`background`: only return it). */
export interface AgentTabsResumeParams {
  agentId: string;
  sessionId: string;
  projectId?: string;
  /** The folder the session ran in, workspace-relative; default the project's folder. As for `launch`. */
  cwd?: string;
  /** A mode the roster lists for the agent: its `args` go with the resume command. Default none of
   *  them — the agent's own settings. A live tab already bound to the session is returned as it runs. */
  mode?: string;
  /** The model the session resumes on, as for `launch`: Pomade adds `--model <model>` to the resume
   *  command. Default the agent's own. A live tab already bound to the session is returned as it runs. */
  model?: string;
  /** The effort level the session resumes at, as for `launch`. Default the agent's own. */
  effort?: string;
  /** `true`: as for `launch`; a tab already bound to the session is returned without being focused. */
  background?: boolean;
  /** `true`: the new tab is a crewmate, as for `launch`. A live tab already bound to the session is
   *  returned as it is, marked or not. Default `false`. Not with `groupId`. */
  crewmate?: boolean;
  /** As for `launch`: the session is resumed as the group's session. Not with `projectId` or `crewmate`. */
  groupId?: string;
}

/** `agentTabs.sendText` — submit a text to the agent running in a tab, as one message. */
export interface AgentTabsSendTextParams {
  tabId: string;
  /** The message, several lines allowed: at most `AGENT_PROMPT_MAX` characters, not blank. */
  text: string;
  /** Only while the tab is bound to this session. */
  sessionId?: string;
}

/** Why a text was not sent; nothing of it was typed. `needs-you`: the agent waits for the person (a
 *  permission, folder-trust or question prompt, or any screen without its input box); `exited`: no
 *  agent runs in the tab; `other-session`: the tab is not known to be on the session the call names;
 *  `draft`: the agent's input box holds text the person has not sent, which cannot be set aside. */
export type AgentTabSendRefusal = "needs-you" | "exited" | "other-session" | "draft";

export const AGENT_TAB_SEND_REFUSALS: readonly AgentTabSendRefusal[] = ["needs-you", "exited", "other-session", "draft"];

/** `sent`: the text and its Enter were typed into the agent. */
export type AgentTabsSendTextResult = { sent: true } | { sent: false; reason: AgentTabSendRefusal };

/** `agentTabs.close` — end the agent in a tab the calling app opened, and close the tab. */
export interface AgentTabsCloseParams {
  tabId: string;
  /** `true`: an agent whose turn is over but whose background work (a shell its turn left running)
   *  still goes is closed too, and that work ends with it. A turn still running is refused `working`
   *  all the same. Default `false`: such an agent is refused `working`. */
  endBackgroundWork?: boolean;
}

/** What `HostClient.agentTabs.close` takes beside the tab's id. */
export type AgentTabsCloseOptions = Omit<AgentTabsCloseParams, "tabId">;

/** Why a tab was not closed; it is as it was. `unknown-tab`: no agent tab has the id (closed already,
 *  or never one); `not-yours`: the calling app did not open the tab — the person or another app did;
 *  `working`: the agent is on a turn, or work its turn started still runs (closed with `endBackgroundWork`); `needs-you`: the agent waits
 *  for the person (a permission, folder-trust or question prompt); `draft`: the agent's input box holds
 *  text the person has not sent. */
export type AgentTabCloseRefusal = "unknown-tab" | "not-yours" | "working" | "needs-you" | "draft";

export const AGENT_TAB_CLOSE_REFUSALS: readonly AgentTabCloseRefusal[] = ["unknown-tab", "not-yours", "working", "needs-you", "draft"];

/** `closed`: the agent was ended and its tab closed. */
export type AgentTabsCloseResult = { closed: true } | { closed: false; reason: AgentTabCloseRefusal };

/** `agentTabs.interrupt` — end the current turn of the agent in a tab the calling app opened; the agent
 *  and its tab stay. */
export interface AgentTabsInterruptParams {
  tabId: string;
}

/** Why a turn was not interrupted. `unknown-tab`: no agent tab has the id (closed already, or never one);
 *  `not-yours`: the calling app did not open the tab — the person or another app did; `idle`: the agent
 *  is on no turn — nothing to interrupt (work its turn started may still run); `needs-you`: the agent
 *  waits for the person at a prompt that is not part of a turn (folder trust, consent, or a screen no
 *  rule names), where the interrupt key would answer it; `exited`: no agent runs in the tab; `working`:
 *  the agent got the interrupt key but is still on a turn when Pomade stops waiting for it to end.
 *  Nothing was pressed for any but `working`. */
export type AgentTabInterruptRefusal = "unknown-tab" | "not-yours" | "idle" | "needs-you" | "exited" | "working";

export const AGENT_TAB_INTERRUPT_REFUSALS: readonly AgentTabInterruptRefusal[] = ["unknown-tab", "not-yours", "idle", "needs-you", "exited", "working"];

/** `interrupted`: the turn ended; the agent rests at its prompt. */
export type AgentTabsInterruptResult = { interrupted: true } | { interrupted: false; reason: AgentTabInterruptRefusal };

export interface AgentTabsOpenResult {
  /** The tab the agent runs in. */
  tabId: string;
}

/** A tab title's longest length. */
export const AGENT_TAB_TITLE_MAX = 200;
/** The longest launch prompt, and the longest text `agentTabs.sendText` takes, in characters. */
export const AGENT_PROMPT_MAX = 16_384;
/** The mode every agent has: the agent's own settings. */
export const DEFAULT_AGENT_MODE = "normal";
/** A roster id or mode id: no slashes, no line breaks, no surrounding blanks. */
const ID_RE = /^[^\s/\\][^/\\\r\n]{0,127}$/;
/** A session id as agent CLIs write them (uuids, codex rollout ids). */
const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export type AgentTabsMethod =
  | "agentTabs.list"
  | "agentTabs.setTitle"
  | "agentTabs.focus"
  | "agentTabs.launch"
  | "agentTabs.resume"
  | "agentTabs.sendText"
  | "agentTabs.close"
  | "agentTabs.interrupt";

export interface AgentTabsParamsMap {
  "agentTabs.list": AgentTabsListParams;
  "agentTabs.setTitle": AgentTabsSetTitleParams;
  "agentTabs.focus": AgentTabsFocusParams;
  "agentTabs.launch": AgentTabsLaunchParams;
  "agentTabs.resume": AgentTabsResumeParams;
  "agentTabs.sendText": AgentTabsSendTextParams;
  "agentTabs.close": AgentTabsCloseParams;
  "agentTabs.interrupt": AgentTabsInterruptParams;
}

type Checked<M extends AgentTabsMethod> = { ok: true; params: AgentTabsParamsMap[M] } | { ok: false; error: ErrorPayload };

class ParamError extends Error {
  constructor(readonly error: ErrorPayload) {
    super(error.message);
  }
}

function fail(code: ErrorPayload["code"], message: string): never {
  throw new ParamError({ code, message });
}

function str(o: Record<string, unknown>, key: string): string {
  const v = o[key];
  if (typeof v !== "string") fail("invalid-params", `"${key}" must be a string`);
  return v;
}

function optionalStr(o: Record<string, unknown>, key: string): string | undefined {
  return o[key] === undefined ? undefined : str(o, key);
}

function id(o: Record<string, unknown>, key: string): string {
  const v = str(o, key);
  if (!ID_RE.test(v) || v !== v.trim()) fail("invalid-params", `"${key}" must be an id: no slashes, line breaks or surrounding blanks`);
  return v;
}

function folder(o: Record<string, unknown>): { cwd?: string } {
  if (o.cwd === undefined) return {};
  const raw = str(o, "cwd");
  if (raw.includes("\0")) fail("invalid-params", '"cwd" must not contain NUL');
  const n = normalizeWorkspacePath(raw);
  if (!n.ok) fail("outside-workspace", `${JSON.stringify(raw)} is outside the workspace`);
  if (isPomadeFolderPath(n.path) && !isPomadeWorktreePath(n.path)) fail("capability-denied", pomadeFolderMessage(raw));
  return { cwd: n.path };
}

function project(o: Record<string, unknown>): { projectId?: string } {
  const projectId = optionalStr(o, "projectId");
  return projectId === undefined ? {} : { projectId };
}

function background(o: Record<string, unknown>): { background?: true } {
  if (o.background !== undefined && typeof o.background !== "boolean") fail("invalid-params", '"background" must be a boolean');
  return o.background === true ? { background: true } : {};
}

/** A group's session (`groupId`): a group id, never beside `projectId`. */
function group(o: Record<string, unknown>): { groupId?: string } {
  if (o.groupId === undefined) return {};
  const groupId = str(o, "groupId");
  if (groupId === "") fail("invalid-params", '"groupId" must be a group id');
  if (o.projectId !== undefined) fail("invalid-params", 'A session takes "groupId" or "projectId", not both');
  return { groupId };
}

function crewmate(o: Record<string, unknown>): { crewmate?: true } {
  if (o.crewmate !== undefined && typeof o.crewmate !== "boolean") fail("invalid-params", '"crewmate" must be a boolean');
  return o.crewmate === true ? { crewmate: true } : {};
}

function endBackgroundWork(o: Record<string, unknown>): { endBackgroundWork?: true } {
  if (o.endBackgroundWork !== undefined && typeof o.endBackgroundWork !== "boolean") fail("invalid-params", '"endBackgroundWork" must be a boolean');
  return o.endBackgroundWork === true ? { endBackgroundWork: true } : {};
}

function session(o: Record<string, unknown>): string {
  const sessionId = str(o, "sessionId");
  if (!SESSION_ID_RE.test(sessionId)) fail("invalid-params", '"sessionId" must be a session id (letters, digits, ".", "_", ":", "-")');
  return sessionId;
}

/** A text an agent gets, as given: not blank (control characters do not count), at most `AGENT_PROMPT_MAX` characters. */
function agentText(o: Record<string, unknown>, key: string): string {
  const text = str(o, key);
  if (text.replace(/\p{Cc}/gu, "").trim() === "") fail("invalid-params", `"${key}" must not be empty`);
  if (text.length > AGENT_PROMPT_MAX) fail("invalid-params", `"${key}" must be at most ${AGENT_PROMPT_MAX} characters`);
  return text;
}

/** A launch or resume model or effort: trimmed, one word, not starting with `-` — it is one argument on the
 *  agent's command line, which Pomade also reads back (a resume flag inside it would mislead that). */
function oneWord(o: Record<string, unknown>, key: "model" | "effort"): { model?: string } | { effort?: string } {
  if (o[key] === undefined) return {};
  const v = str(o, key).trim();
  if (v === "") fail("invalid-params", `"${key}" must not be empty`);
  if (/[\s\p{Cc}]/u.test(v)) fail("invalid-params", `"${key}" must be one word: no blanks, line breaks or control characters`);
  if (v.startsWith("-")) fail("invalid-params", `"${key}" must not start with "-"`);
  return { [key]: v };
}

/** Why `groupId` cannot have a session of its own (`launch` / `resume` with `groupId`): a `not-found`
 *  (no such group) or an `invalid-params` (a sub-group), or null for a top-level group. `parentOf`
 *  answers a group's parent id (`null` at the top level), `undefined` for an unknown group. */
export function groupSessionProblem(
  groupId: string,
  parentOf: (id: string) => string | null | undefined,
): { code: "invalid-params" | "not-found"; message: string } | null {
  const parent = parentOf(groupId);
  if (parent === undefined) return { code: "not-found", message: `No group ${JSON.stringify(groupId)}` };
  if (parent !== null) return { code: "invalid-params", message: `Group ${JSON.stringify(groupId)} is a sub-group: only a top-level group has a session of its own` };
  return null;
}

/** A title to set: trimmed, one line, 1–`AGENT_TAB_TITLE_MAX` characters; or `null`. A problem as a message. */
export function checkAgentTabTitle(v: unknown): { ok: true; title: string | null } | { ok: false; message: string } {
  if (v === null) return { ok: true, title: null };
  if (typeof v !== "string") return { ok: false, message: '"title" must be a string or null' };
  const title = v.trim();
  if (title === "") return { ok: false, message: '"title" must not be empty (null marks the session unnamed)' };
  if (/[\r\n]/.test(title)) return { ok: false, message: '"title" must be one line' };
  if ([...title].length > AGENT_TAB_TITLE_MAX) return { ok: false, message: `"title" must be at most ${AGENT_TAB_TITLE_MAX} characters` };
  return { ok: true, title };
}

/** Validate an `agentTabs.*` call's params: omitted params are `{}`, unknown keys are dropped,
 *  `cwd` follows the workspace-path rule. Whether the tab, project, folder, agent, mode or session
 *  exists is the host's check. */
export function parseAgentTabsParams<M extends AgentTabsMethod>(method: M, params: unknown): Checked<M> {
  if (params !== undefined && params !== null && (typeof params !== "object" || Array.isArray(params))) {
    return { ok: false, error: { code: "invalid-params", message: "params must be an object" } };
  }
  const o = (params ?? {}) as Record<string, unknown>;
  try {
    const out = ((): AgentTabsParamsMap[AgentTabsMethod] => {
      switch (method as AgentTabsMethod) {
        case "agentTabs.list":
          return project(o);
        case "agentTabs.setTitle": {
          const tabId = str(o, "tabId");
          if (!Object.hasOwn(o, "title")) fail("invalid-params", '"title" is required (null marks the session unnamed)');
          const t = checkAgentTabTitle(o.title);
          if (!t.ok) fail("invalid-params", t.message);
          return { tabId, title: t.title };
        }
        case "agentTabs.focus":
          return { tabId: str(o, "tabId") };
        case "agentTabs.launch": {
          const agentId = id(o, "agentId");
          const mode = o.mode === undefined ? {} : { mode: id(o, "mode") };
          const prompt = o.prompt === undefined ? {} : { prompt: agentText(o, "prompt") };
          const groupId = group(o);
          if (groupId.groupId !== undefined && o.crewmate === true) fail("invalid-params", 'A group\'s session is no crewmate: "crewmate" goes with a project');
          return {
            agentId, ...project(o), ...folder(o), ...mode, ...oneWord(o, "model"), ...oneWord(o, "effort"), ...prompt, ...background(o),
            ...crewmate(o), ...groupId,
          };
        }
        case "agentTabs.resume": {
          const agentId = id(o, "agentId");
          const mode = o.mode === undefined ? {} : { mode: id(o, "mode") };
          const groupId = group(o);
          if (groupId.groupId !== undefined && o.crewmate === true) fail("invalid-params", 'A group\'s session is no crewmate: "crewmate" goes with a project');
          return {
            agentId, sessionId: session(o), ...project(o), ...folder(o), ...mode, ...oneWord(o, "model"), ...oneWord(o, "effort"), ...background(o),
            ...crewmate(o),
            ...groupId,
          };
        }
        case "agentTabs.sendText":
          return { tabId: str(o, "tabId"), text: agentText(o, "text"), ...(o.sessionId !== undefined ? { sessionId: session(o) } : {}) };
        case "agentTabs.close":
          return { tabId: str(o, "tabId"), ...endBackgroundWork(o) };
        case "agentTabs.interrupt":
          return { tabId: str(o, "tabId") };
      }
    })();
    return { ok: true, params: out as AgentTabsParamsMap[M] };
  } catch (e) {
    if (e instanceof ParamError) return { ok: false, error: e.error };
    throw e;
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T/;

/** True for a well-formed `AgentTabInfo`. */
export function isAgentTabInfo(v: unknown): v is AgentTabInfo {
  return (
    isObj(v) &&
    typeof v.tabId === "string" &&
    typeof v.projectId === "string" &&
    (v.groupId === undefined || typeof v.groupId === "string") &&
    typeof v.agentId === "string" &&
    (v.cwd === null || typeof v.cwd === "string") &&
    (v.launchedAt === null || (typeof v.launchedAt === "string" && ISO_RE.test(v.launchedAt))) &&
    (v.sessionId === null || typeof v.sessionId === "string") &&
    typeof v.title === "string" &&
    (AGENT_TAB_TITLE_SOURCES as readonly unknown[]).includes(v.titleSource) &&
    typeof v.unnamed === "boolean" &&
    (AGENT_TAB_STATES as readonly unknown[]).includes(v.state) &&
    (v.seen === undefined || typeof v.seen === "boolean")
  );
}

/** A copy of `v` with only `AgentTabInfo`'s fields. */
export function pickAgentTabInfo(v: AgentTabInfo): AgentTabInfo {
  return {
    tabId: v.tabId,
    projectId: v.projectId,
    ...(v.groupId !== undefined ? { groupId: v.groupId } : {}),
    agentId: v.agentId,
    cwd: v.cwd,
    launchedAt: v.launchedAt,
    sessionId: v.sessionId,
    title: v.title,
    titleSource: v.titleSource,
    unnamed: v.unnamed,
    state: v.state,
    ...(v.seen !== undefined ? { seen: v.seen } : {}),
  };
}

/** True for a well-formed `AgentTabSessionChange`. */
export function isAgentTabSessionChange(v: unknown): v is AgentTabSessionChange {
  return (
    isObj(v) &&
    (AGENT_TAB_SESSION_CAUSES as readonly unknown[]).includes(v.cause) &&
    (v.previousSessionId === null || typeof v.previousSessionId === "string")
  );
}

/** True for a well-formed `agentTab.changed` payload: at least one change, each known; `session`,
 *  when present, well-formed and only with a `"session"` change. */
export function isAgentTabChanged(v: unknown): v is AgentTabChangedPayload {
  return (
    isObj(v) &&
    isAgentTabInfo(v.tab) &&
    Array.isArray(v.changes) &&
    v.changes.length > 0 &&
    v.changes.every((c) => (AGENT_TAB_CHANGES as readonly unknown[]).includes(c)) &&
    (v.session === undefined || (v.changes.includes("session") && isAgentTabSessionChange(v.session)))
  );
}

/** True for a well-formed `agentTab.promptDropped` payload. */
export function isAgentTabPromptDropped(v: unknown): v is AgentTabPromptDroppedPayload {
  return isObj(v) && typeof v.tabId === "string" && typeof v.projectId === "string" && typeof v.agentId === "string";
}

/** A copy of an `agentTab.changed` payload with only its own fields. */
export function pickAgentTabChanged(v: AgentTabChangedPayload): AgentTabChangedPayload {
  return {
    tab: pickAgentTabInfo(v.tab),
    changes: [...v.changes],
    ...(v.session !== undefined ? { session: { cause: v.session.cause, previousSessionId: v.session.previousSessionId } } : {}),
  };
}

// ── The roster an agents app serves (PLATFORM rule 7) ───────────────────────

/** The app Pomade asks for the agent roster, and the method it calls. */
export const ROSTER_APP_ID = "pomade-agents";
export const ROSTER_METHOD = "roster.list";

/** An agent's provider: which CLI it is, which decides its session store and resume flag. */
export type AgentProvider = "claude" | "codex";

/** One way to launch an agent: `args` follow the agent's command. */
export interface RosterMode {
  /** `"normal"` is the agent's own settings; others as the app names them (`"full-autonomy"`). */
  id: string;
  name: string;
  args: string[];
}

/** One agent of the roster, as the agents app answers `roster.list`. */
export interface RosterAgent {
  id: string;
  name: string;
  /** What the shell runs (an alias or a command on `PATH`). */
  command: string;
  provider: AgentProvider;
  /** The agent's own config folder, absolute — where its session store is. Default the provider's
   *  (`$CLAUDE_CONFIG_DIR` or `~/.claude`; `$CODEX_HOME` or `~/.codex`). */
  configDir?: string;
  /** The modes it offers, `"normal"` first; default the provider's (`providerModes`). */
  modes?: RosterMode[];
}

export interface RosterListResult {
  agents: RosterAgent[];
}

function isMode(v: unknown): v is RosterMode {
  return (
    isObj(v) &&
    typeof v.id === "string" &&
    ID_RE.test(v.id) &&
    typeof v.name === "string" &&
    v.name.trim() !== "" &&
    Array.isArray(v.args) &&
    v.args.every((a) => typeof a === "string" && !/[\r\n]/.test(a))
  );
}

/** Check an agents app's `roster.list` answer. A malformed answer is refused whole — Pomade then
 *  falls back to its own scan, exactly as for an absent app. */
export function checkRosterList(v: unknown): { ok: true; agents: RosterAgent[] } | { ok: false; message: string } {
  if (!isObj(v) || !Array.isArray(v.agents)) return { ok: false, message: 'expected { agents: [...] }' };
  const seen = new Set<string>();
  const agents: RosterAgent[] = [];
  for (const [i, a] of v.agents.entries()) {
    if (!isObj(a)) return { ok: false, message: `agents[${i}] must be an object` };
    if (typeof a.id !== "string" || !ID_RE.test(a.id) || seen.has(a.id)) return { ok: false, message: `agents[${i}].id` };
    if (typeof a.name !== "string" || a.name.trim() === "") return { ok: false, message: `agents[${i}].name` };
    if (typeof a.command !== "string" || a.command.trim() === "" || /[\r\n]/.test(a.command)) return { ok: false, message: `agents[${i}].command` };
    if (a.provider !== "claude" && a.provider !== "codex") return { ok: false, message: `agents[${i}].provider` };
    if (a.configDir !== undefined && (typeof a.configDir !== "string" || !a.configDir.startsWith("/"))) {
      return { ok: false, message: `agents[${i}].configDir` };
    }
    if (a.modes !== undefined && (!Array.isArray(a.modes) || !a.modes.every(isMode))) return { ok: false, message: `agents[${i}].modes` };
    seen.add(a.id);
    agents.push({
      id: a.id,
      name: a.name.trim(),
      command: a.command.trim(),
      provider: a.provider,
      ...(a.configDir !== undefined ? { configDir: a.configDir as string } : {}),
      ...(a.modes !== undefined ? { modes: (a.modes as RosterMode[]).map((m) => ({ id: m.id, name: m.name.trim(), args: [...m.args] })) } : {}),
    });
  }
  return { ok: true, agents };
}

/** The modes a provider offers when the roster names none (Pomade's own scan, or an app entry
 *  without `modes`): Normal, and Full autonomy — the provider's own skip-every-prompt flag. */
export function providerModes(provider: AgentProvider): RosterMode[] {
  return [
    { id: DEFAULT_AGENT_MODE, name: "Normal", args: [] },
    {
      id: "full-autonomy",
      name: "Full autonomy",
      args: provider === "codex" ? ["--dangerously-bypass-approvals-and-sandbox"] : ["--dangerously-skip-permissions"],
    },
  ];
}
