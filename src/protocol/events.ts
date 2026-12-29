// The event bus (HOST-API §4 `events`, pomade:E-031): platform event names and payloads, app
// event names, the manifest's `events` declarations and the payload rule — shared by Pomade and
// the fake host.

import { APP_ID_RE } from "./manifest.js";
import { isJsonValue } from "./state.js";
import type { AttachedTabActionPayload } from "./attach.js";
import type { AppBackendPayload, PowerPayload } from "./app-life.js";
import type { BrowserChangedPayload, BrowserReturnedPayload, BrowserSlotFreePayload, BrowserUnansweredPayload } from "./browsers.js";
import type { AgentTabChangedPayload, AgentTabPromptDroppedPayload } from "./agent-tabs.js";
import type { JsonValue, ProjectInfo, ProjectRef, ThemeChangedPayload, WorkspaceRowState } from "./types.js";

/** The events Pomade itself publishes, in the order they are documented. */
export const PLATFORM_EVENTS = [
  "pomade.ready",
  "project.created",
  "project.renamed",
  "project.removed",
  "project.opened",
  "project.changed",
  "project.updated",
  "theme.changed",
  "agentTab.exited",
  "agentTab.changed",
  "agentTab.promptDropped",
  "attachedTab.action",
  "power.sleep",
  "power.wake",
  "app.backend",
  "browsers.changed",
  "browsers.returned",
  "browsers.slotFree",
  "browsers.unanswered",
  "workspaceRow.changed",
] as const;
export type PlatformEventName = (typeof PLATFORM_EVENTS)[number];

/** Why an agent process in a tab ended. `exit`: the agent quit on its own with status 0 (or was
 *  interrupted with Ctrl+C); `crash`: it ended with any other status, or the tab's shell died
 *  under it; `tab-closed`: the user closed the tab (or a bulk action closed it); `quit`: Pomade
 *  quit or closed the workspace. */
export type AgentExitReason = "exit" | "crash" | "tab-closed" | "quit";

export const AGENT_EXIT_REASONS: readonly AgentExitReason[] = ["exit", "crash", "tab-closed", "quit"];

/** `pomade.ready` — Pomade restored the workspace's tabs. */
export interface PomadeReadyPayload {
  /** This launch of Pomade: new at every start, the same over every reconnect and workspace load within it (`host.info` answers it too). */
  startId: string;
}

/** `project.renamed` — a project's name or folder changed; its id stays. */
export interface ProjectRenamedPayload {
  project: ProjectRef;
  /** The project as it was before the change. */
  previous: ProjectRef;
}

/** What changed in a `project.updated` event. `group`: the project moved to another group, or its
 *  group's path changed (a group renamed or moved); `agents`: its visible agents; `settings`: the
 *  receiving app's own settings for the project; `icon`: its icon (`ProjectInfo.icon`). */
export type ProjectChange = "group" | "agents" | "settings" | "icon";

export const PROJECT_CHANGES: readonly ProjectChange[] = ["group", "agents", "settings", "icon"];

/** `project.updated` — a project's place in the sidebar, its visible agents, its icon or the app's
 *  settings for it changed. `settings` reaches only the app whose settings changed; `icon` always
 *  comes alone (`changes: ["icon"]`), so an app on an older kit, which drops it, loses nothing else. */
export interface ProjectUpdatedPayload {
  /** The project as it is now. */
  project: ProjectInfo;
  /** What changed: at least one entry, each once, in `PROJECT_CHANGES` order. */
  changes: ProjectChange[];
}

/** `agentTab.exited` — an agent process in a Pomade tab ended, whatever ended it. */
export interface AgentTabExitedPayload {
  tabId: string;
  /** The project the tab belongs to (`"__workspace__"` for the Workspace scope). */
  projectId: string;
  /** The agent's roster id (`claude`, `codex`, a folder agent). */
  agentId: string;
  /** The session bound to the tab at that moment; `null` when none was bound yet. */
  sessionId: string | null;
  reason: AgentExitReason;
}

