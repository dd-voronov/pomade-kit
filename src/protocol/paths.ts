// Workspace-relative POSIX paths (HOST-API §4): `""` is the workspace root; `..` escapes and
// absolute paths are outside the workspace.

export type NormalizedPath = { ok: true; path: string } | { ok: false };

/**
 * Normalize a workspace-relative path: drop `.` and empty segments, resolve `..` inside the
 * workspace. Absolute paths and `..` escapes give `{ ok: false }` (`outside-workspace`).
 */
export function normalizeWorkspacePath(path: string): NormalizedPath {
  if (path.startsWith("/")) return { ok: false };
  const out: string[] = [];
  for (const seg of path.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (out.length === 0) return { ok: false };
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return { ok: true, path: out.join("/") };
}

/** Join workspace-relative segments, e.g. a `ProjectRef.root` with an app's own relative path. */
export function joinPath(...parts: string[]): string {
  return parts.filter((p) => p !== "").join("/").replace(/\/{2,}/g, "/").replace(/\/$/, "");
}

/** The last segment of a workspace-relative path. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The parent of a workspace-relative path; `""` for a top-level entry. */
export function parentPath(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** True when `path` is `folder` itself or lies below it (both normalized; `""` = the workspace root). */
export function isInside(path: string, folder: string): boolean {
  return folder === "" || path === folder || path.startsWith(`${folder}/`);
}

/** The workspace's own Pomade folder (workspace config, per-project state). */
export const POMADE_FOLDER = ".pomade";

/**
 * True when a normalized workspace-relative path is the workspace's `.pomade` folder or lies inside
 * it — a path no Host API method accepts (HOST-API §4, `capability-denied`). Only the folder at the
 * workspace root counts; the name is compared case-insensitively, as on macOS's default file system.
 */
export function isPomadeFolderPath(path: string): boolean {
  const first = path.split("/", 1)[0] ?? "";
  return first.toLowerCase() === POMADE_FOLDER;
}

/** Where Pomade puts the Workspace project's git worktrees: `<repo>/<branch>` folders below it. */
export const POMADE_WORKTREES_FOLDER = `${POMADE_FOLDER}/worktrees`;

/**
 * True when a normalized workspace-relative path can be a git worktree Pomade made for the Workspace
 * project, or lie inside one: `.pomade/worktrees/<repo>/<branch>`, spelled exactly so. The one part of
 * the `.pomade` folder an agent may be started in (`agentTabs.launch` / `resume` `cwd`); whether a
 * worktree is really there is the host's check. Other projects' worktrees are not under the
 * workspace's own `.pomade` folder, so no rule stops them.
 */
export function isPomadeWorktreePath(path: string): boolean {
  if (!path.startsWith(`${POMADE_WORKTREES_FOLDER}/`)) return false;
  return path.slice(POMADE_WORKTREES_FOLDER.length + 1).split("/").length >= 2;
}

/** The refusal message for a path inside the workspace's `.pomade` folder. */
export function pomadeFolderMessage(path: string): string {
  return `${JSON.stringify(path)} is inside the workspace's ${POMADE_FOLDER} folder, which apps cannot use`;
}
