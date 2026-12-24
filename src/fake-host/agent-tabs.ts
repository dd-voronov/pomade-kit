// The fake host's agent tabs (HOST-API §4 `agentTabs`, pomade:E-033): tabs seeded by the test or
// opened by the app, the same params checks as Pomade, and `agentTab.changed` on every change —
// the app's own calls and the user's actions a test plays (`renameAgentTab`, `updateAgentTab`,
// `closeAgentTab`). The app may close and interrupt only the tabs it opened, as in Pomade.

import {
  DEFAULT_AGENT_MODE,
  WORKSPACE_PROJECT_ID,
  agentStartRefusal,
  groupSessionProblem,
  isPomadeFolderPath,
  parentPath,
  parseAgentTabsParams,
  pomadeFolderMessage,
  providerModes,
  splitAgentTabChanges,
  type AgentTabChange,
  type AgentTabChangedPayload,
  type AgentTabCloseRefusal,
  type AgentTabInfo,
  type AgentTabInterruptRefusal,
  type AgentTabSendRefusal,
  type AgentTabSessionCause,
  type AgentTabState,
  type AgentTabsMethod,
  type AgentTabsSendTextParams,
  type ProjectRef,
  type RosterAgent,
} from "../protocol/index.js";
import { CallError } from "./params.js";
import type { Workspace } from "./workspace.js";

/** An agent tab a test seeds (`FakeHostOptions.agentTabs`); unset fields take a fresh tab's values.
 *  `openedByApp`: the app opened it (a launch or resume before the test began), so it may close it.
 *  `waitingToComeBack`: a tab of an earlier run, its project not opened since the restart — listed
 *  `exited` until `agentTabs.focus` or a `resume` of its session brings it back. */
export type FakeAgentTabSeed = Pick<AgentTabInfo, "tabId" | "projectId" | "agentId"> &
  Partial<AgentTabInfo> & { openedByApp?: boolean; waitingToComeBack?: boolean };

/** A session `agentTabs.resume` can find (`FakeHostOptions.sessions`). */
export interface FakeSession {
  agentId: string;
  sessionId: string;
  /** The folder it ran in, workspace-relative; default any. */
  cwd?: string;
}

/** An agent tab the app opened (`agentTabs.launch` / `agentTabs.resume`), as the fake host records it. */
export interface FakeOpenedAgentTab {
  kind: "agent";
  tabId: string;
  projectId: string;
  agentId: string;
  /** Workspace-relative. */
  cwd: string;
  mode: string;
  /** Present when the app named one. */
  model?: string;
  /** Present when the app named one. */
  effort?: string;
  prompt?: string;
  /** Resume only. */
  sessionId?: string;
  /** Present when the app asked for it: the tab did not come to the front. */
  background?: true;
  /** Present when the app marked the tab a crewmate (`launch`, or a `resume` that opened it). */
  crewmate?: true;
  /** Present for a group's session (`groupId`): the group it belongs to; `projectId` is then the Workspace project's. */
  groupId?: string;
}

/** A text the app submitted to an agent (`agentTabs.sendText`). */
export interface FakeSentAgentText {
  tabId: string;
  text: string;
}

/** What the agent tabs need from the fake host. */
export interface AgentTabsContext {
  readonly workspace: Workspace;
  /** The absolute folder the fake workspace stands for (`AgentTabInfo.cwd` is absolute). */
  readonly workspaceRoot: string;
  /** The project `id` names (the active one when absent); `not-found` for an unknown id. */
  project(id: string | undefined): ProjectRef;
  /** A group's parent id (`null` for a top-level group), `undefined` for an unknown group. */
  groupParent(id: string): string | null | undefined;
  /** The project's visible agents (`["*"]` = every agent; the Workspace project offers every agent). */
  visibleAgents(projectId: string): readonly string[];
  /** The app the fake host serves: the caller of every launch and resume. */
  readonly appId: string;
  activate(id: string): void;
  publish(payload: AgentTabChangedPayload): void;
  now(): number;
}

/** The roster `agentTabs.launch` checks against when the test names none: Pomade's two built-ins. */
export const DEFAULT_FAKE_ROSTER: readonly RosterAgent[] = [
  { id: "claude", name: "Claude", command: "claude", provider: "claude" },
  { id: "codex", name: "Codex", command: "codex", provider: "codex" },
];

const TRACKED: readonly (keyof AgentTabInfo)[] = ["sessionId", "title", "titleSource", "unnamed", "state", "projectId", "seen"];

