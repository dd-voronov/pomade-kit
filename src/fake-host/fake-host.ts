// The fake host: the whole Host API v0 in memory, speaking the same messages as Pomade, so an
// app runs unchanged against it — in-process (unit tests, `dev:fake`) or as the parent window
// of the app's frame (browser e2e).

import {
  CHANNEL,
  CAPABILITIES,
  EventBus,
  checkEventPayload,
  checkHasSubscribers,
  checkPublish,
  checkSubscribe,
  checkUnsubscribe,
  checkNotice,
  checkWithdrawNotice,
  checkShowPictures,
  type ShowPicturesParams,
  noticeActionCapability,
  sameNoticeContent,
  isBusEventName,
  type NoticeParams,
  type BusMember,
  APP_CALL_TIMEOUT_MS,
  PLATFORM_CLIENT_ID,
  brokerErrors,
  isJsonValue,
  parseAppCall,
  type ErrorPayload,
  BACKEND_ONLY_METHODS,
  FRAME_ONLY_METHODS,
  checkPowerHold,
  checkWorkReport,
  clientKindOf,
  type ClientKind,
  type WorkingAgent,
  isSocketSurface,
  HOST_API_VERSION,
  METHOD_CAPABILITY,
  WORKSPACE_PROJECT_ID,
  pickProjectIcon,
  checkOverlayAnchor,
  checkShowPanelParams,
  checkOpenScreenParams,
  checkAppPageOf,
  parseAppOpen,
  type AppScreen,
  type AppTabKind,
  type CheckedAppPage,
  type CheckedOpenScreenParams,
  checkSetGroupRowCountParams,
  groupRowGroupProblem,
  checkSetWorkspaceRowCountParams,
  workspaceRowProblem,
  checkOpenPopups,
  checkClosePopups,
  checkArrangePopups,
  checkForgetPopups,
  emptyPopups,
  openPopups,
  closePopups,
  arrangePopups,
  forgetPopups,
  dropPopupItem,
  needsBrowsers,
  popupsState,
  type PopupsModel,
  type PopupsState,
  type PopupMain,
  type PopupView,
  type AppPage,
  type UpdateAppTabParams,
  checkUpdateAppTab,
  type LiveAgentState,
  panelShowIcon,
  panelShowNotFound,
  checkTabRoute,
  checkTabTitle,
  ownTabForRoute,
  type CheckedOpenAppParams,
  checkOverlayHeight,
  checkStateKey,
  normalizeVisibleAgents,
  checkStateValue,
  normalizeWorkspacePath,
  parseAppMessage,
  parseManifest,
  resolveFrameTarget,
  resolveOverlayTarget,
  type AppShortcut,
  type AppWorkspaceRow,
  type FileChange,
  type FrameTarget,
  type GitRepoState,
  type HostToAppMessage,
  type IncomingCall,
  type JsonValue,
  type KeyMessage,
  type Manifest,
  type MethodName,
  type OverlayAnchor,
  type ProjectChange,
  type ProjectCreateResult,
  type ProjectIcon,
  type ProjectRef,
  type Theme,
  type ThemeInfo,
  type RosterAgent,
  type StripIcon,
  type Surface,
  type AgentTabInfo,
  type AgentTabSessionCause,
  type AgentTabState,
  checkProjectCreateParams,
  firstCommitMessage,
  parentPath,
  projectCreateRefusal,
} from "../protocol/index.js";
import { isPlainEscape } from "../sdk/keys.js";
import { HostError, type ApiHandler } from "../sdk/client.js";
import type { Transport } from "../sdk/transport.js";
import {
  dispatchFileWrite,
  dispatchPick,
  dispatchFindByName,
  dispatchProjects,
  dispatchReveal,
  dispatchSymlinks,
  type BringTab,
  dispatchTabs,
  existingFile,
  listProjects,
  sameList,
  type DataContext,
  type FakeGroup,
  type FakeOpenedLink,
  type FakeOpenedTab,
  type FakePickRequest,
  type FakeReveal,
  type FakeWebLinksOpenIn,
  type FakeWriteFailure,
} from "./data.js";
import { repoAt, reposInScope, scriptedRepos, type FakeGitReveal, type GitWatchState } from "./git.js";
import { FakeBrowserModel, type FakeBrowserOptions, type FakeBrowsers } from "./browsers.js";
import { DEFAULT_FAKE_ROSTER, FakeAgentTabs, type FakeAgentTabSeed, type FakeOpenedAgentTab, type FakeSentAgentText, type FakeSession } from "./agent-tabs.js";
import { booleanParam, CallError, paramsObject, requestPath, requireAllowedTarget, stringParam } from "./params.js";
import { controlPath, Workspace } from "./workspace.js";

/** Pomade's default tree ignore list. */
export const DEFAULT_IGNORE: readonly string[] = [".git", "node_modules", ".DS_Store"];

/** The scope `project.getActive` reports when no project is active. */
export const WORKSPACE_SCOPE: Readonly<ProjectRef> = {
  id: WORKSPACE_PROJECT_ID,
  kind: "workspace",
  name: "Workspace",
  root: "",
};

export interface FakeProject {
  id: string;
  name: string;
  /** Workspace-relative. */
  root: string;
  /** The id of the project's group (`FakeHostOptions.groups`); absent = ungrouped. */
  group?: string;
  /** The project's visible agents; default `["*"]` (every agent). */
  visibleAgents?: string[];
  /** The app's own settings for this project; default `{}`. */
  settings?: Record<string, JsonValue>;
  /** The project's icon in `project.list`; absent = none chosen (`null`). */
  icon?: ProjectIcon | null;
}

export interface FakeHostOptions {
  /** Workspace files, path → content. Folders are created as needed. */
  files?: Record<string, string>;
  projects?: FakeProject[];
  /** Sidebar groups, in sidebar order among siblings. */
  groups?: FakeGroup[];
  /** The active project's id; `null`/absent = the Workspace scope. */
  activeProject?: string | null;
  /** The app's manifest (parsed `manifest.json`); it sets the app id and the granted capabilities. Default: an app with every capability. */
  manifest?: unknown;
  /** Default "0.0.0-fake". */
  pomadeVersion?: string;
  /** This launch's id (`host.info`, `pomade.ready`). Default "fake-start". */
  startId?: string;
  /** Pomade's theme at start (`welcome.theme`): `"light"` or `"dark"` as a Pomade that says no more, or a
   *  `ThemeInfo`, which the welcome carries beside its base. Default "light". */
  theme?: Theme | ThemeInfo;
  /** The Host API version this host speaks. Default `HOST_API_VERSION`. */
  hostApi?: number;
  /** Entry names hidden from `readFolder` and watches. Default Pomade's tree ignore list. */
  ignore?: readonly string[];
  /** Clock for `mtimeMs`. Default `Date.now`. */
  now?: () => number;
  /** The app's machine-local state at start (`state.get` / `state.set`), key → value. */
  state?: Record<string, JsonValue>;
  /** The workspace's repos as `git.getState` serves them (any order; served sorted by root). Default none. */
  git?: GitRepoState[];
  /** Where the app's build is, for `host.info` skill paths. Default `/fake/apps/<id>`. */
  appFolder?: string;
  /** Other apps that are installed, by id: the API methods each serves (`apps.call`), or `"not-responding"`
   *  for one that never answers — or, as a `FakeApp`, also the tab kinds and screens it declares (`apps.open`)
   *  and why it is unavailable. An app absent here is not installed. */
  apps?: Record<string, FakeApi | FakeApp>;
  /** Pomade's agent tabs at start (`agentTabs.list`), in tab order. Default none. */
  agentTabs?: FakeAgentTabSeed[];
  /** The roster `agentTabs.launch` / `resume` accept and the default titles come from. Default Pomade's built-ins (claude, codex). */
  roster?: RosterAgent[];
  /** The sessions `agentTabs.resume` finds. Default none. */
  sessions?: FakeSession[];
  /** The absolute folder the fake workspace stands for, in `AgentTabInfo.cwd` and for absolute scope folders (stored relative inside it). Default `/fake/workspace`. */
  workspaceRoot?: string;
  /** The person's "Web links open in" setting `tabs.openLink` follows. Default `"pomade"`, Pomade's own default. */
  webLinksOpenIn?: FakeWebLinksOpenIn;
  /** The pages, places and kept sign-ins behind `browsers.*` (`fake.browsers`). `false`: a Pomade from before
   *  browser pages — the calls are `unknown-method`, a popup's `browser` item is `invalid-params`, and nothing ever
   *  arrives for the events. */
  browsers?: FakeBrowserOptions | false;
}

/** Another app as `apps.call` reaches it in the fake host. */
export type FakeApi = Record<string, ApiHandler> | "not-responding";

/** Another installed app in the fake host: what it serves and what its manifest declares. */
export interface FakeApp {
  /** What `apps.call` reaches; absent = it serves nothing. */
  api?: FakeApi;
  /** Its manifest's `tabKinds`: the kinds an `apps.open` tab may name. */
  tabKinds?: Record<string, AppTabKind>;
  /** Its manifest's `screens`: what `apps.open` may show, the first the default. */
  screens?: Record<string, AppScreen>;
  /** Why Pomade cannot host it now (a broken install); every call that names it is then `app-absent`. */
  unavailable?: string;
}

/** `FakeHostOptions.apps` holds a map of handlers (or `"not-responding"`) for an app that only serves an API. */
function asFakeApp(app: FakeApi | FakeApp): FakeApp {
  if (app === "not-responding") return { api: app };
  const isApi = Object.values(app).some((v) => typeof v === "function");
  return isApi ? { api: app as Record<string, ApiHandler> } : (app as FakeApp);
}

/** `fake.callApi` options. */
export interface CallApiOptions {
  /** The calling app's id; default `"pomade"` (the platform). */
  from?: string;
  /** The kind of client that calls. Default `"pomade"` for the platform, `"backend"` for another app;
   *  `null` = a Pomade that does not say. */
  client?: ClientKind | null;
  /** Default 5000 ms. */
  timeoutMs?: number;
}

/** What a frame is opened for, as Pomade opens it from the new-tab menu or a strip icon. */
export interface FrameOptions {
  /** Default `"tab"`. */
  surface?: Surface;
  /** The strip icon id; an id the manifest does not declare opens the default view (no icon, route `""`). */
  icon?: string;
  /** `surface: "overlay"`: the shortcut that opened it; the frame renders its route. */
  shortcut?: string;
  /** `surface: "screen"`: the screen (a manifest `screens` id) the frame shows; default the first declared. */
  screen?: string;
  /** `surface: "screen"`: the keyed screen frame's key (`screen.open` `key`); absent = the screen's unkeyed frame. */
  key?: string;
  /** Open at this route instead of the icon's or shortcut's — a tab Pomade opened for `tabs.openApp`. */
  route?: string;
  /** The app tab (`fake.appTabs`) the frame shows: it opens as that tab, at its icon and route, and
   *  follows the tab's route changes (`route.changed`). Unknown ids throw. */
  tabId?: string;
  /** An overlay frame asked to close (`overlay.close`, or a forwarded Escape), a tab frame closed its tab
   *  (`tabs.close`), or a screen frame closed its screen (`screen.close`): close it here, as Pomade does. */
  onClose?: () => void;
  /** A tab or panel frame opened its overlay (`overlay.open`, after its result): mount it here, as Pomade does. */
  onOverlayOpen?: (overlay: FakeOpenedOverlay) => void;
  /** An overlay frame asked for a height (`overlay.resize`, as given): size it here, as Pomade does. */
  onOverlayResize?: (height: number) => void;
  /** The frame starts hidden — a panel not shown, a window that cannot be seen; `overlay.open` refuses a hidden frame.
   *  Default `false`. A frame of an app tab (`tabId`) needs none for a tab in the background: the fake host knows. */
  hidden?: boolean;
}

/** An overlay the app opened (`overlay.open`), as the fake host records it. */
export interface FakeOpenedOverlay {
  route: string;
  /** The requested frame height, as given (absent when the call named none). */
  height?: number;
  /** The requested anchor; `"center"` when the call named none. */
  anchor: OverlayAnchor;
}

/** A screen the app showed (`screen.open`), as the fake host records it. */
export interface FakeOpenedScreen {
  /** The screen shown — the one the call named, else the app's first. */
  screen: string;
  /** The keyed screen frame's key; absent for the screen's unkeyed frame. */
  key?: string;
  /** The route the call gave; absent when it gave none. */
  route?: string;
}

/** A page the app opened (`apps.open`), as the fake host records it. */
export interface FakeOpenedPage {
  /** The app whose page it is. */
  app: string;
  /** The page as Pomade serves it: a tab with its `projectId` filled in — the project it opened in — or a
   *  screen with its `screen` resolved. */
  page: CheckedAppPage;
}

/** A side panel the app brought forward (`panel.show`), as the fake host records it. */
export interface FakeShownPanel {
  /** The strip icon whose panel is shown — the one the call named, else the app's first panel icon. */
  icon: string;
  /** The route the call gave; absent when it gave none (the panel's route is left as it is). */
  route?: string;
}

/** A strip icon's badge (`strip.setBadge`). */
export interface FakeBadge {
  /** ≥ 1; a count of 0 removes the badge. */
  count: number;
  urgent: boolean;
  /** Painted amber and hollow; absent on every other badge, an urgent one included. */
  waiting?: true;
}

