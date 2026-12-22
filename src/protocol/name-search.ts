// pomade-kit/protocol — file name search, nearest first (pomade:T-400): how a word matches a workspace
// path, the levels a match comes from (the project, its group, the whole workspace) and the order the
// matches are answered in. Pomade's name index (behind Cmd+hover and `files.findByName`) and the fake
// host apply the same rules.

import { WORKSPACE_PROJECT_ID } from "./types.js";

/** The most matches one word is answered with. The nearest level fills first, so a cut only ever drops
 *  matches from the level it stops in or farther ones. */
export const FIND_BY_NAME_MAX = 20;

/** The most words one `files.findByName` call takes. */
export const FIND_BY_NAME_WORDS_MAX = 200;

/** Where a match lies, seen from the project the search starts from: inside that project's folder, inside
 *  the folder of another project of its group (the top-level group with all its sub-groups), or anywhere
 *  else in the workspace. */
export type NameLevel = "project" | "group" | "workspace";

/** The levels, nearest first. */
export const NAME_LEVELS: readonly NameLevel[] = ["project", "group", "workspace"];

/** `files.findByName` — look up a list of words (file or folder names, partial paths) in one call. */
export interface FindByNameParams {
  /** Each is answered on its own, in order: a name (`VISION.md`), a name without its extension (`VISION`),
   *  or a path, whole or its last segments (`docs/VISION.md`, `Projects/x/docs/`; a trailing `/` asks for
   *  folders only). Case-insensitive. At most `FIND_BY_NAME_WORDS_MAX`. */
  words: string[];
  /** The project the search starts from: its folder is the `project` level, its group's projects' folders
   *  the `group` level. Default the frame's own project; the Workspace project for a backend. */
  projectId?: string;
  /** Only matches inside these projects' folders (`"__workspace__"`: the whole workspace). Absent = anywhere. */
  within?: string[];
}

/** One match of a word. */
export interface NameMatch {
  /** Workspace-relative. */
  path: string;
  kind: "file" | "dir";
  level: NameLevel;
}

/** One word's answer: its matches nearest first, at most `FIND_BY_NAME_MAX`. */
export interface WordMatches {
  /** The word as it was asked. */
  word: string;
  matches: NameMatch[];
  /** True when the word has more matches than `matches` holds. */
  more: boolean;
}

/** One entry per word, in the order asked. */
export interface FindByNameResult {
  results: WordMatches[];
}

/** The folders that make the levels, workspace-relative: `project` the starting project's folder (`null`
 *  for the Workspace project, which has no project level), `group` the folders of every project in its
 *  top-level group, sub-groups included (empty for an ungrouped project). */
export interface NameScope {
  project: string | null;
  group: readonly string[];
}

/** The scope of the Workspace project: every match is at the `workspace` level. */
export const WORKSPACE_NAME_SCOPE: NameScope = { project: null, group: [] };

/** What `nameScope` needs of a project (`ProjectInfo` fits). */
export interface ScopeProject {
  id: string;
  root: string;
  groupId?: string | null;
}

/** What `nameScope` needs of a group (`GroupInfo` fits). */
export interface ScopeGroup {
  id: string;
  parentId?: string | null;
}

/** The top-level group a group sits in (itself when top-level); a parent that names no group ends the climb
 *  there. `null` for a group in a cycle, which has no top. */
function topGroup(groupId: string, parents: ReadonlyMap<string, string | null>): string | null {
  const seen = new Set<string>();
  let at = groupId;
  for (;;) {
    seen.add(at);
    const parent = parents.get(at);
    if (parent === undefined || parent === null || !parents.has(parent)) return at;
    if (seen.has(parent)) return null;
    at = parent;
  }
}

/** The levels seen from `projectId`. The Workspace project, and an id that names no project, have only
 *  the `workspace` level; an ungrouped project (or one whose group names no group, or sits in a cycle) has
 *  no `group` level. */
export function nameScope(projectId: string, projects: readonly ScopeProject[], groups: readonly ScopeGroup[]): NameScope {
  if (projectId === WORKSPACE_PROJECT_ID) return WORKSPACE_NAME_SCOPE;
  const project = projects.find((p) => p.id === projectId);
  if (!project) return WORKSPACE_NAME_SCOPE;
  const parents = new Map(groups.map((g) => [g.id, g.parentId ?? null] as const));
  const topOf = (groupId: string | null | undefined): string | null =>
    groupId === null || groupId === undefined || !parents.has(groupId) ? null : topGroup(groupId, parents);
  const top = topOf(project.groupId);
  if (top === null) return { project: project.root, group: [] };
  const group: string[] = [];
  for (const p of projects) {
    if (topOf(p.groupId) === top && !group.includes(p.root)) group.push(p.root);
  }
  return { project: project.root, group };
}

/** True when `path` is `folder` or lies inside it (`""` holds everything) — `isInside` without building
 *  `folder + "/"` for each of thousands of paths. */
function inFolder(path: string, folder: string): boolean {
  if (folder === "") return true;
  if (!path.startsWith(folder)) return false;
  return path.length === folder.length || path.charCodeAt(folder.length) === SLASH;
}

const SLASH = 47; // "/"

/** The level `path` (workspace-relative) lies at in `scope`. */
export function nameLevel(path: string, scope: NameScope): NameLevel {
  if (scope.project !== null && inFolder(path, scope.project)) return "project";
  for (const folder of scope.group) if (inFolder(path, folder)) return "group";
  return "workspace";
}