function changesBetween(before: AgentTabInfo, after: AgentTabInfo): AgentTabChange[] {
  const out = new Set<AgentTabChange>();
  for (const key of TRACKED) {
    if (before[key] === after[key]) continue;
    if (key === "sessionId") out.add("session");
    else if (key === "state") out.add("state");
    else if (key === "projectId") out.add("project");
    else if (key === "seen") out.add("seen");
    else out.add("title");
  }
  return [...out];
}

export class FakeAgentTabs {
  /** Every agent tab the app opened, in order. */
  readonly opened: FakeOpenedAgentTab[] = [];
  /** Every tab the app focused (`agentTabs.focus`, and `resume` of a bound session), in order. */
  readonly focused: string[] = [];
  /** Every text the app submitted to an agent (`agentTabs.sendText`), in order. */
  readonly sent: FakeSentAgentText[] = [];
  /** Every tab the app closed (`agentTabs.close`), in order. */
  readonly closed: string[] = [];
  /** Every tab whose turn the app interrupted (`agentTabs.interrupt`), in order. */
  readonly interrupted: string[] = [];
  private readonly drafts = new Set<string>();
  /** Tabs whose agent has background work going (`setBackgroundWork`). */
  private readonly backgroundWork = new Set<string>();
  /** Tabs whose interrupt answers a set refusal (`refuseInterrupt`). */
  private readonly interruptRefusals = new Map<string, "needs-you" | "working">();
  /** Exited tabs of an earlier run that `agentTabs.focus` brings back (`setWaitingToComeBack`). */
  private readonly waiting = new Set<string>();
  /** The tabs the app opened, seeded ones included: the ones it may close. */
  private readonly mine = new Set<string>();
  private readonly tabs: AgentTabInfo[] = [];
  private nextId = 1;

  constructor(
    private readonly ctx: AgentTabsContext,
    private readonly roster: readonly RosterAgent[],
    private readonly sessions: readonly FakeSession[],
    seeds: readonly FakeAgentTabSeed[],
  ) {
    for (const { openedByApp, waitingToComeBack, ...seed } of seeds) {
      if (this.tabs.some((t) => t.tabId === seed.tabId)) throw new Error(`fake host: agent tab ${JSON.stringify(seed.tabId)} seeded twice`);
      this.tabs.push({ ...this.fresh(seed.agentId, seed.projectId, seed.tabId, null), ...seed, ...(waitingToComeBack === true ? { state: "exited" as const } : {}) });
      if (openedByApp === true) this.mine.add(seed.tabId);
      if (waitingToComeBack === true) this.waiting.add(seed.tabId);
    }
  }

  /** A snapshot of every agent tab, in order. */
  list(): AgentTabInfo[] {
    return this.tabs.map((t) => ({ ...t }));
  }

  private defaultTitle(agentId: string): string {
    return this.roster.find((a) => a.id === agentId)?.name ?? agentId;
  }

  private fresh(agentId: string, projectId: string, tabId: string, cwd: string | null): AgentTabInfo {
    return {
      tabId,
      projectId,
      agentId,
      cwd,
      launchedAt: new Date(this.ctx.now()).toISOString(),
      sessionId: null,
      title: this.defaultTitle(agentId),
      titleSource: "default",
      unnamed: false,
      state: "idle",
    };
  }

  private find(tabId: string): AgentTabInfo {
    const tab = this.tabs.find((t) => t.tabId === tabId);
    if (!tab) throw new CallError("not-found", `No agent tab ${JSON.stringify(tabId)}`);
    return tab;
  }

  /** Apply `patch` and publish what changed, a change of `seen` in an event of its own. A session change carries its cause: `cause` when the
   *  test names one, else `first` for a tab that had none and `unknown` otherwise; a binding that
   *  goes to `null` is always `unknown`, as in Pomade. */
  private change(tab: AgentTabInfo, patch: Partial<AgentTabInfo>, cause?: AgentTabSessionCause): void {
    const before = { ...tab };
    Object.assign(tab, patch);
    if (tab.state !== "exited") this.waiting.delete(tab.tabId);
    const why = tab.sessionId === null ? "unknown" : (cause ?? (before.sessionId === null ? "first" : "unknown"));
    for (const changes of splitAgentTabChanges(changesBetween(before, tab))) {
      this.ctx.publish({
        tab: { ...tab },
        changes,
        ...(changes.includes("session") ? { session: { cause: why, previousSessionId: before.sessionId } } : {}),
      });
    }
  }

  /** The tab came to the front: an end of its turn that was not seen is seen now. */
  private look(tab: AgentTabInfo): void {
    if (tab.seen === false) this.change(tab, { seen: true });
  }

  private absolute(rel: string): string {
    return rel === "" ? this.ctx.workspaceRoot : `${this.ctx.workspaceRoot}/${rel}`;
  }