/** One of the app's own tabs in Pomade's tab strip (`tabs.openApp`, `fake.openAppTab`): one per
 *  strip icon per project, one keyed tab per key per project, and any number of main tabs — those with
 *  neither an icon nor a key. */
export interface FakeAppTab {
  tabId: string;
  projectId: string;
  /** The strip icon the tab is for; absent for main tabs and keyed tabs. */
  icon?: string;
  /** The route the tab renders now. */
  route: string;
  /** A keyed tab's key; absent for other tabs. */
  key?: string;
  /** A keyed tab's app tab kind, when it has one. */
  kind?: string;
  /** A keyed tab's title: the app's (`tabs.openApp` `title`, `tabs.setTitle`), else its kind's title, else
   *  the app's name; the user's once they renamed it (`fake.renameAppTab`). Absent for other tabs. */
  title?: string;
  /** The user renamed the tab (`fake.renameAppTab`): the app's titles no longer change it. */
  renamed?: boolean;
  /** The state a keyed tab shows (`tabs.update`); absent when none. */
  state?: LiveAgentState;
  /** A keyed tab has something the person has not seen (`tabs.update`); absent when not. */
  unread?: true;
  /** A keyed tab is not counted in its project's unread number (`tabs.update`); absent when it is. */
  quiet?: true;
}

/** What happened to an app tab: opened (and focused), focused, navigated to a new route, retitled, closed, or changed in its state, unread mark or `quiet` (`update`). */
export interface FakeAppTabChange {
  change: "open" | "focus" | "route" | "title" | "update" | "close";
  tab: FakeAppTab;
}

/** One app frame attached to the host. */
export interface FrameConnection {
  /** Hand the host a message the frame sent. */
  receive(data: unknown): void;
  /** The frame is gone: drop its watches, stop sending to it. */
  detach(): void;
  /** Navigate the frame's tab to `route`, as Pomade does for `tabs.openApp`: `route.changed` when it differs (after welcome), and `host.info` answers it. A frame of an app tab (`tabId`) navigates that tab and every frame showing it. */
  navigate(route: string): void;
  /** Hide or show the frame, as Pomade does when the user switches panels, or when its window cannot be seen. Which app
   *  tab is in front is not told by this: `fake.focusAppTab`. */
  setHidden(hidden: boolean): void;
  /** An overlay frame opened for a shortcut: the height the shortcut declares (`AppShortcut.height`); absent otherwise. */
  readonly shortcutHeight?: number;
}


interface Watch {
  path: string;
  recursive: boolean;
}

/** One event the app published (`events.publish`), as declared (unqualified). */
export interface FakePublishedEvent {
  name: string;
  payload: JsonValue;
}

interface Frame {
  /** Serves the app's API (`api.serve`). */
  serving: boolean;
  post(message: HostToAppMessage): void;
  /** The frame's place on the event bus, from its welcome on. */
  bus: BusMember | null;
  target: FrameTarget;
  onClose: (() => void) | undefined;
  onOverlayOpen: ((overlay: FakeOpenedOverlay) => void) | undefined;
  onOverlayResize: ((height: number) => void) | undefined;
  /** `FrameOptions.hidden`, `setHidden`: the frame itself is not shown. */
  hidden: boolean;
  /** What the frame was last told of `visible`. */
  visible: boolean;
  welcomed: boolean;
  /** The app tab the frame shows, if any. */
  tab: AppTabRecord | null;
  watches: Map<string, Watch>;
  gitWatches: Map<string, GitWatchState>;
}

interface AppTabRecord extends FakeAppTab {
  frames: Set<Frame>;
  /** A keyed tab's title came from the app (`title`, `tabs.setTitle`), not from its kind or the app's name. */
  appTitled?: boolean;
}

/** Calls whose project is optional and, for a socket client, defaults to the Workspace scope (HOST-API §3 "Socket"). */
const WORKSPACE_DEFAULT_METHODS: readonly string[] = [
  "files.reveal",
  "files.findByName",
  "git.reveal",
  "tabs.openFile",
  "tabs.openTerminal",
  "tabs.openAttached",
  "tabs.openLink",
  "tabs.openApp",
  "tabs.update",
  "agentTabs.launch",
  "agentTabs.resume",
];

function isMethod(name: string): name is MethodName {
  return Object.hasOwn(METHOD_CAPABILITY, name);
}

function themeFields(theme: Theme | ThemeInfo): { theme: Theme; themeInfo?: ThemeInfo } {
  return typeof theme === "string" ? { theme } : { theme: theme.base, themeInfo: theme };
}

export class FakeHost {
  readonly manifest: Manifest;
  readonly pomadeVersion: string;
  readonly startId: string;
  readonly hostApi: number;
  /** Every `key` message received, in order. */
  readonly keys: KeyMessage[] = [];
  /** Every tab the app opened (`tabs.openFile` / `tabs.openTerminal` / `tabs.openAttached` / `tabs.openApp`), in order. */
  readonly openedTabs: FakeOpenedTab[] = [];
  /** Every `files.reveal`, in order: the project whose Files panel shows the path, and the path. */
  readonly reveals: FakeReveal[] = [];
  /** The repositories `project.create` asked for (`git`), in order: the folder and the first commit's message. */
  readonly startedRepos: { root: string; message: string }[] = [];
  private nextCreatedProject = 0;
  /** Every web link the app opened (`tabs.openLink`), in order: the address, where it opened, the project. */
  readonly openedLinks: FakeOpenedLink[] = [];
  /** Every `git.reveal`, in order: the project whose Git panel shows the repo, and the repo's root as passed. */
  readonly gitReveals: FakeGitReveal[] = [];
  /** Every overlay the app opened (`overlay.open`), in order. */
  readonly overlays: FakeOpenedOverlay[] = [];
  /** Every height an overlay frame asked for with `overlay.resize`, in order, as given. */
  readonly overlayResizes: number[] = [];
  /** Every side panel the app brought forward (`panel.show`), in order. */
  readonly panelShows: FakeShownPanel[] = [];
  /** Every screen the app showed (`screen.open`), in order. */
  readonly screenOpens: FakeOpenedScreen[] = [];
  /** Every page the app opened (`apps.open`), in order; one of the app's own is in `openedTabs` or `screenOpens` too. */
  readonly openedPages: FakeOpenedPage[] = [];
  /** The size of a screen frame's viewport, which places the popups over it: where `PopupsState.card` says the
   *  app's card is. */
  popupFrameSize: { width: number; height: number } = { width: 1280, height: 800 };
  /** The popups over each screen frame (`popups.*`). */
  private readonly popupModels = new Map<Frame, PopupsModel>();
  /** Every picture popup the app opened (`pictures.show`), in order: the paths normalized, `start` 0 when none was given. */
  readonly pictureShows: Required<ShowPicturesParams>[] = [];
  /** The route `panel.show` gave each strip icon's panel: a panel frame attached later for it opens there. */
  private readonly panelRoutes = new Map<string, string>();
  /** Every picker the app opened (`files.pickFolder`, `files.pickFile`), in order. */
  readonly pickRequests: FakePickRequest[] = [];
  private readonly pickAnswers: (string | null)[] = [];
  private readonly writeFailures: { path: string; failure: FakeWriteFailure }[] = [];

  private readonly workspace: Workspace;
  private readonly projects: ProjectRef[];
  private readonly groupList: FakeGroup[];
  private readonly projectGroup = new Map<string, string>();
  private readonly projectIcons = new Map<string, ProjectIcon>();
  private readonly projectAgents = new Map<string, string[]>();
  private readonly projectSettings = new Map<string, Record<string, JsonValue>>();
  private readonly projectScopeFolders = new Map<string, string[]>();
  private active: ProjectRef;
  /** Each project's active tab, when it is one of the app's: its id. */
  private readonly activeTabs = new Map<string, string>();
  /** The app's tabs in the order they were in front of their projects, the one used last at the end: their ids. */
  private tabHistory: string[] = [];
  /** A screen, this app's or another's, is in front of the project. */
  private screenShown = false;
  private themeNow: { theme: Theme; themeInfo?: ThemeInfo };
  private readonly themeListeners = new Set<() => void>();
  private readonly frames = new Set<Frame>();
  private nextWatchId = 1;
  private batched: FileChange[] | null = null;
  private defaultTransport: Transport | null = null;
  private readonly strip: readonly StripIcon[];
  private readonly shortcuts: readonly AppShortcut[];
  private readonly badgeMap = new Map<string, FakeBadge>();
  private readonly groupRowCountMap = new Map<string, number>();
  private workspaceRowNumber = 0;
  private workspaceRowIsHidden = false;
  private readonly data: DataContext;
  private readonly stateMap = new Map<string, string>();
  private gitRepos: GitRepoState[];
  private readonly bus = new EventBus();
  /** Every event the app published (`events.publish`), in order. */
  readonly published: FakePublishedEvent[] = [];
  /** The app's notices as Pomade's list has them, normalized, newest last: every `notices.post`, a key's
   *  notice once, none that `notices.withdraw` took back. */
  readonly notices: NoticeParams[] = [];
  /** Per notice: the project it belongs to — the poster's (an app tab's frame: its tab's project; another frame: the active one then; a socket client: the Workspace). */
  private readonly noticeProjects: string[] = [];
  /** What the backend reported last (`work.report`) and its hold (`power.hold`), each with the connection it lasts as long as. */
  private work: { frame: Frame; agents: WorkingAgent[] } | null = null;
  private hold: { frame: Frame; reason: string } | null = null;
  private powerHoldRefused = false;
  /** Every open, focus and route change of the app's own tabs, in order. */
  readonly appTabChanges: FakeAppTabChange[] = [];
  private readonly appTabList: AppTabRecord[] = [];
  private readonly appTabListeners = new Set<(change: FakeAppTabChange) => void>();
  private nextAppTab = 1;
  /** The absolute folder the fake workspace stands for (`FakeHostOptions.workspaceRoot`). */
  readonly workspaceRoot: string;
  private readonly apps: ReadonlyMap<string, FakeApp>;
  private readonly appFolder: string;
  private nextRequestId = 1;
  private readonly agentTabModel: FakeAgentTabs;
  private readonly browserModel: FakeBrowserModel;
  /** Without browser pages, as an older Pomade (`FakeHostOptions.browsers: false`). */
  private readonly withoutBrowsers: boolean;
  /** The app's state folder (`POMADE_APP_STATE`), where `browsers.run` may save. Default `/fake/app-state/<id>`;
   *  `serveFakeHost` sets the one it made. */
  appState: string;
  private readonly requests = new Map<string, { frame: Frame; settle(outcome: { ok: true; value: JsonValue } | { ok: false; error: ErrorPayload }): void }>();

