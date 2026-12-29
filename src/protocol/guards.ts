// Structural guards for messages crossing postMessage. Both sides parse what they receive and
// ignore anything that is not a well-formed protocol message (HOST-API §3).

import {
  CHANNEL,
  CLIENT_KINDS,
  CLIENT_ROLES,
  isTheme,
  ERROR_CODES,
  type ClientKind,
  type ErrorCode,
  type ErrorPayload,
  type DrawnMessage,
  type HelloMessage,
  type HostToAppMessage,
  type KeyMessage,
  type ProjectIcon,
  type ProjectInfo,
  type ProjectRef,
  type FileChange,
  type SocketClient,
  type Surface,
  type Theme,
} from "./types.js";
import { isJsonValue } from "./state.js";
import { isGitRepoState } from "./git.js";
import { AGENT_EXIT_REASONS, PROJECT_CHANGES, parseBusEventName, type AgentTabExitedPayload, type ProjectUpdatedPayload } from "./events.js";
import { checkSessionRef } from "./attach.js";
import { commandTabOf } from "./socket.js";
import { isAppBackendPayload } from "./app-life.js";
import { parseBrowserChanged, parseBrowserReturned, parseBrowserSlotFree, parseBrowserUnanswered } from "./browsers.js";
import { parsePopupsState } from "./popups.js";
import { pickThemeInfo, type ThemeInfo } from "./theme.js";
import { isAgentTabChanged, isAgentTabPromptDropped, pickAgentTabChanged } from "./agent-tabs.js";

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function withThemeInfo(v: unknown, theme: Theme): { themeInfo?: ThemeInfo } {
  const themeInfo = pickThemeInfo(v, theme);
  return themeInfo ? { themeInfo } : {};
}

/** True for any object carrying `channel: "pomade"` and a string `type`. */
export function isPomadeMessage(v: unknown): v is { channel: typeof CHANNEL; type: string } {
  return isObj(v) && v.channel === CHANNEL && typeof v.type === "string";
}

export function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === "string" && (ERROR_CODES as readonly string[]).includes(v);
}

export function isSurface(v: unknown): v is Surface {
  return v === "tab" || v === "panel" || v === "overlay" || v === "screen" || v === "backend" || v === "command";
}

function isSocketClient(v: unknown): v is SocketClient {
  return (
    isObj(v) &&
    typeof v.appId === "string" &&
    typeof v.key === "string" &&
    typeof v.role === "string" &&
    (CLIENT_ROLES as readonly string[]).includes(v.role)
  );
}