  /** True when `rel` is, or lies inside, a git worktree: a folder holding a `.git` file. */
  private inWorktree(rel: string): boolean {
    for (let at = rel; at !== ""; at = parentPath(at)) {
      if (this.ctx.workspace.kindOf(`${at}/.git`) === "file") return true;
    }
    return false;
  }

  private folder(cwd: string | undefined, project: ProjectRef): string {
    const rel = cwd ?? project.root;
    const kind = this.ctx.workspace.kindOf(rel);
    if (rel !== "" && kind === null) throw new CallError("not-found", `${JSON.stringify(rel)} does not exist`);
    if (rel !== "" && kind !== "dir") throw new CallError("io-error", `${JSON.stringify(rel)} is not a folder`);
    if (isPomadeFolderPath(rel) && !this.inWorktree(rel)) throw new CallError("capability-denied", pomadeFolderMessage(rel));
    return rel;
  }

  private open(record: Omit<FakeOpenedAgentTab, "kind" | "tabId">): string {
    const tabId = `agent-tab-${this.nextId++}`;
    const tab: AgentTabInfo = {
      ...this.fresh(record.agentId, record.projectId, tabId, this.absolute(record.cwd)),
      sessionId: record.sessionId ?? null,
      ...(record.groupId !== undefined ? { groupId: record.groupId } : {}),
    };
    this.tabs.push(tab);
    this.mine.add(tabId);
    this.opened.push({ kind: "agent", tabId, ...record });
    // A group's session is in no tab strip: nothing comes to the front.
    if (!record.background && record.groupId === undefined) this.ctx.activate(record.projectId);
    this.ctx.publish({ tab: { ...tab }, changes: ["opened"] });
    return tabId;
  }

  /** pomade:T-403 — where a session starts: a top-level group (`groupId`; its folder default the
   *  workspace root, every agent offered), else a project (`projectId`, default the active one). */
  private home(p: { projectId?: string; groupId?: string }): { project: ProjectRef; groupId?: string } {
    if (p.groupId === undefined) return { project: this.ctx.project(p.projectId) };
    const problem = groupSessionProblem(p.groupId, (id) => this.ctx.groupParent(id));
    if (problem) throw new CallError(problem.code, problem.message);
    return { project: this.ctx.project(WORKSPACE_PROJECT_ID), groupId: p.groupId };
  }

  /** pomade:T-397 — an app starts only an agent the project offers (`agentStartRefusal`). */
  private offered(project: ProjectRef, agentId: string): void {
    const refused = agentStartRefusal({ appId: this.ctx.appId, projectName: project.name, visibleAgents: this.ctx.visibleAgents(project.id), agentId });
    if (refused) throw new CallError(refused.code, refused.message);
  }