  constructor(options: FakeHostOptions = {}) {
    const parsed = parseManifest(
      options.manifest ?? { id: "fake-app", name: "Fake app", version: "0.0.0", hostApi: HOST_API_VERSION, capabilities: [...CAPABILITIES], browsers: { command: "fake-app-browser" } },
    );
    if (!parsed.ok) throw new Error(`fake host: invalid manifest: ${parsed.errors.map((e) => e.message).join("; ")}`);
    this.manifest = parsed.manifest;
    this.strip = parsed.manifest.strip ?? [];
    this.shortcuts = parsed.manifest.shortcuts ?? [];
    this.pomadeVersion = options.pomadeVersion ?? "0.0.0-fake";
    this.startId = options.startId ?? "fake-start";
    this.themeNow = themeFields(options.theme ?? "light");
    this.hostApi = options.hostApi ?? HOST_API_VERSION;
    this.workspace = new Workspace(options.files ?? {}, options.ignore ?? DEFAULT_IGNORE, options.now ?? Date.now);
    this.groupList = (options.groups ?? []).map((g) => ({ ...g }));
    for (const g of this.groupList) {
      if (g.parent !== undefined && !this.groupList.some((x) => x.id === g.parent)) {
        throw new Error(`fake host: group ${JSON.stringify(g.id)} has an unknown parent ${JSON.stringify(g.parent)}`);
      }
    }
    this.projects = (options.projects ?? []).map((p) => ({ id: p.id, kind: "project", name: p.name, root: controlPath(p.root) }));
    for (const p of options.projects ?? []) {
      if (p.group === undefined) continue;
      if (!this.groupList.some((g) => g.id === p.group)) {
        throw new Error(`fake host: project ${JSON.stringify(p.id)} is in an unknown group ${JSON.stringify(p.group)}`);
      }
      this.projectGroup.set(p.id, p.group);
    }
    for (const p of options.projects ?? []) {
      if (p.icon) this.projectIcons.set(p.id, p.icon);
      this.projectAgents.set(p.id, [...(p.visibleAgents ?? ["*"])]);
      this.projectSettings.set(p.id, structuredClone(p.settings ?? {}));
    }
    this.active = this.findScope(options.activeProject ?? null);
    this.gitRepos = scriptedRepos(options.git ?? []);
    this.apps = new Map(Object.entries(options.apps ?? {}).map(([id, app]) => [id, asFakeApp(app)]));
    this.appFolder = (options.appFolder ?? `/fake/apps/${parsed.manifest.id}`).replace(/\/+$/, "");
    this.workspaceRoot = (options.workspaceRoot ?? "/fake/workspace").replace(/\/+$/, "");
    this.data = {
      workspace: this.workspace,
      emit: (changes) => this.emit(changes),
      project: (id) => {
        if (id === undefined) return { ...this.active };
        if (id === WORKSPACE_PROJECT_ID) return { ...WORKSPACE_SCOPE };
        const project = this.projects.find((p) => p.id === id);
        if (!project) throw new CallError("not-found", `No project ${JSON.stringify(id)}`);
        return { ...project };
      },
      activate: (id) => this.setActiveProject(id === WORKSPACE_PROJECT_ID ? null : id),
      openApp: (projectId, params, bring, callerTabId) => {
        if (params.key !== undefined) this.openKeyedTab(projectId, params.key, params, bring);
        else this.openRoute(projectId, params.route, bring, callerTabId);
      },
      tabKinds: parsed.manifest.tabKinds,
      openedTabs: this.openedTabs,
      reveals: this.reveals,
      openedLinks: this.openedLinks,
      webLinksOpenIn: options.webLinksOpenIn ?? "pomade",
      listProjects: () => listProjects(this.groupList, this.projects, this.projectGroup, this.projectIcons),
      projectAgents: this.projectAgents,
      projectSettings: this.projectSettings,
      projectScopeFolders: this.projectScopeFolders,
      workspaceRoot: this.workspaceRoot,
      projectUpdated: (id, changes) => this.publishProjectUpdated(id, changes),
      symlinkScopes: parsed.manifest.symlinks ?? [],
      pickAnswers: this.pickAnswers,
      pickRequests: this.pickRequests,
      writeFailures: this.writeFailures,
    };
    this.agentTabModel = new FakeAgentTabs(
      {
        workspace: this.workspace,
        workspaceRoot: this.workspaceRoot,
        project: (id) => this.data.project(id),
        groupParent: (id) => {
          const g = this.groupList.find((x) => x.id === id);
          return g === undefined ? undefined : (g.parent ?? null);
        },
        visibleAgents: (id) => (id === WORKSPACE_PROJECT_ID ? ["*"] : (this.projectAgents.get(id) ?? ["*"])),
        appId: parsed.manifest.id,
        activate: (id) => this.data.activate(id),
        publish: (payload) => this.bus.publish("agentTab.changed", structuredClone(payload) as unknown as JsonValue),
        now: options.now ?? Date.now,
      },
      options.roster ?? DEFAULT_FAKE_ROSTER,
      options.sessions ?? [],
      options.agentTabs ?? [],
    );
    this.appState = `/fake/app-state/${parsed.manifest.id}`;
    this.withoutBrowsers = options.browsers === false;
    this.browserModel = new FakeBrowserModel(
      {
        appId: parsed.manifest.id,
        command: parsed.manifest.browsers?.command ?? parsed.manifest.id,
        filesRead: parsed.manifest.capabilities.includes("files.read"),
        startId: this.startId,
        workspace: this.workspace,
        workspaceRoot: this.workspaceRoot,
        appState: () => this.appState,
        project: (id) => this.data.project(id),
        emit: (changes) => this.emit(changes),
        publish: (event, payload) => this.bus.publishTo(this.manifest.id, `browsers.${event}`, structuredClone(payload) as unknown as JsonValue),
        backend: () => [...this.frames].some((f) => f.welcomed && f.target.surface === "backend"),
        inFront: (projectId) => !this.screenShown && this.active.id === projectId,
        activate: (projectId) => this.data.activate(projectId),
        popupShows: (key) => [...this.popupModels].some(([frame, model]) => this.frames.has(frame) && frame.visible && showsBrowser(model, key)),
        dropPopups: (key) => this.dropBrowserPopups(key),
      },
      options.browsers || {},
    );
    for (const [key, value] of Object.entries(options.state ?? {})) {
      const bad = checkStateKey(key) ?? checkStateValue(value);
      if (bad) throw new Error(`fake host: invalid state ${JSON.stringify(key)}: ${bad}`);
      if (value !== null) this.stateMap.set(key, JSON.stringify(value));
    }
  }

  // ── Frames and transports ────────────────────────────────────────────────

  /** Attach a frame opened for `open` (default: a tab from the new-tab menu); `post` delivers host → app messages to it. */
  attach(post: (message: HostToAppMessage) => void, open: FrameOptions = {}): FrameConnection {
    const tab = open.tabId === undefined ? null : (this.appTabList.find((t) => t.tabId === open.tabId) ?? null);
    if (open.tabId !== undefined && !tab) throw new Error(`fake host: no app tab ${JSON.stringify(open.tabId)}`);
    const surface = tab ? "tab" : (open.surface ?? "tab");
    const target =
      surface === "overlay"
        ? resolveOverlayTarget(this.shortcuts, open.shortcut)
        : surface === "screen"
          ? this.screenTarget(open.screen, open.key)
          : resolveFrameTarget(this.strip, surface, tab ? tab.icon : open.icon);
    if (tab) {
      target.route = tab.route;
      if (tab.key !== undefined) target.key = tab.key;
      if (tab.kind !== undefined) target.kind = tab.kind;
    } else if (open.route !== undefined) target.route = open.route;
    else if (surface === "panel" && target.icon !== undefined) target.route = this.panelRoutes.get(target.icon) ?? target.route;
    const frame: Frame = {
      post,
      target,
      onClose: open.onClose,
      onOverlayOpen: open.onOverlayOpen,
      onOverlayResize: open.onOverlayResize,
      hidden: open.hidden === true,
      visible: false,
      welcomed: false,
      serving: false,
      tab,
      watches: new Map(),
      gitWatches: new Map(),
      bus: null,
    };
    this.frames.add(frame);
    tab?.frames.add(frame);
    frame.visible = this.canSee(frame);
    const connection: FrameConnection = {
      receive: (data) => {
        if (this.frames.has(frame)) this.handle(frame, data);
      },
      detach: () => {
        this.frames.delete(frame);
        frame.tab?.frames.delete(frame);
        this.dropRequests(frame);
        this.dropWork(frame);
        this.browserModel.connectionEnded(frame);
        this.browserModel.look();
        frame.watches.clear();
        frame.gitWatches.clear();
        frame.bus?.close();
        frame.bus = null;
      },
      setHidden: (hidden) => {
        this.setFrameHidden(frame, hidden);
      },
      navigate: (route) => {
        if (frame.tab) this.navigateTab(frame.tab, route);
        else this.navigateFrame(frame, route);
      },
    };
    const shortcutHeight = surface === "overlay" ? this.shortcuts.find((s) => s.id === open.shortcut)?.height : undefined;
    return shortcutHeight === undefined ? connection : { ...connection, shortcutHeight };
  }

  /** A new in-memory frame opened for `open` (default: a tab from the new-tab menu): pass it to `connect({ transport })`. Messages are cloned and delivered asynchronously, like postMessage. */
  createTransport(open?: FrameOptions): Transport {
    const listeners = new Set<(data: unknown) => void>();
    const frame = this.attach((message) => {
      const copy = structuredClone(message);
      setTimeout(() => {
        for (const listener of [...listeners]) listener(copy);
      }, 0);
    }, open);
    return {
      send(message) {
        const copy = structuredClone(message);
        setTimeout(() => frame.receive(copy), 0);
      },
      listen(onMessage) {
        listeners.add(onMessage);
        return () => listeners.delete(onMessage);
      },
    };
  }

  /** The default in-memory frame. */
  get transport(): Transport {
    this.defaultTransport ??= this.createTransport();
    return this.defaultTransport;
  }

  // ── Test controls ────────────────────────────────────────────────────────

  /** Create or overwrite a file; emits `create` (with any new parent folders) or `change`. `silent`:
   *  the bytes and the mtime change but no watch hears it — a change the app finds only by reading
   *  (`ifMtime` writes then fail with `changed-on-disk`). */
  writeFile(path: string, content: string, options: { silent?: boolean } = {}): void {
    const changes = this.workspace.writeFile(controlPath(path), content);
    if (options.silent !== true) this.emit(changes);
  }

  /** Script the app's next write to `path` (any `files.write` method naming it; a `move`'s `from`
   *  or `to`, a `delete`'s entry) to fail with the error Pomade gives for `failure`, once it passed
   *  the checks Pomade makes first. Failures queue up, each used once. */
  failNextWrite(path: string, failure: FakeWriteFailure): void {
    this.writeFailures.push({ path: controlPath(path), failure });
  }

  /** Create a symlink at `path` to `target` (both workspace-relative); emits `create`. */
  symlink(path: string, target: string): void {
    this.emit(this.workspace.symlink(controlPath(path), controlPath(target)));
  }

  /** True when `path` is a symlink (what the app's `files.symlink` left on the fake disk). */
  isSymlink(path: string): boolean {
    return this.workspace.isLink(controlPath(path));
  }

  /** Script the user's next picker choice: a workspace-relative folder (for a folder picker) or
   *  file (for a file picker), or `null` to cancel. Answers queue up; with none left a picker is
   *  cancelled. */
  answerPick(path: string | null): void {
    if (path === null) {
      this.pickAnswers.push(null);
      return;
    }
    // An answer outside the workspace stays as given: the picker refuses it like any outside folder.
    const n = normalizeWorkspacePath(path);
    this.pickAnswers.push(n.ok ? n.path : path);
  }

  /** A file's current text — what the app's writes left on the fake disk. */
  readFile(path: string): string {
    const file = this.workspace.file(controlPath(path));
    if (!file) throw new Error(`fake host: no file at ${path}`);
    return file.content;
  }

  /** Delete a file; emits `delete`. */
  deleteFile(path: string): void {
    this.emit(this.workspace.deleteFile(controlPath(path)));
  }

  /** Move a file or folder; emits `rename` (with any new parent folders). */
  rename(from: string, to: string): void {
    this.emit(this.workspace.rename(controlPath(from), controlPath(to)));
  }

  /** Replace the workspace's repos (what Pomade's git state would read next); emits `git.changed` to
   *  every watch whose scope's repos changed. */
  setGitRepos(repos: GitRepoState[]): void {
    this.gitRepos = scriptedRepos(repos);
    this.refreshGitWatches();
  }

  /** Switch the active project (`null` = Workspace); emits `project.changed` when it changes. A screen in front is left. */
  setActiveProject(id: string | null): void {
    const next = this.findScope(id);
    this.leaveScreen();
    if (next.id !== this.active.id) {
      this.active = next;
      this.bus.publish("project.changed", { ...next });
    }
    this.look();
  }

  /** Change Pomade's theme, as the `theme` option names one; emits `theme.changed` when it changes. */
  setTheme(theme: Theme | ThemeInfo): void {
    const next = themeFields(theme);
    if (JSON.stringify(next) === JSON.stringify(this.themeNow)) return;
    this.themeNow = next;
    this.bus.publish("theme.changed", next as unknown as JsonValue);
    for (const cb of [...this.themeListeners]) cb();
  }

  /** Whether Pomade's theme is light or dark now. */
  get theme(): Theme {
    return this.themeNow.theme;
  }

  /** The theme itself; `null` when it was set as `"light"` or `"dark"`. */
  get themeInfo(): ThemeInfo | null {
    return this.themeNow.themeInfo ?? null;
  }

  /** Hear each change of the theme, for a page around the app's frames; returns the stop function. */
  onTheme(callback: () => void): () => void {
    this.themeListeners.add(callback);
    return () => void this.themeListeners.delete(callback);
  }

  /** Rename, move or regroup a project, or change its visible agents or its icon, as the user does in
   *  Pomade; its id stays. Emits `project.renamed` for a new name or folder, `project.updated` for a new
   *  group or agent list and another, alone, for a new icon, and `project.changed` when it is the active project and its name or
   *  folder changed — as Pomade does. `icon: null` takes the icon away. */
  updateProject(
    id: string,
    patch: { name?: string; root?: string; group?: string | null; visibleAgents?: string[]; icon?: ProjectIcon | null },
  ): void {
    const project = this.projects.find((p) => p.id === id);
    if (!project) throw new Error(`fake host: no project ${JSON.stringify(id)}`);
    if (patch.group !== undefined && patch.group !== null && !this.groupList.some((g) => g.id === patch.group)) {
      throw new Error(`fake host: no group ${JSON.stringify(patch.group)}`);
    }
    let agents: string[] | undefined;
    if (patch.visibleAgents !== undefined) {
      const normalized = normalizeVisibleAgents(patch.visibleAgents);
      if (typeof normalized === "string") throw new Error(`fake host: ${normalized}`);
      agents = normalized;
    }
    const previous = { ...project };
    const previousGroup = this.projectGroup.get(id) ?? null;
    const previousAgents = this.projectAgents.get(id) ?? ["*"];
    const previousIcon = JSON.stringify(this.projectIcons.get(id) ?? null);
    if (patch.name !== undefined) project.name = patch.name;
    if (patch.root !== undefined) project.root = controlPath(patch.root);
    if (patch.group === null) this.projectGroup.delete(id);
    else if (patch.group !== undefined) this.projectGroup.set(id, patch.group);
    if (agents !== undefined) this.projectAgents.set(id, agents);
    if (patch.icon === null) this.projectIcons.delete(id);
    else if (patch.icon !== undefined) this.projectIcons.set(id, pickProjectIcon(patch.icon)!);
    // A moved project's git scope follows its new root.
    if (patch.root !== undefined) this.refreshGitWatches();
    const renamed = project.name !== previous.name || project.root !== previous.root;
    if (renamed) this.bus.publish("project.renamed", { project: { ...project }, previous });
    const changes: ProjectChange[] = [];
    if ((this.projectGroup.get(id) ?? null) !== previousGroup) changes.push("group");
    if (agents !== undefined && !sameList(previousAgents, agents)) changes.push("agents");
    if (changes.length > 0) this.publishProjectUpdated(id, changes);
    // An icon change goes alone: an app on an older kit drops it and loses nothing else.
    if (JSON.stringify(this.projectIcons.get(id) ?? null) !== previousIcon) this.publishProjectUpdated(id, ["icon"]);
    if (!renamed || this.active.id !== id) return;
    this.active = { ...project };
    this.bus.publish("project.changed", { ...project });
  }

