// Host API v0 — the data types and messages of Pomade's docs/HOST-API.md, transcribed.

import type { ThemeInfo } from "./theme.js";
import type { GitChangedPayload, GitRevealParams, GitStateParams, GitStateResult } from "./git.js";
import type {
  AgentTabExitedPayload,
  HasSubscribersParams,
  HasSubscribersResult,
  PomadeReadyPayload,
  ProjectRenamedPayload,
  ProjectUpdatedPayload,
  PublishParams,
  SubscribeParams,
  SubscribersChangedPayload,
} from "./events.js";
import type { NoticeParams, WithdrawNoticeParams } from "./notices.js";
import type { ShowPicturesParams } from "./pictures.js";
import type { FindByNameParams, FindByNameResult } from "./name-search.js";
import type { AttachedTabActionPayload, SessionRef } from "./attach.js";
import type { LiveAgentState } from "./agent-sessions.js";
import type {
  BrowserAnswer,
  BrowserChangedPayload,
  BrowserKey,
  BrowserKeyParams,
  BrowserReturnedPayload,
  BrowserSlotFreePayload,
  BrowsersGetResult,
  BrowsersHeardParams,
  BrowsersListResult,
  BrowsersRequestParams,
  BrowsersRequestResult,
  BrowsersRunParams,
  BrowsersTakeParams,
  BrowsersTakeResult,
  BrowsersTurnParams,
  BrowsersUseSignInParams,
  BrowsersUseSignInResult,
  BrowserUnansweredPayload,
  OpenBrowserTabParams,
} from "./browsers.js";
import type { AppBackendPayload, PowerHoldParams, PowerPayload, WorkReportParams } from "./app-life.js";
import type {
  AgentTabChangedPayload,
  AgentTabPromptDroppedPayload,
  AgentTabsCloseParams,
  AgentTabsCloseResult,
  AgentTabsFocusParams,
  AgentTabsInterruptParams,
  AgentTabsInterruptResult,
  AgentTabsLaunchParams,
  AgentTabsListParams,
  AgentTabsListResult,
  AgentTabsOpenResult,
  AgentTabsResumeParams,
  AgentTabsSendTextParams,
  AgentTabsSendTextResult,
  AgentTabsSetTitleParams,
} from "./agent-tabs.js";

/** The Host API version this kit speaks (HOST-API "Version"). */
export const HOST_API_VERSION = 0;

/** Every protocol message carries this channel; anything else is ignored by both sides. */
export const CHANNEL = "pomade";
export type Channel = typeof CHANNEL;

/** How long an app waits for `welcome` before it treats itself as standalone (HOST-API §3). */
export const HANDSHAKE_TIMEOUT_MS = 1500;

/** Where a client lives: a frame in a main-area tab, the side panel, the overlay a shortcut
 *  opens, or the app's screen (the whole area beside the Projects panel, manifest `screens`) — or,
 *  over the local socket (pomade:E-028), the app's backend or one of its commands. */
export type Surface = "tab" | "panel" | "overlay" | "screen" | ClientRole;

/** What an app's socket client is (HOST-API §3 "Socket"): its backend process or one of its commands. */
export type ClientRole = "backend" | "command";

export const CLIENT_ROLES: readonly ClientRole[] = ["backend", "command"];

/** What kind of client called an app's API (`RequestMessage.client`): a frame of any surface, a command,
 *  a backend, or Pomade itself — its own surfaces, not one of its commands (`pomade-git`), which is a
 *  `command` whose `from` is `"pomade"`. */
export type ClientKind = "frame" | ClientRole | "pomade";

export const CLIENT_KINDS: readonly ClientKind[] = ["frame", ...CLIENT_ROLES, "pomade"];

/** The kind of client a connection is, from the surface Pomade opened it as — never from what the
 *  client says of itself. A socket client is never a `frame`. */
export function clientKindOf(surface: Surface): ClientKind {
  return surface === "backend" || surface === "command" ? surface : "frame";
}

/** Whether Pomade's theme is light or dark (HOST-API §3 `welcome`, §4 `theme.changed`); `ThemeInfo` says which
 *  theme it is. `pomade-kit/tokens.css` keys its two sets by it: `data-theme` on the root element (`followTheme`). */
export type Theme = "light" | "dark";

export const THEMES: readonly Theme[] = ["light", "dark"];

export function isTheme(v: unknown): v is Theme {
  return (THEMES as readonly unknown[]).includes(v);
}

/** What a frame was opened for — carried by `welcome` and `host.info` (HOST-API §3). */
export interface FrameTarget {
  surface: Surface;
  /** The strip icon id the frame was opened for; absent for a tab opened from the new-tab menu. */
  icon?: string;
  /** The route the app renders on this surface; "" = the app's default view. */
  route: string;
  /** A keyed tab's key (`tabs.openApp` with `key`); absent for every other frame. */
  key?: string;
  /** A keyed tab's app tab kind (manifest `tabKinds`), when it was opened with one; absent otherwise. */
  kind?: string;
  /** A screen frame's screen (a manifest `screens` id); absent for every other frame. A keyed screen
   *  frame's key is `key`. */
  screen?: string;
}

/** The tab of its own a view has (manifest `tabViews[].tab`): the app's keyed tab `key`, as
 *  `tabs.openApp({ key, kind, route })` opens it. */
export interface AppOwnTab {
  /** `APP_TAB_KEY_RE`; one view per key. */
  key: string;
  /** A manifest `tabKinds` id: the tab's icon and default title. */
  kind?: string;
}

/** One tab view (manifest `tabViews[]`, HOST-API §1): a view of the app that the tab its strip icon
 *  opens, or a quick action, may show in place of the default view. */
export interface AppTabView {
  /** `STRIP_ICON_ID_RE`, unique within the app. */
  id: string;
  /** The view's name in Pomade's Settings. Trimmed, non-empty. */
  title: string;
  /** The route the tab renders; `""` = the app's default view, which this view then names. */
  route: string;
  /** The view has a tab of its own: with no tab at `route` open, the view opens in that keyed tab
   *  (`ownTabForRoute`). Absent = in one of the app's main tabs. */
  tab?: AppOwnTab;
}

/** One app tab kind (manifest `tabKinds`, HOST-API §1): the default title and the icon of the
 *  keyed tabs opened with it. */
export interface AppTabKind {
  /** The tab's title when the app gives none. Trimmed, non-empty. */
  title: string;
  /** Path inside the build folder; falls back to the app's icon. */
  icon?: string;
}

/** One app screen (manifest `screens`, HOST-API §1): a view that takes the whole area beside the
 *  Projects panel (`screen.open`). */
export interface AppScreen {
  /** What the screen is, for people: the install summary, the frame's title. Trimmed, non-empty. */
  title: string;
}

/** The app's group row (manifest `groupRow`, HOST-API §1): a row Pomade draws first in every top-level group
 *  of the Projects panel, carrying a number the app sets (`groupRow.setCount`); a click opens the app's
 *  `screen` keyed by the group's id (Crew's first mate of a group). */
export interface AppGroupRow {
  /** The row's text. Trimmed, non-empty. */
  title: string;
  /** Path inside the build folder; falls back to the app's icon. */
  icon?: string;
  /** The screen a click opens (a manifest `screens` id): the one declared, else the first screen. */
  screen: string;
}