/** Platform event name → payload. */
export interface PlatformEvents {
  /** Pomade finished restoring the workspace's tabs. Sticky: a subscription made later gets it at once. */
  "pomade.ready": PomadeReadyPayload;
  "project.created": ProjectRef;
  "project.renamed": ProjectRenamedPayload;
  /** A project left the workspace (the user removed it): the project as it was; its id is gone for good. */
  "project.removed": ProjectRef;
  /** A project (or the Workspace scope) became active for the first time since Pomade started. */
  "project.opened": ProjectRef;
  "project.changed": ProjectRef;
  /** A project's group, visible agents, icon or this app's settings for it changed. */
  "project.updated": ProjectUpdatedPayload;
  /** Pomade's theme changed. Every frame gets it without subscribing. */
  "theme.changed": ThemeChangedPayload;
  "agentTab.exited": AgentTabExitedPayload;
  /** An agent tab joined or left the list, or its session, title, state or project changed (pomade:E-033). */
  "agentTab.changed": AgentTabChangedPayload;
  /** A background launch's prompt was not handed over: its agent did not take input in time.
   *  Delivered only to the app whose launch opened the tab. */
  "agentTab.promptDropped": AgentTabPromptDroppedPayload;
  /** A person clicked a header action the app contributed on an attached tab (pomade:E-034).
   *  Delivered only to the app that owns the session. */
  "attachedTab.action": AttachedTabActionPayload;
  /** The Mac is about to sleep. */
  "power.sleep": PowerPayload;
  /** The Mac woke up. */
  "power.wake": PowerPayload;
  /** An app's backend began or ended. Not sticky: a subscriber hears only what happens from then on. */
  "app.backend": AppBackendPayload;
  /** One of this app's browser pages changed: the whole fact. Like the three below, delivered only to the app whose
   *  browser it is. It comes before the answer of the call that caused it, and before a wake of the same key. */
  "browsers.changed": BrowserChangedPayload;
  /** The user gave a browser back to its agent. Like the two below, a wake: kept until `browsers.heard`. */
  "browsers.returned": BrowserReturnedPayload;
  /** There may be a place for a browser that was refused as `full`. */
  "browsers.slotFree": BrowserSlotFreePayload;
  /** Nothing answers any more at a local address an agent opened. */
  "browsers.unanswered": BrowserUnansweredPayload;
  /** The user hid the app's row under Workspace, or shows it again. Delivered only to the app whose row it is.
   *  Not sticky: `workspaceRow.get` says how it is now. */
  "workspaceRow.changed": WorkspaceRowState;
}

/** An app's own event name: dot-separated lowerCamel words (`run.started`, `session.statusChanged`). */
export const EVENT_NAME_RE = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$/;
export const EVENT_NAME_MAX_LENGTH = 64;
/** A published payload may take at most this many bytes as JSON (UTF-8). */
export const EVENT_PAYLOAD_MAX_BYTES = 64 * 1024;

export function isPlatformEventName(name: unknown): name is PlatformEventName {
  return typeof name === "string" && (PLATFORM_EVENTS as readonly string[]).includes(name);
}

/** True for an app's own event name (unqualified). */
export function isAppEventName(name: unknown): name is string {
  return typeof name === "string" && name.length <= EVENT_NAME_MAX_LENGTH && EVENT_NAME_RE.test(name);
}

/** An app event as the bus names it: `<appId>:<event>`. */
export function qualifiedEventName(appId: string, name: string): string {
  return `${appId}:${name}`;
}

/** Split a bus event name: a platform event, an app event (`<appId>:<event>`), or `null` when it is neither. */
export function parseBusEventName(
  name: unknown,
): { kind: "platform"; name: PlatformEventName } | { kind: "app"; appId: string; event: string } | null {
  if (isPlatformEventName(name)) return { kind: "platform", name };
  if (typeof name !== "string") return null;
  const colon = name.indexOf(":");
  if (colon === -1) return null;
  const appId = name.slice(0, colon);
  const event = name.slice(colon + 1);
  return APP_ID_RE.test(appId) && isAppEventName(event) ? { kind: "app", appId, event } : null;
}