  dispatch(method: AgentTabsMethod, raw: unknown): unknown {
    const parsed = parseAgentTabsParams(method, raw);
    if (!parsed.ok) throw new CallError(parsed.error.code, parsed.error.message);
    switch (method) {
      case "agentTabs.list": {
        const p = parsed.params as { projectId?: string };
        if (p.projectId !== undefined) this.ctx.project(p.projectId);
        return { tabs: this.list().filter((t) => p.projectId === undefined || t.projectId === p.projectId) };
      }
      case "agentTabs.setTitle": {
        const p = parsed.params as { tabId: string; title: string | null };
        const tab = this.find(p.tabId);
        this.change(
          tab,
          p.title === null
            ? { title: this.defaultTitle(tab.agentId), titleSource: "default", unnamed: true }
            : { title: p.title, titleSource: "app", unnamed: false },
        );
        return {};
      }
      case "agentTabs.focus": {
        const tab = this.find((parsed.params as { tabId: string }).tabId);
        if (tab.groupId !== undefined) throw new CallError("invalid-params", `Agent tab ${JSON.stringify(tab.tabId)} is a group's session: it is in no tab strip`);
        this.ctx.activate(tab.projectId);
        this.focused.push(tab.tabId);
        // A tab waiting to come back comes back as a click on it would: its agent resumes on its session.
        if (this.waiting.has(tab.tabId)) this.change(tab, { state: "idle" });
        this.look(tab);
        return {};
      }
      case "agentTabs.launch": {
        const p = parsed.params as {
          agentId: string; projectId?: string; cwd?: string; mode?: string; model?: string; effort?: string; prompt?: string; background?: true; crewmate?: true; groupId?: string;
        };
        const agent = this.roster.find((a) => a.id === p.agentId);
        if (!agent) throw new CallError("not-found", `No agent ${JSON.stringify(p.agentId)} in the roster`);
        const { project, groupId } = this.home(p);
        this.offered(project, agent.id);
        const mode = p.mode ?? DEFAULT_AGENT_MODE;
        if (!(agent.modes ?? providerModes(agent.provider)).some((m) => m.id === mode)) {
          throw new CallError("invalid-params", `Agent ${JSON.stringify(agent.id)} has no mode ${JSON.stringify(mode)}`);
        }
        const cwd = this.folder(p.cwd, project);
        return {
          tabId: this.open({
            projectId: project.id,
            agentId: agent.id,
            cwd,
            mode,
            ...(p.model !== undefined ? { model: p.model } : {}),
            ...(p.effort !== undefined ? { effort: p.effort } : {}),
            ...(p.prompt !== undefined ? { prompt: p.prompt } : {}),
            ...(p.background ? { background: true } : {}),
            ...(p.crewmate ? { crewmate: true } : {}),
            ...(groupId !== undefined ? { groupId } : {}),
          }),
        };
      }
      case "agentTabs.resume": {
        const p = parsed.params as {
          agentId: string; sessionId: string; projectId?: string; cwd?: string; mode?: string; model?: string; effort?: string; background?: true; crewmate?: true; groupId?: string;
        };
        const agent = this.roster.find((a) => a.id === p.agentId);
        if (!agent) throw new CallError("not-found", `No agent ${JSON.stringify(p.agentId)} in the roster`);
        const { project, groupId } = this.home(p);
        this.offered(project, agent.id);
        if (p.mode !== undefined && !(agent.modes ?? providerModes(agent.provider)).some((m) => m.id === p.mode)) {
          throw new CallError("invalid-params", `Agent ${JSON.stringify(agent.id)} has no mode ${JSON.stringify(p.mode)}`);
        }
        const cwd = this.folder(p.cwd, project);
        // A live tab on the session, or one waiting to come back with it, is the session's tab: never a second one.
        const bound = this.tabs.find(
          (t) => t.agentId === p.agentId && t.sessionId === p.sessionId && (t.state !== "exited" || this.waiting.has(t.tabId)),
        );
        if (bound) {
          if (!p.background && bound.groupId === undefined) {
            this.ctx.activate(bound.projectId);
            this.focused.push(bound.tabId);
          }
          if (this.waiting.has(bound.tabId)) this.change(bound, { state: "idle" });
          if (!p.background && bound.groupId === undefined) this.look(bound);
          return { tabId: bound.tabId };
        }
        const known = this.sessions.some((s) => s.agentId === p.agentId && s.sessionId === p.sessionId && (s.cwd === undefined || s.cwd === cwd));
        if (!known) throw new CallError("not-found", `No session ${JSON.stringify(p.sessionId)} of ${JSON.stringify(p.agentId)} in ${JSON.stringify(cwd)}`);
        return {
          tabId: this.open({
            projectId: project.id,
            agentId: p.agentId,
            cwd,
            mode: p.mode ?? DEFAULT_AGENT_MODE,
            ...(p.model !== undefined ? { model: p.model } : {}),
            ...(p.effort !== undefined ? { effort: p.effort } : {}),
            sessionId: p.sessionId,
            ...(p.background ? { background: true } : {}),
            ...(p.crewmate ? { crewmate: true } : {}),
            ...(groupId !== undefined ? { groupId } : {}),
          }),
        };
      }
      case "agentTabs.sendText": {
        const p = parsed.params as AgentTabsSendTextParams;
        const reason = this.refusal(this.find(p.tabId), p.sessionId);
        if (reason !== null) return { sent: false, reason };
        this.sent.push({ tabId: p.tabId, text: p.text });
        return { sent: true };
      }
      case "agentTabs.close": {
        const { tabId, endBackgroundWork } = parsed.params as { tabId: string; endBackgroundWork?: true };
        const reason = this.closeRefusal(tabId, endBackgroundWork === true);
        if (reason !== null) return { closed: false, reason };
        this.close(tabId);
        this.closed.push(tabId);
        return { closed: true };
      }
      case "agentTabs.interrupt": {
        const { tabId } = parsed.params as { tabId: string };
        const reason = this.interruptRefusal(tabId);
        if (reason !== null) return { interrupted: false, reason };
        // The agent rests at its prompt; text the person typed stays in its input box.
        this.change(this.require(tabId), { state: "idle" });
        this.interrupted.push(tabId);
        return { interrupted: true };
      }
    }
  }