/** The case fold every name comparison uses: a plain `toLowerCase()` — no locale, no Unicode
 *  normalization; the index and the query fold alike. */
export function foldName(s: string): string {
  return s.toLowerCase();
}

/** A name without its last extension; a leading-dot name (`.zshrc`) is all stem. */
export function nameStem(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** A word, read for matching. */
export interface NameWord {
  /** Its path segments, as written (at least one). */
  segments: string[];
  /** It ends in `/`: folders only. */
  dirOnly: boolean;
  /** A single name without an extension (`VISION`, `Makefile`): it also matches a name whose stem it is. */
  stem: boolean;
}

/** Read a word: a leading `~`, `./` or `/` and the `.`, `..` and empty segments are dropped. `null` when
 *  nothing is left. */
export function parseNameWord(word: string): NameWord | null {
  const raw = word.trim();
  const clean = raw.replace(/^~/, "").replace(/^\.?\/+/, "");
  const segments = clean.split("/").filter((s) => s.length > 0 && s !== "." && s !== "..");
  const [only] = segments;
  if (only === undefined) return null;
  const dirOnly = raw.endsWith("/");
  const stem = segments.length === 1 && !dirOnly && nameStem(only) === only;
  return { segments, dirOnly, stem };
}

/** The word's last segment: the name a match is compared by. */
function wordName(word: NameWord): string {
  return word.segments[word.segments.length - 1] ?? "";
}

/** True when `path` ends in `tail` on a segment boundary. */
function endsOnSegment(path: string, tail: string): boolean {
  if (!path.endsWith(tail)) return false;
  const at = path.length - tail.length;
  return at === 0 || path.charCodeAt(at - 1) === SLASH;
}

/** The last segment of `path`. */
function lastSegment(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** A test for the paths `word` matches, its folded form computed once: an index lookup runs it over
 *  thousands of candidates. See `nameWordMatches`. */
export function nameWordMatcher(word: NameWord): (path: string, kind: "file" | "dir") => boolean {
  const tail = foldName(word.segments.join("/"));
  const name = foldName(wordName(word));
  return (path, kind) => {
    if (word.dirOnly && kind !== "dir") return false;
    const folded = foldName(path);
    if (endsOnSegment(folded, tail)) return true;
    return word.stem && foldName(nameStem(lastSegment(path))) === name;
  };
}

/** Whether `path` (workspace-relative) of `kind` matches `word`: its last segments equal the word's,
 *  case-insensitively, on segment boundaries (`docs-reviewed/x.md` does not match `session-docs-reviewed/x.md`);
 *  a stem word also matches a name whose stem it is (`VISION` → `VISION.md`); a `dirOnly` word only folders. */
export function nameWordMatches(word: NameWord, path: string, kind: "file" | "dir"): boolean {
  return nameWordMatcher(word)(path, kind);
}

/** Matches in the order they are answered: by level, nearest first; within a level a name written in the
 *  word's exact case first (its stem, for a stem word); then in the order given. At most `limit`; `more`
 *  says some were left out. */
export function rankNameMatches(
  paths: readonly string[],
  word: NameWord,
  scope: NameScope,
  limit: number = FIND_BY_NAME_MAX,
): { matches: { path: string; level: NameLevel }[]; more: boolean } {
  // One pass into a bucket per level and case keeps the order stable and costs no sort, and a bucket
  // stops growing at `limit`: a name like `index.ts` can have thousands of matches.
  const name = wordName(word);
  const buckets: string[][] = [[], [], [], [], [], []];
  for (const path of paths) {
    const level = nameLevel(path, scope);
    const exact = endsOnSegment(path, name) || (word.stem && nameStem(lastSegment(path)) === name);
    const bucket = buckets[(level === "project" ? 0 : level === "group" ? 2 : 4) + (exact ? 0 : 1)];
    if (bucket && bucket.length < limit) bucket.push(path);
  }
  const matches: { path: string; level: NameLevel }[] = [];
  buckets.forEach((bucket, i) => {
    const level = NAME_LEVELS[i >> 1] ?? "workspace";
    for (const path of bucket) if (matches.length < limit) matches.push({ path, level });
  });
  return { matches, more: paths.length > matches.length };
}

/** Check `files.findByName`'s params: `words` a list of at most `FIND_BY_NAME_WORDS_MAX` strings, `projectId`
 *  a string when given, `within` a non-empty list of strings when given. Unknown keys are dropped. */
export function checkFindByNameParams(raw: unknown): { ok: true; value: FindByNameParams } | { ok: false; message: string } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "params must be an object" };
  const o = raw as Record<string, unknown>;
  const words = o.words;
  if (!Array.isArray(words) || !words.every((w) => typeof w === "string")) {
    return { ok: false, message: '"words" must be a list of strings' };
  }
  if (words.length > FIND_BY_NAME_WORDS_MAX) {
    return { ok: false, message: `"words" takes at most ${FIND_BY_NAME_WORDS_MAX} words` };
  }
  const value: FindByNameParams = { words: [...(words as string[])] };
  if (o.projectId !== undefined) {
    if (typeof o.projectId !== "string") return { ok: false, message: '"projectId" must be a string' };
    value.projectId = o.projectId;
  }
  if (o.within !== undefined) {
    if (!Array.isArray(o.within) || o.within.length === 0 || !o.within.every((w) => typeof w === "string")) {
      return { ok: false, message: '"within" must be a non-empty list of project ids' };
    }
    value.within = [...(o.within as string[])];
  }
  return { ok: true, value };
}