  /** Remove a project from the workspace, as the user does in Pomade: its group, agents, settings and scope folders
   *  go with it. Emits `project.removed` (the project as it was), then `project.changed` to the
   *  Workspace scope when it was the active project — as Pomade does. */
  removeProject(id: string): void {
    const at = this.projects.findIndex((p) => p.id === id);
    if (at === -1) throw new Error(`fake host: no project ${JSON.stringify(id)}`);
    const [project] = this.projects.splice(at, 1);
    this.projectGroup.delete(id);
    this.projectIcons.delete(id);
    this.projectAgents.delete(id);
    this.projectSettings.delete(id);
    this.projectScopeFolders.delete(id);
    this.refreshGitWatches();
    this.bus.publish("project.removed", { ...project! });
    if (this.active.id !== id) return;
    this.active = { ...WORKSPACE_SCOPE };
    this.bus.publish("project.changed", { ...WORKSPACE_SCOPE });
    this.look();
  }

  /** `project.create` as Pomade serves it: the params (`checkProjectCreateParams`), then the folder on
   *  disk, then the workspace's projects and groups (`projectCreateRefusal`); nothing is written until
   *  all pass. A new folder is created, the project joins its group's end (or Ungrouped's) with every
   *  agent visible, and `project.created` fires; it is not made active. The fake host runs no git: a
   *  request for a repository is recorded in `startedRepos`, and an existing folder inside a scripted
   *  repository (`options.git`) refuses one, as Pomade refuses a folder another repository tracks. */
  private createProjectCall(params: unknown): ProjectCreateResult {
    const checked = checkProjectCreateParams(params);
    if (!checked.ok) throw new CallError(checked.error.code, checked.error.message);
    const { name, groupId, folder } = checked.value;
    const ws = this.workspace;
    if (folder.kind === "new") {
      if (ws.exists(folder.path)) throw new CallError("already-exists", `${JSON.stringify(folder.path)} already exists`);
      for (let dir = parentPath(folder.path); dir !== ""; dir = parentPath(dir)) {
        if (ws.kindOf(dir) === "file") throw new CallError("io-error", `ENOTDIR: ${JSON.stringify(dir)} is a file`);
      }
    } else {
      const kind = ws.kindOf(folder.path);
      if (kind === null) throw new CallError("not-found", `${JSON.stringify(folder.path)} does not exist`);
      if (kind !== "dir") throw new CallError("io-error", `${JSON.stringify(folder.path)} is not a folder`);
      requireAllowedTarget(ws, folder.path);
      if (folder.git && !this.gitRepos.some((r) => r.root === folder.path)) {
        const outer = this.gitRepos.find((r) => r.root === "" || folder.path.startsWith(`${r.root}/`));
        if (outer) {
          throw new CallError(
            "invalid-params",
            `${JSON.stringify(folder.path)} is tracked by the repository ${outer.name}; add it without git`,
          );
        }
      }
    }
    const refusal = projectCreateRefusal(checked.value, {
      projects: this.projects,
      hasGroup: (id) => this.groupList.some((g) => g.id === id),
    });
    if (refusal) throw new CallError(refusal.code, refusal.message);
    if (folder.kind === "new") this.emit(ws.createFolder(folder.path));
    const project: ProjectRef = { id: `created-${++this.nextCreatedProject}`, kind: "project", name, root: folder.path };
    this.projects.push(project);
    if (groupId !== null) this.projectGroup.set(project.id, groupId);
    this.projectAgents.set(project.id, ["*"]);
    this.projectSettings.set(project.id, {});
    if (folder.git) this.startedRepos.push({ root: folder.path, message: firstCommitMessage(name) });
    this.refreshGitWatches();
    this.bus.publish("project.created", { ...project });
    return { project: { ...project } };
  }

  /** `project.updated` to its subscribers; a `settings` change reaches only this app (the fake host's one app). */
  private publishProjectUpdated(id: string, changes: ProjectChange[]): void {
    const project = this.data.listProjects().projects.find((p) => p.id === id);
    if (!project) return;
    const payload = { project, changes } as unknown as JsonValue;
    if (changes.includes("settings")) this.bus.publishTo(this.manifest.id, "project.updated", payload);
    else this.bus.publish("project.updated", payload);
  }

  /** Run several controls and deliver their file changes as one `files.changed` batch per watch. */
  batch(run: () => void): void {
    if (this.batched) {
      run();
      return;
    }
    this.batched = [];
    try {
      run();
    } finally {
      const changes = this.batched;
      this.batched = null;
      this.emit(changes);
    }
  }

  /** Pomade finished restoring its tabs: raise the sticky `pomade.ready` (later subscriptions get it at once). */
  ready(): void {
    this.bus.publishSticky("pomade.ready", { startId: this.startId });
  }

  /** Deliver a bus event to the frames subscribed to it — a platform event (`project.created`, `agentTab.exited`, …)
   *  or another app's (`pomade-runner:run.finished`). */
  emitEvent(name: string, payload: JsonValue): void {
    if (!isBusEventName(name)) throw new Error(`fake host: ${JSON.stringify(name)} is not a platform event or "<appId>:<event>"`);
    const bad = checkEventPayload(payload);
    if (bad) throw new Error(`fake host: ${bad}`);
    this.bus.publish(name, structuredClone(payload));
  }

  /** Another app subscribes to this app's own event `name` (unqualified), as `events.hasSubscribers` and
   *  `events.subscribersChanged` see it; returns its unsubscribe. What it hears lands in `heard`. */
  subscribeAs(appId: string, name: string, heard: JsonValue[] = []): () => void {
    const member = this.bus.open({
      appId,
      deliver: (event, payload) => {
        if (event !== "events.subscribersChanged") heard.push(payload);
      },
    });
    member.subscribe(`${this.manifest.id}:${name}`);
    return () => member.close();
  }

  /** The user clicks a notice the app posted (default: the last one): its action runs as in Pomade —
   *  the tab it opens lands in `openedTabs` and its project becomes active. A notice without an action does nothing. */
  clickNotice(index = this.notices.length - 1): void {
    const notice = this.notices[index];
    if (!notice) throw new Error(`fake host: no notice #${index}`);
    const action = notice.action;
    if (!action) return;
    if (action.kind === "openPage") return this.openOwnPage(action.page, this.noticeProjects[index]);
    const { kind, ...params } = action;
    const methods = { openFile: "tabs.openFile", openTerminal: "tabs.openTerminal", openAttached: "tabs.openAttached", openApp: "tabs.openApp" } as const;
    const method = methods[kind];
    dispatchTabs(this.data, method, { projectId: this.noticeProjects[index], ...params } as Record<string, unknown>);
  }

  /** Open a page of the app itself, a tab in `projectId` unless the page names its project. */
  private openOwnPage(page: AppPage, projectId: string | undefined): void {
    const checked = checkAppPageOf(page, this.manifest);
    if (!checked.ok) throw asCallError(checked.error);
    if ("screen" in checked.value) this.showScreen(checked.value.screen);
    else dispatchTabs(this.data, "tabs.openApp", { projectId, ...checked.value.tab });
  }

  private dropNotice(index: number): void {
    this.notices.splice(index, 1);
    this.noticeProjects.splice(index, 1);
  }

  /** The app's own tabs now, in open order (a snapshot). */
  get appTabs(): FakeAppTab[] {
    return this.appTabList.map(publicTab);
  }

  /** Hear every open, focus and route change of the app's own tabs (`appTabChanges`) as it happens —
   *  a browser harness mounts a frame for an opened tab with `{ tabId }`. Returns the unsubscribe. */
  onAppTab(listener: (change: FakeAppTabChange) => void): () => void {
    this.appTabListeners.add(listener);
    return () => this.appTabListeners.delete(listener);
  }

  /** The user opens the app's tab in a project (default the active one), as Pomade does: from the new-tab
   *  menu (neither `icon` nor `route`), a new main tab at the default view every time; by a strip icon whose
   *  action opens a tab (`icon`), that icon's tab, only focused when open; at a page (`route`: a quick action,
   *  a notice, a shortcut), the tab `tabs.openApp({ route })` goes to. The project becomes active. Returns the tab. */
  openAppTab(open: { projectId?: string; icon?: string; route?: string } = {}): FakeAppTab {
    if (open.icon !== undefined) {
      const icon = this.strip.find((s) => s.id === open.icon);
      if (!icon || icon.action === "panel") throw new Error(`fake host: no strip icon ${JSON.stringify(open.icon)} that opens a tab`);
    }
    const projectId = this.data.project(open.projectId).id;
    if (open.icon !== undefined) return publicTab(this.openIconTab(projectId, open.icon));
    return publicTab(open.route === undefined ? this.addTab({ projectId, route: "" }, "front") : this.openRoute(projectId, open.route, "front"));
  }

  /** The user renames one of the app's tabs: its title is theirs, and `tabs.setTitle` / `tabs.openApp` `title` no longer change it. */
  renameAppTab(tabId: string, title: string): void {
    const tab = this.appTab(tabId);
    tab.title = title;
    tab.renamed = true;
    this.tabChanged("title", tab);
  }

  /** The user picks one of the app's tabs: it comes in front with its project, and is read. */
  focusAppTab(tabId: string): void {
    const tab = this.appTab(tabId);
    this.bringTab(tab, "front");
    this.tabChanged("focus", tab);
  }

  /** The app's tab in front: the active tab of the active project, with no screen over it; `null` when there is none.
   *  The fake host knows the app's own tabs only: a file or a terminal opened beside one leaves it in front. */
  get appTabInFront(): FakeAppTab | null {
    const tab = this.appTabList.find((t) => this.inFront(t));
    return tab ? publicTab(tab) : null;
  }

  /** The user closes one of the app's tabs: it leaves `appTabs` and the frames showing it are closed (`onClose`). */
  closeAppTab(tabId: string): void {
    this.closeTab(this.appTab(tabId));
  }

  /** Pomade's agent tabs now, in tab order (a snapshot). */
  get agentTabs(): AgentTabInfo[] {
    return this.agentTabModel.list();
  }

  /** Every agent tab the app opened (`agentTabs.launch` / `agentTabs.resume`), in order. */
  get openedAgentTabs(): FakeOpenedAgentTab[] {
    return structuredClone(this.agentTabModel.opened);
  }

  /** Every agent tab the app brought to the front (`agentTabs.focus`, or `resume` of a bound session), in order. */
  get focusedAgentTabs(): string[] {
    return [...this.agentTabModel.focused];
  }

  /** Every text `agentTabs.sendText` submitted to an agent, in order: `{ tabId, text }`. */
  get sentAgentTexts(): FakeSentAgentText[] {
    return structuredClone(this.agentTabModel.sent);
  }

  /** Every agent tab the app closed (`agentTabs.close`), in order. */
  get closedAgentTabs(): string[] {
    return [...this.agentTabModel.closed];
  }

  /** Every agent tab whose turn the app interrupted (`agentTabs.interrupt`), in order. */
  get interruptedAgentTabs(): string[] {
    return [...this.agentTabModel.interrupted];
  }

  /** The tab's `agentTabs.interrupt` answers `reason` until set back to `null`: `needs-you` — its agent
   *  waits at a prompt outside a turn (folder trust, consent); `working` — its turn does not end in time.
   *  Nothing changes in the tab. */
  refuseAgentInterrupt(tabId: string, reason: "needs-you" | "working" | null): void {
    this.agentTabModel.refuseInterrupt(tabId, reason);
  }

  /** Pomade restarted and the agent tab's project is not opened since (`true`): the tab waits to come
   *  back, listed `exited` (`agentTab.changed` when it was not). `agentTabs.focus` brings it back as a click
   *  would: its project active, the tab `idle` with `agentTab.changed`; `agentTabs.resume` of its session
   *  brings it back too and returns it, in front unless `background`; `agentTabs.sendText` answers `exited`
   *  and leaves it waiting. `false`: its session ended for good — focus leaves it `exited`, resume opens a new tab. */
  setAgentWaitingToComeBack(tabId: string, waiting: boolean): void {
    this.agentTabModel.setWaitingToComeBack(tabId, waiting);
  }

  /** The person has unsent text in the agent's input box that cannot be set aside (`true`), or it is
   *  gone again: `agentTabs.sendText` and `agentTabs.close` answer `draft` meanwhile. No event, as in Pomade. */
  setAgentDraft(tabId: string, draft: boolean): void {
    this.agentTabModel.setDraft(tabId, draft);
  }

  /** Work the agent's turn started (a shell left running) still goes (`true`), or has ended: while its
   *  agent is idle, `agentTabs.close` answers `working` unless the app passes `endBackgroundWork: true`,
   *  and `agentTabs.interrupt` answers `idle`. No event, as in Pomade (the state stays `idle`). */
  setAgentBackgroundWork(tabId: string, running: boolean): void {
    this.agentTabModel.setBackgroundWork(tabId, running);
  }

