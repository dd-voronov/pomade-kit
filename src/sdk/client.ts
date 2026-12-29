// The typed Host API client an app gets from `connect()` once the host said `welcome`.

import {
  CHANNEL,
  parseHostMessage,
  type ClientKind,
  type ErrorCode,
  type FileChange,
  type HostInfo,
  type MethodName,
  type MethodParams,
  type MethodResult,
  type ProjectRef,
  type ScopeFolderParams,
  type ScopeFolderResult,
  type ScopeFoldersResult,
  type Theme,
  type ThemeInfo,
  type ReadFolderParams,
  type ReadFolderResult,
  type SetBadgeParams,
  type FrameTarget,
  type JsonValue,
  type AppPage,
  type OpenAppParams,
  type WatchParams,
  type CreateFileParams,
  type EditResult,
  type MoveParams,
  type DeleteFileResult,
  type OpenOverlayParams,
  type ResizeOverlayParams,
  type ShowPanelParams,
  type OpenScreenParams,
  type SetGroupRowCountParams,
  type SetWorkspaceRowCountParams,
  type WorkspaceRowState,
  type WorkReportParams,
  type PowerHoldParams,
  type OpenPopupsParams,
  type ClosePopupsParams,
  type ArrangePopupsParams,
  type ForgetPopupsParams,
  type PopupsState,
  type UpdateAppTabParams,
  type ReadFileParams,
  type ReadFileResult,
  type RemoveFieldParams,
  type SetKeyLinesParams,
  type SetBodyParams,
  type SetFieldParams,
  type WriteFileParams,
  type OpenFileParams,
  type RevealParams,
  type OpenTerminalParams,
  type OpenAttachedParams,
  type OpenLinkParams,
  type ProjectCreateParams,
  type ProjectCreateResult,
  type ProjectListResult,
  type ProjectAgentsResult,
  type ProjectIdParams,
  type ProjectSettingsResult,
  type SetProjectAgentsParams,
  type SetProjectSettingsParams,
  type RemoveSymlinkParams,
  type SymlinkParams,
  type PickFileParams,
  type FindByNameParams,
  type WordMatches,
  type PickFileResult,
  type PickFolderParams,
  type PickFolderResult,
  type GitRepoState,
  type GitStateParams,
  type GitStateResult,
  type AppEventName,
  type PlatformEventName,
  type PlatformEvents,
  type NoticeParams,
  type WithdrawNoticeParams,
  type ShowPicturesParams,
  type ApiServeResult,
  type RequestMessage,
  type AgentsLiveInResult,
  type BrowserAnswer,
  type BrowserFact,
  type BrowserHandle,
  type BrowsersListResult,
  type BrowsersRequestParams,
  type BrowsersRequestResult,
  type BrowsersRunParams,
  type BrowsersTakeResult,
  type BrowsersUseSignInParams,
  type BrowsersUseSignInResult,
  type OpenBrowserTabParams,
  type AgentTabInfo,
  type AgentTabsCloseOptions,
  type AgentTabsCloseParams,
  type AgentTabsCloseResult,
  type AgentTabsInterruptParams,
  type AgentTabsInterruptResult,
  type AgentTabsLaunchParams,
  type AgentTabsListParams,
  type AgentTabsOpenResult,
  type AgentTabsResumeParams,
  type AgentTabsSendTextParams,
  type AgentTabsSendTextResult,
} from "../protocol/index.js";
import type { Transport } from "./transport.js";

/** Focus moving to what Pomade opens over this frame (an overlay, the picture popup) clears this frame's
 *  focused element. Remember it now; once the call succeeded, the next time this frame gets focus back with nothing
 *  focused inside, focus it again. A no-op outside a browser. */
function rememberFocus(): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") return () => undefined;
  const before = document.activeElement;
  if (!(before instanceof HTMLElement) || before === document.body) return () => undefined;
  return () => {
    window.addEventListener(
      "focus",
      () => {
        const now = document.activeElement;
        if (before.isConnected && (now === null || now === document.body)) before.focus({ preventScroll: true });
      },
      { once: true },
    );
  };
}

/** A call the host answered with an error. */
export class HostError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "HostError";
    this.code = code;
  }
}

/** What the host said in `welcome`: versions, app id, what the frame was opened for (`surface`,
 *  `icon`, `route`; a keyed tab's `key` and `kind`), the project it was opened in and Pomade's theme then. */
export interface Welcome extends FrameTarget {
  hostApi: number;
  pomadeVersion: string;
  appId: string;
  /** The project the frame was opened in. */
  project: ProjectRef;
  /** Whether Pomade's theme was light or dark at the handshake; `host.theme` follows it. */
  theme: Theme;
  /** The theme itself then, with its colours. Absent from an older Pomade. */
  themeInfo?: ThemeInfo;
}

/** Serves one API method: `params` as the caller sent them; `from` is the calling app's id
 *  (`"pomade"` for the platform), `client` the kind of client that called. Return plain JSON; throw
 *  `HostError` for a protocol error code (anything else answers `app-error`). */
export type ApiHandler = (params: JsonValue, context: ApiCaller) => JsonValue | Promise<JsonValue>;

/** Who called an API method, as Pomade says it: nothing here comes from the caller. */
export interface ApiCaller {
  /** The calling app's id; `"pomade"` for the platform. */
  from: string;
  /** Absent = a Pomade that does not say: never take that for a frame. */
  client?: ClientKind;
}

export interface AppCallOptions {
  /** How long to wait for the answer: 100–60000 ms, default 5000; then `app-not-responding`. */
  timeoutMs?: number;
}

export interface FileWatch {
  readonly watchId: string;
  /** Stop delivering changes (immediately) and unwatch on the host. Idempotent. */
  close(): Promise<void>;
}