/** True for a name shaped like a platform event (an unqualified event name) that is not one of
 *  `PLATFORM_EVENTS`: an event a newer Pomade publishes. Subscribing to it is harmless — nothing
 *  ever arrives. */
export function isUnknownPlatformEventName(name: unknown): name is string {
  return isAppEventName(name) && !isPlatformEventName(name);
}

/** True for any name the bus can carry: a platform event or a qualified app event. */
export function isBusEventName(name: unknown): name is string {
  return parseBusEventName(name) !== null;
}

/** Why `payload` cannot be published, or `null` when it can. */
export function checkEventPayload(payload: unknown): string | null {
  if (!isJsonValue(payload)) return '"payload" must be plain JSON (null, boolean, finite number, string, array, plain object)';
  if (new TextEncoder().encode(JSON.stringify(payload)).length > EVENT_PAYLOAD_MAX_BYTES) {
    return `"payload" must be at most ${EVENT_PAYLOAD_MAX_BYTES} bytes as JSON`;
  }
  return null;
}

/** A bus event delivered to a subscriber. */
export interface BusEvent {
  /** A platform event name or `<appId>:<event>`. */
  name: string;
  payload: JsonValue;
}

/** `events.subscribersChanged` — whether one of the app's own declared events now has subscribers. */
export interface SubscribersChangedPayload {
  /** The app's own event name (unqualified, as in its manifest). */
  name: string;
  subscribed: boolean;
}

// ── Methods ─────────────────────────────────────────────────────────────────

/** `events.publish` — one of the app's own declared events. */
export interface PublishParams {
  /** The event name as declared in the manifest's `events.publish` (unqualified). */
  name: string;
  /** Plain JSON, at most 64 KiB; default `null`. */
  payload?: JsonValue;
}

/** `events.subscribe` / `events.unsubscribe` — a platform event or `<appId>:<event>`. */
export interface SubscribeParams {
  name: string;
}

/** `events.hasSubscribers` — one of the app's own declared events (unqualified). */
export interface HasSubscribersParams {
  name: string;
}

export interface HasSubscribersResult {
  subscribed: boolean;
}

// ── Manifest `events` ───────────────────────────────────────────────────────

/** What an app publishes and listens to (manifest `events`, HOST-API §1). */
export interface ManifestEvents {
  /** The app's own event names (unqualified), unique. */
  publish: string[];
  /** Platform events and apps' events (`<appId>:<event>`, the app's own included), unique. */
  subscribe: string[];
  /** The `subscribe` entries naming a platform event this host does not have (a newer Pomade's),
   *  in manifest order — left out of `subscribe`: subscribing to one succeeds and nothing ever
   *  arrives. Absent when there are none; a host warns about them at install. */
  unknown?: string[];
}

/** One invalid field, as the manifest parser reports it. */
interface FieldError {
  field: string;
  message: string;
}

function received(v: unknown): string {
  return v === undefined ? "(missing)" : `(got ${JSON.stringify(v)})`;
}

/** `events` (HOST-API §1): `{ publish?: string[], subscribe?: string[] }`. Errors name the entry by
 *  index (`"events.subscribe[1]"`); a repeated name is reported on the later entry. A `subscribe`
 *  entry naming a platform event this kit does not know (`isUnknownPlatformEventName`) goes to
 *  `unknown` instead — a warning, not an error. */