/** The app's workspace row (manifest `workspaceRow`, HOST-API §1): a line Pomade draws under Workspace in the
 *  Projects panel, carrying a number the app sets (`workspaceRow.setCount`); a click opens the app's `screen`
 *  without a key (Crew's First Mate). */
export interface AppWorkspaceRow {
  /** The row's text. Trimmed, non-empty. */
  title: string;
  /** Path inside the build folder; falls back to the app's icon. */
  icon?: string;
  /** The screen a click opens (a manifest `screens` id): the one declared, else the first screen. */
  screen: string;
}

/** What clicking a strip icon does: fill the side panel, open (or focus) a tab, or both. */
export type StripAction = "panel" | "tab" | "both";

export const STRIP_ACTIONS: readonly StripAction[] = ["panel", "tab", "both"];

/** One icon an app contributes to Pomade's left strip (manifest `strip[]`, HOST-API §1). */
export interface StripIcon {
  /** `STRIP_ICON_ID_RE`, unique within the app. */
  id: string;
  /** Tooltip, panel header, and the title of the tab it opens. Trimmed. */
  title: string;
  /** Path inside the build folder; falls back to the app's icon. */
  icon?: string;
  action: StripAction;
  /** The route of the surface(s) the icon opens; "" = the app's default view. */
  route: string;
  /** `both` only: the panel's route when it differs from the tab's (`route`). */
  panelRoute?: string;
}

/** What an app shortcut does when pressed: open or focus the app's tab at the shortcut's route,
 *  or open the app's overlay frame at it. */
export type ShortcutAction = "tab" | "overlay";

export const SHORTCUT_ACTIONS: readonly ShortcutAction[] = ["tab", "overlay"];

/** One Pomade-wide shortcut an app declares (manifest `shortcuts[]`, HOST-API §1). */
export interface AppShortcut {
  /** `SHORTCUT_ID_RE`, unique within the app. */
  id: string;
  /** What it does, for people: shown in the install summary. Trimmed. */
  title: string;
  /** The chord in its canonical spelling (`formatChord`): `Cmd+Shift+K`. */
  key: string;
  action: ShortcutAction;
  /** The route the opened surface renders; "" = the app's default view. */
  route: string;
  /** Action `overlay` only: the frame's height in px when it opens, as `OpenOverlayParams.height` (a positive number,
   *  rounded and clamped by Pomade); absent = 220. */
  height?: number;
}

/** What an app's quick action does when clicked: open the app's overlay frame at a route, or have
 *  Pomade call a method of the app's `api`. */
export type QuickActionAction = "overlay" | "run";

export const QUICK_ACTION_ACTIONS: readonly QuickActionAction[] = ["overlay", "run"];

/** The one thing the user sets for a quick action in Settings (manifest `quickActions[].detail`). */
export interface AppQuickActionDetail {
  /** What is chosen, for people: "Job". Trimmed, non-empty. */
  title: string;
  /** The method of the app's `api` that answers the choices (`checkQuickActionChoices`); called with `{}`. */
  choices: string;
}

interface AppQuickActionBase {
  /** `STRIP_ICON_ID_RE`, unique among the app's quick actions. */
  id: string;
  /** What it does, for people: "Create a quick note". Trimmed, non-empty. */
  title: string;
  /** An `.svg` inside the build folder; falls back to the app's icon. */
  icon?: string;
  /** Absent = the action asks for nothing. */
  detail?: AppQuickActionDetail;
}

/** A quick action that opens the app's overlay frame, a small form. */
export interface AppOverlayQuickAction extends AppQuickActionBase {
  action: "overlay";
  /** The route the overlay renders; with a detail chosen, as `quickActionRoute` gives it. */
  route: string;
  /** The frame's height in px when it opens, as `OpenOverlayParams.height`; absent = 220. */
  height?: number;
}

/** A quick action that runs at once: Pomade calls the method with `QuickActionRunParams`. */
export interface AppRunQuickAction extends AppQuickActionBase {
  action: "run";
  /** A method of the app's `api`; its answer is read by `checkQuickActionRun`. */
  method: string;
}

/** One quick action an app offers (manifest `quickActions[]`, HOST-API §1): the user adds it to the icon
 *  strip in Settings. */
export type AppQuickAction = AppOverlayQuickAction | AppRunQuickAction;

/** `ProjectRef.id` of the Workspace scope (Pomade's pseudo-project). */
export const WORKSPACE_PROJECT_ID = "__workspace__";

export interface ProjectRef {
  /** Stable: survives project renames and moves. */
  id: string;
  kind: "project" | "workspace";
  /** "Workspace" for the workspace scope. */
  name: string;
  /** Workspace-relative; "" for the workspace scope. */
  root: string;
}

export interface FileEntry {
  /** Workspace-relative. */
  path: string;
  name: string;
  kind: "file" | "dir";
  /** Bytes; 0 for dirs. */
  size: number;
  mtimeMs: number;
  /** Only with `frontmatter: true`, only for Markdown files. `null` = no frontmatter block. */
  frontmatter?: Record<string, unknown> | null;
  /** The block exists but is not valid YAML (or the file is unreadable); the entry is still returned. */
  frontmatterError?: string;
}

export interface FileChange {
  kind: "create" | "change" | "delete" | "rename";
  /** Workspace-relative; the new path for a rename. */
  path: string;
  /** Rename only. */
  oldPath?: string;
}