export interface GitWatch {
  readonly watchId: string;
  /** Stop delivering changes (immediately) and unwatch on the host. Idempotent. */
  close(): Promise<void>;
}

/** A subscription to one bus event (`host.events.subscribe`). */
export interface EventSubscription {
  readonly name: string;
  /** Stop calling this handler (immediately); the host subscription ends with the last handler. Idempotent. */
  close(): Promise<void>;
}

export interface HostClient {
  readonly welcome: Welcome;
  info(): Promise<HostInfo>;
  readonly project: {
    getActive(): Promise<ProjectRef>;
    /** Called on every `project.changed`; returns an unsubscribe function. */
    onChange(callback: (project: ProjectRef) => void): () => void;
    /** Groups and projects in sidebar order, each project with its group path. */
    list(): Promise<ProjectListResult>;
    /** This app's own settings for a project (`{}` when none). */
    getSettings(params: ProjectIdParams): Promise<ProjectSettingsResult>;
    /** Merge into this app's settings for a project (`null` removes a key); returns the result. */
    setSettings(params: SetProjectSettingsParams): Promise<ProjectSettingsResult>;
    /** The agents shown in the project's "+" menu (`["*"]` = every agent). */
    getAgents(params: ProjectIdParams): Promise<ProjectAgentsResult>;
    /** Replace the project's visible agents. */
    setAgents(params: SetProjectAgentsParams): Promise<void>;
    /** This app's scope folders for a project, in the order added (`project.read`). */
    getScopeFolders(params: ProjectIdParams): Promise<ScopeFoldersResult>;
    /** Put a folder in the project's scope — workspace-relative or absolute, existing or not; adding it
     *  again changes nothing. Returns the path as stored (`project.write`). */
    addScopeFolder(params: ScopeFolderParams): Promise<ScopeFolderResult>;
    /** Take one of this app's scope folders out of the project's scope; an unknown one is a no-op
     *  (`project.write`). */
    removeScopeFolder(params: ScopeFolderParams): Promise<void>;
    /** Bring a project to the front, as a click on its row in the Projects panel: its own active tab
     *  shows, no tab is opened, focused or reordered; `"__workspace__"` is the Workspace scope; the
     *  active project changes nothing (`tabs.open`). */
    activate(projectId: string): Promise<void>;
    /** Add a project to the workspace — a new folder, or a folder already in it — as the New project
     *  dialog does (`project.create`). A name or a folder a project already has, a new folder that
     *  exists, an existing one that does not, an unknown group are refused before anything is written.
     *  The project is not made active. */
    create(params: ProjectCreateParams): Promise<ProjectCreateResult>;
  };
  readonly files: {
    readFolder(params: ReadFolderParams): Promise<ReadFolderResult>;
    /** Resolves once the host accepted the watch; `onChanges` receives each batch. */
    watch(params: WatchParams, onChanges: (changes: FileChange[]) => void): Promise<FileWatch>;
    /** The file's text (UTF-8), size and mtime; with `frontmatter: true` also its frontmatter record (Markdown files). */
    readFile(params: ReadFileParams): Promise<ReadFileResult>;
    /** A new file (parent folders created); `already-exists` when the path exists. */
    create(params: CreateFileParams): Promise<void>;
    /** Replace an existing file's whole text. Every write takes `ifMtime` (the `mtimeMs` read):
     *  `changed-on-disk` and nothing written when the file changed since. */
    write(params: WriteFileParams): Promise<void>;
    /** Replace the body after the frontmatter block; the block's bytes stay. */
    setBody(params: SetBodyParams): Promise<EditResult>;
    /** Set one frontmatter field; every other byte of the file stays. */
    setField(params: SetFieldParams): Promise<EditResult>;
    /** Remove one frontmatter field; every other byte of the file stays. */
    removeField(params: RemoveFieldParams): Promise<EditResult>;
    /** Set one frontmatter key to its own YAML lines, verbatim (a mapping, a list of mappings); every other byte stays. */
    setKeyLines(params: SetKeyLinesParams): Promise<EditResult>;
    /** Move or rename a file or folder (parent folders created); `already-exists` when `to` exists. */
    move(params: MoveParams): Promise<void>;
    /** Move files to the Trash (`files.write`); one result per path, in order — a missing file or a folder fails only its own entry. */
    delete(paths: string[]): Promise<DeleteFileResult[]>;
    /** Create a relative symlink inside a manifest `symlinks` folder. */
    symlink(params: SymlinkParams): Promise<void>;
    /** Remove a symlink inside a manifest `symlinks` folder (never its target). */
    removeSymlink(params: RemoveSymlinkParams): Promise<void>;
    /** Show a file or folder in Pomade's Files panel: the panel opens, the tree expands to `path` and selects it
     *  (`files.read`). `projectId` default: the active project; a path outside that project's folder is shown in the
     *  Workspace scope's panel. A missing path is `not-found`. */
    reveal(params: RevealParams): Promise<void>;
    /** Ask the user for a folder inside a project (or the workspace); `path: null` = cancelled. */
    pickFolder(params?: PickFolderParams): Promise<PickFolderResult>;
    /** Ask the user for a file, optionally under a folder and of given extensions; `path: null` = cancelled. */
    pickFile(params?: PickFileParams): Promise<PickFileResult>;
    /** Look up file and folder names (or partial paths) in one call (`files.read`): one answer per word, in order,
     *  each with at most `FIND_BY_NAME_MAX` workspace paths, nearest first — inside `projectId`'s folder (default the
     *  frame's own project), then its group's projects, then the workspace; every match says its level. */
    findByName(params: FindByNameParams): Promise<WordMatches[]>;
  };
  readonly strip: {
    /** Badge one of the app's own strip icons; `count: 0` clears it, `urgent: true` paints it red, `waiting: true` amber and hollow. */
    setBadge(params: SetBadgeParams): Promise<void>;
  };
  readonly groupRow: {
    /** The number on this app's row (manifest `groupRow`) in one top-level group; `count: 0` clears it. It counts in the
     *  folded group's red bubble even while the user hid the row. From any frame or the backend. A group that is no
     *  group is `not-found`, a sub-group `invalid-params`. */
    setCount(params: SetGroupRowCountParams): Promise<void>;
  };
  /** From any frame or the backend. An app without a manifest `workspaceRow` is `not-found`; a Pomade from before
   *  workspace rows answers `unknown-method`. */
  readonly workspaceRow: {
    /** The number on this app's row under Workspace; `count: 0` clears it. */
    setCount(params: SetWorkspaceRowCountParams): Promise<void>;
    /** Whether the user hid the row. `events.subscribe("workspaceRow.changed", …)` tells of each change: subscribe,
     *  then ask, and none is missed. */
    get(): Promise<WorkspaceRowState>;
  };
  /** Only from the backend, as is `power`: a frame's or a command's call is `capability-denied`. */
  readonly work: {
    /** Say which of this app's agents are in the middle of work now, one entry each: Pomade asks before a quit cuts
     *  them off. Each call replaces the one before; the end of the connection clears it, so report again on every
     *  connect. */
    report(params: WorkReportParams): Promise<void>;
  };
  readonly power: {
    /** Keep the Mac awake while work goes on (the screen may go dark, a closed lid still sleeps). One hold per app:
     *  calling again gives the reason anew. The end of the connection releases it, so hold again on every connect.
     *  Rejects with `io-error` when the system refuses the hold: nothing is held, and the call may be made again. */
    hold(params: PowerHoldParams): Promise<void>;
    /** Let the Mac sleep again; nothing held is no error. */
    release(): Promise<void>;
  };
  readonly tabs: {
    /** Open (or focus) a file in an editor tab, right of the active tab. */
    openFile(params: OpenFileParams): Promise<void>;
    /** Open a terminal tab in a folder, right of the active tab, optionally running a command. */
    openTerminal(params: OpenTerminalParams): Promise<void>;
    /** Open (or focus) a terminal tab attached to a session an app's keeper holds (`tabs.open`). */
    openAttached(params: OpenAttachedParams): Promise<void>;
    /** Open a web link (`http:` / `https:`; any other scheme is `invalid-params`) as a link in Pomade's own views
     *  opens: a browser tab right of the active tab of `projectId` (default the active project), or the default
     *  browser — the person's "Web links open in" setting decides (`tabs.open`). */
    openLink(params: OpenLinkParams): Promise<void>;
    /** Open or focus this app's own tab at `route` (default ""), in `projectId` (default a tab frame's own project,
     *  which does not come in front for it; a panel's or an overlay's: the active project).
     *  With `key`: the keyed tab for that key — opened right of the active tab, or focused and navigated to `route`;
     *  `title` and `kind` give it its title and app tab kind (manifest `tabKinds`). */
    openApp(params?: OpenAppParams): Promise<void>;
    /** Open or focus the tab of one of this app's browser pages (`browsers.run`), in its project. A key with no
     *  browser is `not-found`. */
    openBrowser(params: OpenBrowserTabParams): Promise<void>;
    /** Tell Pomade the route this frame's own tab is at after navigating by itself: Pomade records it (no
     *  `route.changed` back), so a later `openApp`, notice or shortcut to another route navigates the tab, and
     *  `host.info`, a reload and a restart use it. Only for `welcome.surface === "tab"`. */
    setRoute(route: string): Promise<void>;
    /** Retitle this frame's own tab (any of the app's tabs) — unless the user renamed it. Only for `welcome.surface === "tab"`. */
    setTitle(title: string): Promise<void>;
    /** Change what one of this app's own keyed tabs shows in the tab strip — its title, state, unread mark — without
     *  bringing it in front; also from the backend. A field left out stays. `not-found` when the tab is not open. */
    update(params: UpdateAppTabParams): Promise<void>;
    /** Close this frame's own tab, as the user's close does. Only for `welcome.surface === "tab"`. */
    close(): Promise<void>;
  };
  readonly state: {
    /** The value stored under `key`, or `null` when it is not set. Shared by all of the app's frames. */
    get<T extends JsonValue = JsonValue>(key: string): Promise<T | null>;
    /** Store `value` under `key` (`null` removes it); the app's other frames get `state.changed`. */
    set(key: string, value: JsonValue): Promise<void>;
    /** Called when another frame of the app sets a key; returns an unsubscribe function. */
    onChange(callback: (key: string, value: JsonValue | null) => void): () => void;
  };
  readonly overlay: {
    /** Open this app's overlay at `route` (default ""), as its overlay shortcut does. Only from a visible tab or panel frame.
     *  When the overlay closes, Pomade gives focus back to this frame and the element that had it (the button) is focused again. */
    open(params?: OpenOverlayParams): Promise<void>;
    /** Ask for a new frame height (the width stays 420). Pomade rounds it and clamps it to its limits (at most 60% of the pane
     *  area); read `window.innerHeight` for what the frame got. Only for `welcome.surface === "overlay"`. */
    resize(params: ResizeOverlayParams): Promise<void>;
    /** Close this overlay frame; focus returns where it was. Only for `welcome.surface === "overlay"`. */
    close(): Promise<void>;
  };
  readonly panel: {
    /** Bring this app's own side panel forward, as a click on its strip icon does: the side panel expands and shows the
     *  panel of `icon` (default the app's first icon with action `panel` or `both`), at `route` when given. Keyboard focus
     *  stays where it is. From any of the app's frames, shown or hidden. An icon with no panel is `not-found`. */
    show(params?: ShowPanelParams): Promise<void>;
  };
  readonly screen: {
    /** Show one of this app's screens (manifest `screens`) in the whole area beside the Projects panel: the icon strip,
     *  side panel and tabs give way until the user goes to a project. `screen` default the first declared; with `key`, that
     *  keyed frame (one per screen and key); `route` navigates it. A screen shown before comes back as it was left. Only
     *  from a visible frame of the app; the screen frame takes the keyboard. An undeclared screen is `not-found`. */
    open(params?: OpenScreenParams): Promise<void>;
    /** Close this screen frame: it goes away, and when it was in front the project comes back. Only for
     *  `welcome.surface === "screen"`. */
    close(): Promise<void>;
  };
  /** Popups over this screen (only from a screen frame, `welcome.surface === "screen"`): a main popup — the app's own
   *  card, which the app draws where `PopupsState.card` says, or a terminal or a file Pomade draws — and beside it a
   *  stack of terminal and files, one open, the others rolled up. Every call answers the popups as they are now. */
  readonly popups: {
    get(): Promise<PopupsState>;
    /** Open a main popup, one beside it, or both (`tabs.open`). A terminal is the very tab, kept running; a file shows
     *  in Pomade's own viewer. Another main popup brings back what was beside it before. Something beside with no main
     *  popup is `invalid-params`; an unknown tab or a missing file `not-found`. */
    open(params: OpenPopupsParams): Promise<PopupsState>;
    /** Close one popup — the main popup closes all — or, with no `item`, all of them. Closing stops nothing. */
    close(params?: ClosePopupsParams): Promise<PopupsState>;
    /** Swap the sides, expand one popup, or move the area the popups lie in. */
    arrange(params: ArrangePopupsParams): Promise<PopupsState>;
    /** Drop what Pomade keeps for a main popup that is not open: a card answered for good. */
    forget(params: ForgetPopupsParams): Promise<PopupsState>;
    /** Every change: one opened or closed, here or by the user in Pomade's popups, the divider dragged, the sides
     *  swapped, the frame resized. Returns an unsubscribe function. */
    onChange(callback: (state: PopupsState) => void): () => void;
  };
  readonly pictures: {
    /** Show pictures over Pomade's window, `paths[start]` first (`tabs.open`); the arrow keys step through them. Only from a
     *  visible tab or panel frame. When the popup closes, this frame has the keyboard again, on the element that had it. */
    show(params: ShowPicturesParams): Promise<void>;
  };
  readonly apps: {
    /** Call a method another app (or this app's own backend) offers. Rejects with `HostError`:
     *  `app-absent` (not installed or not running), `app-not-responding` (no answer in time) —
     *  both the caller's cue to fall back — or the serving app's own error. */
    call<T extends JsonValue = JsonValue>(app: string, method: string, params?: JsonValue, options?: AppCallOptions): Promise<T>;
    /** Bring a page of another app in front (`tabs.open`): `{ tab }` opens what that app's own `tabs.openApp` would,
     *  `{ screen }` what its `screen.open` would. Only from a visible frame of this app. `app-absent`: the app is not
     *  installed or not available; `not-found`: a screen it does not declare, or no such project. A refused call changes nothing. */
    open(app: string, page: AppPage): Promise<void>;
  };
  readonly agents: {
    /** Platform commands only (`pomade-git`): agents running in Pomade terminals inside `folder`. */
    liveIn(folder: string): Promise<AgentsLiveInResult>;
  };
  readonly agentTabs: {
    /** Every agent tab — bound to a session or not yet — or one project's (`agentTabs.read`). */
    list(params?: AgentTabsListParams): Promise<AgentTabInfo[]>;
    /** Name a tab, or mark its session unnamed with `null` (`agentTabs.write`). */
    setTitle(tabId: string, title: string | null): Promise<void>;
    /** Bring a tab to the front; its project becomes active (`tabs.open`). A group's session is in no
     *  tab strip: `invalid-params`. */
    focus(tabId: string): Promise<void>;
    /** Start an agent in a new tab (`tabs.open`), with `background: true` without bringing it to the front,
     *  with `model` on that model (`--model <model>` on its command) and `effort` at that effort level,
     *  with `crewmate: true` as a crewmate (its tab does not add to its project's unread count),
     *  with `groupId` as a top-level group's session (in no tab strip; shown in the app's screen popups);
     *  resolves with the tab's id. */
    launch(params: AgentTabsLaunchParams): Promise<AgentTabsOpenResult>;
    /** Resume a session in a new tab, with `mode` in that mode and `model` / `effort` / `crewmate` as for `launch`, or focus the tab it is
     *  bound to (`tabs.open`); with `background: true` nothing comes to the front; with `groupId` as the group's session.
     *  Resolves with the tab's id. */
    resume(params: AgentTabsResumeParams): Promise<AgentTabsOpenResult>;
    /** Submit a text to the agent running in a tab as one message, without showing the tab
     *  (`agentTabs.write`). `sent: false` says why nothing was typed: keep the text, and try again on
     *  `agentTab.changed`. Rejects with `not-found` for a tab that is closed or unknown. */
    sendText(params: AgentTabsSendTextParams): Promise<AgentTabsSendTextResult>;
    /** End the agent in a tab this app opened (`launch`, or `resume` into a new tab) and close the tab,
     *  as the person's own close does, without asking them (`agentTabs.write`). `closed: false` says why
     *  the tab stays: another app's or the person's tab, an agent that works, waits for the person or
     *  holds their unsent text, or no such tab. With `endBackgroundWork: true` an agent whose turn is over
     *  but whose background work (a shell its turn left running) still goes is closed too, ending that
     *  work; a turn still running is refused all the same. */
    close(tabId: string, options?: AgentTabsCloseOptions): Promise<AgentTabsCloseResult>;
    /** End the current turn of the agent in a tab this app opened, with the key its CLI takes for it; the
     *  agent and its tab stay (`agentTabs.write`). Resolves once the turn has ended: the agent rests at
     *  its prompt, ready for `sendText` or `close`. `interrupted: false` says why not: nothing to
     *  interrupt (`idle`), a prompt outside a turn, no agent, another's tab, no such tab — or (`working`)
     *  a turn that has not ended yet. */
    interrupt(tabId: string): Promise<AgentTabsInterruptResult>;
  };
  /** Browser pages for this app's agents (manifest `browsers`), one browser per key. `run`, `request`, `turn`, `stop`,
   *  `close` and `heard` only from the backend, `take` and `useSignIn` only from a visible frame. The events are
   *  `browsers.changed`, `browsers.returned`, `browsers.slotFree` and `browsers.unanswered` (`events.subscribe`). An
   *  older Pomade answers `list()` with `unknown-method`. */
  readonly browsers: {
    /** One operation of an agent: at most 30 s, after at most 25 s behind other steps of the same browser. A refusal
     *  is an answer; it rejects only for a call the app made wrongly. There is no cancel: after a lost connection
     *  read the fact, never send the call again. */
    run(params: BrowsersRunParams): Promise<BrowserAnswer>;
    /** Pause the browser and ask the user for help; answers once the running step has ended, so that a card goes up on
     *  a page that stands still. Withdrawn by `run` with `op: "close"`, `input: { withdraw: true }`. */
    request(params: BrowsersRequestParams): Promise<BrowsersRequestResult>;
    /** The agent's turn began or ended: words in Pomade's view. Say it again on every connect. */
    turn(key: string, running: boolean): Promise<void>;
    /** Stop the browser, also while the user has it; its address stays, so that the user can open it again. */
    stop(key: string): Promise<void>;
    /** The task is over: the browser, its fact, wakes, tabs and popups go, and the key is free. */
    close(key: string): Promise<void>;
    /** These wakes are in the app's own lasting inbox: Pomade drops them. */
    heard(ids: string[]): Promise<void>;
    /** This app's browsers, stopped ones included, and the wakes it has not heard: call it on every connect. */
    list(): Promise<BrowsersListResult>;
    get(key: string): Promise<BrowserFact | null>;
    /** The user takes control of exactly this browser, from a button of the app's: its page shows and has the
     *  keyboard. Needs no waiting request. Call it from nothing but the user's press. */
    take(key: string, handle: BrowserHandle): Promise<BrowsersTakeResult>;
    /** The user lets the waiting browser use the kept sign-in of its `offer`; the agent then has it back
     *  (`browsers.returned` with `saved`). Call it from nothing but the user's press. */
    useSignIn(params: BrowsersUseSignInParams): Promise<BrowsersUseSignInResult>;
  };
  readonly api: {
    /** Serve this app's API (the manifest's `api` methods) from this client; resolves with the
     *  declared methods. A method without a handler answers `unknown-method`. */
    serve(handlers: Record<string, ApiHandler>): Promise<ApiServeResult>;
  };
  readonly theme: {
    /** Whether Pomade's theme is light or dark now: the welcome's, then each `theme.changed`. */
    get(): Theme;
    /** The theme itself now, with its colours, for what the app draws itself (a canvas); `null` in a Pomade that
     *  says only light or dark. */
    info(): ThemeInfo | null;
    /** Called on every change of the theme, with what `get()` and `info()` now answer: `theme` may be what it was
     *  (one dark theme after another). Returns an unsubscribe function. */
    onChange(callback: (theme: Theme, info: ThemeInfo | null) => void): () => void;
  };
  /** Called with the new route when Pomade navigates this frame's tab (`welcome.route` is the first); returns an unsubscribe function.
   *  A `route.changed` that arrived while no listener was subscribed is kept (the latest one) and handed to
   *  the next listener at once, during `onRouteChange` — unless the app called `tabs.setRoute` since. */
  onRouteChange(callback: (route: string) => void): () => void;
  /** Called when the person can see this frame (`true`) or no longer (`false`); `info()` answers `visible` now. Subscribe,
   *  then ask, and no change is missed. Returns an unsubscribe function. */
  onVisibilityChange(callback: (visible: boolean) => void): () => void;
  readonly git: {
    /** Every repo's state, or one project's repos (`projectId`). */
    getState(params?: GitStateParams): Promise<GitStateResult>;
    /** Resolves once the host accepted the watch; `onChange` receives the scope's repos after each change. */
    watch(params: GitStateParams, onChange: (repos: GitRepoState[]) => void): Promise<GitWatch>;
    /** Show a repo in Pomade's Git panel: `path` is its working-tree root, absolute (`GitRepoState.absPath`,
     *  `GitRunResult.path`); `projectId` as `files.reveal`. Pomade switches to the project that shows it. */
    reveal(path: string, projectId?: string): Promise<void>;
  };
  readonly events: {
    /** Publish one of this app's own events (declared in the manifest's `events.publish`) to its subscribers. */
    publish(name: string, payload?: JsonValue): Promise<void>;
    /** Listen to a platform event (declared in the manifest's `events.subscribe`); resolves once the host accepted. */
    subscribe<E extends PlatformEventName>(name: E, handler: (payload: PlatformEvents[E]) => void): Promise<EventSubscription>;
    /** Listen to another app's event, `<appId>:<event>` (declared in the manifest's `events.subscribe`). */
    subscribe(name: AppEventName, handler: (payload: JsonValue) => void): Promise<EventSubscription>;
    /** Whether one of this app's own events has subscribers now. */
    hasSubscribers(name: string): Promise<boolean>;
    /** Called when one of this app's own events gains its first subscriber or loses its last; returns an unsubscribe function. */
    onSubscribersChange(callback: (name: string, subscribed: boolean) => void): () => void;
  };
  readonly notices: {
    /** Show a notice in Pomade (a toast that also stays in the Notices list); `action` is what a click does.
     *  With `key`, it replaces this app's notice of that key: the same content changes nothing, other content is news. */
    post(notice: NoticeParams): Promise<void>;
    /** Take back this app's notice with `key`: its row, its toast and its count go. An unknown key is no error. */
    withdraw(params: WithdrawNoticeParams): Promise<void>;
  };
  /** Detach from the transport: no more events, pending calls reject. */
  close(): void;
  /** Called once when the client closes — `close()`, or the channel ended (Pomade quit, for a
   *  socket client); returns an unsubscribe function. */
  onClose(callback: () => void): () => void;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

/** The popups as a call answered them; a Pomade without views names none. */
function withViews(state: Omit<PopupsState, "views"> & Partial<PopupsState>): PopupsState {
  return { ...state, views: state.views ?? [] };
}

/** `onClose` runs once when the client is closed. */
export function createClient(transport: Transport, welcome: Welcome, onClose?: () => void): HostClient {
  let nextId = 1;
  let closed = false;
  const pending = new Map<string, Pending>();
  const watches = new Map<string, (changes: FileChange[]) => void>();
  const projectListeners = new Set<(project: ProjectRef) => void>();
  const stateListeners = new Set<(key: string, value: JsonValue | null) => void>();
  const routeListeners = new Set<(route: string) => void>();
  const visibilityListeners = new Set<(visible: boolean) => void>();
  const popupListeners = new Set<(state: PopupsState) => void>();
  // A `route.changed` that arrived while nobody listened (the app still mounting): the first
  // `onRouteChange` listener gets it, so the tab never stays on a route it was moved away from.
  let unheardRoute: string | null = null;
  const themeListeners = new Set<(theme: Theme, info: ThemeInfo | null) => void>();
  let theme = welcome.theme;
  let themeInfo = welcome.themeInfo ?? null;
  const gitWatches = new Map<string, (repos: GitRepoState[]) => void>();
  // Bus subscriptions: handlers by event name, and the host subscription each name rides.
  const busHandlers = new Map<string, Set<(payload: unknown) => void>>();
  const busSubscriptions = new Map<string, Promise<unknown>>();
  const subscriberListeners = new Set<(name: string, subscribed: boolean) => void>();
  const closeListeners = new Set<() => void>();
  let apiHandlers: Record<string, ApiHandler> | null = null;

  function respond(id: string, outcome: { ok: true; value: JsonValue } | { ok: false; code: ErrorCode; message: string }): void {
    if (closed) return;
    transport.send(
      outcome.ok
        ? { channel: CHANNEL, type: "response", id, ok: true, value: outcome.value }
        : { channel: CHANNEL, type: "response", id, ok: false, error: { code: outcome.code, message: outcome.message } },
    );
  }

  async function serveRequest(msg: RequestMessage): Promise<void> {
    const handler = apiHandlers && Object.hasOwn(apiHandlers, msg.method) ? apiHandlers[msg.method] : undefined;
    if (!handler) {
      respond(msg.id, { ok: false, code: "unknown-method", message: `No handler for ${JSON.stringify(msg.method)}` });
      return;
    }
    try {
      respond(msg.id, { ok: true, value: await handler(msg.params, { from: msg.from, ...(msg.client !== undefined ? { client: msg.client } : {}) }) });
    } catch (err) {
      if (err instanceof HostError) respond(msg.id, { ok: false, code: err.code, message: err.message });
      else respond(msg.id, { ok: false, code: "app-error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  const unlisten = transport.listen((data) => {
    const msg = parseHostMessage(data);
    if (!msg) return;
    if (msg.type === "result") {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(new HostError(msg.error.code, msg.error.message));
    } else if (msg.type === "event") {
      for (const handler of [...(busHandlers.get(msg.name) ?? [])]) handler(msg.payload);
      switch (msg.name) {
        case "project.changed":
          for (const cb of [...projectListeners]) cb(msg.payload);
          break;
        case "files.changed":
          watches.get(msg.payload.watchId)?.(msg.payload.changes);
          break;
        case "state.changed":
          for (const cb of [...stateListeners]) cb(msg.payload.key, msg.payload.value);
          break;
        case "route.changed":
          if (routeListeners.size === 0) unheardRoute = msg.payload.route;
          for (const cb of [...routeListeners]) cb(msg.payload.route);
          break;
        case "visibility.changed":
          for (const cb of [...visibilityListeners]) cb(msg.payload.visible);
          break;
        case "popups.changed":
          for (const cb of [...popupListeners]) cb(msg.payload);
          break;
        case "theme.changed":
          theme = msg.payload.theme;
          themeInfo = msg.payload.themeInfo ?? null;
          for (const cb of [...themeListeners]) cb(theme, themeInfo);
          break;
        case "git.changed":
          gitWatches.get(msg.payload.watchId)?.(msg.payload.repos);
          break;
        case "events.subscribersChanged":
          for (const cb of [...subscriberListeners]) cb(msg.payload.name, msg.payload.subscribed);
          break;
        // Bus events reach their `events.subscribe` handlers above.
        case "pomade.ready":
        case "project.created":
        case "project.renamed":
        case "project.removed":
        case "project.opened":
        case "project.updated":
        case "agentTab.exited":
        case "agentTab.changed":
        case "agentTab.promptDropped":
        case "attachedTab.action":
        case "power.sleep":
        case "power.wake":
        case "app.backend":
        case "browsers.changed":
        case "browsers.returned":
        case "browsers.slotFree":
        case "browsers.unanswered":
        case "workspaceRow.changed":
          break;
        default:
          break;
      }
    } else if (msg.type === "request") {
      void serveRequest(msg);
    }
  });

  // `onValue` runs synchronously when the result arrives, before any later message is handled.
  function call<M extends MethodName>(
    method: M,
    params: MethodParams<M>,
    onValue?: (value: MethodResult<M>) => void,
  ): Promise<MethodResult<M>> {
    if (closed) return Promise.reject(new Error("pomade-kit: client is closed"));
    const id = String(nextId++);
    return new Promise<MethodResult<M>>((resolve, reject) => {
      pending.set(id, {
        resolve: (v) => {
          onValue?.(v as MethodResult<M>);
          resolve(v as MethodResult<M>);
        },
        reject,
      });
      transport.send({ channel: CHANNEL, type: "call", id, method, params });
    });
  }

  function dispose(): void {
    if (closed) return;
    closed = true;
    unlisten();
    unlistenEnd?.();
    onClose?.();
    watches.clear();
    gitWatches.clear();
    projectListeners.clear();
    busHandlers.clear();
    busSubscriptions.clear();
    subscriberListeners.clear();
    stateListeners.clear();
    routeListeners.clear();
    visibilityListeners.clear();
    popupListeners.clear();
    themeListeners.clear();
    const error = new Error("pomade-kit: client is closed");
    for (const p of pending.values()) p.reject(error);
    pending.clear();
    const listeners = [...closeListeners];
    closeListeners.clear();
    for (const cb of listeners) cb();
  }
  const unlistenEnd = transport.onEnd?.(dispose);

  return {
    welcome,
    info: () => call("host.info", {}),
    project: {
      getActive: () => call("project.getActive", {}),
      onChange(callback) {
        projectListeners.add(callback);
        return () => projectListeners.delete(callback);
      },
      list: () => call("project.list", {}),
      getSettings: (params) => call("project.getSettings", params),
      setSettings: (params) => call("project.setSettings", params),
      getAgents: (params) => call("project.getAgents", params),
      async setAgents(params) {
        await call("project.setAgents", params);
      },
      getScopeFolders: (params) => call("project.getScopeFolders", params),
      addScopeFolder: (params) => call("project.addScopeFolder", params),
      async removeScopeFolder(params) {
        await call("project.removeScopeFolder", params);
      },
      async activate(projectId) {
        await call("project.activate", { projectId });
      },
      create: (params) => call("project.create", params),
    },
    files: {
      readFolder: (params) => call("files.readFolder", params),
      async watch(params, onChanges) {
        const { watchId } = await call("files.watch", params, (v) => watches.set(v.watchId, onChanges));
        let unwatched: Promise<void> | null = null;
        return {
          watchId,
          close() {
            unwatched ??= (async () => {
              watches.delete(watchId);
              if (!closed) await call("files.unwatch", { watchId });
            })();
            return unwatched;
          },
        };
      },
      readFile: (params) => call("files.readFile", params),
      async create(params) {
        await call("files.create", params);
      },
      async write(params) {
        await call("files.write", params);
      },
      setBody: (params) => call("files.setBody", params),
      setField: (params) => call("files.setField", params),
      removeField: (params) => call("files.removeField", params),
      setKeyLines: (params) => call("files.setKeyLines", params),
      async move(params) {
        await call("files.move", params);
      },
      async delete(paths) {
        const { results } = await call("files.delete", { paths });
        return results;
      },
      async symlink(params) {
        await call("files.symlink", params);
      },
      async removeSymlink(params) {
        await call("files.removeSymlink", params);
      },
      async reveal(params) {
        await call("files.reveal", params);
      },
      pickFolder: (params = {}) => call("files.pickFolder", params),
      pickFile: (params = {}) => call("files.pickFile", params),
      async findByName(params) {
        const { results } = await call("files.findByName", params);
        return results;
      },
    },
    strip: {
      async setBadge(params) {
        await call("strip.setBadge", params);
      },
    },
    groupRow: {
      async setCount(params) {
        await call("groupRow.setCount", params);
      },
    },
    workspaceRow: {
      async setCount(params) {
        await call("workspaceRow.setCount", params);
      },
      get: () => call("workspaceRow.get", {}),
    },
    work: {
      async report(params) {
        await call("work.report", params);
      },
    },
    power: {
      async hold(params) {
        await call("power.hold", params);
      },
      async release() {
        await call("power.release", {});
      },
    },
    tabs: {
      async openFile(params) {
        await call("tabs.openFile", params);
      },
      async openAttached(params) {
        await call("tabs.openAttached", params);
      },
      async openLink(params) {
        await call("tabs.openLink", params);
      },
      async openTerminal(params) {
        await call("tabs.openTerminal", params);
      },
      async openApp(params = {}) {
        await call("tabs.openApp", params);
      },
      async openBrowser(params) {
        await call("tabs.openBrowser", params);
      },
      async setRoute(route) {
        // The app navigated by itself after Pomade's unheard move: its own route stands.
        unheardRoute = null;
        await call("tabs.setRoute", { route });
      },
      async setTitle(title) {
        await call("tabs.setTitle", { title });
      },
      async update(params) {
        await call("tabs.update", params);
      },
      async close() {
        await call("tabs.close", {});
      },
    },
    state: {
      async get<T extends JsonValue = JsonValue>(key: string) {
        const { value } = await call("state.get", { key });
        return value as T | null;
      },
      async set(key, value) {
        await call("state.set", { key, value });
      },
      onChange(callback) {
        stateListeners.add(callback);
        return () => stateListeners.delete(callback);
      },
    },
    overlay: {
      async open(params = {}) {
        const restore = rememberFocus();
        await call("overlay.open", params);
        restore();
      },
      async resize(params) {
        await call("overlay.resize", params);
      },
      async close() {
        await call("overlay.close", {});
      },
    },
    panel: {
      async show(params = {}) {
        await call("panel.show", params);
      },
    },
    screen: {
      async open(params = {}) {
        await call("screen.open", params);
      },
      async close() {
        await call("screen.close", {});
      },
    },
    popups: {
      get: async () => withViews(await call("popups.get", {})),
      open: async (params) => withViews(await call("popups.open", params)),
      close: async (params = {}) => withViews(await call("popups.close", params)),
      arrange: async (params) => withViews(await call("popups.arrange", params)),
      forget: async (params) => withViews(await call("popups.forget", params)),
      onChange(callback) {
        popupListeners.add(callback);
        return () => {
          popupListeners.delete(callback);
        };
      },
    },
    pictures: {
      async show(params) {
        const restore = rememberFocus();
        await call("pictures.show", params);
        restore();
      },
    },
    apps: {
      async call<T extends JsonValue = JsonValue>(app: string, method: string, params?: JsonValue, options: AppCallOptions = {}) {
        const value = await call("apps.call", {
          app,
          method,
          ...(params !== undefined ? { params } : {}),
          ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
        });
        return value as T;
      },
      async open(app, page) {
        await call("apps.open", { app, page });
      },
    },
    agents: {
      liveIn: (folder) => call("agents.liveIn", { folder }),
    },
    agentTabs: {
      async list(params = {}) {
        return (await call("agentTabs.list", params)).tabs;
      },
      async setTitle(tabId, title) {
        await call("agentTabs.setTitle", { tabId, title });
      },
      async focus(tabId) {
        await call("agentTabs.focus", { tabId });
      },
      launch: (params) => call("agentTabs.launch", params),
      resume: (params) => call("agentTabs.resume", params),
      sendText: (params) => call("agentTabs.sendText", params),
      close: (tabId, options = {}) => call("agentTabs.close", { ...options, tabId } satisfies AgentTabsCloseParams),
      interrupt: (tabId) => call("agentTabs.interrupt", { tabId } satisfies AgentTabsInterruptParams),
    },
    browsers: {
      run: (params) => call("browsers.run", params),
      request: (params) => call("browsers.request", params),
      async turn(key, running) {
        await call("browsers.turn", { key, running });
      },
      async stop(key) {
        await call("browsers.stop", { key });
      },
      async close(key) {
        await call("browsers.close", { key });
      },
      async heard(ids) {
        await call("browsers.heard", { ids });
      },
      list: () => call("browsers.list", {}),
      async get(key) {
        return (await call("browsers.get", { key })).browser;
      },
      take: (key, handle) => call("browsers.take", { key, handle }),
      useSignIn: (params) => call("browsers.useSignIn", params),
    },
    api: {
      serve(handlers) {
        apiHandlers = { ...handlers };
        return call("api.serve", {});
      },
    },
    theme: {
      get: () => theme,
      info: () => themeInfo,
      onChange(callback) {
        themeListeners.add(callback);
        return () => themeListeners.delete(callback);
      },
    },
    onRouteChange(callback) {
      routeListeners.add(callback);
      const unheard = unheardRoute;
      unheardRoute = null;
      if (unheard !== null && !closed) callback(unheard);
      return () => routeListeners.delete(callback);
    },
    onVisibilityChange(callback) {
      visibilityListeners.add(callback);
      return () => visibilityListeners.delete(callback);
    },
    git: {
      getState: (params = {}) => call("git.getState", params),
      async reveal(path, projectId) {
        await call("git.reveal", projectId === undefined ? { path } : { path, projectId });
      },
      async watch(params, onChange) {
        const { watchId } = await call("git.watch", params, (v) => gitWatches.set(v.watchId, onChange));
        let unwatched: Promise<void> | null = null;
        return {
          watchId,
          close() {
            unwatched ??= (async () => {
              gitWatches.delete(watchId);
              if (!closed) await call("git.unwatch", { watchId });
            })();
            return unwatched;
          },
        };
      },
    },
    events: {
      async publish(name, payload = null) {
        await call("events.publish", { name, payload });
      },
      async subscribe(name: string, handler: (payload: never) => void): Promise<EventSubscription> {
        const h = handler as (payload: unknown) => void;
        let handlers = busHandlers.get(name);
        if (!handlers) {
          handlers = new Set();
          busHandlers.set(name, handlers);
        }
        handlers.add(h);
        const own = handlers;
        let accepted = busSubscriptions.get(name);
        if (!accepted) {
          accepted = call("events.subscribe", { name });
          busSubscriptions.set(name, accepted);
        }
        const drop = (): boolean => {
          own.delete(h);
          if (own.size > 0 || busHandlers.get(name) !== own) return false;
          busHandlers.delete(name);
          busSubscriptions.delete(name);
          return true;
        };
        try {
          await accepted;
        } catch (err) {
          drop();
          throw err;
        }
        let closing: Promise<void> | null = null;
        return {
          name,
          close() {
            closing ??= (async () => {
              if (drop() && !closed) await call("events.unsubscribe", { name });
            })();
            return closing;
          },
        };
      },
      async hasSubscribers(name) {
        const { subscribed } = await call("events.hasSubscribers", { name });
        return subscribed;
      },
      onSubscribersChange(callback) {
        subscriberListeners.add(callback);
        return () => subscriberListeners.delete(callback);
      },
    },
    notices: {
      async post(notice) {
        await call("notices.post", notice);
      },
      async withdraw(params) {
        await call("notices.withdraw", params);
      },
    },
    close: dispose,
    onClose(callback) {
      if (closed) {
        callback();
        return () => undefined;
      }
      closeListeners.add(callback);
      return () => closeListeners.delete(callback);
    },
  };
}