  /** Why the app may not close the tab `tabId` now, in Pomade's order; `null`: it may. An agent that
   *  has exited closes whatever its last state said; an idle one with background work only when the app
   *  asked to end that work. */
  private closeRefusal(tabId: string, endBackgroundWork: boolean): AgentTabCloseRefusal | null {
    const tab = this.tabs.find((t) => t.tabId === tabId);
    if (!tab) return "unknown-tab";
    if (!this.mine.has(tabId)) return "not-yours";
    if (tab.state === "exited") return null;
    if (tab.state === "working") return "working";
    if (tab.state === "needs-you") return "needs-you";
    if (this.drafts.has(tabId)) return "draft";
    return this.backgroundWork.has(tabId) && !endBackgroundWork ? "working" : null;
  }

  /** Why the app may not interrupt the tab `tabId` now, in Pomade's order; `null`: it may. A tab whose
   *  agent works, or waits at a permission or question prompt (`needs-you`), is interrupted. */
  private interruptRefusal(tabId: string): AgentTabInterruptRefusal | null {
    const tab = this.tabs.find((t) => t.tabId === tabId);
    if (!tab) return "unknown-tab";
    if (!this.mine.has(tabId)) return "not-yours";
    if (tab.state === "exited") return "exited";
    if (tab.state === "idle") return "idle";
    return this.interruptRefusals.get(tabId) ?? null;
  }

  /** Why a text cannot go into `tab` now, in Pomade's order; `null`: it can. */
  private refusal(tab: AgentTabInfo, sessionId: string | undefined): AgentTabSendRefusal | null {
    if (tab.state === "exited") return "exited";
    if (sessionId !== undefined && tab.sessionId !== sessionId) return "other-session";
    if (tab.state === "needs-you") return "needs-you";
    return this.drafts.has(tab.tabId) ? "draft" : null;
  }

  // ── Test controls ──────────────────────────────────────────────────────────

  /** The user renames the tab. */
  rename(tabId: string, title: string): void {
    this.change(this.require(tabId), { title, titleSource: "user", unnamed: false });
  }

  /** Something happened in the tab: a session bound (`sessionId`, for `cause`), a state change, a move (`projectId`),
   *  a turn's end not seen, or seen (`seen`). */
  update(
    tabId: string,
    patch: Partial<Pick<AgentTabInfo, "sessionId" | "state" | "projectId" | "cwd" | "launchedAt" | "seen">>,
    cause?: AgentTabSessionCause,
  ): void {
    this.change(this.require(tabId), patch, cause);
  }

  /** The tab's interrupts answer `reason` until set back to `null`: `needs-you` — its agent waits at a
   *  prompt outside a turn (folder trust, consent); `working` — its turn does not end in time. */
  refuseInterrupt(tabId: string, reason: "needs-you" | "working" | null): void {
    const tab = this.require(tabId);
    if (reason === null) this.interruptRefusals.delete(tab.tabId);
    else this.interruptRefusals.set(tab.tabId, reason);
  }

  /** Pomade restarted and the tab's project is not opened since (`true`): the tab waits to come back,
   *  listed `exited`, until `agentTabs.focus` or a `resume` of its session brings it back `idle`.
   *  `false`: its session ended for good. */
  setWaitingToComeBack(tabId: string, waiting: boolean): void {
    const tab = this.require(tabId);
    if (waiting) {
      this.change(tab, { state: "exited" });
      this.waiting.add(tab.tabId);
    } else {
      this.waiting.delete(tab.tabId);
    }
  }

  /** The person has unsent text in the agent's input box, or it is gone again. */
  setDraft(tabId: string, draft: boolean): void {
    const tab = this.require(tabId);
    if (draft) this.drafts.add(tab.tabId);
    else this.drafts.delete(tab.tabId);
  }

  /** Work the agent's turn started (a shell left running) goes on after the turn, or has ended. */
  setBackgroundWork(tabId: string, running: boolean): void {
    const tab = this.require(tabId);
    if (running) this.backgroundWork.add(tab.tabId);
    else this.backgroundWork.delete(tab.tabId);
  }

  /** The tab closes (or its agent hands the shell back): it leaves the list. */
  close(tabId: string, state: AgentTabState = "exited"): void {
    const tab = this.require(tabId);
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    this.mine.delete(tabId);
    this.drafts.delete(tabId);
    this.backgroundWork.delete(tabId);
    this.interruptRefusals.delete(tabId);
    this.waiting.delete(tabId);
    this.ctx.publish({ tab: { ...tab, state }, changes: ["closed"] });
  }

  private require(tabId: string): AgentTabInfo {
    const tab = this.tabs.find((t) => t.tabId === tabId);
    if (!tab) throw new Error(`fake host: no agent tab ${JSON.stringify(tabId)}`);
    return tab;
  }
}
