// Validation and merging for the per-project data an app writes (pomade:E-030): its settings
// (plain JSON, size-capped), the project's visible agents, and its scope folders (pomade:E-047).
// Shared by Pomade and the fake host.

import { ROSTER_APP_ID } from "./agent-tabs.js";
import { isPomadeFolderPath, normalizeWorkspacePath, pomadeFolderMessage } from "./paths.js";
import { PROJECT_SETTINGS_MAX_BYTES, type ErrorPayload, type JsonValue } from "./types.js";

const MAX_DEPTH = 32;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

/** Why `v` is not plain JSON (a finite number, string, boolean, null, array or plain object, at
 *  most 32 levels deep), or `null` when it is. */
export function jsonProblem(v: unknown, depth = 0): string | null {
  if (depth > MAX_DEPTH) return `nested deeper than ${MAX_DEPTH} levels`;
  if (v === null || typeof v === "string" || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? null : `${String(v)} is not a JSON number`;
  if (Array.isArray(v)) {
    for (const item of v) {
      const p = jsonProblem(item, depth + 1);
      if (p) return p;
    }
    return null;
  }
  if (isPlainObject(v)) {
    for (const item of Object.values(v)) {
      const p = jsonProblem(item, depth + 1);
      if (p) return p;
    }
    return null;
  }
  return `a ${typeof v} is not JSON`;
}

/** Merge a `project.setSettings` patch into an app's settings: a `null` value removes its key. */
export function mergeProjectSettings(
  current: Readonly<Record<string, JsonValue>>,
  patch: Readonly<Record<string, JsonValue>>,
): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = value;
  }
  return out;
}

/** Why merged settings cannot be stored (over `PROJECT_SETTINGS_MAX_BYTES` as UTF-8 JSON), or `null`. */
export function settingsSizeProblem(settings: Readonly<Record<string, JsonValue>>): string | null {
  const bytes = new TextEncoder().encode(JSON.stringify(settings)).length;
  return bytes > PROJECT_SETTINGS_MAX_BYTES ? `settings are ${bytes} bytes; the limit is ${PROJECT_SETTINGS_MAX_BYTES}` : null;
}

/** A visible-agents list as stored: trimmed, deduplicated, in order; `["*"]` alone means every
 *  agent. Returns a reason string when the list is not valid. */
export function normalizeVisibleAgents(v: unknown): string[] | string {
  if (!Array.isArray(v)) return '"visibleAgents" must be an array of agent ids';
  const out: string[] = [];
  for (const raw of v as unknown[]) {
    if (typeof raw !== "string" || raw.trim() === "" || /[/\\\r\n]/.test(raw)) {
      return `"visibleAgents" has an invalid agent id ${JSON.stringify(raw)}`;
    }
    const id = raw.trim();
    if (!out.includes(id)) out.push(id);
  }
  if (out.includes("*") && out.length > 1) return '"*" (every agent) cannot be combined with agent ids';
  return out;
}

/** True when a project's visible agents offer `agentId`: `["*"]` offers every agent. */
export function projectOffersAgent(visibleAgents: readonly string[], agentId: string): boolean {
  return visibleAgents.includes("*") || visibleAgents.includes(agentId);
}

/** The refusal of an app's `agentTabs.launch` or `agentTabs.resume` (pomade:T-397), or `null` when the
 *  start may go on. An app starts only an agent its project offers (`visibleAgents`, which
 *  `project.setAgents` writes; the Workspace project's is `["*"]`): another is `capability-denied`, with
 *  a message that names the project and the agent. The roster app's starts (`ROSTER_APP_ID`: its Roster
 *  and its Sessions view, where the person picks the agent and the project) are the person's own and
 *  are not checked, like the person's starts in Pomade. */
export function agentStartRefusal(start: {
  appId: string;
  projectName: string;
  visibleAgents: readonly string[];
  agentId: string;
}): ErrorPayload | null {
  if (start.appId === ROSTER_APP_ID || projectOffersAgent(start.visibleAgents, start.agentId)) return null;
  return {
    code: "capability-denied",
    message:
      `The project ${JSON.stringify(start.projectName)} does not offer the agent ${JSON.stringify(start.agentId)}: ` +
      "an app starts only an agent the project lists (project.getAgents); the person adds agents to a project",
  };
}

/** An absolute POSIX path's segments with `.`, `..` and empty segments resolved (`..` stops at `/`). */
function absoluteSegments(path: string): string[] {
  const out: string[] = [];
  for (const seg of path.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  return out;
}

/**
 * A scope folder's path as stored (`project.addScopeFolder` / `removeScopeFolder`): workspace-relative
 * when it lies inside the workspace (`workspaceRoot`, absolute), absolute when outside it. Takes a
 * workspace-relative path or an absolute one; a relative path that climbs out of the workspace, a
 * `~` path, the workspace root itself, an ancestor of it and `/` are `invalid-params`; the workspace's
 * `.pomade` folder is `capability-denied`. Whether the folder exists does not matter.
 *
 * `caseInsensitive` says how the workspace's volume compares names — case- and
 * normalization-insensitively by default, as macOS volumes do; `false` for a case-sensitive volume. An
 * absolute path is matched against the workspace that way, so `/users/me/WS/notes` for the workspace
 * `/Users/me/ws` is stored `notes` (its part below the workspace, as given), never a second, absolute
 * entry.
 */
export function scopeFolderPath(
  raw: unknown,
  workspaceRoot: string,
  caseInsensitive = true,
): { ok: true; path: string } | { ok: false; error: ErrorPayload } {
  const invalid = (message: string): { ok: false; error: ErrorPayload } => ({ ok: false, error: { code: "invalid-params", message } });
  if (typeof raw !== "string") return invalid('"path" must be a string');
  if (raw.includes("\0")) return invalid('"path" must not contain NUL');
  if (raw.trim() === "") return invalid('"path" must not be empty');
  if (raw.startsWith("~")) return invalid(`${JSON.stringify(raw)}: give an absolute or a workspace-relative path`);
  let path: string;
  if (raw.startsWith("/")) {
    const abs = absoluteSegments(raw);
    const root = absoluteSegments(workspaceRoot);
    if (abs.length === 0) return invalid('"/" cannot be a scope folder');
    const same = (a: string, b: string): boolean => a === b || (caseInsensitive && a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase());
    const shared = abs.findIndex((seg, i) => i >= root.length || !same(seg, root[i] as string));
    const common = shared === -1 ? abs.length : shared;
    if (common === abs.length && abs.length < root.length) {
      return invalid(`${JSON.stringify(raw)} holds the workspace; an ancestor of the workspace cannot be a scope folder`);
    }
    path = common === root.length ? abs.slice(root.length).join("/") : `/${abs.join("/")}`;
  } else {
    const rel = normalizeWorkspacePath(raw);
    if (!rel.ok) return invalid(`${JSON.stringify(raw)} climbs out of the workspace; give a folder outside it as an absolute path`);
    path = rel.path;
  }
  if (path === "") return invalid("The workspace root cannot be a scope folder");
  if (!path.startsWith("/") && isPomadeFolderPath(path)) {
    return { ok: false, error: { code: "capability-denied", message: pomadeFolderMessage(path) } };
  }
  return { ok: true, path };
}