export function parseManifestEvents(raw: unknown, errors: FieldError[]): ManifestEvents {
  const out: ManifestEvents = { publish: [], subscribe: [] };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push({ field: "events", message: `"events" must be an object with "publish" and/or "subscribe" ${received(raw)}` });
    return out;
  }
  const o = raw as Record<string, unknown>;
  const list = (key: "publish" | "subscribe", valid: (v: unknown) => boolean, rule: string, dropped: string[] | null): void => {
    const value = o[key];
    if (value === undefined) return;
    if (!Array.isArray(value)) {
      errors.push({ field: `events.${key}`, message: `"events.${key}" must be an array of event names ${received(value)}` });
      return;
    }
    (value as unknown[]).forEach((item, i) => {
      const at = `events.${key}[${i}]`;
      const drop = dropped !== null && isUnknownPlatformEventName(item);
      if (!drop && !valid(item)) {
        errors.push({ field: at, message: `"${at}" ${rule} ${received(item)}` });
      } else if ((drop ? dropped : out[key]).includes(item as string)) {
        errors.push({ field: at, message: `"${at}" repeats ${JSON.stringify(item)}` });
      } else {
        (drop ? dropped : out[key]).push(item as string);
      }
    });
  };
  list("publish", isAppEventName, `must be an event name matching ${EVENT_NAME_RE.source} (at most ${EVENT_NAME_MAX_LENGTH} characters)`, null);
  const unknown: string[] = [];
  list("subscribe", isBusEventName, `must be a platform event (${PLATFORM_EVENTS.join(", ")}) or "<appId>:<event>"`, unknown);
  if (unknown.length > 0) out.unknown = unknown;
  return out;
}

// ── Call checks, shared by every host ───────────────────────────────────────

/** A refused bus call: the code and a readable message. */
export interface EventCallError {
  code: "invalid-params" | "capability-denied";
  message: string;
}

/** Check `events.publish` params against the app's declarations; the payload defaults to `null`. */
export function checkPublish(
  declared: ManifestEvents | undefined,
  params: Record<string, unknown>,
): { ok: true; name: string; payload: JsonValue } | { ok: false; error: EventCallError } {
  const name = params.name;
  if (!isAppEventName(name)) {
    return { ok: false, error: { code: "invalid-params", message: `"name" must be one of the app's own event names (got ${JSON.stringify(name)})` } };
  }
  if (!declared?.publish.includes(name)) {
    return { ok: false, error: { code: "capability-denied", message: `"${name}" is not declared in the manifest's events.publish` } };
  }
  const payload = params.payload === undefined ? null : params.payload;
  const bad = checkEventPayload(payload);
  if (bad) return { ok: false, error: { code: "invalid-params", message: bad } };
  return { ok: true, name, payload: payload as JsonValue };
}

/** Check `events.subscribe` params: a bus event name the manifest's `events.subscribe` declares,
 *  or a platform event this kit does not know that the manifest declared (`unknown`) — accepted,
 *  and nothing is ever published under it. */
export function checkSubscribe(
  declared: ManifestEvents | undefined,
  params: Record<string, unknown>,
): { ok: true; name: string } | { ok: false; error: EventCallError } {
  const name = params.name;
  if (typeof name === "string" && declared?.unknown?.includes(name)) return { ok: true, name };
  if (!isBusEventName(name)) {
    return {
      ok: false,
      error: { code: "invalid-params", message: `"name" must be a platform event or "<appId>:<event>" (got ${JSON.stringify(name)})` },
    };
  }
  if (!declared?.subscribe.includes(name)) {
    return { ok: false, error: { code: "capability-denied", message: `"${name}" is not declared in the manifest's events.subscribe` } };
  }
  return { ok: true, name };
}

/** Check `events.unsubscribe` params: any string (an unknown or unsubscribed name is a no-op). */
export function checkUnsubscribe(params: Record<string, unknown>): { ok: true; name: string } | { ok: false; error: EventCallError } {
  return typeof params.name === "string"
    ? { ok: true, name: params.name }
    : { ok: false, error: { code: "invalid-params", message: '"name" must be a string' } };
}

/** Check `events.hasSubscribers` params: one of the app's own declared events. */
export function checkHasSubscribers(
  declared: ManifestEvents | undefined,
  params: Record<string, unknown>,
): { ok: true; name: string } | { ok: false; error: EventCallError } {
  const name = params.name;
  if (!isAppEventName(name)) {
    return { ok: false, error: { code: "invalid-params", message: `"name" must be one of the app's own event names (got ${JSON.stringify(name)})` } };
  }
  if (!declared?.publish.includes(name)) {
    return { ok: false, error: { code: "capability-denied", message: `"${name}" is not declared in the manifest's events.publish` } };
  }
  return { ok: true, name };
}