  /** The user renames an agent tab: `agentTab.changed` with `titleSource: "user"`. */
  renameAgentTab(tabId: string, title: string): void {
    this.agentTabModel.rename(tabId, title);
  }

  /** Something happened in an agent tab — a session bound, a state change, a move, a turn's end not seen
   *  (`seen: false`) or seen: `agentTab.changed` names what changed, `seen` in an event of its own.
   *  A session change carries `cause` (default `first` for a tab that had none, else `unknown`; always `unknown` for `null`). */
  updateAgentTab(
    tabId: string,
    patch: Partial<Pick<AgentTabInfo, "sessionId" | "state" | "projectId" | "cwd" | "launchedAt" | "seen">>,
    cause?: AgentTabSessionCause,
  ): void {
    this.agentTabModel.update(tabId, patch, cause);
  }

  /** An agent tab closes, or its agent hands the shell back: it leaves the list (`agentTab.changed` with `closed`). */
  closeAgentTab(tabId: string, state: AgentTabState = "exited"): void {
    this.agentTabModel.close(tabId, state);
  }

  /** The agent in a tab the app launched with a prompt in the background did not take input in time:
   *  `agentTab.promptDropped` — the prompt was not handed over. The tab stays as it is. */
  dropAgentPrompt(tabId: string): void {
    const tab = this.agentTabModel.list().find((t) => t.tabId === tabId);
    if (!tab) throw new Error(`fake host: no agent tab ${JSON.stringify(tabId)}`);
    this.bus.publish("agentTab.promptDropped", { tabId, projectId: tab.projectId, agentId: tab.agentId });
  }

  /** The bus event names the app's frames subscribe to now (each once), `project.changed` and `theme.changed` included. */
  get subscriptions(): string[] {
    const names = new Set<string>();
    for (const frame of this.frames) for (const name of frame.bus?.subscriptions() ?? []) names.add(name);
    return [...names].sort();
  }

  /** The agents the backend says are in the middle of work now (`work.report`); `[]` when it is gone. */
  get workingAgents(): WorkingAgent[] {
    return structuredClone(this.work?.agents ?? []);
  }

  /** The reason the app holds the Mac awake for (`power.hold`); `null` when it holds nothing. */
  get powerHold(): string | null {
    return this.hold?.reason ?? null;
  }

  /** The system refuses to hold the Mac awake (`true`) until set back: `power.hold` is `io-error`. A hold that is there stays. */
  refusePowerHold(refuse: boolean): void {
    this.powerHoldRefused = refuse;
  }

  get activeProject(): ProjectRef {
    return { ...this.active };
  }

  /** The badges the app set, by strip icon id; icons without a badge are absent. */
  get badges(): Record<string, FakeBadge> {
    return Object.fromEntries([...this.badgeMap].map(([icon, badge]) => [icon, { ...badge }]));
  }

  /** The numbers the app set on its group row (`groupRow.setCount`), by top-level group id; groups without one are absent. */
  get groupRowCounts(): Record<string, number> {
    return Object.fromEntries(this.groupRowCountMap);
  }

  /** The number the app set on its row under Workspace (`workspaceRow.setCount`); 0 = none. */
  get workspaceRowCount(): number {
    return this.workspaceRowNumber;
  }

  /** Whether the user hid the app's row under Workspace (`workspaceRow.get`). */
  get workspaceRowHidden(): boolean {
    return this.workspaceRowIsHidden;
  }

  /** The user hides the app's row under Workspace (`true`) or shows it again: `workspaceRow.changed` when that
   *  changes anything. Its number stays as set. */
  hideWorkspaceRow(hidden: boolean): void {
    this.declaredWorkspaceRow();
    if (hidden === this.workspaceRowIsHidden) return;
    this.workspaceRowIsHidden = hidden;
    this.bus.publishTo(this.manifest.id, "workspaceRow.changed", { hidden });
  }

  /** The user clicks the app's row under Workspace: its screen opens without a key (`screenOpens`). */
  clickWorkspaceRow(): void {
    const { screen } = this.declaredWorkspaceRow();
    if (this.workspaceRowIsHidden) throw new Error("fake host: the app's row under Workspace is hidden");
    this.showScreen({ screen });
  }

  private declaredWorkspaceRow(): AppWorkspaceRow {
    if (!this.manifest.workspaceRow) throw new Error('fake host: the manifest declares no "workspaceRow"');
    return this.manifest.workspaceRow;
  }

  /** The app's state as stored, key → value (a snapshot; unset keys are absent). */
  get state(): Record<string, JsonValue> {
    return Object.fromEntries([...this.stateMap].map(([key, text]) => [key, JSON.parse(text) as JsonValue]));
  }

  /** The app's browser pages (`browsers.*`): the user around them, the places, the kept sign-ins. */
  get browsers(): FakeBrowsers {
    return this.browserModel;
  }

  // ── Protocol ─────────────────────────────────────────────────────────────

  private findScope(id: string | null): ProjectRef {
    if (id === null) return { ...WORKSPACE_SCOPE };
    const project = this.projects.find((p) => p.id === id);
    if (!project) throw new Error(`fake host: no project ${JSON.stringify(id)}`);
    return { ...project };
  }

  private handle(frame: Frame, data: unknown): void {
    const msg = parseAppMessage(data);
    if (!msg) return;
    switch (msg.type) {
      case "hello":
        this.handshake(frame, msg.hostApi);
        return;
      // Pomade shows a loading frame from then on; the fake host shows its frames at once.
      case "drawn":
        return;
      case "key":
        // A socket client has no keyboard: Pomade ignores its keys.
        if (isSocketSurface(frame.target.surface)) return;
        this.keys.push(msg);
        if (frame.target.surface === "overlay" && isPlainEscape(msg)) frame.onClose?.();
        return;
      case "call":
        this.answer(frame, msg);
        return;
      case "response": {
        const pending = this.requests.get(msg.id);
        if (!pending || pending.frame !== frame) return;
        this.requests.delete(msg.id);
        if (!msg.ok) pending.settle({ ok: false, error: msg.error ?? { code: "app-error", message: "malformed response" } });
        else if (isJsonValue(msg.value)) pending.settle({ ok: true, value: msg.value });
        else pending.settle({ ok: false, error: brokerErrors.notJson(this.manifest.id) });
        return;
      }
    }
  }

  /** A connection's session ended: what it reported and held ends with it. */
  private dropWork(frame: Frame): void {
    if (this.work?.frame === frame) this.work = null;
    if (this.hold?.frame === frame) this.hold = null;
  }

  private handshake(frame: Frame, appHostApi: number): void {
    this.dropWork(frame);
    this.browserModel.connectionEnded(frame);
    frame.watches.clear();
    frame.gitWatches.clear();
    frame.bus?.close();
    frame.bus = null;
    frame.welcomed = false;
    if (appHostApi !== this.hostApi) {
      const reason = appHostApi > this.hostApi ? "needs-newer-pomade" : "app-too-old";
      frame.post({ channel: CHANNEL, type: "reject", reason, hostApi: this.hostApi });
      return;
    }
    frame.welcomed = true;
    if (frame.target.surface === "backend") this.browserModel.backendCame();
    // Every frame hears `project.changed` and `theme.changed` (its welcome carries the project and
    // the theme), subscribed or not; a socket client hears only what it subscribes to.
    frame.bus = this.bus.open(
      {
        appId: this.manifest.id,
        deliver: (name, payload) => frame.post({ channel: CHANNEL, type: "event", name, payload } as HostToAppMessage),
      },
      isSocketSurface(frame.target.surface) ? [] : ["project.changed", "theme.changed"],
    );
    frame.post({
      channel: CHANNEL,
      type: "welcome",
      hostApi: this.hostApi,
      pomadeVersion: this.pomadeVersion,
      appId: this.manifest.id,
      ...frame.target,
      // A screen frame is in no project: it acts in the Workspace scope.
      project: frame.target.surface === "screen" ? { ...WORKSPACE_SCOPE } : { ...this.active },
      ...this.themeNow,
    });
  }

  private answer(frame: Frame, call: IncomingCall): void {
    const fail = (err: unknown): void => {
      if (!(err instanceof CallError)) throw err;
      frame.post({ channel: CHANNEL, type: "result", id: call.id, ok: false, error: { code: err.code, message: err.message } });
    };
    try {
      const value = this.dispatch(frame, call);
      if (value instanceof Promise) {
        value.then((v: unknown) => frame.post({ channel: CHANNEL, type: "result", id: call.id, ok: true, value: v }), fail);
        return;
      }
      frame.post({ channel: CHANNEL, type: "result", id: call.id, ok: true, value });
    } catch (err) {
      fail(err);
    }
  }

  // ── Broker ───────────────────────────────────────────────────────────────

  /** Call the app's own API as another app would (`from`, default the platform) — the request
   *  reaches its server (`api.serve`): the backend when it serves, else the frame that called it last. Rejects with the broker's errors: `app-absent`
   *  when no frame serves, `app-not-responding` on timeout, or the frame's own error. */
  callApi(method: string, params: JsonValue = {}, options: CallApiOptions = {}): Promise<JsonValue> {
    const { from = PLATFORM_CLIENT_ID } = options;
    const client = options.client === undefined ? (from === PLATFORM_CLIENT_ID ? "pomade" : "backend") : options.client;
    return this.route({ from, client }, method, params, options.timeoutMs ?? APP_CALL_TIMEOUT_MS);
  }