export function isProjectRef(v: unknown): v is ProjectRef {
  return (
    isObj(v) &&
    typeof v.id === "string" &&
    (v.kind === "project" || v.kind === "workspace") &&
    typeof v.name === "string" &&
    typeof v.root === "string"
  );
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

/** A well-formed project or group icon (`ProjectIcon`). */
export function isProjectIcon(v: unknown): v is ProjectIcon {
  if (!isObj(v)) return false;
  if (v.kind === "emoji") return typeof v.text === "string" && v.text !== "";
  return v.kind === "picture" && typeof v.url === "string" && v.url !== "" && typeof v.tint === "boolean";
}

/** The icon alone, without whatever else the object carries. */
export function pickProjectIcon(icon: ProjectIcon | null): ProjectIcon | null {
  if (icon === null) return null;
  return icon.kind === "emoji" ? { kind: "emoji", text: icon.text } : { kind: "picture", url: icon.url, tint: icon.tint };
}

function isProjectInfo(v: unknown): v is ProjectInfo {
  if (!isProjectRef(v) || v.kind !== "project") return false;
  const o = v as unknown as Obj;
  return (
    (o.groupId === null || typeof o.groupId === "string") &&
    isStringArray(o.groupPath) &&
    (o.icon === undefined || o.icon === null || isProjectIcon(o.icon))
  );
}

/** A well-formed `project.updated` payload: a project and at least one known change, each once. */
function isProjectUpdated(v: unknown): v is ProjectUpdatedPayload {
  return (
    isObj(v) &&
    isProjectInfo(v.project) &&
    Array.isArray(v.changes) &&
    v.changes.length > 0 &&
    new Set(v.changes).size === v.changes.length &&
    v.changes.every((c) => (PROJECT_CHANGES as readonly unknown[]).includes(c))
  );
}

export function isFileChange(v: unknown): v is FileChange {
  if (!isObj(v) || typeof v.path !== "string") return false;
  if (v.kind === "rename") return typeof v.oldPath === "string";
  return (v.kind === "create" || v.kind === "change" || v.kind === "delete") && v.oldPath === undefined;
}

/** A call as the host receives it: the method may be unknown and params are unchecked. */
export interface IncomingCall {
  channel: typeof CHANNEL;
  type: "call";
  id: string;
  method: string;
  params: unknown;
}

/** A response as the host receives it: the value is unchecked. */
export interface IncomingResponse {
  channel: typeof CHANNEL;
  type: "response";
  id: string;
  ok: boolean;
  value?: unknown;
  error?: ErrorPayload;
}

export type IncomingAppMessage = HelloMessage | DrawnMessage | IncomingCall | KeyMessage | IncomingResponse;

/** Host side: parse an app → host message, or `null` to ignore it. */
export function parseAppMessage(v: unknown): IncomingAppMessage | null {
  if (!isPomadeMessage(v)) return null;
  const m = v as unknown as Obj;
  switch (m.type) {
    case "hello": {
      if (typeof m.hostApi !== "number" || !Number.isInteger(m.hostApi)) return null;
      const hello: HelloMessage = { channel: CHANNEL, type: "hello", hostApi: m.hostApi };
      // A malformed identity is dropped here; the socket host then refuses the hello as unauthorized.
      if (isSocketClient(m.client)) hello.client = { appId: m.client.appId, key: m.client.key, role: m.client.role, ...commandTabOf(m.client) };
      if (m.drawn === true) hello.drawn = true;
      return hello;
    }
    case "drawn":
      return { channel: CHANNEL, type: "drawn" };
    case "call":
      return typeof m.id === "string" && typeof m.method === "string"
        ? { channel: CHANNEL, type: "call", id: m.id, method: m.method, params: m.params }
        : null;
    case "response": {
      if (typeof m.id !== "string") return null;
      if (m.ok === true) return { channel: CHANNEL, type: "response", id: m.id, ok: true, value: m.value };
      if (m.ok === false && isObj(m.error) && isErrorCode(m.error.code) && typeof m.error.message === "string") {
        return { channel: CHANNEL, type: "response", id: m.id, ok: false, error: { code: m.error.code, message: m.error.message } };
      }
      return null;
    }
    case "key":
      return typeof m.key === "string" &&
        typeof m.code === "string" &&
        typeof m.metaKey === "boolean" &&
        typeof m.ctrlKey === "boolean" &&
        typeof m.altKey === "boolean" &&
        typeof m.shiftKey === "boolean"
        ? {
            channel: CHANNEL,
            type: "key",
            key: m.key,
            code: m.code,
            metaKey: m.metaKey,
            ctrlKey: m.ctrlKey,
            altKey: m.altKey,
            shiftKey: m.shiftKey,
          }
        : null;
    default:
      return null;
  }
}

function withClientKind(v: unknown): { client?: ClientKind } {
  const client = CLIENT_KINDS.find((kind) => kind === v);
  return client === undefined ? {} : { client };
}

/** App side: parse a host → app message, or `null` to ignore it. Unknown event names are ignored. */
export function parseHostMessage(v: unknown): HostToAppMessage | null {
  if (!isPomadeMessage(v)) return null;
  const m = v as unknown as Obj;
  switch (m.type) {
    case "welcome":
      return typeof m.hostApi === "number" &&
        typeof m.pomadeVersion === "string" &&
        typeof m.appId === "string" &&
        isSurface(m.surface) &&
        (m.icon === undefined || typeof m.icon === "string") &&
        typeof m.route === "string" &&
        (m.key === undefined || typeof m.key === "string") &&
        (m.kind === undefined || typeof m.kind === "string") &&
        (m.screen === undefined || typeof m.screen === "string") &&
        isProjectRef(m.project) &&
        (m.theme === undefined || isTheme(m.theme))
        ? {
            channel: CHANNEL,
            type: "welcome",
            hostApi: m.hostApi,
            pomadeVersion: m.pomadeVersion,
            appId: m.appId,
            surface: m.surface,
            ...(typeof m.icon === "string" ? { icon: m.icon } : {}),
            route: m.route,
            ...(typeof m.key === "string" ? { key: m.key } : {}),
            ...(typeof m.kind === "string" ? { kind: m.kind } : {}),
            ...(typeof m.screen === "string" ? { screen: m.screen } : {}),
            project: m.project,
            // A Pomade that names no theme has only its light one.
            theme: m.theme ?? "light",
            ...withThemeInfo(m.themeInfo, m.theme ?? "light"),
          }
        : null;
    case "request":
      return typeof m.id === "string" && typeof m.from === "string" && typeof m.method === "string" && isJsonValue(m.params)
        ? {
            channel: CHANNEL,
            type: "request",
            id: m.id,
            from: m.from,
            // A kind this kit does not know (a newer Pomade's) is left out, as one that is not said.
            ...withClientKind(m.client),
            method: m.method,
            params: m.params,
          }
        : null;
    case "reject":
      return (m.reason === "needs-newer-pomade" || m.reason === "app-too-old" || m.reason === "unauthorized") &&
        typeof m.hostApi === "number"
        ? { channel: CHANNEL, type: "reject", reason: m.reason, hostApi: m.hostApi }
        : null;
    case "result": {
      if (typeof m.id !== "string") return null;
      if (m.ok === true) return { channel: CHANNEL, type: "result", id: m.id, ok: true, value: m.value };
      if (m.ok === false && isObj(m.error) && isErrorCode(m.error.code) && typeof m.error.message === "string") {
        return {
          channel: CHANNEL,
          type: "result",
          id: m.id,
          ok: false,
          error: { code: m.error.code, message: m.error.message },
        };
      }
      return null;
    }
    case "event":
      if (m.name === "project.changed" && isProjectRef(m.payload)) {
        return { channel: CHANNEL, type: "event", name: "project.changed", payload: m.payload };
      }
      if (
        m.name === "files.changed" &&
        isObj(m.payload) &&
        typeof m.payload.watchId === "string" &&
        Array.isArray(m.payload.changes) &&
        m.payload.changes.every(isFileChange)
      ) {
        return {
          channel: CHANNEL,
          type: "event",
          name: "files.changed",
          payload: { watchId: m.payload.watchId, changes: m.payload.changes },
        };
      }
      if (m.name === "state.changed" && isObj(m.payload) && typeof m.payload.key === "string" && isJsonValue(m.payload.value)) {
        return { channel: CHANNEL, type: "event", name: "state.changed", payload: { key: m.payload.key, value: m.payload.value } };
      }
      if (m.name === "route.changed" && isObj(m.payload) && typeof m.payload.route === "string") {
        return { channel: CHANNEL, type: "event", name: "route.changed", payload: { route: m.payload.route } };
      }
      if (m.name === "visibility.changed" && isObj(m.payload) && typeof m.payload.visible === "boolean") {
        return { channel: CHANNEL, type: "event", name: "visibility.changed", payload: { visible: m.payload.visible } };
      }
      if (m.name === "popups.changed") {
        const payload = parsePopupsState(m.payload);
        return payload ? { channel: CHANNEL, type: "event", name: "popups.changed", payload } : null;
      }
      if (
        m.name === "git.changed" &&
        isObj(m.payload) &&
        typeof m.payload.watchId === "string" &&
        Array.isArray(m.payload.repos) &&
        m.payload.repos.every(isGitRepoState)
      ) {
        return { channel: CHANNEL, type: "event", name: "git.changed", payload: { watchId: m.payload.watchId, repos: m.payload.repos } };
      }
      return parseBusEvent(m.name, m.payload);
    default:
      return null;
  }
}

function isAgentTabExited(v: unknown): v is AgentTabExitedPayload {
  return (
    isObj(v) &&
    typeof v.tabId === "string" &&
    typeof v.projectId === "string" &&
    typeof v.agentId === "string" &&
    (v.sessionId === null || typeof v.sessionId === "string") &&
    (AGENT_EXIT_REASONS as readonly unknown[]).includes(v.reason)
  );
}

/** An event the bus carries (pomade:E-031): the platform's, checked by shape, another app's
 *  (`<appId>:<event>`, any JSON payload), or the publisher's `events.subscribersChanged`. */
function parseBusEvent(name: unknown, payload: unknown): HostToAppMessage | null {
  if (name === "events.subscribersChanged") {
    return isObj(payload) && typeof payload.name === "string" && typeof payload.subscribed === "boolean"
      ? { channel: CHANNEL, type: "event", name, payload: { name: payload.name, subscribed: payload.subscribed } }
      : null;
  }
  const bus = parseBusEventName(name);
  if (!bus) return null;
  if (bus.kind === "app") {
    return isJsonValue(payload) ? { channel: CHANNEL, type: "event", name: `${bus.appId}:${bus.event}`, payload } : null;
  }
  switch (bus.name) {
    case "pomade.ready":
      return isObj(payload) && typeof payload.startId === "string"
        ? { channel: CHANNEL, type: "event", name: bus.name, payload: { startId: payload.startId } }
        : null;
    case "project.created":
    case "project.removed":
    case "project.opened":
      return isProjectRef(payload) ? { channel: CHANNEL, type: "event", name: bus.name, payload } : null;
    case "project.changed":
      return isProjectRef(payload) ? { channel: CHANNEL, type: "event", name: bus.name, payload } : null;
    case "theme.changed":
      return isObj(payload) && isTheme(payload.theme)
        ? { channel: CHANNEL, type: "event", name: bus.name, payload: { theme: payload.theme, ...withThemeInfo(payload.themeInfo, payload.theme) } }
        : null;
    case "project.renamed":
      return isObj(payload) && isProjectRef(payload.project) && isProjectRef(payload.previous)
        ? { channel: CHANNEL, type: "event", name: bus.name, payload: { project: payload.project, previous: payload.previous } }
        : null;
    case "project.updated": {
      if (!isProjectUpdated(payload)) return null;
      const { id, kind, name, root, groupId, groupPath, icon } = payload.project;
      return {
        channel: CHANNEL,
        type: "event",
        name: bus.name,
        payload: {
          project: { id, kind, name, root, groupId, groupPath: [...groupPath], ...(icon !== undefined ? { icon: pickProjectIcon(icon) } : {}) },
          changes: [...payload.changes],
        },
      };
    }
    case "agentTab.exited":
      return isAgentTabExited(payload)
        ? {
            channel: CHANNEL,
            type: "event",
            name: bus.name,
            payload: {
              tabId: payload.tabId,
              projectId: payload.projectId,
              agentId: payload.agentId,
              sessionId: payload.sessionId,
              reason: payload.reason,
            },
          }
        : null;
    case "agentTab.changed":
      return isAgentTabChanged(payload)
        ? { channel: CHANNEL, type: "event", name: bus.name, payload: pickAgentTabChanged(payload) }
        : null;
    case "agentTab.promptDropped":
      return isAgentTabPromptDropped(payload)
        ? {
            channel: CHANNEL,
            type: "event",
            name: bus.name,
            payload: { tabId: payload.tabId, projectId: payload.projectId, agentId: payload.agentId },
          }
        : null;
    case "power.sleep":
    case "power.wake":
      return isObj(payload) ? { channel: CHANNEL, type: "event", name: bus.name, payload: {} } : null;
    case "app.backend":
      return isAppBackendPayload(payload)
        ? { channel: CHANNEL, type: "event", name: bus.name, payload: { app: payload.app, state: payload.state } }
        : null;
    case "browsers.changed": {
      const p = parseBrowserChanged(payload);
      return p && { channel: CHANNEL, type: "event", name: bus.name, payload: p };
    }
    case "browsers.returned": {
      const p = parseBrowserReturned(payload);
      return p && { channel: CHANNEL, type: "event", name: bus.name, payload: p };
    }
    case "browsers.slotFree": {
      const p = parseBrowserSlotFree(payload);
      return p && { channel: CHANNEL, type: "event", name: bus.name, payload: p };
    }
    case "browsers.unanswered": {
      const p = parseBrowserUnanswered(payload);
      return p && { channel: CHANNEL, type: "event", name: bus.name, payload: p };
    }
    case "workspaceRow.changed":
      return isObj(payload) && typeof payload.hidden === "boolean"
        ? { channel: CHANNEL, type: "event", name: bus.name, payload: { hidden: payload.hidden } }
        : null;
    case "attachedTab.action": {
      if (!isObj(payload) || typeof payload.action !== "string" || typeof payload.projectId !== "string") return null;
      const ref = checkSessionRef(payload.session);
      return ref.ok
        ? { channel: CHANNEL, type: "event", name: bus.name, payload: { session: ref.value, action: payload.action, projectId: payload.projectId } }
        : null;
    }
  }
}
