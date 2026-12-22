// `project.create` (Host API §4 `project.create`): an app adds a project to the workspace — a new
// folder, or a folder already in it — with the rules of Pomade's New project dialog plus the
// refusals an app needs before anything is written: a name or a folder that already belongs to a
// project, an unknown group. Pure; Pomade and the fake host both serve the call with these and check
// the folder on their own disk.

import { isPomadeFolderPath, normalizeWorkspacePath, pomadeFolderMessage } from "./paths.js";
import type { ErrorPayload } from "./types.js";

/** `project.create` params as checked: the name trimmed, the folder workspace-relative and normalized. */
export interface CheckedProjectCreate {
  name: string;
  /** `null` = ungrouped. */
  groupId: string | null;
  folder: {
    /** `new`: the folder is created (it must not exist); `existing`: it must be a folder already. */
    kind: "new" | "existing";
    path: string;
    /** Start a git repository with a first commit (`Start <name>`). Default: `true` for a new
     *  folder, `false` for an existing one — the dialog's "Track with git" defaults. */
    git: boolean;
  };
}

type Checked = { ok: true; value: CheckedProjectCreate } | { ok: false; error: ErrorPayload };

function refuse(code: ErrorPayload["code"], message: string): { ok: false; error: ErrorPayload } {
  return { ok: false, error: { code, message } };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** How a project's name or folder is compared: Unicode-normalized and case-insensitively, as a macOS
 *  volume compares names — "Alpha" and "alpha" are one name, `Projects/Alpha` and `projects/alpha`
 *  one folder. */
export function sameProjectKey(a: string, b: string): boolean {
  return a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();
}

/**
 * Check `project.create` params: the params with unknown keys dropped and the name and folder
 * normalized, or why the call fails. `name` is a non-empty line (trimmed); `groupId` a group's id, or
 * absent / `null` for ungrouped; `folder` exactly one of `{ new: path }` and `{ existing: path }`, with
 * an optional boolean `git`. The folder is workspace-relative: an escape or an absolute path is
 * `outside-workspace`, the workspace's `.pomade` folder `capability-denied`, and the workspace root —
 * the Workspace project's folder — `already-exists`. Whether the folder exists, and whether the name,
 * the folder or the group are free, is the host's to check (`projectCreateRefusal`).
 */
export function checkProjectCreateParams(params: unknown): Checked {
  if (!isObject(params)) return refuse("invalid-params", "params must be an object");
  const { name, groupId, folder } = params;
  if (typeof name !== "string" || name.trim() === "") return refuse("invalid-params", '"name" must be a non-empty string');
  if (/[\r\n]/.test(name)) return refuse("invalid-params", '"name" must be one line');
  if (groupId !== undefined && groupId !== null && (typeof groupId !== "string" || groupId === "")) {
    return refuse("invalid-params", '"groupId" must be a group id, or null for ungrouped');
  }
  if (!isObject(folder)) return refuse("invalid-params", '"folder" must be { new: path } or { existing: path }');
  const hasNew = folder.new !== undefined;
  const hasExisting = folder.existing !== undefined;
  if (hasNew === hasExisting) return refuse("invalid-params", '"folder" takes exactly one of "new" and "existing"');
  const kind = hasNew ? "new" : "existing";
  const raw = folder[kind];
  if (typeof raw !== "string" || raw.trim() === "") return refuse("invalid-params", `"folder.${kind}" must be a workspace-relative path`);
  if (raw.includes("\0")) return refuse("invalid-params", `"folder.${kind}" must not contain NUL`);
  if (folder.git !== undefined && typeof folder.git !== "boolean") return refuse("invalid-params", '"folder.git" must be a boolean');
  const p = normalizeWorkspacePath(raw);
  if (!p.ok) return refuse("outside-workspace", `${JSON.stringify(raw)} is outside the workspace`);
  if (isPomadeFolderPath(p.path)) return refuse("capability-denied", pomadeFolderMessage(raw));
  if (p.path === "") return refuse("already-exists", "The workspace root is the Workspace project's folder");
  return {
    ok: true,
    value: {
      name: name.trim(),
      groupId: typeof groupId === "string" ? groupId : null,
      folder: { kind, path: p.path, git: folder.git ?? kind === "new" },
    },
  };
}

/** The workspace's projects and groups as `projectCreateRefusal` needs them. */
export interface ProjectCreateContext {
  /** Every project: its name and its folder (workspace-relative). */
  projects: readonly { name: string; root: string }[];
  /** Does a group with this id exist (at any depth)? */
  hasGroup(id: string): boolean;
}

/**
 * Why checked `project.create` params cannot become a project in this workspace, or `null`: an
 * unknown group is `not-found`; a name another project has — or "Workspace", the Workspace project's —
 * is `already-exists`, and so is a folder that already is a project's (both compared by
 * `sameProjectKey`). A folder inside another project's folder, or holding one, is allowed, as in the
 * dialog.
 */
export function projectCreateRefusal(checked: CheckedProjectCreate, ctx: ProjectCreateContext): ErrorPayload | null {
  if (checked.groupId !== null && !ctx.hasGroup(checked.groupId)) {
    return { code: "not-found", message: `No group ${JSON.stringify(checked.groupId)}` };
  }
  if (sameProjectKey(checked.name, "Workspace")) {
    return { code: "already-exists", message: '"Workspace" is the Workspace project\'s name' };
  }
  const named = ctx.projects.find((p) => sameProjectKey(p.name, checked.name));
  if (named) return { code: "already-exists", message: `A project is already named ${JSON.stringify(named.name)}` };
  const rooted = ctx.projects.find((p) => sameProjectKey(p.root, checked.folder.path));
  if (rooted) {
    return {
      code: "already-exists",
      message: `${JSON.stringify(checked.folder.path)} is already the folder of the project ${JSON.stringify(rooted.name)}`,
    };
  }
  return null;
}

/** The first commit's message of a project's new repository — the dialog's. */
export function firstCommitMessage(name: string): string {
  return `Start ${name}`;
}