  private route({ from, client }: { from: string; client: ClientKind | null }, method: string, params: JsonValue, timeoutMs: number): Promise<JsonValue> {
    const id = this.manifest.id;
    if (!(this.manifest.api ?? []).includes(method)) return Promise.reject(asCallError(brokerErrors.unknownMethod(id, method)));
    // The backend when it serves, else the frame that called `api.serve` last (HOST-API §4 `apps`).
    const servers = [...this.frames].filter((f) => f.serving && f.welcomed).reverse();
    const server = servers.find((f) => f.target.surface === "backend") ?? servers[0];
    if (!server) return Promise.reject(asCallError(brokerErrors.notRunning(id)));
    const requestId = `q${this.nextRequestId++}`;
    return new Promise<JsonValue>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.requests.delete(requestId);
        reject(asCallError(brokerErrors.timeout(id, timeoutMs)));
      }, timeoutMs);
      this.requests.set(requestId, {
        frame: server,
        settle: (outcome) => {
          clearTimeout(timer);
          if (outcome.ok) resolve(outcome.value);
          else reject(asCallError(outcome.error));
        },
      });
      server.post({ channel: CHANNEL, type: "request", id: requestId, from, ...(client !== null ? { client } : {}), method, params: structuredClone(params) });
    });
  }

  /** A frame that goes away fails the requests it was answering. */
  private dropRequests(frame: Frame): void {
    for (const [requestId, pending] of [...this.requests]) {
      if (pending.frame !== frame) continue;
      this.requests.delete(requestId);
      pending.settle({ ok: false, error: brokerErrors.gone(this.manifest.id) });
    }
  }

  /** `apps.call` from the app: its own API (served by a frame), or a scripted other app. */
  private async callApp(frame: Frame, params: Record<string, unknown>): Promise<JsonValue> {
    const parsed = parseAppCall(params);
    if (!parsed.ok) throw asCallError(parsed.error);
    const { app, method, params: callParams, timeoutMs } = parsed.call;
    const own = this.manifest.id;
    const client = clientKindOf(frame.target.surface);
    if (app === own) return this.route({ from: own, client }, method, callParams, timeoutMs);
    if (!(this.manifest.calls ?? []).includes(app)) throw asCallError(brokerErrors.notDeclared(own, app));
    const known = this.apps.get(app);
    if (!known || known.unavailable !== undefined) throw asCallError(brokerErrors.notInstalled(app));
    const target = known.api ?? {};
    if (target === "not-responding") {
      await new Promise((resolve) => setTimeout(resolve, timeoutMs));
      throw asCallError(brokerErrors.timeout(app, timeoutMs));
    }
    const handler = Object.hasOwn(target, method) ? target[method] : undefined;
    if (!handler) throw asCallError(brokerErrors.unknownMethod(app, method));
    try {
      const value = await handler(structuredClone(callParams), { from: own, client });
      if (!isJsonValue(value)) throw asCallError(brokerErrors.notJson(app));
      return structuredClone(value);
    } catch (err) {
      if (err instanceof CallError) throw err;
      if (err instanceof HostError) throw new CallError(err.code, err.message);
      throw new CallError("app-error", err instanceof Error ? err.message : String(err));
    }
  }

  /** `apps.open`: another app's page is recorded, with what Pomade moves (the active project; this app's
   *  screens hidden behind the other's); one of the app's own opens as its own call opens it. */
  private openPage(frame: Frame, params: Record<string, unknown>): Record<string, never> {
    const parsed = parseAppOpen(params);
    if (!parsed.ok) throw asCallError(parsed.error);
    const { app } = parsed;
    const own = app === this.manifest.id;
    const other = this.apps.get(app);
    if (!own && !other) throw asCallError(brokerErrors.notInstalled(app));
    if (!own && other?.unavailable !== undefined) throw asCallError(brokerErrors.unavailable(app, other.unavailable));
    const { tabKinds, screens } = own ? this.manifest : (other ?? {});
    const checked = checkAppPageOf(parsed.page, { id: app, tabKinds, screens });
    if (!checked.ok) throw asCallError(checked.error);
    if (!frame.visible) throw new CallError("invalid-params", "apps.open needs a visible frame: an active tab, the shown panel, the overlay or the shown screen");
    if ("tab" in checked.value) {
      const { projectId: named, ...rest } = checked.value.tab;
      const projectId = this.data.project(named ?? (inNoProject(frame.target.surface) ? WORKSPACE_PROJECT_ID : undefined)).id;
      const tab = { ...rest, projectId };
      this.openedPages.push({ app, page: { tab } });
      if (own) dispatchTabs(this.data, "tabs.openApp", tab);
      else this.data.activate(projectId);
      return {};
    }
    const { screen } = checked.value;
    this.openedPages.push({ app, page: { screen } });
    if (own) this.showScreen(screen);
    else this.bringScreen(() => false);
    return {};
  }

  /** One screen is in front: its frames are shown (at `route`), the app's other screen frames hidden. */
  private showScreen({ screen, key, route }: CheckedOpenScreenParams): void {
    this.screenOpens.push({ screen, ...(key !== undefined ? { key } : {}), ...(route !== undefined ? { route } : {}) });
    const mine = ({ target }: Frame): boolean => target.screen === screen && target.key === key;
    this.bringScreen(mine);
    if (route === undefined) return;
    for (const frame of this.frames) if (frame.target.surface === "screen" && mine(frame)) this.navigateFrame(frame, route);
  }

  /** A screen comes in front: of the app's screen frames only those of that screen show. */
  private bringScreen(mine: (frame: Frame) => boolean): void {
    this.screenShown = true;
    for (const frame of this.frames) if (frame.target.surface === "screen") frame.hidden = !mine(frame);
    this.look();
  }

  /** The project comes back in front of the screen shown, if any. `look` tells the frames. */
  private leaveScreen(): void {
    if (!this.screenShown) return;
    this.screenShown = false;
    for (const frame of this.frames) if (frame.target.surface === "screen") frame.hidden = true;
  }

  private dispatch(frame: Frame, call: IncomingCall): unknown {
    if (!frame.welcomed) throw new CallError("not-ready", "call before welcome");
    const { method } = call;
    if (!isMethod(method) || (this.withoutBrowsers && needsBrowsers(method))) throw new CallError("unknown-method", `no method ${JSON.stringify(method)} in Host API v${this.hostApi}`);
    if (isSocketSurface(frame.target.surface) && FRAME_ONLY_METHODS.includes(method)) {
      throw new CallError("capability-denied", `${method} needs an app frame; a backend or a command cannot call it`);
    }
    if (frame.target.surface !== "backend" && BACKEND_ONLY_METHODS.includes(method)) {
      throw new CallError("capability-denied", `${method} is for the app's backend; a frame or a command cannot call it`);
    }
    const capability = METHOD_CAPABILITY[method];
    if (capability && !(this.manifest.capabilities as readonly string[]).includes(capability)) {
      throw new CallError("capability-denied", `${method} needs the "${capability}" capability`);
    }
    if (needsBrowsers(method) && !this.manifest.browsers) throw new CallError("capability-denied", NO_BROWSERS);
    // A socket client and a screen frame are in no project: where a call's project is optional, it is the Workspace scope.
    const scoped =
      inNoProject(frame.target.surface) && WORKSPACE_DEFAULT_METHODS.includes(method) ? withWorkspaceDefault(call.params) : call.params;
    const params = paramsObject(scoped);
    switch (method) {
      case "host.info":
        return {
          pomadeVersion: this.pomadeVersion,
          hostApi: this.hostApi,
          appId: this.manifest.id,
          startId: this.startId,
          ...frame.target,
          skills: (this.manifest.skills ?? []).map((k) => ({ name: k.name, path: `${this.appFolder}/${k.path}` })),
          ...(isSocketSurface(frame.target.surface) ? {} : { visible: frame.visible }),
        };
      case "project.getActive":
        return { ...this.active };
      case "files.readFolder": {
        const path = stringParam(params, "path");
        const recursive = booleanParam(params, "recursive");
        const frontmatter = booleanParam(params, "frontmatter");
        const folder = this.existing(path);
        if (this.workspace.kindOf(folder) !== "dir") throw new CallError("io-error", `ENOTDIR: not a directory, scandir '${folder}'`);
        return { entries: this.workspace.list(folder, recursive, frontmatter) };
      }
      case "files.watch": {
        const path = stringParam(params, "path");
        const recursive = booleanParam(params, "recursive");
        const watchId = `w${this.nextWatchId++}`;
        frame.watches.set(watchId, { path: this.existing(path), recursive });
        return { watchId };
      }
      case "files.unwatch":
        frame.watches.delete(stringParam(params, "watchId"));
        return {};
      case "strip.setBadge": {
        const { icon, count } = params;
        if (typeof icon !== "string") throw new CallError("invalid-params", '"icon" must be a strip icon id');
        if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
          throw new CallError("invalid-params", '"count" must be a non-negative integer');
        }
        const urgent = booleanParam(params, "urgent");
        const waiting = booleanParam(params, "waiting") && !urgent;
        if (!this.strip.some((s) => s.id === icon)) {
          throw new CallError("invalid-params", `No strip icon ${JSON.stringify(icon)} in the manifest`);
        }
        if (count === 0) this.badgeMap.delete(icon);
        else this.badgeMap.set(icon, { count, urgent, ...(waiting ? { waiting } : {}) });
        return {};
      }
      case "groupRow.setCount": {
        const checked = checkSetGroupRowCountParams(params, this.manifest.groupRow);
        if (!checked.ok) throw new CallError(checked.code, checked.message);
        const { groupId, count } = checked.value;
        const problem = groupRowGroupProblem(groupId, (id) => {
          const g = this.groupList.find((x) => x.id === id);
          return g === undefined ? undefined : (g.parent ?? null);
        });
        if (problem) throw new CallError(problem.code, problem.message);
        if (count === 0) this.groupRowCountMap.delete(groupId);
        else this.groupRowCountMap.set(groupId, count);
        return {};
      }
      case "workspaceRow.setCount": {
        const checked = checkSetWorkspaceRowCountParams(params, this.manifest.workspaceRow);
        if (!checked.ok) throw new CallError(checked.code, checked.message);
        this.workspaceRowNumber = checked.value.count;
        return {};
      }
      case "workspaceRow.get": {
        const problem = workspaceRowProblem(this.manifest.workspaceRow);
        if (problem) throw new CallError(problem.code, problem.message);
        return { hidden: this.workspaceRowIsHidden };
      }
      case "work.report": {
        const checked = checkWorkReport(params);
        if (!checked.ok) throw new CallError("invalid-params", checked.message);
        this.work = { frame, agents: checked.value.agents };
        return {};
      }
      case "power.hold": {
        const checked = checkPowerHold(params);
        if (!checked.ok) throw new CallError("invalid-params", checked.message);
        if (this.hold === null && this.powerHoldRefused) throw new CallError("io-error", "the system refused to keep the Mac awake");
        this.hold = { frame, reason: checked.value.reason };
        return {};
      }
      case "power.release":
        this.hold = null;
        return {};
      case "files.readFile":
      case "files.create":
      case "files.write":
      case "files.setBody":
      case "files.setField":
      case "files.removeField":
      case "files.setKeyLines":
      case "files.move":
      case "files.delete":
        return dispatchFileWrite(this.data, method, params);
      case "files.reveal":
        return dispatchReveal(this.data, params);
      case "tabs.openFile":
      case "tabs.openTerminal":
      case "tabs.openAttached":
      case "tabs.openLink":
      case "tabs.openApp":
        return dispatchTabs(this.data, method, params, frame.tab ?? undefined);
      case "browsers.take":
      case "browsers.useSignIn":
        if (!frame.visible) throw new CallError("invalid-params", `${method} needs a visible frame: an active tab, the shown panel, the overlay or the shown screen`);
        return this.browserModel.dispatch(frame, method, params, (key) => this.showBrowser(frame, key));
      case "browsers.run":
      case "browsers.request":
      case "browsers.turn":
      case "browsers.stop":
      case "browsers.close":
      case "browsers.heard":
      case "browsers.list":
      case "browsers.get":
      case "tabs.openBrowser":
        return this.browserModel.dispatch(frame, method, params, () => undefined);
      case "project.list":
      case "project.getSettings":
      case "project.setSettings":
      case "project.getAgents":
      case "project.setAgents":
      case "project.getScopeFolders":
      case "project.addScopeFolder":
      case "project.removeScopeFolder":
      case "project.activate":
        return dispatchProjects(this.data, method, params);
      case "project.create":
        return this.createProjectCall(params);
      case "files.symlink":
      case "files.removeSymlink":
        return dispatchSymlinks(this.data, method, params);
      case "files.pickFolder":
      case "files.pickFile":
        return dispatchPick(this.data, method, params);
      case "files.findByName":
        return dispatchFindByName(this.data, params);
      case "state.get": {
        const bad = checkStateKey(params.key);
        if (bad) throw new CallError("invalid-params", bad);
        const text = this.stateMap.get(params.key as string);
        return { value: text === undefined ? null : (JSON.parse(text) as JsonValue) };
      }
      case "state.set": {
        const bad = checkStateKey(params.key) ?? checkStateValue(params.value);
        if (bad) throw new CallError("invalid-params", bad);
        const key = params.key as string;
        const value = params.value as JsonValue;
        if (value === null) this.stateMap.delete(key);
        else this.stateMap.set(key, JSON.stringify(value));
        for (const other of this.frames) {
          if (other === frame || !other.welcomed) continue;
          other.post({ channel: CHANNEL, type: "event", name: "state.changed", payload: { key, value: structuredClone(value) } });
        }
        return {};
      }
      case "overlay.open": {
        if (frame.target.surface === "overlay") throw new CallError("invalid-params", "overlay.open is for a tab or a panel frame; an overlay is already open");
        if (!frame.visible) throw new CallError("invalid-params", "overlay.open needs a visible frame: an active tab or the shown panel");
        const route = params.route === undefined ? "" : stringParam(params, "route");
        const heightProblem = params.height === undefined ? null : checkOverlayHeight(params.height);
        if (heightProblem) throw new CallError("invalid-params", heightProblem);
        const anchorProblem = params.anchor === undefined ? null : checkOverlayAnchor(params.anchor);
        if (anchorProblem) throw new CallError("invalid-params", anchorProblem);
        const opened: FakeOpenedOverlay = {
          route,
          ...(params.height !== undefined ? { height: params.height as number } : {}),
          anchor: (params.anchor as OverlayAnchor | undefined) ?? "center",
        };
        this.overlays.push(opened);
        // After the result is posted, like Pomade: the caller hears its answer, then the overlay opens.
        const onOpen = frame.onOverlayOpen;
        if (onOpen) setTimeout(() => onOpen({ ...opened }), 0);
        return {};
      }
      case "panel.show": {
        const checked = checkShowPanelParams(params);
        if (!checked.ok) throw new CallError("invalid-params", checked.message);
        const { icon, route } = checked.value;
        const shown = panelShowIcon(this.strip, icon);
        if (!shown) throw new CallError("not-found", panelShowNotFound(icon));
        if (route !== undefined) this.panelRoutes.set(shown.id, route);
        this.panelShows.push({ icon: shown.id, ...(route !== undefined ? { route } : {}) });
        // The side panel shows one panel, with no screen over it: this icon's frames are shown (at `route`), the app's
        // other panel frames hidden.
        this.leaveScreen();
        for (const other of this.frames) {
          if (other.target.surface !== "panel" || other.tab) continue;
          const mine = other.target.icon === shown.id;
          this.setFrameHidden(other, !mine);
          if (mine && route !== undefined) this.navigateFrame(other, route);
        }
        this.look();
        return {};
      }
      case "pictures.show": {
        if (frame.target.surface === "overlay") throw new CallError("invalid-params", "pictures.show is for a tab or a panel frame");
        if (!frame.visible) throw new CallError("invalid-params", "pictures.show needs a visible frame: an active tab or the shown panel");
        const checked = checkShowPictures(params);
        if (!checked.ok) throw new CallError(checked.error.code, checked.error.message);
        for (const path of checked.value.paths) {
          requireAllowedTarget(this.workspace, path);
          if (this.workspace.kindOf(path) === "dir") throw new CallError("io-error", `${JSON.stringify(path)} is not a file`);
        }
        this.pictureShows.push(checked.value);
        return {};
      }
      case "overlay.resize": {
        if (frame.target.surface !== "overlay") throw new CallError("invalid-params", "overlay.resize is only for an overlay frame");
        const problem = checkOverlayHeight(params.height);
        if (problem) throw new CallError("invalid-params", problem);
        this.overlayResizes.push(params.height as number);
        frame.onOverlayResize?.(params.height as number);
        return {};
      }
      case "tabs.setRoute": {
        if (frame.target.surface !== "tab") throw new CallError("invalid-params", "tabs.setRoute is only for a tab frame");
        const bad = checkTabRoute(params.route);
        if (bad) throw new CallError("invalid-params", bad);
        this.recordRoute(frame, params.route as string);
        return {};
      }
      case "tabs.setTitle": {
        if (frame.target.surface !== "tab") throw new CallError("invalid-params", "tabs.setTitle is only for a tab frame");
        const bad = checkTabTitle(params.title);
        if (bad) throw new CallError("invalid-params", bad);
        const tab = frame.tab;
        if (tab && !tab.renamed) {
          const title = (params.title as string).trim();
          if (tab.title !== title) {
            tab.title = title;
            tab.appTitled = true;
            this.tabChanged("title", tab);
          }
        }
        return {};
      }
      case "tabs.update": {
        const checked = checkUpdateAppTab(params);
        if (!checked.ok) throw new CallError("invalid-params", checked.message);
        this.updateTab(this.data.project(checked.value.projectId ?? frame.tab?.projectId).id, checked.value);
        return {};
      }
      case "tabs.close": {
        if (frame.target.surface !== "tab") throw new CallError("invalid-params", "tabs.close is only for a tab frame");
        const tab = frame.tab;
        // After the result is posted, like Pomade: the frame hears its answer, then its tab goes away.
        setTimeout(() => {
          if (tab) {
            if (this.appTabList.includes(tab)) this.closeTab(tab);
          } else frame.onClose?.();
        }, 0);
        return {};
      }
      case "overlay.close":
        if (frame.target.surface !== "overlay") throw new CallError("invalid-params", "overlay.close is only for an overlay frame");
        // After the result is posted, like Pomade: the frame hears its answer, then goes away.
        if (frame.onClose) setTimeout(frame.onClose, 0);
        return {};
      case "git.getState":
        return { repos: this.gitScope(this.gitProjectParam(params)) };
      case "git.watch": {
        const projectId = this.gitProjectParam(params);
        const watchId = `w${this.nextWatchId++}`;
        frame.gitWatches.set(watchId, { ...(projectId !== undefined ? { projectId } : {}), seen: JSON.stringify(this.gitScope(projectId)) });
        return { watchId };
      }
      case "git.unwatch":
        frame.gitWatches.delete(stringParam(params, "watchId"));
        return {};
      case "git.reveal": {
        const path = stringParam(params, "path");
        if (!path.startsWith("/")) throw new CallError("invalid-params", '"path" must be an absolute path');
        if (params.projectId !== undefined) stringParam(params, "projectId");
        const project = this.data.project(params.projectId as string | undefined);
        const repo = repoAt(this.gitRepos, path);
        if (!repo) throw new CallError("not-found", `No repository at ${JSON.stringify(path)}`);
        const inScope = project.id === WORKSPACE_PROJECT_ID || this.gitScope(project.id).some((r) => r.root === repo.root);
        const shown = inScope ? project.id : WORKSPACE_PROJECT_ID;
        this.data.activate(shown);
        this.gitReveals.push({ projectId: shown, path });
        return {};
      }
      case "events.publish": {
        const p = checkPublish(this.manifest.events, params);
        if (!p.ok) throw new CallError(p.error.code, p.error.message);
        this.published.push({ name: p.name, payload: structuredClone(p.payload) });
        frame.bus?.publish(p.name, structuredClone(p.payload));
        return {};
      }
      case "events.subscribe": {
        const p = checkSubscribe(this.manifest.events, params);
        if (!p.ok) throw new CallError(p.error.code, p.error.message);
        // A sticky event (`pomade.ready`) follows the result, as in Pomade.
        frame.bus?.subscribe(p.name, (deliver) => setTimeout(deliver, 0));
        return {};
      }
      case "events.unsubscribe": {
        const p = checkUnsubscribe(params);
        if (!p.ok) throw new CallError(p.error.code, p.error.message);
        frame.bus?.unsubscribe(p.name);
        return {};
      }
      case "notices.post": {
        const n = checkNotice(params);
        if (!n.ok) throw new CallError(n.error.code, n.error.message);
        const needs = noticeActionCapability(n.value.action);
        if (needs && !this.manifest.capabilities.includes(needs)) {
          throw new CallError("capability-denied", `a notice that opens a tab needs the "${needs}" capability`);
        }
        const { key } = n.value;
        const at = key === undefined ? -1 : this.notices.findIndex((x) => x.key === key);
        if (at >= 0) {
          if (sameNoticeContent(this.notices[at]!, n.value)) return {};
          this.dropNotice(at);
        }
        this.notices.push(structuredClone(n.value));
        this.noticeProjects.push(inNoProject(frame.target.surface) ? WORKSPACE_PROJECT_ID : (frame.tab?.projectId ?? this.active.id));
        return {};
      }
      case "notices.withdraw": {
        const w = checkWithdrawNotice(params);
        if (!w.ok) throw new CallError(w.error.code, w.error.message);
        const at = this.notices.findIndex((x) => x.key === w.value.key);
        if (at >= 0) this.dropNotice(at);
        return {};
      }
      case "events.hasSubscribers": {
        const p = checkHasSubscribers(this.manifest.events, params);
        if (!p.ok) throw new CallError(p.error.code, p.error.message);
        return { subscribed: this.bus.count(`${this.manifest.id}:${p.name}`) > 0 };
      }
      case "apps.call":
        return this.callApp(frame, params);
      case "apps.open":
        return this.openPage(frame, params);
      case "agents.liveIn":
        // An app is never the platform: the capability check above refused it.
        throw new CallError("capability-denied", "agents.liveIn is for Pomade's own commands");
      case "agentTabs.list":
      case "agentTabs.setTitle":
      case "agentTabs.focus":
      case "agentTabs.launch":
      case "agentTabs.resume":
      case "agentTabs.sendText":
      case "agentTabs.close":
      case "agentTabs.interrupt":
        return this.agentTabModel.dispatch(method, scoped);
      case "screen.open": {
        if (!frame.visible) throw new CallError("invalid-params", "screen.open needs a visible frame: an active tab, the shown panel, the overlay or the shown screen");
        const checked = checkOpenScreenParams(params, this.manifest.screens);
        if (!checked.ok) throw new CallError(checked.code, checked.message);
        this.showScreen(checked.value);
        return {};
      }
      case "popups.get":
      case "popups.open":
      case "popups.close":
      case "popups.arrange":
      case "popups.forget":
        return this.servePopups(frame, method, params);
      case "screen.close":
        if (frame.target.surface !== "screen") throw new CallError("invalid-params", "screen.close is only for a screen frame");
        // After the result is posted, like Pomade: the frame hears its answer, then goes away; the project comes back
        // when it was in front.
        setTimeout(() => {
          if (frame.visible) this.leaveScreen();
          this.look();
          frame.onClose?.();
        }, 0);
        return {};
      case "api.serve": {
        const methods = this.manifest.api ?? [];
        if (methods.length === 0) throw new CallError("capability-denied", 'The manifest declares no "api"');
        frame.serving = true;
        return { methods: [...methods] };
      }
    }
  }

  // ── App tabs ─────────────────────────────────────────────────────────────

  /** The strip icon whose tab renders `route` (action `tab` or `both`), if any. */
  private iconForRoute(route: string): string | undefined {
    return this.strip.find((s) => s.action !== "panel" && s.route === route)?.id;
  }

  /** The one of `among` (one project's tabs) that was in front last; with none that ever was, the last opened. */
  private usedLast(among: readonly AppTabRecord[]): AppTabRecord | undefined {
    for (const id of [...this.tabHistory].reverse()) {
      const tab = among.find((t) => t.tabId === id);
      if (tab) return tab;
    }
    return among.at(-1);
  }

  /** Bring the app's tab for `route` in front as far as `bring` says, navigated there when needed, or open one
   *  — `tabs.openApp` without a `key` (HOST-API §4 "Own tab"). In this order: a tab of any kind that shows the
   *  route, the one used last; the own tab of the view at `route` (manifest `tabViews[].tab`); the own tab of the strip
   *  icon at `route`; the calling tab when it is a main one; the main tab used last; a new main tab. */
  private openRoute(projectId: string, route: string, bring: BringTab, callerTabId?: string): AppTabRecord {
    const tabs = this.appTabList.filter((t) => t.projectId === projectId);
    const showing = this.usedLast(tabs.filter((t) => t.route === route));
    if (showing) return this.bringOpenTab(showing, undefined, bring);
    const own = ownTabForRoute(this.manifest.tabViews, route);
    if (own) return this.openKeyedTab(projectId, own.key, { ...own, route }, bring);
    const icon = this.iconForRoute(route);
    const main = tabs.filter((t) => t.icon === undefined && t.key === undefined);
    const tab = icon === undefined ? (main.find((t) => t.tabId === callerTabId) ?? this.usedLast(main)) : tabs.find((t) => t.icon === icon);
    if (tab) return this.bringOpenTab(tab, route, bring);
    return this.addTab({ projectId, ...(icon !== undefined ? { icon } : {}), route }, bring);
  }

  /** A click on a strip icon whose action opens a tab: the icon's tab is focused and stays where the app is, or opens. */
  private openIconTab(projectId: string, icon: string): AppTabRecord {
    const tab = this.appTabList.find((t) => t.projectId === projectId && t.icon === icon);
    if (tab) return this.bringOpenTab(tab, undefined, "front");
    return this.addTab({ projectId, icon, route: this.strip.find((s) => s.id === icon)?.route ?? "" }, "front");
  }

  private addTab(open: Omit<AppTabRecord, "tabId" | "frames">, bring: BringTab): AppTabRecord {
    const tab: AppTabRecord = { tabId: `app-tab-${this.nextAppTab++}`, ...open, frames: new Set() };
    this.appTabList.push(tab);
    this.bringTab(tab, bring);
    this.tabChanged("open", tab);
    return tab;
  }

  /** Bring an open tab in front as far as `bring` says, navigated to `route` and retitled when given. */
  private bringOpenTab(tab: AppTabRecord, route: string | undefined, bring: BringTab, title?: string): AppTabRecord {
    const changes: FakeAppTabChange["change"][] = [];
    if (route !== undefined && tab.route !== route) {
      tab.route = route;
      changes.push("route");
    }
    if (title !== undefined && !tab.renamed && tab.title !== title) {
      tab.title = title;
      tab.appTitled = true;
      changes.push("title");
    }
    if (bring !== "background") changes.push("focus");
    this.bringTab(tab, bring);
    for (const change of changes) {
      if (change === "route") for (const frame of tab.frames) this.navigateFrame(frame, tab.route);
      this.tabChanged(change, tab);
    }
    return tab;
  }

  /** Open or focus the app's keyed tab for `key` in `projectId`, as Pomade does: a new one at `route`, titled
   *  `title`, else its kind's title, else the app's name; an open one navigated to `route` and retitled to
   *  `title` (unless the user renamed it). The tab and its project come in front as far as `bring` says. */
  private openKeyedTab(projectId: string, key: string, params: CheckedOpenAppParams, bring: BringTab): AppTabRecord {
    const tab = this.appTabList.find((t) => t.projectId === projectId && t.key === key);
    if (tab) return this.bringOpenTab(tab, params.route, bring, params.title);
    const kind = params.kind === undefined ? undefined : this.manifest.tabKinds?.[params.kind];
    return this.addTab(
      {
        projectId,
        route: params.route,
        key,
        ...(params.kind !== undefined ? { kind: params.kind } : {}),
        title: params.title ?? kind?.title ?? this.manifest.name.trim(),
        appTitled: params.title !== undefined,
      },
      bring,
    );
  }

  /** The tab comes in front as far as `bring` says. In a project that is not in front and has no active tab, one in the
   *  background becomes the active one there. */
  private bringTab(tab: AppTabRecord, bring: BringTab): void {
    const { projectId } = tab;
    if (bring !== "background" || (projectId !== this.active.id && !this.activeTabs.has(projectId))) {
      this.setActiveTab(tab);
      this.browserModel.tabLeftFront(projectId);
    }
    // The change that brings it in front says that it is read.
    if (bring === "front" || this.inFront(tab)) delete tab.unread;
    if (bring === "front") this.setActiveProject(projectId === WORKSPACE_PROJECT_ID ? null : projectId);
    else this.look();
  }

  private setActiveTab({ projectId, tabId }: AppTabRecord): void {
    this.activeTabs.set(projectId, tabId);
    this.tabHistory = [...this.tabHistory.filter((id) => id !== tabId), tabId];
  }

  private inFront(tab: AppTabRecord): boolean {
    return !this.screenShown && tab.projectId === this.active.id && this.activeTabs.get(tab.projectId) === tab.tabId;
  }

  /** `tabs.update`: the keyed tab's title, state, unread mark and `quiet`, each only when given. The tab in front is
   *  never unread, whether a frame shows it or not. */
  private updateTab(projectId: string, { key, title, state, unread, quiet }: UpdateAppTabParams): void {
    const tab = this.appTabList.find((t) => t.projectId === projectId && t.key === key);
    if (!tab) throw new CallError("not-found", `No open tab with key ${JSON.stringify(key)} in project ${JSON.stringify(projectId)}`);
    const before = JSON.stringify([tab.state, tab.unread, tab.quiet]);
    if (state === null) delete tab.state;
    else if (state !== undefined) tab.state = state;
    if (unread === false) delete tab.unread;
    else if (unread === true && !this.inFront(tab)) tab.unread = true;
    if (quiet === false) delete tab.quiet;
    else if (quiet === true) tab.quiet = true;
    if (title !== undefined && !tab.renamed && tab.title !== title) {
      tab.title = title;
      tab.appTitled = true;
      this.tabChanged("title", tab);
    }
    if (JSON.stringify([tab.state, tab.unread, tab.quiet]) !== before) this.tabChanged("update", tab);
  }

  private appTab(tabId: string): AppTabRecord {
    const tab = this.appTabList.find((t) => t.tabId === tabId);
    if (!tab) throw new Error(`fake host: no app tab ${JSON.stringify(tabId)}`);
    return tab;
  }

  private closeTab(tab: AppTabRecord): void {
    this.appTabList.splice(this.appTabList.indexOf(tab), 1);
    this.tabHistory = this.tabHistory.filter((id) => id !== tab.tabId);
    if (this.activeTabs.get(tab.projectId) === tab.tabId) {
      const next = this.usedLast(this.appTabList.filter((t) => t.projectId === tab.projectId));
      if (next) this.setActiveTab(next);
      else this.activeTabs.delete(tab.projectId);
    }
    this.tabChanged("close", tab);
    this.look();
    for (const frame of [...tab.frames]) frame.onClose?.();
  }

  /** `tabs.setRoute`: the frame navigated by itself — its route (and its app tab's) is recorded with no
   *  `route.changed` back to it; another frame showing the same tab is navigated there. */
  private recordRoute(frame: Frame, route: string): void {
    frame.target.route = route;
    const tab = frame.tab;
    if (!tab || tab.route === route) return;
    tab.route = route;
    for (const other of tab.frames) if (other !== frame) this.navigateFrame(other, route);
    this.tabChanged("route", tab);
  }

  /** Navigate an app tab and every frame showing it. */
  private navigateTab(tab: AppTabRecord, route: string): void {
    if (route === tab.route) return;
    tab.route = route;
    for (const frame of tab.frames) this.navigateFrame(frame, route);
    this.tabChanged("route", tab);
  }

  /** The popups over the screen frame with `key` (absent: the unkeyed one), as the app hears them. */
  screenPopups(key?: string): PopupsState {
    const frame = this.screenFrame(key);
    return this.popupsOf(frame);
  }

  /** The user closes a popup over the screen frame with `key` — its ×, Esc in a file — or, with no `item`, all of them
   *  (a click on "Clear" is the app's own): the frame hears `popups.changed`. */
  closePopup(item?: PopupMain, key?: string): void {
    const frame = this.screenFrame(key);
    this.setPopups(frame, closePopups(this.popupModels.get(frame) ?? emptyPopups(), item ? { item } : {}));
  }

  /** The user clicks "Open in project" in the header of the view `viewKey`, over the screen frame with `key`: its
   *  `page` opens, a tab without a project in the Workspace scope. Throws when that view does not show or has no page. */
  openPopupPage(viewKey: string, key?: string): void {
    const state = this.popupsOf(this.screenFrame(key));
    const shows = state.views.some((v) => v.key === viewKey);
    const view = [state.main, ...state.beside].find((i): i is PopupView => i?.kind === "view" && i.key === viewKey);
    if (!shows || !view) throw new Error(`fake host: no view ${JSON.stringify(viewKey)} shows`);
    if (!view.page) throw new Error(`fake host: the view ${JSON.stringify(viewKey)} has no page to open`);
    this.openOwnPage(view.page, WORKSPACE_PROJECT_ID);
  }

  private screenFrame(key: string | undefined): Frame {
    const frame = [...this.frames].find((f) => f.target.surface === "screen" && f.target.key === key);
    if (!frame) throw new Error(`No screen frame${key === undefined ? "" : ` with key ${JSON.stringify(key)}`} is attached`);
    return frame;
  }

  private popupsOf(frame: Frame): PopupsState {
    return popupsState(this.popupModels.get(frame) ?? emptyPopups(), this.popupFrameSize.width, this.popupFrameSize.height);
  }

  /** The popups change: the frame hears `popups.changed` (also for its own call, after its result). */
  private setPopups(frame: Frame, model: PopupsModel): PopupsState {
    const before = this.popupModels.get(frame);
    this.popupModels.set(frame, model);
    const state = this.popupsOf(frame);
    if (model !== before) {
      setTimeout(() => frame.post({ channel: CHANNEL, type: "event", name: "popups.changed", payload: state }), 0);
      this.browserModel.look();
    }
    return state;
  }

  /** The page of a browser in front of the user: over a screen beside the main popup, or as the main one; from any
   *  other frame as a tab. */
  private showBrowser(frame: Frame, key: string): void {
    if (frame.target.surface !== "screen") return this.browserModel.showTab(key, true);
    const model = this.popupModels.get(frame) ?? emptyPopups();
    const item = { kind: "browser", key } as const;
    const isMain = model.main === null || (model.main.kind === "browser" && model.main.key === key);
    const next = openPopups(model, isMain ? { main: item } : { beside: item });
    if (next.ok) this.setPopups(frame, next.model);
  }

  private dropBrowserPopups(key: string): void {
    for (const [frame, model] of [...this.popupModels]) {
      const holds = (i: PopupMain | null): boolean => i?.kind === "browser" && i.key === key;
      const kept = [...model.kept].some(([main, { beside }]) => main === `browser:${key}` || beside.some(holds));
      if (kept || holds(model.main) || model.beside.some(holds)) this.setPopups(frame, dropPopupItem(model, { kind: "browser", key }));
    }
  }

  private servePopups(frame: Frame, method: "popups.get" | "popups.open" | "popups.close" | "popups.arrange" | "popups.forget", params: unknown): PopupsState {
    if (frame.target.surface !== "screen") throw new CallError("invalid-params", `${method} is only for a screen frame`);
    const model = this.popupModels.get(frame) ?? emptyPopups();
    const refuse = (r: { ok: false; error: ErrorPayload }): never => {
      throw new CallError(r.error.code, r.error.message);
    };
    switch (method) {
      case "popups.get":
        return this.popupsOf(frame);
      case "popups.open": {
        const p = checkOpenPopups(params);
        if (!p.ok) return refuse(p);
        for (const item of [p.value.main, p.value.beside]) {
          if (item?.kind === "terminal" && !this.agentTabModel.list().some((t) => t.tabId === item.tabId)) {
            throw new CallError("not-found", `No terminal tab ${JSON.stringify(item.tabId)}`);
          }
          if (item?.kind === "file") existingFile(this.data, item.path);
          if (item?.kind === "browser") {
            if (this.withoutBrowsers) throw new CallError("invalid-params", 'A popup\'s "kind" must be "card", "terminal", "file" or "view"');
            if (!this.manifest.browsers) throw new CallError("capability-denied", NO_BROWSERS);
          }
        }
        const next = openPopups(model, p.value);
        if (!next.ok) return refuse(next);
        return this.setPopups(frame, next.model);
      }
      case "popups.close": {
        const p = checkClosePopups(params);
        if (!p.ok) return refuse(p);
        return this.setPopups(frame, closePopups(model, p.value));
      }
      case "popups.arrange": {
        const p = checkArrangePopups(params);
        if (!p.ok) return refuse(p);
        const next = arrangePopups(model, p.value);
        if (!next.ok) return refuse(next);
        return this.setPopups(frame, next.model);
      }
      case "popups.forget": {
        const p = checkForgetPopups(params);
        if (!p.ok) return refuse(p);
        return this.setPopups(frame, forgetPopups(model, p.value));
      }
    }
  }

  /** A screen frame's target: `screen` when the manifest declares it, else its first screen; a manifest
   *  without screens gives the frame no screen. */
  private screenTarget(screen: string | undefined, key: string | undefined): FrameTarget {
    const ids = Object.keys(this.manifest.screens ?? {});
    const id = screen !== undefined && ids.includes(screen) ? screen : ids[0];
    return { surface: "screen", route: "", ...(id !== undefined ? { screen: id } : {}), ...(key !== undefined ? { key } : {}) };
  }

  private setFrameHidden(frame: Frame, hidden: boolean): void {
    frame.hidden = hidden;
    this.look();
  }

  /** Whether the person can see the frame: it shows, no screen is over a tab or a panel, and its app tab is in front. */
  private canSee(frame: Frame): boolean {
    if (frame.hidden) return false;
    if (frame.tab) return this.inFront(frame.tab);
    const { surface } = frame.target;
    return !(this.screenShown && (surface === "tab" || surface === "panel"));
  }

  /** What is in front may have changed: each frame whose `visible` did hears `visibility.changed` (after its welcome),
   *  and the tab in front is read. */
  private look(): void {
    for (const frame of this.frames) {
      const visible = this.canSee(frame);
      if (frame.visible === visible) continue;
      frame.visible = visible;
      if (frame.welcomed) frame.post({ channel: CHANNEL, type: "event", name: "visibility.changed", payload: { visible } });
    }
    this.browserModel.look();
    const tab = this.appTabList.find((t) => t.unread && this.inFront(t));
    if (!tab) return;
    delete tab.unread;
    this.tabChanged("update", tab);
  }

  private navigateFrame(frame: Frame, route: string): void {
    if (route === frame.target.route) return;
    frame.target.route = route;
    if (this.frames.has(frame) && frame.welcomed) {
      frame.post({ channel: CHANNEL, type: "event", name: "route.changed", payload: { route } });
    }
  }

  private tabChanged(change: FakeAppTabChange["change"], tab: AppTabRecord): void {
    const record = { change, tab: publicTab(tab) };
    this.appTabChanges.push(record);
    for (const listener of [...this.appTabListeners]) listener({ change, tab: publicTab(tab) });
  }

  /** `projectId` of a git call, checked to name a project; absent or the Workspace scope = the workspace. */
  private gitProjectParam(params: Record<string, unknown>): string | undefined {
    if (params.projectId === undefined) return undefined;
    const id = stringParam(params, "projectId");
    if (id === WORKSPACE_PROJECT_ID) return undefined;
    return this.data.project(id).id;
  }

  /** The repos of a git scope; a project that no longer exists has none. */
  private gitScope(projectId: string | undefined): GitRepoState[] {
    if (projectId === undefined) return reposInScope(this.gitRepos, "");
    const project = this.projects.find((p) => p.id === projectId);
    return project ? reposInScope(this.gitRepos, project.root) : [];
  }

  private refreshGitWatches(): void {
    for (const frame of this.frames) {
      if (!frame.welcomed) continue;
      for (const [watchId, watch] of frame.gitWatches) {
        const repos = this.gitScope(watch.projectId);
        const seen = JSON.stringify(repos);
        if (seen === watch.seen) continue;
        watch.seen = seen;
        frame.post({ channel: CHANNEL, type: "event", name: "git.changed", payload: { watchId, repos } });
      }
    }
  }

  /** Normalize a request path and require it to exist. */
  private existing(path: string): string {
    const n = requestPath(path);
    if (this.workspace.kindOf(n) === null) throw new CallError("not-found", `${JSON.stringify(path)} does not exist`);
    return requireAllowedTarget(this.workspace, n);
  }

  private emit(changes: FileChange[]): void {
    if (this.batched) {
      this.batched.push(...changes);
      return;
    }
    if (changes.length === 0) return;
    for (const frame of this.frames) {
      if (!frame.welcomed) continue;
      for (const [watchId, watch] of frame.watches) {
        const matching = changes.filter(
          (c) =>
            this.workspace.concerns(watch.path, watch.recursive, c.path) ||
            (c.oldPath !== undefined && this.workspace.concerns(watch.path, watch.recursive, c.oldPath)),
        );
        if (matching.length > 0) {
          frame.post({ channel: CHANNEL, type: "event", name: "files.changed", payload: { watchId, changes: matching.map((c) => ({ ...c })) } });
        }
      }
    }
  }
}