export const ERROR_CODES = [
  "not-ready",
  "unknown-method",
  "capability-denied",
  "invalid-params",
  "outside-workspace",
  "not-found",
  "io-error",
  "already-exists",
  "unreadable-frontmatter",
  "unsupported-key",
  "changed-on-disk",
  "app-absent",
  "app-not-responding",
  "app-error",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorPayload {
  code: ErrorCode;
  message: string;
}

export const CAPABILITIES = [
  "project.read",
  "files.read",
  "files.write",
  "tabs.open",
  "project.write",
  "files.symlink",
  "git.read",
  "agentTabs.read",
  "agentTabs.write",
  "project.create",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

// ── Methods ─────────────────────────────────────────────────────────────────

/** `host.info` — the `welcome` values, and where the app's shipped skills are. */
export interface HostInfo extends FrameTarget {
  pomadeVersion: string;
  hostApi: number;
  appId: string;
  /** This launch of Pomade: new at every start, the same over every reconnect within it (`pomade.ready` carries it too). */
  startId: string;
  /** Each manifest `skills` folder: its name and the absolute path of the folder in the installed
   *  (or dev-linked) build; `path: null` for a dev-server link (no local folder). `[]` when none. */
  skills: SkillLocation[];
  /** Whether the person can see the frame now: its tab is in front in the active project, its panel, screen or
   *  overlay shows, and Pomade's window is neither minimized nor wholly covered. Later changes are
   *  `visibility.changed`. Absent for a backend and a command, and from a Pomade that does not say. */
  visible?: boolean;
}

/** `visibility.changed` — the person can see this frame now, or no longer. */
export interface VisibilityChangedPayload {
  visible: boolean;
}

/** Where one shipped skill is (`host.info`). */
export interface SkillLocation {
  name: string;
  path: string | null;
}

export interface ReadFolderParams {
  path: string;
  recursive?: boolean;
  frontmatter?: boolean;
}

export interface ReadFolderResult {
  entries: FileEntry[];
}

export interface WatchParams {
  path: string;
  recursive?: boolean;
}

export interface WatchResult {
  watchId: string;
}

export interface UnwatchParams {
  watchId: string;
}

/** `strip.setBadge` — one of the app's own strip icons; `count` 0 clears the badge, `urgent` paints it red. */
export interface SetBadgeParams {
  icon: string;
  /** An integer ≥ 0. */
  count: number;
  urgent?: boolean;
  /**
   * pomade-agents:T-068 — paints the badge amber and hollow: something waits for the person, nothing is held
   * up by it. `urgent` wins when both are set. A Pomade that does not know it accepts the call and shows the
   * plain badge.
   */
  waiting?: boolean;
}

// ── Workspace data: file writes (pomade:E-030) ─────────────────────────────

export interface ReadFileParams {
  path: string;
  /** Also answer the file's frontmatter record, as `files.readFolder` reports it. */
  frontmatter?: boolean;
}

/** `files.readFile` — the file's text, decoded as UTF-8. */
export interface ReadFileResult {
  content: string;
  /** Bytes. */
  size: number;
  /** Pass it back as `ifMtime` to write only while the file is still the one read. */
  mtimeMs: number;
  /** Only with `frontmatter: true`, only for Markdown files. `null` = no frontmatter block. */
  frontmatter?: Record<string, unknown> | null;
  /** The block exists but is not valid YAML, not a mapping, or never closes. */
  frontmatterError?: string;
}

/** A conditional write: the `mtimeMs` the app read. When the file's mtime differs at the moment
 *  of the write, nothing is written and the call fails with `changed-on-disk`. */
export interface IfMtime {
  ifMtime?: number;
}

/** `files.create` — a new file; missing parent folders are created. Refused when the path exists. */
export interface CreateFileParams {
  path: string;
  /** Default `""`. */
  content?: string;
}

/** `files.write` — replace an existing file's whole text. */
export interface WriteFileParams extends IfMtime {
  path: string;
  content: string;
}

/** `files.setBody` — replace everything after the frontmatter block; the block's bytes stay. */
export interface SetBodyParams extends IfMtime {
  path: string;
  body: string;
}

/** A frontmatter value an app writes: text, a finite number, a boolean, a list of text, or `null` (`key:`). */
export type FrontmatterValue = string | number | boolean | null | string[];

/** `files.setField` — one frontmatter field; every other byte of the file stays. */
export interface SetFieldParams extends IfMtime {
  path: string;
  key: string;
  value: FrontmatterValue;
}

/** `files.removeField` — remove one frontmatter field; every other byte of the file stays. */
export interface RemoveFieldParams extends IfMtime {
  path: string;
  key: string;
}

/** `files.setKeyLines` — one frontmatter key written as its own YAML lines, verbatim (a mapping, a
 *  list of mappings, a block scalar): `key:` at column 0 and its indented lines. Every other byte
 *  of the file stays. */
export interface SetKeyLinesParams extends IfMtime {
  path: string;
  key: string;
  text: string;
}

/** Field and body writes: `changed: false` when the bytes were already identical (nothing is written). */
export interface EditResult {
  changed: boolean;
}

/** `files.move` — move or rename a file or folder; missing parent folders are created. Refused when `to` exists. */
export interface MoveParams {
  from: string;
  to: string;
}

/** `files.delete` — move files to the Trash (macOS), each path on its own; a folder is refused. At most `FILES_DELETE_MAX_PATHS` paths. */
export interface DeleteFilesParams {
  /** Workspace-relative files. */
  paths: string[];
}

/** One path of a `files.delete` call: `ok: false` carries why that file stayed (`not-found`, `invalid-params` for a folder, …). */
export interface DeleteFileResult {
  /** The path as the app passed it. */
  path: string;
  ok: boolean;
  error?: ErrorPayload;
}

/** `files.delete` — one result per path, in the order given. */
export interface DeleteFilesResult {
  results: DeleteFileResult[];
}

/** The most paths one `files.delete` call takes. */
export const FILES_DELETE_MAX_PATHS = 1000;

// ── Workspace data: tabs (pomade:E-030) ────────────────────────────────────

/** `tabs.openFile` — open (or focus) a file in an editor tab. */
export interface OpenFileParams {
  /** A file, workspace-relative. */
  path: string;
  /** The project whose tab strip gets the tab; default the active project. Pomade switches to it. */
  projectId?: string;
}

/** `files.reveal` — show a file or folder in Pomade's Files panel. */
export interface RevealParams {
  /** A file or folder, workspace-relative; `""` = the workspace root. */
  path: string;
  /** The project whose Files panel shows it; default the active project (the Workspace scope for a socket client).
   *  A path outside that project's folder is shown in the Workspace scope's panel instead. Pomade switches to the project. */
  projectId?: string;
}

/** `tabs.openTerminal` — open a terminal tab in a folder, optionally running a command. */
export interface OpenTerminalParams {
  /** A folder, workspace-relative; `""` = the workspace root. */
  cwd: string;
  /** Typed into the shell once it is ready, then run; one line. */
  command?: string;
  /** The tab's title; default the command, else the shell's own title. */
  title?: string;
  /** The project whose tab strip gets the tab; default the active project. Pomade switches to it. */
  projectId?: string;
}

/** `tabs.openAttached` — open (or focus) a terminal tab attached to a session an app's keeper
 *  holds (pomade:E-034). Any app may open any app's session by reference; the owner is not called. */
export interface OpenAttachedParams {
  /** The session: the app whose keeper holds it, and its id there. */
  session: SessionRef;
  /** The tab's title; default the session's own title from its keeper. */
  title?: string;
  /** The project whose tab strip gets the tab; default the active project. Pomade switches to it. */
  projectId?: string;
}

/** `tabs.openLink` — open a web link as a link in Pomade's own views opens: in a browser tab, or in the
 *  default browser, as the person's "Web links open in" setting says (pomade:T-394). */
export interface OpenLinkParams {
  /** An absolute `http:` or `https:` address (`checkWebLink`); any other scheme is `invalid-params`. */
  url: string;
  /** The project whose tab strip gets the browser tab; default the active project. Pomade switches to it
   *  when the link opens in Pomade; nothing in Pomade moves when it opens in the default browser. */
  projectId?: string;
}

// ── Workspace data: projects (pomade:E-030) ────────────────────────────────

/** The icon the Projects panel shows for a project or a group, for an app to draw it too.
 *  `emoji`: a glyph, drawn as text. `picture`: a `data:` URL a frame draws in an `<img>` (or a CSS
 *  `background-image` / `mask-image`) — a square of `PROJECT_ICON_PICTURE_SIZE` px for a picture the user
 *  chose, an SVG for a mark from Pomade's icon library; `tint: true` marks a one-colour mark the app draws
 *  in its own colour (`mask-image` over `currentColor`), as Pomade does. `null`: none chosen — Pomade
 *  shows its default glyph there, and the app draws its own default. */
export type ProjectIcon =
  | { kind: "emoji"; text: string }
  | { kind: "picture"; url: string; tint: boolean };

/** The side of the square a chosen picture comes as (`ProjectIcon`), in px: crisp at 64 px on a 2× screen. */
export const PROJECT_ICON_PICTURE_SIZE = 128;

/** A sidebar group (groups nest). */
export interface GroupInfo {
  /** Stable: survives renames and moves. */
  id: string;
  name: string;
  /** The containing group; `null` for a top-level group. */
  parentId: string | null;
  /** Group names from the top level down to this group, e.g. `["Building tools", "Tools"]`. */
  path: string[];
  /** The group's icon as the Projects panel shows it; `null` = none chosen; absent = a Pomade that
   *  doesn't send icons. */
  icon?: ProjectIcon | null;
}

/** A project in the sidebar's tree. */
export interface ProjectInfo extends ProjectRef {
  kind: "project";
  /** The project's group; `null` when ungrouped. */
  groupId: string | null;
  /** Group names from the top level down to the project's group; `[]` when ungrouped. */
  groupPath: string[];
  /** The project's icon as the Projects panel shows it; `null` = none chosen; absent = a Pomade that
   *  doesn't send icons. */
  icon?: ProjectIcon | null;
}

/** `project.list` — groups and projects in sidebar order (a group, then its projects, then its sub-groups). */
export interface ProjectListResult {
  /** The Workspace scope (Pomade's pseudo-project at the top of the sidebar). */
  workspace: ProjectRef;
  groups: GroupInfo[];
  projects: ProjectInfo[];
}

/** A plain JSON value (finite numbers only). */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** The most an app may store per project, as UTF-8 JSON (`project.setSettings`). */
export const PROJECT_SETTINGS_MAX_BYTES = 65536;

/** `project.getSettings` / `project.getAgents` — one project; `"__workspace__"` is not a project. */
export interface ProjectIdParams {
  projectId: string;
}

/** `project.activate` — bring a project to the front. */
export interface ProjectActivateParams {
  /** The project to make active; `"__workspace__"` is the Workspace scope. */
  projectId: string;
}

/** `project.create` — add a project to the workspace: a new folder, or a folder already in it. */
export interface ProjectCreateParams {
  /** The project's name: one line, trimmed; unique among the projects (case-insensitively). */
  name: string;
  /** The group it joins, at any depth; absent or `null` = ungrouped. */
  groupId?: string | null;
  /** Workspace-relative. `new`: the folder is created (missing parents too) and must not exist yet;
   *  `existing`: it must be a folder already. `git`: start a repository with a first commit
   *  (`Start <name>`); default `true` for a new folder, `false` for an existing one. */
  folder: { new: string; git?: boolean } | { existing: string; git?: boolean };
}

/** `project.create`'s answer. */
export interface ProjectCreateResult {
  /** The new project. */
  project: ProjectRef;
  /** Present only when `git` was asked and the repository or its first commit could not be made: why,
   *  and what to run. The project is created all the same. */
  gitProblem?: string;
}

/** The calling app's own settings for one project. */
export interface ProjectSettingsResult {
  settings: Record<string, JsonValue>;
}

/** `project.setSettings` — merge into the app's settings for the project; a `null` value removes the key. */
export interface SetProjectSettingsParams {
  projectId: string;
  settings: Record<string, JsonValue>;
}

/** The agents shown in the project's "+" menu: roster ids, or `["*"]` for every agent. */
export interface ProjectAgentsResult {
  visibleAgents: string[];
}

/** `project.setAgents` — replace the project's visible agents (`["*"]` = every agent). */
export interface SetProjectAgentsParams {
  projectId: string;
  visibleAgents: string[];
}

// ── Project scope: app scope folders (pomade:E-047) ─────────────────────────

/** The most scope folders one app may keep for one project. */
export const SCOPE_FOLDERS_MAX = 64;

/** `project.addScopeFolder` / `project.removeScopeFolder` — one of the calling app's scope folders
 *  for a project. `path`: workspace-relative, or absolute (inside or outside the workspace). */
export interface ScopeFolderParams {
  projectId: string;
  path: string;
}

/** `project.addScopeFolder` — the folder as stored: workspace-relative when it lies inside the
 *  workspace, absolute when outside it. */
export interface ScopeFolderResult {
  path: string;
}

/** `project.getScopeFolders` — the calling app's scope folders for the project, in the order added. */
export interface ScopeFoldersResult {
  paths: string[];
}

// ── Workspace data: scoped symlinks (pomade:E-030) ─────────────────────────

/** `files.symlink` — create a symlink at `path` pointing to `target`, inside a manifest `symlinks` folder. */
export interface SymlinkParams {
  /** The link, workspace-relative; its folder must match one of the manifest's `symlinks` patterns. */
  path: string;
  /** What it points to: an existing workspace-relative path. The link is written relative. */
  target: string;
}

/** `files.removeSymlink` — remove the symlink at `path` (never what it points to). */
export interface RemoveSymlinkParams {
  path: string;
}

// ── Workspace data: folder picker (pomade:E-030) ───────────────────────────

/** `files.pickFolder` — ask the user for a folder inside a root. */
export interface PickFolderParams {
  /** A project id whose folder bounds the choice; absent or `"__workspace__"` = the whole workspace. */
  root?: string;
  /** Where the picker starts, workspace-relative; default (and when outside the root) the root. */
  initial?: string;
}

/** The chosen folder, workspace-relative; `null` when the user cancelled. */
export interface PickFolderResult {
  path: string | null;
}

/** `files.pickFile` — ask the user for a file, optionally inside a folder and of given kinds. */
export interface PickFileParams {
  /** A workspace-relative folder that bounds the choice and where the picker starts; absent or `""` = the whole workspace. */
  under?: string;
  /** The extensions the picker offers, without the dot (`["md", "txt"]`), matched case-insensitively; absent = any file. */
  extensions?: string[];
}

/** The chosen file, workspace-relative; `null` when the user cancelled. */
export interface PickFileResult {
  path: string | null;
}

// ── App state, own tab, overlay (pomade:E-027) ─────────────────────────────

/** `state.get` — one key of the app's machine-local state. */
export interface StateGetParams {
  key: string;
}

/** `null` = the key is not set. */
export interface StateGetResult {
  value: JsonValue | null;
}

/** `state.set` — `value: null` removes the key. */
export interface StateSetParams {
  key: string;
  value: JsonValue;
}

/** `tabs.openApp` — open or focus the calling app's tab at a route. Without `key`: the tab that shows the route,
 *  else the route's own tab (a view's `tab`, a strip icon's), else a main tab, opened when there is none. */
export interface OpenAppParams {
  /** What the tab renders; default "" (the app's default view). */
  route?: string;
  /** The project whose tab strip gets the tab (a `ProjectRef.id`, the Workspace scope included). Pomade switches to it.
   *  Default: a tab frame's own tab's project, also while another is in front — which then stays in front; a panel's or an
   *  overlay's is the active project; a backend's, a command's and a screen frame's the Workspace scope. */
  projectId?: string;
  /** A keyed tab: one per (app, key, project), opened right of the active tab or focused (`APP_TAB_KEY_RE`).
   *  Without it the route decides which tab it is. */
  key?: string;
  /** The keyed tab's title exactly as given (trimmed, non-empty); needs `key`. Default: the kind's title, else the app's name. */
  title?: string;
  /** The keyed tab's app tab kind (a manifest `tabKinds` id); needs `key`. Gives the tab its icon and default title. */
  kind?: string;
  /** Open or update the tab without coming in front: the active tab and the active project stay. Default `false`. */
  background?: boolean;
}

/** `tabs.update` — change what one of the app's own keyed tabs shows in the tab strip, without bringing it in
 *  front. A field left out stays as it is. */
export interface UpdateAppTabParams {
  /** The keyed tab's key (`APP_TAB_KEY_RE`). */
  key: string;
  /** The tab's project. Default as `OpenAppParams.projectId`: a tab frame's own tab's project, also while another is in
   *  front; a panel's or an overlay's the active project; a backend's, a command's and a screen frame's the Workspace scope. */
  projectId?: string;
  /** Trimmed, non-empty. A tab the user renamed keeps their title. */
  title?: string;
  /** The state the tab shows, as an agent's terminal tab does; `null` = none. */
  state?: LiveAgentState | null;
  /** The tab has something the person has not seen. The tab in front — the active one of the active project, no
   *  screen over it — is never unread, whether or not the window can be seen; coming in front clears it. */
  unread?: boolean;
  /** The tab is not counted in its project's unread number, as a crewmate's terminal is not. */
  quiet?: boolean;
}

/** `tabs.setRoute` — a tab frame tells the host the route it navigated to by itself. */
export interface SetTabRouteParams {
  /** The route the frame renders now ("" = the app's default view). */
  route: string;
}

/** `tabs.setTitle` — a tab frame retitles its own tab (unless the user renamed it). */
export interface SetTabTitleParams {
  /** Trimmed, non-empty. */
  title: string;
}

/** Where an overlay opens when the user has not moved it: `"center"` of the pane area, or
 *  `"panel"` — beside the side panel. */
export type OverlayAnchor = "center" | "panel";

export const OVERLAY_ANCHORS: readonly OverlayAnchor[] = ["center", "panel"];

/** `overlay.open` — open the calling app's overlay frame at a route, from a visible tab or panel frame. */
export interface OpenOverlayParams {
  /** What the overlay renders; default "". */
  route?: string;
  /** The frame's height in px, a positive number; Pomade rounds it and clamps it to its limits (at most 60% of the
   *  pane area). Default 220. The width is always 420. */
  height?: number;
  /** Where it opens; default `"center"`. A position the user left it at wins over the anchor. */
  anchor?: OverlayAnchor;
}

/** `overlay.resize` — the overlay frame asks for a new height; same rules as `OpenOverlayParams.height`. */
export interface ResizeOverlayParams {
  height: number;
}

/** `panel.show` — bring the calling app's own side panel forward, as a click on its strip icon does. */
export interface ShowPanelParams {
  /** The strip icon (action `panel` or `both`) whose panel to show; default the app's first such icon. */
  icon?: string;
  /** The route the panel frame is at afterwards; absent = the panel's route is left as it is. */
  route?: string;
}

/** `groupRow.setCount` — the number on the app's row in one top-level group; 0 clears it. */
export interface SetGroupRowCountParams {
  /** A top-level group's id (`project.list` `groups`, `parentId: null`). */
  groupId: string;
  /** An integer ≥ 0. */
  count: number;
}

/** `workspaceRow.setCount` — the number on the app's row under Workspace; 0 clears it. */
export interface SetWorkspaceRowCountParams {
  /** An integer ≥ 0. */
  count: number;
}

/** `workspaceRow.get`, and the event `workspaceRow.changed` — the app's row under Workspace as the user has it. */
export interface WorkspaceRowState {
  /** The user took the row away; its number is then nowhere to be seen. */
  hidden: boolean;
}

/** `screen.open` — show one of the calling app's screens in the whole area beside the Projects panel. */
export interface OpenScreenParams {
  /** The screen (a manifest `screens` id); default the first the manifest declares. */
  screen?: string;
  /** A keyed screen frame: one per (app, screen, key), kept while Pomade runs (`SCREEN_KEY_RE`; every group id
   *  Pomade makes is one). Without it
   *  the call shows the screen's one unkeyed frame. */
  key?: string;
  /** The route the screen frame is at afterwards; absent = a new frame opens at "" and a kept one stays where it is. */
  route?: string;
}

/** One place of an app: a tab of its own (`tabs.openApp`'s params) or one of its screens (`screen.open`'s
 *  params) — exactly one of the two keys. Checked by `checkAppPage`. */
export type AppPage = { tab: Omit<OpenAppParams, "background"> } | { screen: OpenScreenParams };

/** `apps.open` — bring a page of an app in front, from a visible frame of the caller. */
export interface AppsOpenParams {
  /** The app whose page it is; the caller's own id is allowed. */
  app: string;
  /** What opens is what that app's own `tabs.openApp` or `screen.open` would open. */
  page: AppPage;
}

// ── Popups over a screen (HOST-API §4 `popups`) ──────────────────────────────

/** What a popup with Pomade's frame and header holds: a terminal or agent tab — the very tab, kept running —,
 *  a file in Pomade's own viewer (workspace-relative path), a view of the app's own, which the app draws
 *  inside the frame, where `PopupsState.views` says, or an agent's browser page, which Pomade draws. */
export type PopupItem = { kind: "terminal"; tabId: string } | { kind: "file"; path: string } | PopupView | PopupBrowser;

/** An agent's browser page (`browsers.run`), by its key among the app's own. Pomade draws all of it, the header
 *  with the project and the title included; a key with no browser yet shows that there is no page. Closing the
 *  popup stops nothing. Needs the manifest's `browsers`; an older Pomade refuses the item (`invalid-params`). */
export interface PopupBrowser {
  kind: "browser";
  key: BrowserKey;
}

/** A view of the app's own in a popup. `key` (`POPUP_CARD_KEY_RE`) alone names it: the same key is the same view,
 *  and opening it again replaces its `title`, `label` and `page` as a whole (one left out is gone). */
export interface PopupView {
  kind: "view";
  key: string;
  /** Stands in Pomade's header and on the rolled-up line (trimmed, non-empty). */
  title: string;
  /** The word on the label before the title, as "Terminal" is on a terminal's: trimmed, 1 to `POPUP_LABEL_MAX`
   *  characters. Without it there is no label. */
  label?: string;
  /** The page of the same app that "Open in project" in the header opens, as the app's own `tabs.openApp` or
   *  `screen.open` from this screen would. Without it there is no button. An older Pomade shows neither. */
  page?: AppPage;
}

/** Where the app draws one of its views: the inside of the popup's frame, under its header (frame viewport px). */
export interface PopupViewRect {
  key: string;
  rect: PopupRect;
}

/** The app's own card as the main popup: the app draws it, where `PopupsState.card` says. `key` (`APP_TAB_KEY_RE`)
 *  names it: what is beside a card, the divider and the side it is on are kept per key. */
export interface PopupCard {
  kind: "card";
  key: string;
}

/** The main popup: the app's card, or an item in Pomade's frame. */
export type PopupMain = PopupCard | PopupItem;

/** Where the popups lie inside the screen frame: px from each edge of the frame's viewport. */
export interface PopupArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** A box in the screen frame's viewport, in CSS px. */
export interface PopupRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Which popup fills the whole area (its ⤢), the other hidden; `null` = none. */
export type PopupExpanded = "main" | "beside" | null;

/** The popups over a screen frame: the result of every `popups.*` call and the `popups.changed` payload. */
export interface PopupsState {
  /** The main popup; `null` = no popup is open. */
  main: PopupMain | null;
  /** The popups beside the main one, a stack in a fixed order: the terminal first, then the views, files and
   *  browser pages in the order they were opened. Empty = nothing beside. */
  beside: PopupItem[];
  /** The index in `beside` of the one shown open; the others are rolled up to one line each. -1 when `beside` is empty. */
  open: number;
  /** The main popup is on the right. */
  swapped: boolean;
  expanded: PopupExpanded;
  /** Where the app draws its card (frame viewport px): set while the main popup is a card and shown. */
  card: PopupRect | null;
  /** Where the app draws each view that shows; a rolled-up or hidden one is not in it. `[]` from a Pomade
   *  without views. */
  views: PopupViewRect[];
}

/** `popups.open` — open a main popup, or one beside the main popup, or both. */
export interface OpenPopupsParams {
  /** The main popup. Another main than the one open replaces it, and what was beside that one is kept for it. */
  main?: PopupMain;
  /** Opened beside the main popup — added to the stack, or, already there, made the open one. */
  beside?: PopupItem;
  /** Where the popups lie from now on (as `popups.arrange`'s `area`), changed in the same step. */
  area?: PopupArea;
}

/** `popups.close` — close one popup, or (no `item`) all of them. */
export interface ClosePopupsParams {
  /** The popup to close. The main popup closes all; one that is not open changes nothing. */
  item?: PopupMain;
}

/** `popups.arrange` — the layout of the popups. */
export interface ArrangePopupsParams {
  /** The main popup on the right (`true`) or on the left. Needs a popup beside it. */
  swapped?: boolean;
  /** Which popup fills the area; `null` = none. */
  expanded?: PopupExpanded;
  /** Where the popups lie inside the screen frame. */
  area?: PopupArea;
}

/** `popups.forget` — drop what Pomade keeps for a main popup that is not open (what was beside it, the divider, the
 *  side): a card answered for good. */
export interface ForgetPopupsParams {
  main: PopupMain;
}

// ── Broker (pomade:E-028) ──────────────────────────────────────────────────

/** `apps.call` — call a method another app (or this app's own backend) offers through Pomade. */
export interface AppsCallParams {
  /** The app whose API to call. */
  app: string;
  /** One of the methods its manifest's `api` declares. */
  method: string;
  /** Plain JSON; default `{}`. */
  params?: JsonValue;
  /** How long to wait for the answer: 100–60000 ms, default 5000; then `app-not-responding`. */
  timeoutMs?: number;
}

/** `api.serve` — this client serves the app's API from now on. */
export interface ApiServeResult {
  /** The methods the manifest's `api` declares. */
  methods: string[];
}

// ── Platform (pomade:E-028) ────────────────────────────────────────────────

/** A method only Pomade's own commands may call (`PLATFORM_CLIENT_ID`); no manifest can declare it. */
export const PLATFORM_CAPABILITY = "platform";
export type MethodCapability = Capability | typeof PLATFORM_CAPABILITY | null;

/** `agents.liveIn` — is an agent running in a Pomade terminal inside this folder? */
export interface AgentsLiveInParams {
  /** An absolute folder (a repo root). */
  folder: string;
}

export interface AgentsLiveInResult {
  live: boolean;
  /** Each agent running that can change `folder`: its folder is `folder`, below it, or holds it. */
  agents: LiveAgentEntry[];
  /** Root processes of the sessions that change no folder (`LiveSession.cwd` `null`), whatever `folder` is:
   *  an agent process whose nearest named ancestor, itself included, is one of them is not to be waited for.
   *  Those sessions are not in `agents` and do not make `live` true. Absent when there are none. */
  noFolderPids?: number[];
}

/** One agent `agents.liveIn` reports: by its roster id and its folder at launch. */
export interface LiveAgentEntry {
  agentId: string;
  cwd: string;
  /** What it is doing, when Pomade knows (the agents app's word, or Pomade's reading of its own
   *  terminal). Absent = not known: count it as working. */
  state?: LiveAgentState;
  /** The process ids of the shells of the Pomade terminals it runs in (one entry can stand for
   *  several terminals with the same agent and folder): an agent process descended from one of
   *  them is this agent's. Absent when it runs in none of Pomade's terminals (a Runner run). */
  terminalPids?: number[];
}

/** Method name → params and result. Methods without params take `{}`. */
export interface HostMethods {
  "host.info": { params: Record<string, never>; result: HostInfo };
  "project.getActive": { params: Record<string, never>; result: ProjectRef };
  "files.readFolder": { params: ReadFolderParams; result: ReadFolderResult };
  "files.watch": { params: WatchParams; result: WatchResult };
  "files.unwatch": { params: UnwatchParams; result: Record<string, never> };
  "strip.setBadge": { params: SetBadgeParams; result: Record<string, never> };
  "files.readFile": { params: ReadFileParams; result: ReadFileResult };
  "files.create": { params: CreateFileParams; result: Record<string, never> };
  "files.write": { params: WriteFileParams; result: Record<string, never> };
  "files.setBody": { params: SetBodyParams; result: EditResult };
  "files.setField": { params: SetFieldParams; result: EditResult };
  "files.removeField": { params: RemoveFieldParams; result: EditResult };
  "files.setKeyLines": { params: SetKeyLinesParams; result: EditResult };
  "files.move": { params: MoveParams; result: Record<string, never> };
  "files.delete": { params: DeleteFilesParams; result: DeleteFilesResult };
  "files.reveal": { params: RevealParams; result: Record<string, never> };
  "tabs.openFile": { params: OpenFileParams; result: Record<string, never> };
  "tabs.openTerminal": { params: OpenTerminalParams; result: Record<string, never> };
  "tabs.openAttached": { params: OpenAttachedParams; result: Record<string, never> };
  "tabs.openLink": { params: OpenLinkParams; result: Record<string, never> };
  "project.list": { params: Record<string, never>; result: ProjectListResult };
  "project.getSettings": { params: ProjectIdParams; result: ProjectSettingsResult };
  "project.setSettings": { params: SetProjectSettingsParams; result: ProjectSettingsResult };
  "project.getAgents": { params: ProjectIdParams; result: ProjectAgentsResult };
  "project.setAgents": { params: SetProjectAgentsParams; result: Record<string, never> };
  "project.getScopeFolders": { params: ProjectIdParams; result: ScopeFoldersResult };
  "project.addScopeFolder": { params: ScopeFolderParams; result: ScopeFolderResult };
  "project.removeScopeFolder": { params: ScopeFolderParams; result: Record<string, never> };
  "project.activate": { params: ProjectActivateParams; result: Record<string, never> };
  "project.create": { params: ProjectCreateParams; result: ProjectCreateResult };
  "files.symlink": { params: SymlinkParams; result: Record<string, never> };
  "files.removeSymlink": { params: RemoveSymlinkParams; result: Record<string, never> };
  "files.pickFolder": { params: PickFolderParams; result: PickFolderResult };
  "files.pickFile": { params: PickFileParams; result: PickFileResult };
  "files.findByName": { params: FindByNameParams; result: FindByNameResult };
  "state.get": { params: StateGetParams; result: StateGetResult };
  "state.set": { params: StateSetParams; result: Record<string, never> };
  "tabs.openApp": { params: OpenAppParams; result: Record<string, never> };
  "tabs.openBrowser": { params: OpenBrowserTabParams; result: Record<string, never> };
  "tabs.setRoute": { params: SetTabRouteParams; result: Record<string, never> };
  "tabs.update": { params: UpdateAppTabParams; result: Record<string, never> };
  "tabs.setTitle": { params: SetTabTitleParams; result: Record<string, never> };
  "tabs.close": { params: Record<string, never>; result: Record<string, never> };
  "overlay.open": { params: OpenOverlayParams; result: Record<string, never> };
  "overlay.resize": { params: ResizeOverlayParams; result: Record<string, never> };
  "overlay.close": { params: Record<string, never>; result: Record<string, never> };
  "panel.show": { params: ShowPanelParams; result: Record<string, never> };
  "pictures.show": { params: ShowPicturesParams; result: Record<string, never> };
  "git.getState": { params: GitStateParams; result: GitStateResult };
  "git.watch": { params: GitStateParams; result: WatchResult };
  "git.unwatch": { params: UnwatchParams; result: Record<string, never> };
  "git.reveal": { params: GitRevealParams; result: Record<string, never> };
  "events.publish": { params: PublishParams; result: Record<string, never> };
  "events.subscribe": { params: SubscribeParams; result: Record<string, never> };
  "events.unsubscribe": { params: SubscribeParams; result: Record<string, never> };
  "events.hasSubscribers": { params: HasSubscribersParams; result: HasSubscribersResult };
  "notices.post": { params: NoticeParams; result: Record<string, never> };
  "notices.withdraw": { params: WithdrawNoticeParams; result: Record<string, never> };
  "apps.call": { params: AppsCallParams; result: JsonValue };
  "apps.open": { params: AppsOpenParams; result: Record<string, never> };
  "api.serve": { params: Record<string, never>; result: ApiServeResult };
  "agents.liveIn": { params: AgentsLiveInParams; result: AgentsLiveInResult };
  "agentTabs.list": { params: AgentTabsListParams; result: AgentTabsListResult };
  "agentTabs.setTitle": { params: AgentTabsSetTitleParams; result: Record<string, never> };
  "agentTabs.focus": { params: AgentTabsFocusParams; result: Record<string, never> };
  "agentTabs.launch": { params: AgentTabsLaunchParams; result: AgentTabsOpenResult };
  "agentTabs.resume": { params: AgentTabsResumeParams; result: AgentTabsOpenResult };
  "agentTabs.sendText": { params: AgentTabsSendTextParams; result: AgentTabsSendTextResult };
  "agentTabs.close": { params: AgentTabsCloseParams; result: AgentTabsCloseResult };
  "agentTabs.interrupt": { params: AgentTabsInterruptParams; result: AgentTabsInterruptResult };
  "screen.open": { params: OpenScreenParams; result: Record<string, never> };
  "popups.get": { params: Record<string, never>; result: PopupsState };
  "popups.open": { params: OpenPopupsParams; result: PopupsState };
  "popups.close": { params: ClosePopupsParams; result: PopupsState };
  "popups.arrange": { params: ArrangePopupsParams; result: PopupsState };
  "popups.forget": { params: ForgetPopupsParams; result: PopupsState };
  "screen.close": { params: Record<string, never>; result: Record<string, never> };
  "groupRow.setCount": { params: SetGroupRowCountParams; result: Record<string, never> };
  "workspaceRow.setCount": { params: SetWorkspaceRowCountParams; result: Record<string, never> };
  "workspaceRow.get": { params: Record<string, never>; result: WorkspaceRowState };
  "work.report": { params: WorkReportParams; result: Record<string, never> };
  "power.hold": { params: PowerHoldParams; result: Record<string, never> };
  "power.release": { params: Record<string, never>; result: Record<string, never> };
  "browsers.run": { params: BrowsersRunParams; result: BrowserAnswer };
  "browsers.request": { params: BrowsersRequestParams; result: BrowsersRequestResult };
  "browsers.turn": { params: BrowsersTurnParams; result: Record<string, never> };
  "browsers.stop": { params: BrowserKeyParams; result: Record<string, never> };
  "browsers.close": { params: BrowserKeyParams; result: Record<string, never> };
  "browsers.heard": { params: BrowsersHeardParams; result: Record<string, never> };
  "browsers.list": { params: Record<string, never>; result: BrowsersListResult };
  "browsers.get": { params: BrowserKeyParams; result: BrowsersGetResult };
  "browsers.take": { params: BrowsersTakeParams; result: BrowsersTakeResult };
  "browsers.useSignIn": { params: BrowsersUseSignInParams; result: BrowsersUseSignInResult };
}
export type MethodName = keyof HostMethods;
export type MethodParams<M extends MethodName> = HostMethods[M]["params"];
export type MethodResult<M extends MethodName> = HostMethods[M]["result"];

/** The capability each method needs; `null` = no capability (HOST-API §4). The `browsers.*` methods and
 *  `tabs.openBrowser` need the manifest's `browsers` as well (`needsBrowsers`). */
export const METHOD_CAPABILITY: Readonly<Record<MethodName, MethodCapability>> = {
  "host.info": null,
  "project.getActive": "project.read",
  "files.readFolder": "files.read",
  "files.watch": "files.read",
  "files.unwatch": "files.read",
  "strip.setBadge": null,
  "files.readFile": "files.read",
  "files.create": "files.write",
  "files.write": "files.write",
  "files.setBody": "files.write",
  "files.setField": "files.write",
  "files.removeField": "files.write",
  "files.setKeyLines": "files.write",
  "files.move": "files.write",
  "files.delete": "files.write",
  "files.reveal": "files.read",
  "tabs.openFile": "tabs.open",
  "tabs.openTerminal": "tabs.open",
  "tabs.openAttached": "tabs.open",
  "tabs.openLink": "tabs.open",
  "project.list": "project.read",
  "project.getSettings": "project.read",
  "project.setSettings": "project.write",
  "project.getAgents": "project.read",
  "project.setAgents": "project.write",
  "project.getScopeFolders": "project.read",
  "project.addScopeFolder": "project.write",
  "project.removeScopeFolder": "project.write",
  "project.activate": "tabs.open",
  "project.create": "project.create",
  "files.symlink": "files.symlink",
  "files.removeSymlink": "files.symlink",
  "files.pickFolder": "files.read",
  "files.pickFile": "files.read",
  "files.findByName": "files.read",
  "state.get": null,
  "state.set": null,
  "tabs.openApp": null,
  "tabs.openBrowser": "tabs.open",
  "tabs.setRoute": null,
  "tabs.setTitle": null,
  "tabs.update": null,
  "tabs.close": null,
  "overlay.open": null,
  "overlay.resize": null,
  "overlay.close": null,
  "panel.show": null,
  "pictures.show": "tabs.open",
  "git.getState": "git.read",
  "git.watch": "git.read",
  "git.unwatch": "git.read",
  "git.reveal": "git.read",
  "events.publish": null,
  "events.subscribe": null,
  "events.unsubscribe": null,
  "events.hasSubscribers": null,
  "notices.post": null,
  "notices.withdraw": null,
  "apps.call": null,
  "apps.open": "tabs.open",
  "api.serve": null,
  "agents.liveIn": PLATFORM_CAPABILITY,
  "agentTabs.list": "agentTabs.read",
  "agentTabs.setTitle": "agentTabs.write",
  "agentTabs.focus": "tabs.open",
  "agentTabs.launch": "tabs.open",
  "agentTabs.resume": "tabs.open",
  "agentTabs.sendText": "agentTabs.write",
  "agentTabs.close": "agentTabs.write",
  "agentTabs.interrupt": "agentTabs.write",
  "screen.open": null,
  "popups.get": null,
  "popups.open": "tabs.open",
  "popups.close": null,
  "popups.arrange": null,
  "popups.forget": null,
  "screen.close": null,
  "groupRow.setCount": null,
  "workspaceRow.setCount": null,
  "workspaceRow.get": null,
  "work.report": null,
  "power.hold": null,
  "power.release": null,
  "browsers.run": null,
  "browsers.request": null,
  "browsers.turn": null,
  "browsers.stop": null,
  "browsers.close": null,
  "browsers.heard": null,
  "browsers.list": null,
  "browsers.get": null,
  "browsers.take": null,
  "browsers.useSignIn": null,
};

export const METHOD_NAMES = Object.keys(METHOD_CAPABILITY) as MethodName[];

/** Whether a method is `capability-denied` for an app whose manifest has no `browsers`. */
export function needsBrowsers(method: MethodName): boolean {
  return method === "tabs.openBrowser" || method.startsWith("browsers.");
}

// ── Events ──────────────────────────────────────────────────────────────────

export interface FilesChangedPayload {
  watchId: string;
  changes: FileChange[];
}

/** `state.changed` — another frame of the same app set a key (`value: null` = removed). */
export interface StateChangedPayload {
  key: string;
  value: JsonValue | null;
}

/** `route.changed` — Pomade navigated this frame's tab to a new route (`tabs.openApp`, a shortcut). */
export interface RouteChangedPayload {
  route: string;
}

/** `theme.changed` — Pomade's theme changed; `theme` may be what it was (one dark theme after another). */
export interface ThemeChangedPayload {
  theme: Theme;
  /** The theme itself, with its colours. Absent from an older Pomade. */
  themeInfo?: ThemeInfo;
}

/** Event name → payload. */
export interface HostEvents {
  "project.changed": ProjectRef;
  "theme.changed": ThemeChangedPayload;
  "files.changed": FilesChangedPayload;
  "state.changed": StateChangedPayload;
  "route.changed": RouteChangedPayload;
  "popups.changed": PopupsState;
  "visibility.changed": VisibilityChangedPayload;
  "git.changed": GitChangedPayload;
  // The event bus (pomade:E-031): platform events a frame subscribed to, and the publisher's news.
  "pomade.ready": PomadeReadyPayload;
  "project.created": ProjectRef;
  "project.renamed": ProjectRenamedPayload;
  "project.removed": ProjectRef;
  "project.opened": ProjectRef;
  "project.updated": ProjectUpdatedPayload;
  "agentTab.exited": AgentTabExitedPayload;
  "agentTab.changed": AgentTabChangedPayload;
  "agentTab.promptDropped": AgentTabPromptDroppedPayload;
  "attachedTab.action": AttachedTabActionPayload;
  "power.sleep": PowerPayload;
  "power.wake": PowerPayload;
  "app.backend": AppBackendPayload;
  "browsers.changed": BrowserChangedPayload;
  "browsers.returned": BrowserReturnedPayload;
  "browsers.slotFree": BrowserSlotFreePayload;
  "browsers.unanswered": BrowserUnansweredPayload;
  "workspaceRow.changed": WorkspaceRowState;
  "events.subscribersChanged": SubscribersChangedPayload;
}
export type EventName = keyof HostEvents;

// ── Messages ────────────────────────────────────────────────────────────────

export interface HelloMessage {
  channel: Channel;
  type: "hello";
  hostApi: number;
  /** Socket only: who is calling. A frame never sends it (Pomade knows a frame by the frame itself). */
  client?: SocketClient;
  /** A frame that will say `drawn` after the welcome. */
  drawn?: true;
}

/** The page has painted since the welcome, in Pomade's theme if it follows it: Pomade shows a loading frame from
 *  then on (HOST-API §5). Frames only; an older Pomade ignores it. */
export interface DrawnMessage {
  channel: Channel;
  type: "drawn";
}

/** The identity a socket client presents in `hello` (HOST-API §3 "Socket"). */
export interface SocketClient {
  /** The app's id, or `PLATFORM_CLIENT_ID` for one of Pomade's own commands. */
  appId: string;
  /** The app's key: the contents of the key file Pomade issued for it (`POMADE_APP_KEY_FILE`). */
  key: string;
  role: ClientRole;
  /** A command run in one of Pomade's terminals: its tab (`POMADE_TAB_ID`, pomade:T-332). */
  tabId?: string;
  /** With `tabId`: the project the tab was opened in (`POMADE_PROJECT_ID`). */
  projectId?: string;
}

export interface WelcomeMessage extends FrameTarget {
  channel: Channel;
  type: "welcome";
  hostApi: number;
  pomadeVersion: string;
  appId: string;
  project: ProjectRef;
  /** Whether Pomade's theme is light or dark now; `theme.changed` follows each change. */
  theme: Theme;
  /** The theme itself, with its colours. Absent from an older Pomade. */
  themeInfo?: ThemeInfo;
}

/** `unauthorized` — socket only: the app id, key or role is not one Pomade issued (HOST-API §3 "Socket"). */
export type RejectReason = "needs-newer-pomade" | "app-too-old" | "unauthorized";

export interface RejectMessage {
  channel: Channel;
  type: "reject";
  reason: RejectReason;
  /** What this Pomade speaks. */
  hostApi: number;
}

export interface CallMessage<M extends MethodName = MethodName> {
  channel: Channel;
  type: "call";
  /** Unique per frame, chosen by the app. */
  id: string;
  method: M;
  params: MethodParams<M>;
}

export type ResultMessage =
  | { channel: Channel; type: "result"; id: string; ok: true; value: unknown }
  | { channel: Channel; type: "result"; id: string; ok: false; error: ErrorPayload };

/** Another app's event a frame subscribed to (`events.subscribe`): `<appId>:<event>`. */
export type AppEventName = `${string}:${string}`;

export interface AppEventMessage {
  channel: Channel;
  type: "event";
  name: AppEventName;
  payload: JsonValue;
}

export type EventMessage =
  | {
      [E in EventName]: { channel: Channel; type: "event"; name: E; payload: HostEvents[E] };
    }[EventName]
  | AppEventMessage;

export interface KeyMessage {
  channel: Channel;
  type: "key";
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** host → app: another app's call to an API method this client serves (`api.serve`). */
export interface RequestMessage {
  channel: Channel;
  type: "request";
  /** Unique per connection, chosen by Pomade; the response names it. */
  id: string;
  /** The calling app's id (`"pomade"` for the platform). */
  from: string;
  /** Which kind of client called, set by Pomade from the connection the call came on; the caller cannot
   *  set it. Absent = this Pomade does not say, which proves nothing about the caller. */
  client?: ClientKind;
  method: string;
  params: JsonValue;
}

/** app → host: the answer to a `request`. */
export type ResponseMessage =
  | { channel: Channel; type: "response"; id: string; ok: true; value: JsonValue }
  | { channel: Channel; type: "response"; id: string; ok: false; error: ErrorPayload };

export type AppToHostMessage = HelloMessage | DrawnMessage | CallMessage | KeyMessage | ResponseMessage;
export type HostToAppMessage = WelcomeMessage | RejectMessage | ResultMessage | EventMessage | RequestMessage;