/** Create a fake host. */
export function createFakeHost(options?: FakeHostOptions): FakeHost {
  return new FakeHost(options);
}

const NO_BROWSERS = 'The manifest declares no "browsers"';

/** Whether the browser page of `key` is what the user sees of these popups. */
function showsBrowser(model: PopupsModel, key: string): boolean {
  const { main, expanded } = model;
  const beside = model.beside[model.open];
  return (main?.kind === "browser" && main.key === key && expanded !== "beside") || (beside?.kind === "browser" && beside.key === key && expanded !== "main");
}

/** A socket client and a screen frame belong to no project: a call that names none acts in the Workspace scope. */
function inNoProject(surface: Surface): boolean {
  return isSocketSurface(surface) || surface === "screen";
}

/** `params` with `projectId` defaulted to the Workspace scope, unless they name a group (a group's session names no
 *  project); malformed params stay as given (refused later). */
function withWorkspaceDefault(params: unknown): unknown {
  if (params === undefined) return { projectId: WORKSPACE_PROJECT_ID };
  if (typeof params !== "object" || params === null || Array.isArray(params)) return params;
  const given = params as Record<string, unknown>;
  return given.projectId === undefined && given.groupId === undefined ? { ...params, projectId: WORKSPACE_PROJECT_ID } : params;
}

function publicTab(tab: AppTabRecord): FakeAppTab {
  return {
    tabId: tab.tabId,
    projectId: tab.projectId,
    ...(tab.icon !== undefined ? { icon: tab.icon } : {}),
    route: tab.route,
    ...(tab.key !== undefined ? { key: tab.key } : {}),
    ...(tab.kind !== undefined ? { kind: tab.kind } : {}),
    ...(tab.title !== undefined ? { title: tab.title } : {}),
    ...(tab.renamed ? { renamed: true } : {}),
    ...(tab.state !== undefined ? { state: tab.state } : {}),
    ...(tab.unread ? { unread: true } : {}),
    ...(tab.quiet ? { quiet: true } : {}),
  };
}

function asCallError(error: ErrorPayload): CallError {
  return new CallError(error.code, error.message);
}
