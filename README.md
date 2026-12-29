# pomade-kit

Shared library for the Pomade family: the app SDK (Host API client, types, fake host) and shared
pure logic.

Part of the Pomade family — the platform and its rules live in the sibling repo `Pomade`
(`docs/PLATFORM.md`); the protocol is `Pomade/docs/HOST-API.md`.

What belongs here: pure code — no platform state, no side effects beyond its inputs — needed by two
or more pieces of the family. The one runtime part is the keeper library (`pomade-kit/keeper`): apps
run it in their own always-on backends to hold terminal sessions that outlive Pomade.

## Install

```sh
npm install github:dd-voronov/pomade-kit#v0.1.0
```

The package installs from a git tag: npm clones it, installs its dev dependencies and builds
`dist/` through the `prepare` script. ESM only, with TypeScript declarations. Releases are semver
tags (`vX.Y.Z`); pin one. A breaking change is a major version.

| Import | What | Runs in |
|---|---|---|
| `pomade-kit/protocol` | Host API v0 in code: messages, `ProjectRef`, `FileEntry`, `FileChange`, error codes, `Manifest` + `parseManifest`, strip icons (`StripIcon`, `resolveFrameTarget`), app tabs (`AppTabKind`, `AppTabView`, `ownTabForRoute`, `APP_TAB_KEY_RE`, `checkOpenAppParams`, `checkTabTitle`), shortcuts (`AppShortcut`, `parseChord`, `formatChord`, `chordMatches`), quick actions (`AppQuickAction`, `checkQuickActionChoices`, `checkQuickActionRun`, `quickActionRunParams`, `quickActionRoute`, `quickActionDetail`), app state rules, the event bus (`PLATFORM_EVENTS`, event name and payload rules, `parseManifestEvents`, the `EventBus` both hosts run), `HOST_API_VERSION`, message guards, workspace path rules, `readFrontmatter` | browser and Node |
| `pomade-kit/sdk` | `connect()` and the typed client | browser (any `Transport` elsewhere) |
| `pomade-kit/fake-host` | the Host API in memory, for standalone runs and tests | browser and Node |
| `pomade-kit/fake-host/node` | the fake host's socket side: an app's backend and commands connect to it as to Pomade (`serveFakeHost`); the frame relay: a page hosting the app's frames against it (`serveFrameRelay`) | Node |
| `pomade-kit/frontmatter` | field-only frontmatter writes: `setField`, `removeField`, body writes `setBody` / `getBody`, and the block core Pomade's editor uses | browser and Node |
| `pomade-kit/schedule` | the schedule format: `parseSchedule` with readable errors, the occurrence engine, `describeSchedule`, `formatSchedule` | browser and Node |
| `pomade-kit/dates` | date phrases: `parseDatePhrase` (`fri`, `tomorrow`, `+3d`, `-2d`, `nov 20`, `tonight 23:00`, `in 2 hours`), looking forward or back, and `currentDay` with a day boundary | browser and Node |
| `pomade-kit/scanners` | terminal output readers: `MarkerScanner` (Pomade's shell markers), `AttentionScanner` (bell, notifications), `AgentStateScanner` (claude/codex working, idle — with or without background work going — or waiting at a permission, trust, background-work, question or consent prompt, or at a screen no rule names) | browser and Node |
| `pomade-kit/cards` | the card an agent writes and an app shows: its schema, the parameters of `emit_card`, the checks and `createCard`, the card file's format, its index entry | browser and Node |
| `pomade-kit/cards/node` | the card files and threads on disk | Node |
| `pomade-kit/cards/react` | the chart of a merge card's risk ratings, `RiskChart`. Needs React 18 or 19 (an optional peer dependency) | browser |
| `pomade-kit/page-comments` | comments on the text of a rendered page: the script that reports a selection in a page or a frame and draws the marks (`pageCommentsScript`), and the host's side of talking to it (`readPageMessages`) | browser and Node; the script in a page |
| `pomade-kit/node` | the Host API over Pomade's socket for backends and commands (`connectSocket`, `stayConnected`, `launchPomade`), `resolveWorkspace()`, `appStateDir()`; `postNotice()`, `withdrawNotice()` — a notice from a backend or command, and taking it back, with Pomade open or closed; the attach protocol's client (`connectKeeper`, `followSession`, `startKeeper`, `endKeeper`) | Node |
| `pomade-kit/terminal-theme` | what programs in a terminal hear about Pomade's theme, for the process that holds the terminal: `TerminalThemeTalk` (their questions and mode 2031), `terminalThemeOf`. The keeper has it built in | browser and Node |
| `pomade-kit/agent-run` | an agent run in the app's keeper with no visible tab, from the app's backend: following the agent's turns (`createAgentTurns`, `turnTracker`), how the run ended (`agentEnd`, `answeredEnd`), the keychain check (`checkKeychain`), the agent's argv. Needs no `node-pty` | Node |
| `pomade-kit/keeper` | the keeper: holds an app's terminal sessions so they outlive Pomade, and serves the attach protocol (`runKeeper`). Needs `node-pty` (a peer dependency) | Node |

## Connect to Pomade

```ts
import { connect, HostError } from "pomade-kit/sdk";

const result = await connect();                 // never throws
if (result.status === "no-host") showNoHost();  // opened outside Pomade (no answer in 1500 ms)
else if (result.status === "rejected") {
  // "needs-newer-pomade": this Pomade is too old; "app-too-old": the app needs an update
  showRejected(result.reason);
} else {
  const host = result.host;
  host.welcome.project;                         // the project the frame was opened in
  const { surface, icon, route, key, kind } = host.welcome; // what the frame was opened for — render `route`
  await host.info();                            // { pomadeVersion, hostApi, appId, startId, surface, icon?, route, key?, kind?, skills, visible? }
  await host.project.getActive();               // ProjectRef; the Workspace scope when none
  const off = host.project.onChange((project) => { /* switch */ });

  const { entries } = await host.files.readFolder({ path: "Projects/x/docs/roadmap", recursive: true, frontmatter: true });
  // each Markdown entry: frontmatter (null = no block) or frontmatterError (invalid YAML, not a mapping, an unclosed --- block)
  const watch = await host.files.watch({ path: "Projects/x/docs/roadmap", recursive: true }, (changes) => {
    /* FileChange[] — one batch */
  });
  await watch.close();

  await host.strip.setBadge({ icon: "board", count: 3, urgent: true });   // count 0 clears it

  // files.read / files.write (see "Read and write files" below)
  const { content } = await host.files.readFile({ path: "Projects/x/docs/roadmap/T-1.md" });
  await host.files.setField({ path: "Projects/x/docs/roadmap/T-1.md", key: "status", value: "done" });

  await host.state.set("view.alpha", "board");  // any JSON value; null removes the key
  await host.state.get("view.alpha");           // "board"; null when unset
  host.state.onChange((key, value) => { /* another frame of this app set it */ });

  await host.tabs.openApp({ route: "planner/today" });               // open or focus own tab at a route
  await host.tabs.openApp({ route: "board", projectId: "<project id>" }); // …in another project (switches to it)
  await host.tabs.openApp({ key: "output:r42", kind: "output", title: "Scraper · output", route: "output/r42" }); // a keyed tab
  await host.tabs.setRoute("");                 // this frame navigated by itself: Pomade records its tab's route
  await host.tabs.setTitle("Scraper · done");   // retitle this frame's own tab (unless the user renamed it)
  await host.tabs.close();                      // close this frame's own tab
  host.onRouteChange((route) => { /* Pomade navigated this tab: render `route` */ });

  try {
    await host.files.readFolder({ path: "../outside" });
  } catch (err) {
    if (err instanceof HostError) err.code;     // "outside-workspace"
  }
}
```

- Paths are workspace-relative; join a project's root with your own path:
  `joinPath(project.root, "docs/roadmap")` from `pomade-kit/protocol`.
- After `welcome` the client forwards every unhandled (`defaultPrevented === false`) Cmd/Ctrl
  keydown to Pomade (a modifier key pressed alone is not forwarded), so Pomade's shortcuts keep
  working while the app has focus. The decision
  waits one task, so any keydown handler of the app can still claim a key with
  `preventDefault()`. `connect({ keySource: null })` turns it off.
- One bundle serves every surface. `surface` is `"tab"`, `"panel"` or `"overlay"`; `icon` is the manifest
  `strip` icon the frame was opened for (absent for a tab from the new-tab menu); `route` is that
  icon's `route` on a tab, its `panelRoute` (else `route`) on a panel, `""` without an icon. A
  keyed tab's frame also gets its `key` and `kind` (absent on every other frame).
- `host.strip.setBadge` badges one of the app's own strip icons from any of its frames; an icon
  the manifest does not declare is `invalid-params`. Pomade clears an app's badges when its frames
  reload; the app sets them again. `urgent: true` paints the badge red; `waiting: true` (pomade-agents:T-068)
  amber and hollow, for what waits for the person without holding anything up. `urgent` wins when both are
  set. A Pomade that does not know `waiting` accepts the call and shows the plain badge.
- `host.state` is the app's machine-local state (`<userData>/app-state/<id>/` in Pomade), one
  store shared by all of the app's frames — tab, panel, overlay. Keys are non-empty strings of at
  most 200 characters (`STATE_KEY_MAX_LENGTH`); values are plain JSON (`JsonValue`; finite
  numbers, plain objects, nesting ≤ 64) of at most 1 MiB as JSON. A `set` is written atomically
  before it resolves; every *other* frame of the app then gets `state.changed` (`onChange`), so a
  panel sees what the overlay stored without re-reading. `checkStateKey` / `checkStateValue` /
  `isJsonValue` (`pomade-kit/protocol`) are the rules both hosts apply.
- `host.tabs.openApp({ route?, projectId? })` opens or focuses the app's own tab at `route`
  (default `""`) in `projectId` (a `ProjectRef.id`, the Workspace scope included; an unknown id is
  `not-found`), and brings the user there. Without `projectId` a tab frame's call acts in its own tab's
  project, also while another project is in front, and that one stays in front; a panel's or an overlay's
  acts in the active project; a backend's, a command's and a screen frame's in the Workspace scope. Which tab
  it is, in this order: a tab that shows the route already, of several the one used last; the own tab of the
  view at that route (manifest `tabViews[].tab`); the tab of the strip icon at that route (an icon with action
  `tab` or `both`); a **main tab** — one with neither icon nor key, of which a project holds any number —
  navigated to the route: the calling frame's own, else the one used last; else a new main tab. A frame
  showing a tab that is navigated gets
  `route.changed` (`host.onRouteChange`); `host.welcome.route` stays the route the frame opened
  with, `host.info()` answers the current one. A `route.changed` that arrives before the app
  subscribed (a tab restored while the app still mounts) is not lost: the client keeps the latest
  one and hands it to the next `onRouteChange` listener as it subscribes — unless the app called
  `tabs.setRoute` since, which makes its own route the one that stands.
- **Keyed tabs** — `host.tabs.openApp({ key, title?, kind?, route?, projectId? })`: one tab per
  (app, key, project). `key` matches `APP_TAB_KEY_RE` (`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`). Not open
  → a new tab at `route`, right of the active tab, focused, its project made active. Open → focused;
  navigated to `route` when it differs (`route.changed`); retitled when `title` is given. `title`
  (trimmed, non-empty) is the tab's title exactly as given; default: the kind's `title`, else the
  app's name. `kind` names one of the manifest's `tabKinds` (`{ "output": { "title": "Output",
  "icon": "output.svg" } }`): the tab shows its icon (else the app's). `title` or `kind` without
  `key`, a bad key, a blank title or an undeclared kind is `invalid-params`. Without `key`, `openApp`
  is as above, and so are a notice's `openApp` action and an app shortcut: they reach a keyed tab only when it
  shows the route or is the own tab of the view there.
- **In the background** — `openApp({ …, background: true })` opens or updates the tab, keyed or not, without
  coming in front: the active tab and the active project stay. An older Pomade does not know it and opens the
  tab in front.
- **What a keyed tab shows** — `host.tabs.update({ key, projectId?, title?, state?, unread?, quiet? })` changes
  the tab in the tab strip without bringing it in front, from a frame or the backend; a field left out stays:

  ```ts
  await host.tabs.update({ key: "session:s1", projectId: "alpha", state: "working" });  // or "needs-you", "idle"; null = none
  await host.tabs.update({ key: "session:s1", projectId: "alpha", state: "idle", unread: true });
  ```

  `state` shows as on an agent's terminal tab. `unread` marks what the person has not seen: the tab in front —
  the active one of the active project, with no screen over it — is never unread, and coming in front clears it.
  Pomade's window does not count here: a tab in front of a minimized window is not marked, though its frame's
  `visible` (below) is false. `quiet: true` keeps the tab out of its project's unread number,
  as a crewmate's terminal is. `title` follows `setTitle`'s rule: the user's own name stays. `projectId`
  defaults as for `openApp`: a tab frame's own project, whichever project is in front. A tab that
  is not open is `not-found`, malformed params `invalid-params` (`checkUpdateAppTab`), an older Pomade
  `unknown-method`.
- **Whether the person can see this frame now** — `host.info()` answers `visible`, and
  `host.onVisibilityChange(cb)` hears each change (`visibility.changed`, sent to that frame without subscribing).
  It is true only while the frame can be seen: a tab frame while its tab is in front in the active project, a
  panel, overlay or screen frame while that shows (a tab or panel behind a screen does not) — and Pomade's window
  is neither minimized nor wholly hidden (covered by other windows, on another Space, the display asleep or
  locked). A window covered in part counts as seen. Subscribe first, then ask, and no change is missed. It is for
  what only matters while someone looks: streaming, polling, marking read. `visible` is
  absent for a backend and a command, and from an older Pomade.
- `host.tabs.setRoute(route)` tells Pomade the route the frame's own tab is at after the app navigated
  by itself (a card closed): Pomade records it for that tab — a main one, keyed or an icon's — and
  sends no `route.changed` back. From then on `host.info()`, a reload and a restart use it, and a
  later `openApp`, notice or app shortcut to any other route navigates the tab (`route.changed`) —
  the route Pomade last sent included. An icon's tab clicked from its strip icon is only focused: it
  stays where the app is. Any string is a route (`checkTabRoute`); a non-string is `invalid-params`.
- `host.tabs.setTitle(title)` retitles the frame's own tab — any of the app's tabs — unless the
  user renamed it (then it resolves and changes nothing). `host.tabs.close()` closes the frame's own
  tab as the user's close does; the answer arrives first. `setRoute`, `setTitle` and `close` only from a tab frame: a panel's or an
  overlay's call is `invalid-params`, a backend's or a command's `capability-denied` (frame-only).
- `host.close()` detaches the client: no more events, pending calls reject.

## Look like Pomade — design tokens and theme

An app uses Pomade's design tokens and Pomade's theme, never the Mac's appearance
(`prefers-color-scheme` can be dark while Pomade is light):

```ts
import "pomade-kit/tokens.css";             // --bg, --text, --accent, --border, --space-2, --radius-md, …
import { connect, followTheme, applyTheme } from "pomade-kit/sdk";

const result = await connect();
if (result.status === "connected") followTheme(result.host);   // at once: Pomade shows the frame when it has painted
else applyTheme("light");
```

- `pomade-kit/tokens.css` is Pomade's own tokens (`Pomade/src/renderer/tokens.css`) as CSS custom
  properties on `:root`, with `color-scheme`: Diamond light, and Diamond dark under
  `:root[data-theme="dark"]`. It is generated by Pomade's `scripts/kit-tokens.mjs`
  (`node scripts/kit-tokens.mjs --kit <this repo>` writes `src/tokens/tokens.css`) — never edit it
  by hand; Pomade's unit tests fail while the kit it pins ships a different copy.
- `followTheme(host, root?)` puts Pomade's theme on `root` (default `document.documentElement`) now and
  on each change, and returns the stop function: `data-theme` says `light` or `dark`, and the theme's own
  colours go onto the root's style with its `color-scheme`, over the ones of `tokens.css`. Nothing of the
  theme before is left; what the app itself set on the root's style stays. A Pomade that says only light or
  dark gets the kit's set of that kind. `applyTheme(theme, root?)` puts one on once: `"light"`, `"dark"` or
  a `ThemeInfo`.
- **What the app draws itself** (a canvas, a nested frame's document) takes the colours from the theme:

  ```ts
  host.theme.get();     // "dark" — whether it is light or dark
  host.theme.info();    // { id: "neon-club", name: "Neon club", base: "dark", tokens: { "--bg": "#120b1f", … } }
  host.theme.onChange((theme, info) => draw());   // every change, also from one dark theme to another
  ```

  `info` is `null` in a Pomade that says only light or dark. After `followTheme`, `getComputedStyle(root)`
  has the right colours in every case; register `onChange` after it. `data-theme` keeps its value from one
  dark theme to another, so watching that attribute misses the change. Every frame hears it without
  subscribing, a socket client when it subscribes. `host.welcome` has `theme` and `themeInfo` as they were
  at the handshake.
- **The side panel.** What Pomade draws behind a panel shows where the page is unpainted. Put the surface on
  the root and paint nothing there: no background on `html`, `body` or an element that fills the page.

  ```ts
  document.documentElement.dataset.surface = host.welcome.surface;
  ```
  ```css
  body { background: var(--panel-raised); }
  :root[data-surface="panel"] body { background: none; }
  ```

  It needs the root's `color-scheme` to be Pomade's: `followTheme` sets it, so set none of your own (a
  `<meta name="color-scheme">` included).
- **No flash on load.** Pomade shows a frame once its page has painted after the welcome; `connect()` tells it.
  Call `followTheme` as soon as `connect()` answers, before anything that waits.

## Read and write files

Capabilities: `files.read` for `readFile`, `files.write` for every write. Paths are
workspace-relative and name an entry below the root.

```ts
await host.files.readFile({ path });                       // { content, size, mtimeMs } — UTF-8 text
await host.files.readFile({ path, frontmatter: true });    // + { frontmatter } or { frontmatterError } (Markdown files)
await host.files.setField({ path, key: "status", value: "done" });   // { changed }
await host.files.setField({ path, key: "tags", value: ["a", "b"] }); // value: string | number | boolean | null | string[]
await host.files.removeField({ path, key: "parked" });     // { changed }
await host.files.setKeyLines({ path, key: "repeat", text: formatSchedule("repeat", schedule) });   // { changed } — a mapping
await host.files.setField({ path, key: "status", value: "done", ifMtime: read.mtimeMs });   // every write takes ifMtime
await host.files.setBody({ path, body: "New body\n" });    // { changed } — the frontmatter block's bytes stay
await host.files.create({ path: "Projects/x/docs/roadmap/T-9.md", content: "---\nid: T-9\n---\n" });
await host.files.write({ path, content });                 // replace an existing file's text
await host.files.move({ from: path, to: "Projects/x/docs/roadmap/done/T-1.md" });   // move or rename
const results = await host.files.delete([path, "Projects/x/docs/roadmap/T-2.md"]);  // to the Trash
// [{ path, ok: true }, { path: "Projects/x/docs/roadmap/T-2.md", ok: false, error: { code: "not-found", message } }]
```

- `setField` / `removeField` are the kit's own `setField` / `removeField` run by the host on the
  file: only the key's lines change, every other byte stays (see "Write one frontmatter field").
  `setBody` keeps the frontmatter block and the blank lines after it, and replaces the rest.
  `changed: false` = the bytes were identical; nothing was written and no watch event fires.
- `setKeyLines` writes one key as its own YAML lines, verbatim — for a value `setField` does not
  take (a mapping, a list of mappings, a block scalar): `text` is `key:` at column 0 plus its value
  lines, as `formatSchedule` returns it (see "Write one frontmatter field"). It replaces the key's lines (or appends them at the end of
  the block) and every other byte stays (the kit's `setKeyLines`). `text` that is not exactly that
  key's lines as valid YAML is `invalid-params`.
- `ifMtime` (on `write`, `setBody`, `setField`, `removeField`, `setKeyLines`): the `mtimeMs` the app
  read. When the file's mtime differs at the moment of the write, nothing is written and the call
  fails with `changed-on-disk` — a Board drag or a Planner tick never lands on a file an agent
  rewrote since the read. Pomade checks it immediately before the atomic rename, under its own
  per-file write lock (HOST-API §4 "Conditional writes").
- `readFile({ frontmatter: true })` adds the file's frontmatter record exactly as `readFolder`
  reports it (Markdown files only), from the same read as `content` and `mtimeMs`.
- `create` makes missing parent folders and refuses a taken path (`already-exists`); `write` needs
  an existing file (`not-found`); `move` creates missing parent folders and refuses a taken `to`
  (`already-exists`).
- `delete(paths)` moves files to the macOS Trash (Finder can put them back) and resolves with one
  `{ path, ok, error? }` per path, in order (`path` as passed). Each path fails only its own entry:
  `not-found`, `invalid-params` (a folder, the root), `capability-denied` (`.pomade`),
  `outside-workspace`, `io-error`; the others still go. A symlink goes as the link itself. Only a
  `paths` that is not a list of strings, or longer than `FILES_DELETE_MAX_PATHS` (1000), rejects the
  call (`invalid-params`). Watches hear each delete; a file open in Pomade keeps its buffer and says
  it no longer exists on disk.
- Refusals are `HostError`s: `unreadable-frontmatter` (invalid YAML or an unclosed `---` — nothing is
  written), `unsupported-key`, `changed-on-disk` (`ifMtime`), `invalid-params`, `outside-workspace` (also for a write that would
  leave the workspace through a symlink), `not-found`, `io-error`.
- The workspace's `.pomade` folder (Pomade's own config and state) is out of reach: every path a
  method takes — read, list, watch, write, both ends of a move, a symlink's location and target,
  a picked folder, a file to open — is refused with `capability-denied` when it is at or inside
  `.pomade`, by the path given and by its real path (a symlink into `.pomade` is refused too).
  Listings leave it out and watches never report it. `isPomadeFolderPath(path)` in
  `pomade-kit/protocol` is the rule. One exception: `agentTabs.launch` / `resume` take a git worktree under
  `.pomade/worktrees` as `cwd` ("Agent tabs").
- Pomade's editor treats an app's write like any outside write: a doc open with unsaved edits
  shows "File changed since your edits" and nothing is overwritten.

## Projects

```ts
const { workspace, groups, projects } = await host.project.list();   // sidebar order
projects[0];   // { id, kind: "project", name, root, groupId, groupPath: ["Building tools", "Tools"], icon }
groups[0];     // { id, name, parentId, path: ["Building tools"], icon }
```

**Icons.** `icon` is the project's or group's icon as the Projects panel shows it (`ProjectIcon`), or
`null` when none is chosen — Pomade shows its default glyph there; draw your own default. Absent =
a Pomade that doesn't send icons (before 0.5.0): draw your default too.

```ts
function drawIcon(icon: ProjectIcon | null | undefined, el: HTMLElement): void {
  if (icon == null) el.textContent = initialsOf(name);             // your default
  else if (icon.kind === "emoji") el.textContent = icon.text;      // a glyph, drawn as text
  else if (!icon.tint) el.style.backgroundImage = `url("${icon.url}")`;
  else {                                                           // a one-colour mark: your colour
    el.style.maskImage = `url("${icon.url}")`;
    el.style.backgroundColor = "currentColor";
  }
}
```

A picture is a `data:` URL, so it loads in any frame, from a backend too, and under a page's own
Content-Security-Policy as long as its `img-src` allows `data:` (no policy, or none for images, does).
A picture the user chose comes as a square of `PROJECT_ICON_PICTURE_SIZE` (128) px, cropped to its
middle as the panel crops it; a mark from Pomade's icon library comes as an SVG with `tint: true`, to
be drawn in your own colour as Pomade draws it in its. A project's new icon is a `project.updated`
with `changes: ["icon"]` (below), always alone; a group's sends no event.

Project ids are stable: renames, moves and regrouping keep them, so store ids and look names and
roots up with `project.list()` / `project.getActive()`. `project.onChange` fires when the user
switches project or picks the sidebar's Workspace item (`kind: "workspace"`, root `""`), and when
the active project is renamed or moved.

**Per-project settings and agents** (`project.read` to read, `project.write` to change):

```ts
const { settings } = await host.project.getSettings({ projectId });          // this app's own; {} when none
await host.project.setSettings({ projectId, settings: { backlog: "docs/roadmap", view: null } });  // merge; null removes
const { visibleAgents } = await host.project.getAgents({ projectId });       // ["*"] = every agent
await host.project.setAgents({ projectId, visibleAgents: ["claude", "claude-coder"] });
```

Settings are plain JSON (`JsonValue`), at most 64 KiB per app per project
(`PROJECT_SETTINGS_MAX_BYTES`); each app sees only its own. They live with the project in Pomade's
workspace config, so they follow renames and moves. The Workspace scope (`"__workspace__"`) has no
settings and offers every agent. `pomade-kit/protocol` exports the shared checks: `jsonProblem`,
`mergeProjectSettings`, `settingsSizeProblem`, `normalizeVisibleAgents`, and `projectOffersAgent` with
`agentStartRefusal` — an app's agent tab starts only an agent the project offers (Agent tabs, below).

To follow a project's group, visible agents, icon and settings as they change — in Pomade's sidebar,
from another app or from this one — subscribe to `project.updated` (declared in the manifest's
`events.subscribe`):

```ts
await host.events.subscribe("project.updated", ({ project, changes }) => {
  if (changes.includes("group")) showGroup(project.groupPath);          // project is a ProjectInfo
  if (changes.includes("agents")) void host.project.getAgents({ projectId: project.id }).then(showAgents);
  if (changes.includes("settings")) void reloadSettings(project.id);    // this app's own settings only
  if (changes.includes("icon")) showIcon(project.id, project.icon);
});
```

**Project scope — app scope folders** (`project.read` to list, `project.write` to change). A file
under a project's root carries no `Outside this project` mark in Pomade; an app puts a folder of its
own — inside the workspace or outside it — in a project's scope the same way:

```ts
const { path } = await host.project.addScopeFolder({ projectId, path: `Pomade-Notes/${name}` });  // as stored
await host.project.addScopeFolder({ projectId, path: "/Users/me/notes" });   // outside the workspace: absolute
const { paths } = await host.project.getScopeFolders({ projectId });         // this app's own, in order
await host.project.removeScopeFolder({ projectId, path });                   // unknown = no-op
```

Adding a folder again changes nothing, and a folder that does not exist yet is accepted, so an app
can add its folders each time it starts. A path is workspace-relative or absolute; Pomade stores it
workspace-relative when it lies inside the workspace, matching an absolute path against the
workspace case-insensitively where the volume is (the macOS default), so one folder is never stored
twice (`scopeFolderPath` in `pomade-kit/protocol` is the rule; its third argument, `caseInsensitive`,
defaults to `true`). The workspace root, an ancestor of it, `/`, a relative path climbing out of the
workspace and `~` paths are `invalid-params`, the workspace's `.pomade` folder `capability-denied`; at most
`SCOPE_FOLDERS_MAX` (64) per app per project. Pomade keeps them per project and machine, never shows
them in the file tree, applies them only while the app is installed and available, and deletes them
when the app is removed. The Workspace scope has none (`invalid-params`).

**Bring a project to the front** (`tabs.open`):

```ts
await host.project.activate(projectId);        // "__workspace__" = the Workspace scope
```

`project.activate(projectId)` makes a project the active one, as a click on its row in Pomade's
Projects panel does: its own active tab shows, and no tab is opened, focused or reordered (to focus a
tab, use `agentTabs.focus` or `tabs.openApp`). The active project again changes nothing. An unknown id
is `not-found`, a missing or non-string one `invalid-params`. `project.changed` reaches the app's
frames as for any switch. It answers a backend and a command too. The fake host changes its active
project and fires `project.changed`.

**Create a project, or add a folder as one** (`project.create` — a capability of its own; `project.write`
does not give it):

```ts
const { project } = await host.project.create({ name: "QuizLab", groupId, folder: { new: "Projects/quizlab" } });
await host.project.create({ name: "Notes", folder: { existing: "Notes" } });              // ungrouped, no git
await host.project.create({ name: "Scratch", folder: { new: "Scratch", git: false } });   // no repository
```

It does what Pomade's New project dialog does: `folder.new` creates the folder (and its missing parents)
and must not exist yet; `folder.existing` must be a folder already. `git` starts a repository with a
first commit `Start <name>` — on by default for a new folder, off for an existing one, as the dialog's
"Track with git" — and is refused (`invalid-params`) for an existing folder another repository tracks; a
folder that already is a repository is left as it is. The project joins the end of its group
(`groupId`, any depth; absent or `null` = ungrouped) with every agent visible, `project.created` fires,
and the answer is `{ project: ProjectRef, gitProblem? }` — `gitProblem` only when the repository or its
first commit could not be made (git does not know who you are: it says what to run); the project is
created all the same. The project is not made active (`project.activate` does that).

Refused before anything is written: a name another project has — compared case-insensitively — or
`"Workspace"`, and a folder that already is a project's, are `already-exists`; so are a new folder that
exists and the workspace root (the Workspace project's folder). An existing folder that does not exist is
`not-found`, a file `io-error`, an unknown group `not-found`; an absolute path or one climbing out of the
workspace `outside-workspace` (a symlink too), `.pomade` `capability-denied`. A folder inside another
project's, or holding one, is allowed. `checkProjectCreateParams` and `projectCreateRefusal` in
`pomade-kit/protocol` are the rules; it answers a backend and a command too. The fake host creates the
folder, adds the project and fires `project.created`; it runs no git — a repository asked for lands in
`fake.startedRepos` (`{ root, message }`), and an existing folder under a scripted repository (`git`
option) refuses one.

## Choose a folder

```ts
const { path } = await host.files.pickFolder({ root: project.id, initial: "Projects/x/docs" });  // files.read
if (path !== null) save(path);   // workspace-relative; null = cancelled
```

Pomade opens its native folder dialog at `initial` (when it is inside the root, else at the
root). `root` is a project id — absent or `"__workspace__"` for the whole workspace. A folder
outside the root is refused in the dialog, which opens again until the user picks one inside or
cancels.

## Show a file or folder in Files

```ts
await host.files.reveal({ path: "Apps/runner/jobs" });                         // files.read
await host.files.reveal({ path: "Projects/x/docs/roadmap/T-1.md", projectId: project.id });
```

Pomade opens its Files panel, expands the tree down to `path` and selects it and scrolls it into view —
the same reveal as the Files tree's "Reveal in tree". `path` is a workspace-relative file or folder
(`""` = the workspace root, which only opens the panel). `projectId` names the project whose panel shows it
(default: the active project; a backend's or a command's, the Workspace scope); Pomade switches to that
project. A path outside that project's folder is shown in the Workspace scope's panel instead. A missing
path is `not-found`, a path outside the workspace `outside-workspace`. The fake host records each reveal in
`fake.reveals` (`{ projectId, path }`, `projectId` being the project whose panel shows it) and switches to it.

## Choose a file

```ts
const { path } = await host.files.pickFile({ under: "Projects/x/templates", extensions: ["md", "txt"] });  // files.read
if (path !== null) save(path);   // workspace-relative; null = cancelled
```

Pomade opens its native file dialog at `under` (a workspace-relative folder; absent or `""` = the
whole workspace; a missing folder is `not-found`). `extensions` (without the dot, matched
case-insensitively) are the kinds the dialog offers; absent = any file. A file outside `under` or
of another extension is refused in the dialog, which opens again until the user picks a fitting
file or cancels.

## Find files by name

```ts
const results = await host.files.findByName({ words: ["VISION.md", "plan", "docs/roadmap/"] });  // files.read
for (const { word, matches, more } of results) {
  // matches: [{ path: "Projects/x/docs/VISION.md", kind: "file", level: "project" }, …] — nearest first
}
await host.files.findByName({ words: ["README.md"], projectId: "p1", within: ["p1", "p2"] });
```

One call looks up a list of words in Pomade's name index — the one behind Cmd+hover in a terminal and the
Editor — and answers each word on its own, in the order asked. A word is a file or folder name
(`VISION.md`), a name without its extension (`VISION` finds `VISION.md`, `LICENSE` finds `LICENSE`), or a
path, whole from the workspace root or its last segments (`docs/VISION.md`); a trailing `/` asks for
folders only. Matching ignores case and goes by whole segments: `docs-reviewed/x.md` does not match
`session-docs-reviewed/x.md`. The workspace's ignored items and the build and vendor folders the index skips
(`node_modules`, `dist`, …) are never searched.

Every match says its `level`, seen from `projectId` (default the frame's own project; a backend's or a
command's, the Workspace project): `"project"` inside that project's folder, `"group"` inside the folder of a
project of its group — the top-level group with all its sub-groups — and `"workspace"` anywhere else. The
Workspace project has only the `"workspace"` level, an ungrouped project no `"group"` level. Matches come
nearest level first; within a level a name written in the word's exact case first. A word answers at most
`FIND_BY_NAME_MAX` (20) matches and `more: true` says there were more: the nearest level fills first, so a cut
never hides a nearer match. `within` (project ids; `"__workspace__"` = everything) keeps only matches inside
those projects' folders. At most `FIND_BY_NAME_WORDS_MAX` (200) words per call; an empty word answers no
matches. An unknown project id is `not-found`.

`pomade-kit/protocol` holds the rules both hosts apply: `nameScope` (the levels' folders),
`parseNameWord` and `nameWordMatches` (what a word matches), `rankNameMatches` (the order and the cut), and
`checkFindByNameParams`.

## Symlinks

Capability `files.symlink`, plus the folders in the manifest:

```jsonc
{ "capabilities": ["files.symlink"], "symlinks": ["Projects/*/links"] }   // "*" = any one folder name
```

```ts
await host.files.symlink({ path: "Projects/alpha/links/spec", target: "Knowledge/specs/alpha" });
await host.files.removeSymlink({ path: "Projects/alpha/links/spec" });   // the link only, never its target
```

The link must sit directly in a declared folder, reached without passing through a symlinked
folder (`capability-denied` otherwise); missing folders are created; the link is written
relative. A taken path is `already-exists`, a missing target `not-found`; `removeSymlink` on
anything that is not a link is `invalid-params`. `symlinkScopeCovers(scopes, path)` in
`pomade-kit/protocol` is the rule both hosts apply.

## Open tabs

Capability `tabs.open`. The tab opens right of the active tab of `projectId`'s tab strip (default
the active project; `"__workspace__"` = the Workspace scope), and Pomade switches to that project.

```ts
await host.tabs.openFile({ path: "Projects/x/docs/roadmap/T-1.md" });           // focuses it when already open
await host.tabs.openTerminal({ cwd: "Projects/coda", command: "npm run dev", title: "Coda web" });
await host.tabs.openTerminal({ cwd: "", projectId: "__workspace__" });          // a plain shell at the root
```

`command` is one line, typed and run once the shell is ready (Relaunch runs it again); `title`
names the tab (default: the command). A missing path or folder is `not-found`, a folder passed as a
file (or the reverse) `io-error`, an unknown project `not-found`.

```ts
await host.tabs.openBrowser({ key: task.id });                                   // an agent's browser page, in its project
```

```ts
await host.tabs.openAttached({ session: { app: "pomade-runner", session: "svc:coda-web" } });   // any app's session
await host.tabs.openAttached({ session: { app: "hello", session: "ticker" }, title: "Ticker", projectId: "p1" });
```

`openAttached` opens (or focuses) a terminal tab attached to a session an app's keeper holds
("Attached terminals" below), by reference — the owning app is not asked. `title` replaces the
session's own; the tab shows the owner's name after it ("Coda web · Runner"). A malformed reference
is `invalid-params`.

```ts
await host.tabs.openLink({ url: "https://example.com/docs" });                   // where the person's setting says
await host.tabs.openLink({ url: "http://localhost:5173/board", projectId: "p1" });
```

`openLink` opens a web link exactly as a link in Pomade's own views opens: the person's "Web links
open in" setting sends it to a browser tab (right of the active tab of `projectId`, and Pomade
switches there, as above) or to the Mac's default browser, where nothing in Pomade moves. The
address is an absolute `http:` or `https:` URL; any other scheme — `file:`, `javascript:`,
`mailto:` — or text that is no URL is `invalid-params`. `checkWebLink(url)` in `pomade-kit/protocol`
is the rule both hosts apply.

## Agent tabs

Pomade's agent tabs (pomade:E-033; HOST-API §4 `agentTabs`): the session bound to each, its title,
what the agent is doing — and focus, launch, resume, send a text, interrupt a turn, close.

```ts
const tabs = await host.agentTabs.list({ projectId: "p1" });   // AgentTabInfo[] (agentTabs.read)
// { tabId, projectId, agentId, cwd /* absolute, the session-store key */, launchedAt, sessionId | null,
//   title, titleSource: "default" | "user" | "app", unnamed, state: "working" | "needs-you" | "idle" | "exited",
//   groupId? /* a group's session only */, seen? /* false: a turn ended and the person has not looked since */ }
await host.agentTabs.setTitle(tabs[0].tabId, "G4 tickets");     // agentTabs.write
await host.agentTabs.setTitle(tabs[0].tabId, null);             // the session is unnamed: italic default title + dot
await host.agentTabs.focus(tabs[0].tabId);                      // tabs.open
const { tabId } = await host.agentTabs.launch({ agentId: "claude-pm", projectId: "p1", mode: "full-autonomy", prompt: "Triage the inbox" });
await host.agentTabs.resume({ agentId: "claude", sessionId: "5f0c…", projectId: "p1" });  // focuses a live tab already on it
await host.agentTabs.resume({ agentId: "claude-pm", sessionId: "5f0c…", mode: "full-autonomy", model: "opus", effort: "high", background: true });  // in a mode, on a model and effort
await host.agentTabs.launch({ agentId: "claude", projectId: "p1", prompt: "Fix the flaky test", background: true });    // nothing comes to the front
await host.agentTabs.launch({ agentId: "codex", projectId: "p1", model: "gpt-5.5", effort: "high", prompt: "Review the diff" });   // on a named model and effort
await host.agentTabs.launch({ agentId: "claude", projectId: "p1", prompt: "Fix the build", background: true, crewmate: true });   // a crewmate: no unread count
await host.agentTabs.launch({ agentId: "claude", groupId: "g1", cwd: "Apps/crew/groups/g1", prompt: "Hello" });   // a group's session: no project, no tab strip
await host.events.subscribe("agentTab.changed", ({ tab, changes, session }) => { /* opened · closed · session · title · state · project · seen */ });
```

`background: true` on `launch` and `resume` opens the tab without bringing it to the front: the active
project, the active tab and the keyboard focus stay as they are, and a tab already bound to the session is
returned without being focused. The answer comes when the tab is open, before the prompt is submitted: the
session is known when `agentTab.changed` says so. When the agent shows neither its input box nor a prompt of
its own (folder trust, a permission) for 30 s, the prompt is dropped: the launching app hears
`agentTab.promptDropped` `{ tabId, projectId, agentId }` (declare it in the manifest's `events.subscribe`),
and the person a toast. The tab stays; `sendText` hands the text over once the agent takes it. An agent that
ends first drops it too, and `agentTab.changed` says `closed`. `cwd` may be a git worktree Pomade made under the
workspace's own `.pomade/worktrees` (`isPomadeWorktreePath`), or a folder inside one; any other path under
`.pomade` is `capability-denied`.

**`state` and `seen`** (pomade-agents:T-068). `idle` means the turn is over, also when the person's unsent text
stands in the agent's input box; `sendText` and `close` still look at the box themselves (`draft`). `seen` is
`false` once a turn ended while the tab was not in front in Pomade's window in focus, until it is there; it
stays `false` while a new turn runs, so read it with `state: "idle"`. It is absent for a group's session and
with a Pomade that does not say: treat absent as seen. A change of it is an event of its own,
`changes: ["seen"]` (`splitAgentTabChanges`): a turn that ends unseen gives a `["state"]` event, its `tab.seen`
already `false`, and a `["seen"]` one, in either order. An app on an older kit does not get the `seen` events and hears all others as before.
In the fake host `updateAgentTab(tabId, { state: "idle", seen: false })` ends a turn unseen, and `focus` (or a
`resume` that brings the tab to the front) makes it seen.

**`focus`** makes the tab's project active and the tab its active tab; a group's session is in no tab strip,
`invalid-params`. After a restart, the agent tabs of a project not opened yet wait to come back, listed
`exited`. `focus` on one brings it back as a click would: its project comes to the front and its agent
resumes on its session in the tab — `agentTab.changed` says `state`, `idle`. A `resume` of the session such a
tab holds brings that tab back too and returns its `tabId`, never a second tab: in front with its project
active, or, with `background`, left where it is. `sendText` never brings one back (`exited`). An agent whose
session ended stays `exited` on `focus`, and a `resume` of its session opens a new tab. In the fake host a seeded tab with
`waitingToComeBack: true`, or `setAgentWaitingToComeBack(tabId, true)`, waits to come back.

**An app starts only an agent its project offers** (pomade:T-397): `launch` and `resume` of an agent the
project's visible agents (`project.getAgents` / `project.setAgents`; `["*"]` = every agent) do not list are
`capability-denied`, with a message that names the project and the agent — a `resume` that a live tab
already holds too. The Workspace project offers every agent. The checks run in order: an agent not in the
roster is `not-found` first. The person starts any agent anywhere, and so does the roster app
(`ROSTER_APP_ID`, `pomade-agents`): its Roster and Sessions view start what the person picks. In
`pomade-kit/protocol`, `agentStartRefusal({ appId, projectName, visibleAgents, agentId })` is the rule both
hosts apply (`null` when the start goes on) and `projectOffersAgent(visibleAgents, agentId)` its test of
the list; in the fake host a project's `visibleAgents` (seeded, or `updateProject`) and the manifest's
`id` decide it.

**`model`** on `launch` starts the agent on a model as its CLI names it (pomade:T-395): Pomade adds
`--model <model>` to the agent's command, for Claude and Codex agents alike, and does not check that the
model exists — an unknown one shows as the CLI's own error in the tab. It is trimmed and must be one word:
empty, a blank, a line break, a control character or a leading `-` is `invalid-params`. Absent, the agent runs on its own model (its
settings, or what its command or mode names). The named model wins over a model flag of the launch mode's
`args` (Pomade leaves that flag out) and over one in a Claude agent's command (the later flag wins). Codex
refuses the flag twice, so in Pomade a Codex agent whose command itself names a model (`--model`, `-m`) is
`invalid-params`; a shell alias that hides one is not seen, and its tab shows Codex's error. In Pomade a
tab launched on a model keeps it, and Pomade passes it again when it revives that tab.

**`mode`** on `resume` (pomade:T-395) resumes the session in one of the agent's modes, as on `launch`:
its `args` go with the agent's resume command (`claude --dangerously-skip-permissions --resume <id>`,
`codex --dangerously-bypass-approvals-and-sandbox resume <id>`). Absent, the session resumes with none of
them — the agent's own settings (in Pomade, a tab of an earlier run that the call brings back runs in
the mode it ran in). A mode the agent does not have is `invalid-params`. A live tab already
bound to the session is returned (or focused) as it runs: its mode does not change.

**`model`** and **`effort`** on `resume` (pomade:T-395) work as on `launch`, with the same form and the
same flags, on the agent's resume command (`claude --resume <id> --model opus --effort high`): an app that
resumes a session whose tab is closed has no tab to keep them, and Claude's effort holds for one session
run only. Absent, the session resumes on the agent's own (in Pomade, a tab of an earlier run that the
call brings back runs on the model and effort it ran on). A live tab already bound to the session is
returned as it runs. The fake host keeps the mode, the model and the effort in `openedAgentTabs`.

**`effort`** on `launch`, beside `model`, sets the effort level the agent works at (pomade:T-395), as
its CLI names it: Pomade adds `--effort <effort>` to a Claude agent's command (Claude takes `low`,
`medium`, `high`, `xhigh`, `max`, and warns and uses its default on any other) and
`-c model_reasoning_effort=<effort>` to a Codex agent's (Codex has no flag of its own). Pomade checks only
the form, the same as `model`'s. Both go after the launch mode's `args`, so they win over the same setting
there. In Pomade the tab keeps the model and the effort and passes them again when it revives the tab.

**`crewmate: true`** on `launch` marks the tab a crewmate (pomade:T-404): an agent the app runs on the
person's behalf, as a first mate runs its crew. Its tab keeps its own unread dot, but the dot does not add
to its project's unread count in the Projects panel (nor to a folded group's). When the person quits
Pomade while crewmates are working, the quit confirmation says how many are at work. In Pomade the tab
keeps the mark while its agent runs, a revive after a restart included; when the agent hands the shell
back the tab is a terminal again and the mark goes. Anything but a boolean is `invalid-params`; `false`
is the default. `resume` takes it too, for the tab it opens: a crewmate resumed into a new tab stays one; a live tab
already bound to the session is returned as it is, marked or not. The fake host keeps it in `openedAgentTabs`
(`crewmate: true`).

**`groupId`** on `launch` and `resume` (pomade:T-403) starts a **group's session**: an agent session that
belongs to a top-level group (`project.list` `groups`, `parentId: null`), not to a project — Crew's first
mate. It has no project's tab strip and never comes to the front; the app shows it in its screen's popups
(`popups.open` with `{ kind: "terminal", tabId }`, which offers no "Open in project" for it). `cwd` is the
app's choice, default the workspace root, and every roster agent may run there (no project's agents list
applies). `agentTabs.list` shows it with `projectId: "__workspace__"` and its `groupId`; `setTitle`,
`sendText`, `interrupt` and `close` work as for any tab the app opened, and `focus` is `invalid-params`.
In Pomade it adds to no unread count, a quit counts it among the agents still running, and it is kept
across a restart: Pomade revives it at launch in its mode, on its model and at its effort, with no project
to wait for. When its agent hands the shell back, or the group is deleted, the agent ends and the session's
tab closes (`agentTab.changed` `closed`). A group that becomes a sub-group keeps it. A sub-group is
`invalid-params`, an unknown group `not-found`; `groupId` with `projectId`, or with `crewmate`, is
`invalid-params`. `groupSessionProblem(groupId, parentOf)` in `pomade-kit/protocol` is the group check
both hosts apply. The fake host takes the groups from `FakeHostOptions.groups` and records `groupId` in
`openedAgentTabs`.

**`sendText`** submits a text to an agent that runs (pomade:T-382, `agentTabs.write`), in any project,
without showing its tab:

```ts
const r = await host.agentTabs.sendText({ tabId, text: "Approved.\nOne change: …", sessionId });
if (!r.sent) keepForLater(r.reason);   // "needs-you" | "exited" | "other-session" | "draft": nothing was typed
```

Several lines arrive as one message; an agent on a turn takes it as its next one. A refusal is a
result, not an error — keep the text and try again on `agentTab.changed` of that tab: `needs-you`
(the agent waits at a permission, folder-trust or question prompt, where an Enter would answer it),
`exited` (no agent runs in the tab), `other-session` (the tab is not known to be on `sessionId`: a
`null` binding counts), `draft` (the person's unsent text is in the way; no event says it is gone).
A closed or unknown tab rejects with `not-found`. In the fake host `updateAgentTab` sets the state and
the session, `setAgentDraft` a draft, and `sentAgentTexts` lists what was sent.

**`close`** ends the agent in a tab the app opened and closes the tab (pomade:T-393, `agentTabs.write`), as
the person's own close does but without asking them — for an app that is done with an agent it started:

```ts
const r = await host.agentTabs.close(tabId);
if (!r.closed) report(r.reason);   // "unknown-tab" | "not-yours" | "working" | "needs-you" | "draft": the tab stays as it was
```

An app may close only a tab it opened: one its `launch` started, or its `resume` opened (not a tab
`resume` only returned or focused); in Pomade also a terminal it opened in which an agent then started.
Pomade keeps that with the tab across restarts. Closing kills the agent's process; `agentTab.changed` says
`closed`. A refusal is a result, not an error, and there is no way to force one: `unknown-tab` (no agent
tab has the id — closed already, or a plain terminal now), `not-yours` (the person or another app opened
it), `working` (on a turn, work its turn started still runs, or not settled yet after a start),
`needs-you` (it waits at a prompt for the person), `draft` (the person's unsent text is in its input box).
An agent that has exited closes at once. For `working` and `needs-you`, try again on `agentTab.changed`
with `state: "idle"`; no event says a draft is gone. In the fake host the app's own `launch` and `resume` tabs are its own, a seed with
`openedByApp: true` is too, and `closedAgentTabs` lists what it closed.

**`endBackgroundWork: true`** on `close` (pomade:T-406) closes an agent whose turn is over but whose background
work still goes — a shell its turn left running, which Claude Code counts in its footer ("· 1 shell") — and
ends that work with it; without it such an agent is refused `working`, and its `state` is `idle` all along, so
no `agentTab.changed` says when the work ends:

```ts
const r = await host.agentTabs.interrupt(tabId);   // a stop: the turn ends…
if (r.interrupted || r.reason === "idle") await host.agentTabs.close(tabId, { endBackgroundWork: true });   // …then the agent, its shells too
```

A turn that still runs is refused `working` all the same, and a wait, a draft and another's tab as without the
option. Claude Code ends its background shells when its tab closes (a `nohup` one too, 2.1.356). In the fake
host `setAgentBackgroundWork(tabId, true)` gives an idle agent such work.

**`interrupt`** ends the current turn of the agent in a tab the app opened (pomade:T-399, `agentTabs.write`);
the agent and its tab stay — for an app that stops what an agent it started is doing:

```ts
const r = await host.agentTabs.interrupt(tabId);
if (r.interrupted) await host.agentTabs.close(tabId);   // a stop: the turn ends, then the agent
else report(r.reason);   // "unknown-tab" | "not-yours" | "idle" | "needs-you" | "exited" | "working"
```

Pomade presses the key the agent's CLI takes for it — Esc, for Claude Code and Codex alike, the person's
own interrupt — and resolves once the turn has ended: the agent rests at its prompt, ready for `sendText`
or `close`. An agent at a permission or question prompt is on a turn too: the Esc answers the prompt No and
the turn ends. Ownership is as for `close`. A refusal is a result, not an error, and nothing is pressed:
`unknown-tab`, `not-yours`, `idle` (on no turn — nothing to interrupt; work its turn started, as a shell
left running, may still go), `needs-you` (it waits at a prompt outside a turn — folder trust, consent, or a
screen no rule names — where the key would answer it), `exited` (no agent runs). `working`: the key went
in, but the turn had not ended when Pomade stopped waiting for it (a few seconds); `agentTab.changed` with
`state: "idle"` says when it does. Text the person typed into the agent's input box stays there. Claude
Code puts a message it has not begun to answer back into its input box; Pomade clears it when Pomade
handed that message over (`launch`'s `prompt`, `sendText`) and the person has typed nothing into the tab
since — otherwise the text stays, and `close` answers `draft`. In the fake host a tab that works or waits
(`needs-you`) is interrupted and turns `idle`, `refuseAgentInterrupt(tabId, reason)`
makes its interrupts answer `needs-you` or `working`, and `interruptedAgentTabs` lists what was interrupted.

A change that includes `session` also says why (`session`, absent otherwise): `{ cause, previousSessionId }`
— `cause` is `"first"` (the first session of an agent launched in the tab, no resume), `"clear"` (a
new, empty session: claude `/clear`, `/reset` or `/new`, codex `/clear` or `/new`), `"fork"` (a copy
of the session: claude `/branch`, codex `/fork`, or any new transcript that records its parent —
claude `forkedFrom`, codex `forked_from_id`), `"resume"` (an existing session taken up: a resume
launch, an in-session `/resume`) or `"unknown"` (Pomade cannot tell: the binding went to `null`, a
session bound by hand, a retry bind after the tab already had a session); `previousSessionId` is the
session the tab was bound to just before, or `null`. A fork names its parent there, so an app can call it "G4 grill (fork)".

Inside a Pomade terminal `POMADE_TAB_ID` names the tab, so a command finds its own tab in the list.
An agents app serves Pomade's roster as `roster.list` (`RosterListResult`, `checkRosterList`,
`providerModes`); Pomade falls back to its own scan when the app is absent or not answering.

It also answers Pomade's questions about sessions (pomade:E-043; `SESSIONS_APP_ID`):

```ts
// sessions.forRepo — the Git panel's branch ↔ session link: sessions started at or below a
// repository / worktree folder, optionally on one branch. Newest activity first.
{ folder: "/ws/Projects/app/.claude/worktrees/t1", branch?: "agent/t1" }
  → { sessions: RepoSession[] }   // { id, agent, name | null, status, live, cwd, branch | null, project | null, startedAt, lastActiveAt }
// sessions.liveIn — "is an agent live here?" (merge blocking, pomade-git's skip): agent tabs
// (prompted or not), Runner runs and apps' own sessions at or below the folder.
{ folder: "/ws/Projects/app" } → { live: boolean, sessions: LiveSession[] }   // { sessionId | null, agent, cwd | null, source: "tab" | "run" | "provider", job | null, state?, pids? }
```

A session's `status` is one of `SESSION_STATUSES`: `"active" | "on-hold" | "finished" | "done" | "done-skip"`. A
Pomade on a kit that does not know `finished` leaves such a session out of `sessions.forRepo`'s answer.

A live session's `state` (`LiveAgentState`: `"working" | "needs-you" | "idle"`, `LIVE_AGENT_STATES`)
says what the agent is doing when the app knows; absent, Pomade counts it as working. `pomade-git`
skips a repo only for an agent that works or waits for the person, not an idle one. A run is never
`idle`. The source `provider` is a session an app runs itself, without a terminal (`ProviderSession.live`,
"Agent providers" below). `pids` are root processes of the session: a process descended from one of them is
this session's, whatever its program is called.

**`cwd: null`** says that the session changes no folder and its processes are not to be waited for, wherever they
stand. It is allowed only with `pids`, is in the answer whatever folder was asked, and does not make `live` true:
`live` is true exactly when a session with a folder is in the answer. Without such an entry `pomade-git`, which
finds every `claude` and `codex` process by its working directory, would wait for the session. A session that
changes no folder and names no `pids` is not in the answer.

`checkRepoSessions` drops a malformed session (a malformed answer is no answer: no link);
`checkLiveIn` refuses a malformed answer whole, and Pomade answers from its own terminals. A source it does
not know is no fault: the session is read as `source: "other"`, `state: "working"`. **One compatibility
break:** a kit from before `provider` refuses an answer with that source whole, so an agents app answers with
it only to a Pomade whose kit knows it; with an older one Pomade falls back to its own terminals.

## Git state

Capability `git.read`. Pomade serves its own git snapshot — the one its file tree and sidebar
show — so a read runs no git command.

```ts
const { repos } = await host.git.getState();                          // every repo, sorted by root
const mine = await host.git.getState({ projectId: project.id });      // the project's repos
const watch = await host.git.watch({ projectId: project.id }, (repos) => render(repos));
await watch.close();
await host.git.reveal(repo.absPath);                                  // show it in the Git panel
await host.git.reveal(run.path, project.id);
```

Each `GitRepoState`: `name` (the folder name the Git panel shows — the name `pomade-git` accepts),
`root` (workspace-relative, `""` = the workspace root), `absPath` (absolute), `remoteUrl` (the
upstream's remote, else `origin`, else the first remote; `null` = local only), `branch` (`null` when detached), `upstream` (`null` when the branch
tracks nothing), `ahead` / `behind` (0 without an upstream), `hasCommits`, `changes` (`{ path,
status, from?, dir? }` — `modified` · `new` · `conflict` · `renamed` · `deleted`; `dir: true` = an
untracked folder as one entry), and `error` when the repo could not be read.

A project's repos are the repos at or below its folder plus the nearest repo holding the folder
(`gitReposInScope(repos, root)` in `pomade-kit/protocol`); absent `projectId` or `"__workspace__"`
= every repo. A watch delivers the scope's repos whenever they change (`git.changed`), follows a
project that moves, and ends with the frame (a reload drops it). An unknown project is
`not-found`.

`git.reveal(path, projectId?)` takes the person to a repo in Pomade's Git panel: Pomade switches to
the project, expands the side panel, brings Git forward and scrolls the repo's row into view. `path`
is the repo's working-tree root, absolute — `GitRepoState.absPath` or a `pomade-git` run's
`GitRunResult.path`; no repo with that root is `not-found`. `projectId` works as for `files.reveal`
(default the active project; a backend's or a command's, the Workspace scope; unknown = `not-found`);
a repo outside that project's scope is shown in the Workspace scope's panel. It answers a backend
and a command too. The fake host records each in `fake.gitReveals` and matches `path` against its
scripted repos' `absPath`.

### `pomade-git` runs and scheduled jobs

Pomade's `pomade-git` command prints `GitRunOutput` with `--json` (`{ op, job, at, results:
GitRunResult[] }`; each result `{ repo, path, op, status: "done" | "skipped" | "failed", reason,
steps, commit }`; each step `{ step: "agents" | "commit" | "pull" | "push" | "fetch", outcome,
detail, commits? }` — `commits`, on a `pull` step that is `done` only, is the number of commits got
from the remote, 0 when up to date; `isGitRunOutput` / `isGitRunResult` check one). A scheduler that targets repos
serves `jobs.forRepo` (`REPO_JOBS_APP_ID` = `pomade-runner`, `REPO_JOBS_METHOD`): `{ repo: { name,
path } }` → `{ jobs: RepoJob[] }` (`{ id, name, operation, schedule, nextRun, lastResult, route }`);
Pomade's repo row reads it through the broker, `checkRepoJobs` drops a malformed job, and no
answer means no row.

Its operations on branches and worktrees (`GIT_BRANCH_OPS`: `worktree`, `rebase`, `merge`, `remove`,
`list`) print `GitBranchOutput` instead (`{ op, job, at, results: GitBranchResult[] }`). A result has the
same `repo, path, op, status, reason, steps, commit`, and always `branch`, `worktree` (the folder made,
removed, or holding the branch; `null` = none), `conflicts` (the files that conflicted, `[]` otherwise) and
`list` (`null` but for `list`: `{ main, checkout: { branch, uncommitted, agents }, branches:
GitBranchEntry[] }`, each entry `{ branch, tip, worktree, current, ahead, behind, uncommitted, landed,
agents }`). `isGitBranchOutput` / `isGitBranchResult` check one. `GIT_RUN_OPS` stays the list a scheduler
can target.

A job name given to `pomade-git --job` is one line, at most `JOB_NAME_MAX_LENGTH` (100) characters.
The command's exit code is `GIT_RUN_EXIT_OK` (0: every repo done or skipped), `GIT_RUN_EXIT_FAILED`
(1: a repo failed) or `GIT_RUN_EXIT_USAGE` (2: the command line was wrong, nothing ran).

## Events

The event bus (`pomade:E-031`). Pomade and apps publish; apps subscribe; a publisher can ask whether
anyone listens. Declare both sides in the manifest — a call on an undeclared name is
`capability-denied`, a malformed one `invalid-params`. A platform event the host does not know (one
a newer Pomade publishes) is harmless: the manifest check moves it from `subscribe` to `unknown`
with a warning (below), `subscribe` on it resolves, and nothing ever arrives — so subscribing to a
new platform event never raises the Pomade an app needs:

```jsonc
"events": {
  "publish": ["run.started", "run.finished"],                        // your own events, unqualified
  "subscribe": ["pomade.ready", "project.renamed", "pomade-agents:session.closed"]
}
```

```ts
const sub = await host.events.subscribe("project.renamed", ({ project, previous }) => { /* … */ });
await host.events.subscribe("pomade-agents:session.closed", (payload) => { /* JsonValue */ });
await sub.close();                                  // the host subscription ends with its last handler

if (await host.events.hasSubscribers("run.finished")) {
  await host.events.publish("run.finished", { runId: "r1", ok: true });   // plain JSON ≤ 64 KiB; default null
}
host.events.onSubscribersChange((name, subscribed) => { /* first subscriber came / last one left */ });
```

**Platform events** (`PLATFORM_EVENTS`, payloads typed by `PlatformEvents`):

| Event | Payload | When |
|---|---|---|
| `pomade.ready` | `{ startId }` | Pomade restored the workspace's tabs. Sticky: a later subscription gets it at once. `startId` names this launch of Pomade: new at every start, the same over reconnects and workspace switches within it; `host.info()` answers it too |
| `project.created` | `ProjectRef` | a project was added |
| `project.renamed` | `{ project, previous }` (`ProjectRef`s) | a project's name or folder changed |
| `project.removed` | `ProjectRef` — the project as it was | a project left the workspace (the user removed it); its id is never used again — drop what you keep for it |
| `project.opened` | `ProjectRef` | a project (or the Workspace scope) became active for the first time since Pomade started |
| `project.changed` | `ProjectRef` | the active project changed; every frame gets it without subscribing |
| `project.updated` | `{ project: ProjectInfo, changes }` — `changes` ⊆ `"group"` · `"agents"` · `"settings"` · `"icon"` (`PROJECT_CHANGES` order) | a project moved to another group or its group path changed, its visible agents changed, its icon changed (chosen, changed or taken away; always its own event, `["icon"]`, so an app on an older kit, which drops it, loses nothing else), or the app's own settings for it changed. `settings` goes **only to the app whose settings changed**; a write by the app itself is heard too |
| `agentTab.exited` | `{ tabId, projectId, agentId, sessionId \| null, reason }` | an agent process in a tab ended — `reason` `exit` · `crash` · `tab-closed` · `quit` |
| `agentTab.promptDropped` | `{ tabId, projectId, agentId }` | a background launch's prompt was not handed over: the agent showed neither its input box nor a prompt of its own for 30 s. The tab stays. Delivered **only to the app whose launch opened the tab** (`EventBus.publishTo`) |
| `attachedTab.action` | `{ session: { app, session }, action, projectId }` | a person clicked a header action the app contributed on an attached tab; delivered **only to the app that owns the session** (`EventBus.publishTo`) |
| `power.sleep` · `power.wake` | `{}` | the Mac is about to sleep · is awake again |
| `app.backend` | `{ app, state: "started" \| "stopped" }` | an app's backend began, or ended for whatever reason (an update, a crash, a removal). Not sticky |
| `browsers.changed` · `browsers.returned` · `browsers.slotFree` · `browsers.unanswered` | "Browser pages for an app's agents" below | one of the app's browser pages changed, or its agent is to be woken; delivered **only to the app whose browser it is** |
| `workspaceRow.changed` | `{ hidden }` | the user hid the app's row under Workspace, or shows it again; delivered **only to the app whose row it is**. Not sticky: `workspaceRow.get` says how it is now |

**App events** travel as `<appId>:<event>` (`pomade-runner:run.finished`); an event name is
dot-separated lowerCamel words (`EVENT_NAME_RE`, at most 64 characters). A published event reaches
every subscribed frame of every app — hidden ones too — except the publishing frame itself. An app
may subscribe to its own events (`"subscribe": ["pomade-runner:run.finished"]` in `pomade-runner`):
its backend publishes, its frames hear it.
Subscriptions end with the frame (a reload subscribes again). `EventBus` (`pomade-kit/protocol`)
is the bookkeeping Pomade and the fake host share; `checkPublish` / `checkSubscribe` /
`checkHasSubscribers` are their call checks.

## Notices

`pomade:E-032`. A notice shows as a toast in Pomade and stays in its Notices list; a click runs its
action. No capability, except that an action opening a file, a terminal or an attached terminal needs `tabs.open`.

```ts
await host.notices.post({
  title: "Run failed",                           // one line, ≤ 200 characters
  body: "Nightly commit-push: conflict in Knowledge",   // optional, ≤ 2000
  action: { kind: "openApp", route: "runs/r42" },       // optional: what a click does
});
// action kinds: { kind: "openApp", route?, projectId? } — your own tab, exactly tabs.openApp
//               { kind: "openFile", path, projectId? } · { kind: "openTerminal", cwd, command?, title?, projectId? }
//               { kind: "openAttached", session: { app, session }, title?, projectId? } — exactly tabs.openAttached
//               { kind: "openPage", page } — a page of your own app: { tab: { key, kind?, title?, route?, projectId? } }
//                 or { screen: { screen?, key?, route? } }
```

`openPage` takes an `AppPage` of the posting app (`checkAppPage`) and needs no capability. A tab without
`projectId` opens in the project the notice was posted in. A screen or a tab kind the app does not declare
shows only at the click. An older Pomade refuses the whole notice (`invalid-params`): post it again with
`openApp`.

**A notice you can take back** has a `key`, your app's own name for it (any string, 1–200 characters):

```ts
await host.notices.post({ title: "Card 7 needs you", key: "card-7", action: { kind: "openApp", route: "cards/7" } });
await host.notices.withdraw({ key: "card-7" });   // its row, its toast and its count go; an unknown key is no error
```

Posting a key again replaces your notice: with the same title, body and action nothing changes (it keeps
its place and stays read, no toast); with other content it is news — unread, on top, with a toast. Keys
are per app. Notices last for one run of Pomade: to keep the open ones over a restart, post them again
with their keys on `pomade.ready`. `fake.notices` follows the same rules.

Pomade coalesces a burst from one app into one toast ("4 more from Runner"), and the user can mute
an app's notices (they still land in the list). `checkNotice` (`pomade-kit/protocol`) is the rule
every host applies.

**From a backend or a command** — with Pomade open or closed:

```ts
import { postNotice } from "pomade-kit/node";
const r = await postNotice({ title: "Commit & push failed", body: "Knowledge: conflict" }, { source: "pomade-git" });
r.delivered;                                    // "pomade" (shown now) | "queue" (r.path: the queued file)
```

`withdrawNotice({ key }, { source })` takes a notice back the same way, with the same answer. A notice
withdrawn before Pomade opens is never shown. `source` must be the id your app has over the socket: a key
belongs to its source. Calls for one key made in one process run in the order you make them.

With Pomade running it sends `notices.post` over the socket — over `options.host` (a connected
client) or a short connection made with the identity in the environment (`POMADE_APP_ID`, …). With
Pomade closed, no identity configured, or the connection lost before Pomade answered (Pomade quitting
mid-post), it writes one JSON file into `<userData>/notices/queue/`
(a dot-file renamed into place); Pomade drains the folder at launch and watches it while running. `source` is the app's id (or the
platform command's name); the target is the installed Pomade unless `stable: false` (the dev one), and
`POMADE_USER_DATA` overrides both (`pomadeUserData()`). The file format is `QueuedNotice`
(`parseQueuedNotice`, `NOTICE_QUEUE_DIR`, `queuedNoticeFileName` in `pomade-kit/protocol`); a withdrawal's
is `QueuedWithdrawal`, and `parseQueueFile` reads both.

A command run in one of Pomade's terminal tabs posts that tab's project's notice: its environment
names the tab (`POMADE_TAB_ID`, `POMADE_PROJECT_ID`), and `postNotice` passes it along both ways — in
the socket `hello` and as `tabId` / `projectId` in the queued file. A backend's, or a command's run
anywhere else, is a Workspace notice.

A post counts as delivered when `notices.post` resolves; an error Pomade answers with (`HostError`,
for example `capability-denied`) is thrown and nothing is queued; any other failure of the post is a
lost one and the notice is queued instead. Delivery is at least once: a post whose answer is lost
after Pomade took it is queued too, so that notice may show again at the next launch (one with a `key`
replaces itself, so it never shows twice).

## Develop and test without Pomade — the fake host

```ts
import { createFakeHost } from "pomade-kit/fake-host";
import { connect } from "pomade-kit/sdk";
import manifest from "./public/manifest.json" with { type: "json" };

const fake = createFakeHost({
  manifest,                                     // sets the app id and the granted capabilities
  groups: [{ id: "tools", name: "Tools" }],      // optional; `parent` nests a group, `icon` gives its icon
  projects: [{ id: "alpha", name: "Alpha", root: "Projects/alpha", group: "tools",
              settings: { backlog: "docs/roadmap" }, visibleAgents: ["claude"],
              icon: { kind: "emoji", text: "🚀" } }],    // settings, visibleAgents and icon optional
  activeProject: "alpha",                       // omit for the Workspace scope
  files: { "Projects/alpha/docs/roadmap/E-001-x.md": "---\nid: E-001\nstatus: planned\n---\n" },
  git: [{ name: "alpha", root: "Projects/alpha", absPath: "/Users/me/ws/Projects/alpha",
          remoteUrl: "git@github.com:me/alpha.git", branch: "main", upstream: "origin/main",
          ahead: 1, behind: 0, hasCommits: true, changes: [] }],               // optional; git.getState's repos
});

const result = await connect({ transport: fake.transport });   // in-process
```

It implements all of HOST-API v0 with the same messages: frontmatter exactly as Pomade reads it
(js-yaml `JSON_SCHEMA` with non-finite numbers kept as their source text, Pomade's editor block
detection), the Workspace scope as `WORKSPACE_PROJECT_ID` (`"__workspace__"`), Pomade's default tree ignore list
(`.git`, `node_modules`, `.DS_Store`; `ignore` option), the manifest's capabilities, every error
code, and the events. An app's scope folders live per project in memory; `workspaceRoot` (default
`/fake/workspace`) is the absolute folder the workspace stands for; `webLinksOpenIn` (`"pomade"`, the default, or
`"default-browser"`) is the setting `tabs.openLink` follows. `files.findByName` matches every file and folder the
workspace lists (ignored items left out) by the same rules as Pomade's index. Test controls emit the events Pomade would:

| Control | Emits |
|---|---|
| `fake.writeFile(path, content)` | `create` (and one per new parent folder) or `change` |
| `fake.writeFile(path, content, { silent: true })` | — (the bytes and the mtime change, no watch hears it: a change the app finds only by reading — its `ifMtime` write then fails with `changed-on-disk`, as in Pomade) |
| `fake.failNextWrite(path, failure)` | — (the app's next write to `path` fails once, after the checks Pomade makes first (`not-found`, `ifMtime`): any `files.write` method naming it, either end of a `move`, a `delete` entry. `failure` is `"permission"` → `io-error` `EACCES: permission denied, …`, `"io-error"` → `io-error` `EIO: i/o error, …`, `"already-exists"` → `already-exists`; failures queue up) |
| `fake.deleteFile(path)` | `delete` |
| `fake.rename(from, to)` | `rename` (file or folder) |
| `fake.batch(() => …)` | the changes inside as one `files.changed` per watch |
| `fake.setActiveProject(id \| null)` | `project.changed` |
| `fake.setTheme("light" \| "dark" \| themeInfo)` | `theme.changed` when it changes (start with the `theme` option, default `"light"`; `fake.theme` and `fake.themeInfo` read it, `fake.onTheme(cb)` hears it). `"light"` and `"dark"` are a Pomade that says no more; a `ThemeInfo` is one with colours of its own |
| `fake.updateProject(id, { name?, root?, group?, visibleAgents?, icon? })` | `project.renamed` to its subscribers when the name or folder changed, `project.updated` when the group, the visible agents or the icon changed (`icon: null` takes it away), and `project.changed` when it is the active project and its name or folder changed (the id stays) |
| `fake.startedRepos` | — (every repository `project.create` asked for with `git`, in order: `{ root, message }`; the fake host runs no git) |
| `fake.removeProject(id)` | `project.removed` (the project as it was) to its subscribers, then `project.changed` to the Workspace scope when it was the active project; its group, agents and settings go with it |
| `fake.clickNotice(index?)` | — (the user clicks a notice the app posted, default the last: its action runs as in Pomade, landing in `openedTabs`). `fake.notices` lists the notices posted, normalized: a key once, a withdrawn one gone |
| `fake.ready()` | `pomade.ready` with the `startId` option, default `"fake-start"` (sticky: later subscriptions get it at once) |
| `fake.renameAgentTab(tabId, title)` / `fake.updateAgentTab(tabId, { sessionId?, state?, projectId?, seen?, … }, cause?)` / `fake.closeAgentTab(tabId)` | `agentTab.changed` naming what changed (the user renamed it; a session bound, a state change, a move, `seen` in an event of its own; it left the list). A session change carries `session: { cause, previousSessionId }` — `cause` as given, else `first` for a tab that had none and `unknown` otherwise; `unknown` whenever the session becomes `null`. Seed tabs with `agentTabs`, the launchable roster with `roster` (default claude, codex), resumable sessions with `sessions`; `fake.agentTabs`, `fake.openedAgentTabs`, `fake.focusedAgentTabs` record what happened (a tab opened with `background: true` has `background: true` there and does not switch the active project; a launch or resume with a `model` or an `effort` has it there). A folder under `.pomade/worktrees` counts as a worktree when it, or a folder above it, holds a `.git` file |
| `fake.dropAgentPrompt(tabId)` | `agentTab.promptDropped` for the tab: its background launch's prompt was not handed over; the tab stays |
| `fake.setAgentDraft(tabId, draft)` | — (the person has unsent text in the agent's input box, or it is gone: `agentTabs.sendText` and `agentTabs.close` answer `draft` meanwhile). `fake.sentAgentTexts` lists every text sent, `{ tabId, text }`; `fake.closedAgentTabs` every tab the app closed |
| `fake.setAgentWaitingToComeBack(tabId, waiting)` | `agentTab.changed` `state` when the tab was not `exited` (`true`: Pomade restarted and the tab's project is not opened since — the tab waits to come back, listed `exited`; `agentTabs.focus`, and `agentTabs.resume` of its session (no second tab; `background` leaves the active project), bring it back `idle` with `agentTab.changed`, `agentTabs.sendText` answers `exited` and leaves it waiting. `false`: its session ended for good — focus leaves it `exited`, resume opens a new tab). A seed with `waitingToComeBack: true` starts waiting |
| `fake.setAgentBackgroundWork(tabId, running)` | — (work the agent's turn started, a shell left running, still goes, or has ended: while the agent is idle `agentTabs.close` answers `working` unless the app passes `endBackgroundWork: true`, and `agentTabs.interrupt` answers `idle`) |
| `fake.refuseAgentInterrupt(tabId, reason)` | — (the tab's `agentTabs.interrupt` answers `reason` until set back to `null`: `"needs-you"`, its agent waits at a prompt outside a turn; `"working"`, its turn does not end in time). `fake.interruptedAgentTabs` lists every tab whose turn the app interrupted |
| `fake.emitEvent(name, payload)` | a platform event or another app's `<appId>:<event>` to the frames subscribed to it |
| `fake.workingAgents` · `fake.powerHold` · `fake.refusePowerHold(refuse)` | — (the agents of the backend's last `work.report`, `[]` once it is gone; the reason of its `power.hold`, `null` when nothing is held; `true`: the system refuses the next holds, `io-error`, until set back) |
| `fake.subscribeAs(appId, name, heard?)` | — (another app subscribes to this app's event `name`: `hasSubscribers` turns true and `events.subscribersChanged` fires; what it hears is pushed to `heard`; returns its unsubscribe). `fake.published` lists every `events.publish` (`{ name, payload }`), `fake.subscriptions` the names the frames subscribe to |
| `fake.readFile(path)` | — (returns the file's text: what the app's writes left) |
| `fake.symlink(path, target)` | `create` (a link listings report as its target's kind) |
| `fake.isSymlink(path)` | — (true when a symlink is at `path`) |
| `fake.answerPick(path \| null)` | — (queues the user's next picker choice, a folder for `pickFolder` and a file for `pickFile`; an answer outside the root, of the wrong kind or, for `pickFile`, of another extension is refused and the next answer used; none left = cancel). `fake.pickRequests` logs `{ kind, root, initial }` per picker, plus `extensions` for `pickFile` (its `under` is both `root` and `initial`) |
| `fake.setGitRepos(repos)` | `git.changed` to each git watch whose scope's repos changed |
| `fake.openedTabs` | — (every `tabs.openFile` / `openTerminal` / `openApp`, in order: `{ kind: "file", projectId, path }` · `{ kind: "terminal", projectId, cwd, command?, title? }` · `{ kind: "app", projectId, route, key?, title?, tabKind?, background? }`; the call switches the active project like Pomade, unless in the background) |
| `fake.openedLinks` | — (every `tabs.openLink`, in order: `{ url, place, projectId }` — the address normalized (`checkWebLink`), `place` the `webLinksOpenIn` option it followed, the target project; `place: "pomade"` switches the active project like Pomade, `"default-browser"` moves nothing) |
| `fake.reveals` | — (every `files.reveal`, in order: `{ projectId, path }` — the project whose Files panel shows the path, the Workspace scope's when the path lies outside the target project's folder; the call switches the active project like Pomade) |
| `fake.gitReveals` | — (every `git.reveal`, in order: `{ projectId, path }` — the project whose Git panel shows the repo, the Workspace scope's when the repo is outside the target project's scope, and `path` as passed; the call switches the active project like Pomade) |
| `fake.openAppTab({ projectId?, icon?, route? })` | `project.changed` when the project changes (the user opens the app: with neither `icon` nor `route` from the new-tab menu, a new main tab at the default view every time; with `icon` by a strip icon whose action opens a tab, that icon's tab, only focused when open; with `route` at a page — a quick action, a notice, a shortcut — the tab `tabs.openApp({ route })` goes to; returns the tab) |
| `fake.appTabs` · `fake.appTabChanges` · `fake.onAppTab(listener)` | — (the app's own tabs as Pomade's tab strip keeps them, below: the open tabs `{ tabId, projectId, icon?, route, key?, kind?, title?, renamed?, state?, unread?, quiet? }`, every `{ change: "open" \| "focus" \| "route" \| "title" \| "update" \| "close", tab }` in order, and a listener for each as it happens; returns its unsubscribe) |
| `fake.focusAppTab(tabId)` · `fake.appTabInFront` | — (the user picks one of the app's tabs: it comes in front with its project, and is read · the app's tab in front: the active one of the active project with no screen over it, else `null`. It decides `unread` and the `visible` of the tab's frames, attached or not. The fake host knows the app's own tabs only: a file or terminal opened leaves the app's tab in front) |
| `fake.renameAppTab(tabId, title)` · `fake.closeAppTab(tabId)` | — (the user renames one of the app's tabs — `tabs.setTitle` and `openApp`'s `title` then leave it — or closes it: it leaves `fake.appTabs`, and the frames showing it get `onClose`) |
| `fake.overlays` | — (every `overlay.open`, in order: `{ route, height?, anchor }` — `height` as given, absent when none; `anchor` `"center"` when none) |
| `fake.overlayResizes` | — (every height an overlay frame asked for with `overlay.resize`, in order, as given) |
| `fake.pictureShows` | — (every `pictures.show`, in order: `{ paths, start }` — the paths normalized, `start` 0 when none was given) |
| `fake.panelShows` | — (every `panel.show`, in order: `{ icon, route? }` — the icon shown, the call's or the app's first panel icon; `route` as given, absent when none) |
| `fake.screenPopups(key?)` · `fake.closePopup(item?, key?)` · `fake.openPopupPage(viewKey, key?)` · `fake.popupFrameSize` | — (a screen frame's popups as `PopupsState`; the user's × on one, or on all; a click on "Open in project" of a view that shows; the frame size the popups are laid out in, default `{ width: 1280, height: 800 }`) |
| `fake.screenOpens` | — (every `screen.open`, in order: `{ screen, key?, route? }` — the screen shown, the call's or the app's first; `key` and `route` as given, absent when none) |
| `fake.openedPages` | — (every `apps.open`, in order: `{ app, page }` — the page as Pomade serves it: `{ tab }` with `projectId` the project it opened in, `{ screen }` with `screen` resolved; a page of the app itself is in `fake.openedTabs` or `fake.screenOpens` too) |
| `fake.groupRowCounts` | — (the numbers the app set with `groupRow.setCount`, by top-level group id; a cleared group is absent) |
| `fake.workspaceRowCount` · `fake.workspaceRowHidden` | — (the number the app set with `workspaceRow.setCount`, 0 = none; whether the user hid the row) |
| `fake.hideWorkspaceRow(hidden)` | `workspaceRow.changed` when it changes (the user hides the app's row under Workspace, or shows it again) |
| `fake.clickWorkspaceRow()` | — (the user clicks the row: its screen opens without a key, recorded in `fake.screenOpens`; a hidden row throws) |
| `fake.browsers` | `browsers.*` (the user and the pages behind the app's browsers: "Browser pages for an app's agents" below) |

**The app's own tabs.** `tabs.openApp` (and a notice's `openApp` action, and `fake.openAppTab({ route })`)
opens or focuses the app's tab as Pomade does, by the order "Connect to Pomade" gives: the tab that shows the route, used last;
the view's own keyed tab; the strip icon's tab, one per icon per project; the calling frame's main tab; the
main tab used last; a new main tab. An open tab is navigated when it is elsewhere (`route` change, then `focus`);
a strip icon click (`fake.openAppTab({ icon })`) only focuses. Used last = in front of its project last. For
several main tabs, open them as the user does: `fake.openAppTab()` per tab. With `key`, it is that keyed tab — one per key per
project, opened at `route` with its title (`title`, else its kind's, else the app's name), or
navigated (`route`), retitled (`title`) and focused. The project becomes active. `tabs.setRoute`,
`tabs.setTitle` and `tabs.close` from a frame attached with `{ tabId }` record that tab's route
(`route`, no `route.changed` to the caller; another frame showing the tab is navigated), retitle
(`title`) and close (`close`, after the answer; the frame's `onClose` runs) that tab. A frame attached with
`{ tabId }` (`attach`, `createTransport`, `mountApp`) shows that tab: it opens at the tab's icon and
route and gets `route.changed` when the tab moves; its own `navigate(route)` moves the tab. A
browser harness mounts a frame for every `open` it hears from `fake.onAppTab`:

```ts
fake.onAppTab(({ change, tab }) => {
  if (change === "open") mountApp(fake, { src: appUrl, tabId: tab.tabId });
});
```

A frame opened with `attach(post, { route })` / `mountApp(fake, { src, route })` starts at that route,
and `connection.navigate(route)` / `mounted.navigate(route)` sends `route.changed` as Pomade
does. `createFakeHost({ state: { pins: ["a"] } })` seeds the app state and `fake.state` reads it back
(a snapshot; unset keys are absent); `fake.keys` lists the forwarded keys; `fake.badges` holds the badges the app set
(`{ board: { count: 3, urgent: true } }`, with `waiting: true` on an amber one; a cleared icon is absent), `fake.groupRowCounts` the group rows'
numbers (`{ "g-top": 3 }`); `fake.createTransport()` gives
another frame; `createFakeHost({ hostApi: 1 })` makes the handshake reject.

A frame opens as a tab from the new-tab menu by default. Open it for a strip icon or as a panel
with `fake.createTransport({ surface: "panel", icon: "board" })` (also `fake.attach(post, open)`
and `mountApp(fake, { src, surface, icon })`); `welcome` and `host.info` then carry the icon and
its resolved route, exactly as Pomade resolves them. An icon the manifest does not declare opens
the default view (no icon, route `""`).

**Browser e2e (Playwright):** a harness page creates the fake host, puts it on `window` for the
specs, and hosts the app's page in an iframe with `mountApp(fake, { src: appUrl })` — the app
runs unchanged, as inside Pomade. The frame carries `allow="clipboard-write"`, as Pomade's app frames
do: `navigator.clipboard.writeText` after a click works, reading the clipboard is denied. Working setup: `e2e/harness/` and `e2e/hello.spec.ts`, run by
`playwright.config.ts` (the built app served on one origin, the harness on another).

**An app that serves an agent provider's reports, or makes them:** `createTestProvider` and a stand-in
agents app, "Agent providers" below.

**An app with a backend** runs it against the fake host's socket, below; its frames then need the
same fake host, in Node: the frame relay hosts them (below, "The frame relay").

**`dev:fake`:** serve such a harness page with a fixture workspace from the app's own Vite dev
server, with `?app=` pointing at the app's page — a standalone app with live, scriptable data. With
a backend: `serveFakeHost` + `serveFrameRelay` on one fake host, the backend spawned with `env()`,
and the relay's `url` opened in a browser (`port` fixes it).

## The fake host's socket side — a backend against the fake host

An app's backend and commands connect to the fake host as to Pomade: the same socket, the same
handshake and messages (HOST-API §3 "Socket"), so `connectSocket`, `stayConnected` and
`postNotice` run unchanged.

```ts
import { createFakeHost } from "pomade-kit/fake-host";
import { serveFakeHost } from "pomade-kit/fake-host/node";

const fake = createFakeHost({ manifest, projects, activeProject: "alpha" });
const pomade = await serveFakeHost(fake, { userData: "/tmp/my-app-test" });   // socket path ≤ 103 bytes
const backend = spawn(process.execPath, ["backend/main.mjs"], { env: { ...process.env, ...pomade.env() } });

await waitFor(() => pomade.clients().some((c) => c.role === "backend"));
await fake.callApi("sessions.last", { cwd });        // the broker → the backend's api.serve → back
fake.appTabs;                                         // what its tabs.openApp did
backend.kill();
await pomade.close();                                 // Pomade quits: connections end, the socket goes
```

- **Where:** the socket is `<userData>/run/pomade.sock` (0600 in a 0700 folder); the app's key is
  issued at `<userData>/app-keys/<appId>` (32 random bytes, hex, 0600 in a 0700 folder; an existing
  key is kept) — Pomade's layout. `pomade.key`, `pomade.keyFile`, `pomade.socketPath`.
- **`pomade.env(role = "backend")`** is the environment Pomade gives the app's backend or a
  command: `POMADE_APP_ID`, `POMADE_APP_KEY_FILE`, `POMADE_CLIENT`, `POMADE_SOCKET`,
  `POMADE_APP_STATE` (the app's state folder, below), `POMADE_WORKSPACE` (the fake host's
  `workspaceRoot`) and, for a backend, `POMADE_KEEPER_SOCKET` (`<userData>/run/keepers/<appId>.sock`).
  A test that starts a backend with a keeper kills the keeper too.
- **The app's state folder** is `<userData>/app-state/<appId>`, Pomade's layout, or the folder the
  `appState` option names (`pomade.appState`); it exists once `serveFakeHost` resolves, and stays
  when the server closes — like the key, it is the caller's (a test removes its `userData`).
- **Identity:** `hello` must carry the manifest's app id, the key in the key file now (deleting the
  file revokes it) and a role the app has — `backend` needs a manifest `backend`, `command` needs
  `commands`; anything else is `reject` `unauthorized` (Pomade's platform client `pomade` too: the
  fake hosts one app). The version is checked first. The connection stays open after a `reject`;
  a new `hello` starts a new session.
- **A session** is the fake host's, with surface `backend` / `command`: `welcome` with `route: ""`,
  no icon and the active project; no event it did not subscribe to (`project.changed` too); the
  frame-only methods `capability-denied`; the Workspace scope wherever a call's project is
  optional (`files.reveal`, `files.findByName`, `git.reveal`, `tabs.*`, `agentTabs.launch` / `resume`, a notice's action); the manifest's
  capabilities. Its `api.serve` takes precedence over a frame's; when it ends, its pending requests
  answer `app-not-responding`.
- **Lifetime:** a call before `welcome` is `not-ready`; a connection not welcomed within 5 s
  (`helloTimeoutMs`) or sending a line over 16 MiB is closed. `pomade.clients()` lists the welcomed
  connections (`{ role }`). `close()` ends every connection and removes the socket file; serving
  the same `userData` again is Pomade back — `stayConnected` reconnects.

### The frame relay — the app's real frames against the same fake host

`serveFrameRelay(fake, { app })` serves a page laid out as Pomade's window — the app's strip
icons, the side panel, the tab strip with the app's own tabs — whose frames load the app's page
(`app`, on its own origin as in Pomade) and talk to `fake` in Node. With `serveFakeHost` on the same
fake host, the frames and the backend share one host: a frame's `apps.call` reaches the backend's
`api.serve`, an event the backend publishes reaches the frames, `tabs.openApp` from either opens a
tab the page shows. An e2e opens one URL:

```ts
import { createFakeHost } from "pomade-kit/fake-host";
import { serveFakeHost, serveFrameRelay } from "pomade-kit/fake-host/node";

const fake = createFakeHost({ manifest, projects, activeProject: "alpha" });
const pomade = await serveFakeHost(fake, { userData });
const relay = await serveFrameRelay(fake, { app: appUrl });   // the built app, served by the e2e on a port picked per run (e2e/ports.ts)
const backend = spawn(process.execPath, ["dist/backend/main.mjs"], { env: { ...process.env, ...pomade.env() } });
// pomade.env().POMADE_APP_STATE is <userData>/app-state/<appId>, there already

await page.goto(relay.url);
const panel = page.frameLocator('[data-testid="panel-frame-board"]');           // the strip icon "board"'s panel
await panel.getByRole("button", { name: "Refresh" }).click();                    // → apps.call → the backend
await expect.poll(() => fake.appTabs.length).toBe(1);                           // its tabs.openApp
const tab = page.frameLocator('[data-testid="tab-frame-app-tab-1"]');

backend.kill();
await relay.close();                                                             // the page's frames detach
await pomade.close();
```

- **The page:** a button per strip icon (`strip-<iconId>`; an icon with action `panel` or `both`
  shows its panel, `tab` or `both` opens its tab — `fake.openAppTab({ icon })`); the first panel
  icon's panel shown at load. Panel frames are `panel-frame-<iconId>`, mounted on first show, one
  shown at a time (the others hidden: `setHidden`). The tab strip shows `fake.appTabs` — those open
  when the page connects too — and the frame of the one in front (`fake.appTabInFront`; with none in front the
  page keeps the one it shows), as the fake host's tab model changes; a tab is `tab-<tabId>` (a click is
  `fake.focusAppTab`) with its close button
  `close-tab-<tabId>` (`fake.closeAppTab`), and its frame `tab-frame-<tabId>` with `data-tab-id`,
  `data-project-id`; "+" (`new-tab`) is the new-tab menu (`fake.openAppTab()`). A tab frame follows
  its tab's route. Every frame is mounted by `mountApp` — `allow="clipboard-write"`, and an overlay a
  frame opens (`iframe[data-surface="overlay"]`) sits over a scrim with the focus and gives it back
  when it closes. Styled with the kit's tokens, in the fake host's theme.
- **Sessions:** each page load is a session; when the page goes away its frames detach (their
  subscriptions end). `relay.sessions()` counts the pages connected; `close()` detaches every
  frame and stops serving, and the page says the relay closed.
- **Transport:** the page streams from the relay (server-sent events) and posts to it in order — no
  WebSocket, no dependency; everything on `127.0.0.1`, a free port unless `port` names one.
- **Needs the built kit:** the page runs the kit's own browser code from `dist/` (as installed; in
  this repo, `npm run build` first). Working setup: `e2e/relay.spec.ts` (a scripted backend) and
  `e2e/backend.spec.ts` (hello and its backend).

## Validate a manifest

```ts
import { parseManifest } from "pomade-kit/protocol";

const r = parseManifest(JSON.parse(text));
if (r.ok) r.manifest.strip;                     // StripIcon[] | undefined; routes defaulted to ""
else r.errors;                                  // every invalid field: [{ field: "strip[1].action", message }]
```

A valid result also carries what to warn about: `unsupportedKeys`, the top-level keys this Host API
does not know, and `manifest.events.unknown`, the `events.subscribe` entries naming a platform event
this kit does not know — shaped like one (`isUnknownPlatformEventName`: an unqualified event name),
moved out of `subscribe`; absent when there are none. A malformed name, or a malformed
`<appId>:<event>`, is still an error.

A failed result lists every invalid field in `errors` (`field` is a path: `"id"`, `"strip"`,
`"strip[1].action"`; `""` when the manifest is not an object); its `field` and `message` are the
first error's. Messages name the field and the value received (`(got "popup")`, `(missing)`).
Strip icon rules follow HOST-API §1: `id` matches `^[a-z][a-z0-9-]{0,31}$` and is unique (a repeat
is reported on the later icon), `title` is non-empty (kept trimmed), `action` is `panel`, `tab` or
`both`, `route` defaults to `""`, `panelRoute` only with `both`; other keys inside an icon are
ignored. `resolveFrameTarget(strip, surface, icon)` is the route rule `welcome` uses.

`tabViews` names the views the tab of a strip icon may show. Pomade always offers the app's default view
(route `""`): declare it only to give it its name, else Pomade calls it "Main tab". Pomade lists the
views, in this order, where the user chooses what an app's icon opens:

```jsonc
"tabViews": [
  { "id": "sessions", "title": "Sessions", "route": "" },
  { "id": "roster", "title": "Roster", "route": "roster" }
]
```

`id` follows a strip icon's rule and is unique (a repeat is reported on the later view), `title` is
non-empty (kept trimmed), `route` is a string; other keys inside a view are ignored. Errors name the
field (`"tabViews[1].route"`). The parsed list is `r.manifest.tabViews` (`AppTabView[] | undefined`).

A view may have **a tab of its own**, so opening it never takes over a tab the user has at another page:

```jsonc
{ "id": "board", "title": "Board", "route": "board", "tab": { "key": "board", "kind": "page" } }
```

With no tab at `route` open, the view opens in the app's keyed tab `key` (`APP_TAB_KEY_RE`; one view per key), of
the tab kind `kind` when given (one of `tabKinds`): exactly `host.tabs.openApp({ key, kind, route })`. So the tab's
title is the kind's, else the app's name. It holds for every way to the route — `openApp` without a `key`, a
notice, a shortcut, a quick action. `ownTabForRoute(tabViews, route)` is the lookup both hosts use: the view's
route must equal `route`.

`quickActions` offers buttons for the user's own part of the icon strip. The user adds one in Pomade's Settings;
a click acts in the project in front and never asks:

```jsonc
"api": ["jobs.list", "jobs.run"],
"quickActions": [
  { "id": "note", "title": "Create a quick note", "icon": "note.svg", "action": "overlay", "route": "note", "height": 228 },
  { "id": "run-job", "title": "Run a job", "action": "run", "method": "jobs.run",
    "detail": { "title": "Job", "choices": "jobs.list" } }
]
```

- `id` follows a strip icon's rule, unique among the quick actions; `title` is non-empty (kept trimmed); `icon` is an
  `.svg` in the build, default the app's icon.
- `action` `"overlay"` opens the app's overlay at `route` (required, a string), `height` px high (as a shortcut's);
  the form learns its project as any overlay does. `action` `"run"` has Pomade call `method`, one of `api`, with
  `{ projectId }`. `method` on `overlay`, and `route` or `height` on `run`, are errors.
- `detail` is the one thing the user sets in Settings, called `title` there. `choices`, one of `api`, is called with
  `{}` and answers `[{ value, label }]`. The chosen `value` reaches a `run` method as `detail`, and an overlay
  in its route: `quickActionDetail(host.welcome.route)`.
- Errors name the field (`"quickActions[1].method"`). The parsed list is `r.manifest.quickActions`
  (`AppQuickAction[] | undefined`).

```ts
await host.api.serve({
  "jobs.list": async () => (await jobs()).map((j) => ({ value: j.id, label: j.name })),
  "jobs.run": async (params) => {
    const { projectId, detail } = params as unknown as QuickActionRunParams;
    const job = await start(detail, projectId);        // throw an Error to say why not: its message is shown as given
    return { message: `${job.name} started` };         // or {} : Pomade then says the button's name + " — done"
  },
});
```

The host's half: `quickActionRunParams(projectId, detail?)` and `quickActionRoute(route, detail?)` are what it sends;
`checkQuickActionChoices(answer)` (`{ ok, choices }`) and `checkQuickActionRun(answer)` (`{ ok, answer }`) read the
answers, or say in words what is wrong (`{ ok: false, message }`). Choices need a non-blank `value`, unique in the
list, and a non-blank `label`; one bad entry refuses the list, an empty list is fine. A run may answer `{}`,
`null` or `{ message }` with a non-blank message. In the fake host a test plays Pomade:
`fake.callApi("jobs.run", quickActionRunParams("alpha", "backup"))`, and
`mountApp(fake, { src, surface: "overlay", route: quickActionRoute("note", value) })` for a form.

`shortcuts` declares the app's Pomade-wide shortcuts — they work from any tab, terminal and editor
included, and from inside any app frame:

```jsonc
"shortcuts": [
  { "id": "today", "title": "Open Today", "key": "Cmd+Shift+Y", "action": "tab", "route": "today" },
  { "id": "quick-add", "title": "Quick add", "key": "Cmd+Shift+A", "action": "overlay", "route": "quick-add", "height": 228 }
]
```

`id` matches `^[a-z][a-z0-9-]{0,31}$` and is unique; `title` is non-empty (kept trimmed); `key` is a
chord — `Cmd`, then any of `Ctrl`, `Alt`, `Shift`, then one letter or digit (`parseChord`,
case-insensitive; kept in its canonical spelling `formatChord`: `Cmd+Ctrl+Alt+Shift+K`) — unique
within the app; `action` `"tab"` opens or focuses the app's tab at `route` (default `""`) in the
active project, exactly like `host.tabs.openApp({ route })`; `action` `"overlay"` opens a small
frame of the app (420 wide, `height` px high) centred over whatever tab is active — even when the app
was never opened — on `surface: "overlay"` at `route` (a quick-add form). `height` (overlay shortcuts
only — a `tab` shortcut with one is invalid; default 220) follows `overlay.open`'s rule below: declare the form's own height, so the frame
opens at it and never resizes while it opens. It closes on Escape (the SDK
forwards an unhandled plain Escape from an overlay frame) or on `host.overlay.close()`, and focus
returns exactly where it was; the next press opens a fresh frame. Keep anything it must remember
in `host.state`. Pomade matches the physical key
(`chordMatches`), so a chord works under any keyboard layout. A chord Pomade itself uses, or one
another app took first, is reported at install and does nothing — Pomade wins. In the fake host a
`tab` shortcut's target is a frame opened at its route: `fake.createTransport({ route })`; an
overlay is `fake.createTransport({ surface: "overlay", shortcut: "quick-add", onClose })` (or
`mountApp(fake, { src, surface: "overlay", shortcut })`, which mounts it as Pomade shows it, at the
shortcut's `height` — see below; `connection.shortcutHeight` is that height) — `onClose` runs after `overlay.close` is answered, or on a forwarded Escape.

The app's own tab or panel frame opens the same overlay with `host.overlay.open({ route, height?, anchor? })`
(route default `""`; no overlay shortcut needed) — the Planner panel's **+**. Only while that frame is
shown (the active tab, the shown panel): a hidden frame's call, and an overlay frame's, reject with
`invalid-params`; over the socket it is `capability-denied`. Every call opens a fresh overlay frame
at its route, replacing any open one. When it closes Pomade gives focus back to the frame that called
`overlay.open` (not to whatever frame had focus before it), and the SDK puts it on the element that had it before the
call (the button). In the fake host a frame opened with `{ hidden: true }` (or hidden later:
`connection.setHidden(true)` / `mounted.setHidden(true)`) is refused, and `fake.overlays` records each
open's `{ route, height?, anchor }`.

The frame is 420 px wide and 220 px high (`OVERLAY_WIDTH`, `OVERLAY_DEFAULT_HEIGHT`). The app sizes the
height — `height` in `overlay.open`, or `host.overlay.resize({ height })` from the overlay frame as its
form grows (`invalid-params` from a tab or a panel frame). A height is a positive number; Pomade rounds it
and clamps it to its limits (at most 60% of the window below the title bar), so read `window.innerHeight` for what the frame
got; the width never changes (`checkOverlayHeight` / `checkOverlayAnchor` hold the param rules). `anchor`
is `"center"` (default) or `"panel"` — beside the side panel, for an overlay asked for from a panel. The user
can drag the overlay by its head anywhere in the window; Pomade remembers where it was left, per app, and
the app's next overlay that names no place — the shortcut, `"center"` or no anchor — opens there, while
`"panel"` opens beside the side panel every time. The fake host records `height` and `anchor` in
`fake.overlays` and each `overlay.resize` height in `fake.overlayResizes`.

`mountApp` mounts the overlay a mounted tab or panel frame opens, so an app's overlay flow runs
standalone: a fresh `<iframe data-surface="overlay">` of the same page at the call's route
(`mounted.overlay` while it is open), 420 px wide and as high as asked — rounded, between 120 px and
60% of the window, following `overlay.resize` — centred in the window (`anchor: "panel"`: 16 px from
its top-left corner), over a dimming scrim, with keyboard focus. It closes on `overlay.close`, a
forwarded Escape or a click on the scrim, and focus returns to the frame that called `overlay.open`
(where the SDK puts it back on the button); a new `overlay.open` replaces the open one. An overlay
mounted directly (`surface: "overlay"`) is placed the same way, at its shortcut's `height`, and gives
focus back to what had it before. Without `mountApp`, `attach(post, { onOverlayOpen, onOverlayResize })` hands the open
(`{ route, height?, anchor }`, after its result) and each resize to the test.

**Pictures over the window.**

```ts
await host.pictures.show({ paths: card.pictures, start: 2 });   // workspace-relative; the third one first
```

`host.pictures.show({ paths, start? })` opens Pomade's picture popup over the window, for a picture in what
your frame shows; with several, the arrow keys and the popup's buttons step through them. It needs
`tabs.open`, and a visible tab or panel frame. The names must be a picture's (`isPicturePath`: png, jpg, jpeg,
gif, webp, svg, avif, bmp, ico), 1–1000 of them; a file that is missing is no error — the popup says so in
its place. On Esc or Close your frame has the keyboard again, and the SDK focuses the element that had it (the
thumbnail). `checkShowPictures` holds the rules; the fake host opens nothing and records each call in
`fake.pictureShows`.

**The app's own side panel.**

```ts
await host.panel.show({ route: `note/${id}` });   // the first panel icon's panel, at that route
await host.panel.show({ icon: "board" });          // another panel icon; its route left as it is
```

`host.panel.show({ icon?, route? })` brings the app's own side panel forward, as a click on its strip
icon does — the side panel expands when collapsed — but never opens a tab, even for an icon with
action `both`. `icon` names one of the app's strip icons with action `panel` or `both` (default the first
such icon, `panelShowIcon`); none → `not-found`; a non-string `icon` or `route` → `invalid-params`
(`checkShowPanelParams`). With `route` the panel frame is there afterwards: a mounted frame gets
`route.changed` (`host.onRouteChange`), a frame the call creates is welcomed at it; without, its route is
left as it is. Any of the app's frames may call it — tab, overlay or panel, shown or hidden; over the
socket it is `capability-denied`. Keyboard focus stays where it is: an open overlay keeps it and stays
open. The fake host records each call in `fake.panelShows`; a mounted panel frame of that icon is shown
(`setHidden(false)`) and gets the route change, the app's other panel frames are hidden, and a panel
frame attached later for that icon opens at the route.

**The app's screen — the whole area beside the Projects panel.** An app declares its screens in the
manifest, by id, each with a title (the install summary and the frame's title); a screen is a view of the
app's own that takes the whole area beside Pomade's Projects panel — the icon strip, the side panel and the
tabs give way, the Projects panel stays (Crew's first mate of a group):

```jsonc
"screens": { "first-mate": { "title": "First mate" } }
```

```ts
await host.screen.open({ key: groupId });                 // the first screen, this group's frame
await host.screen.open({ screen: "first-mate", key: groupId, route: `card/${id}` });
await host.screen.close();                                // from the screen frame: it goes away
```

`host.screen.open({ screen?, key?, route? })` brings one of the app's screens in front. `screen` names a
`screens` id (default the first declared; `SCREEN_ID_RE`, as a tab kind's id); none declared or an unknown
id → `not-found`. `key` (`SCREEN_KEY_RE`: a keyed tab's rule, but it may also start with `_` or `-`, so every
group id Pomade makes is a key) picks a keyed frame — one per (screen, key), so a screen per group; without
it, the screen's one unkeyed frame. A frame is created at `route` (default
`""`); a frame shown before is kept, as the user left it, while Pomade runs, and comes back as it was —
navigated (`route.changed`) only when `route` is given and differs. The screen frame takes the keyboard.
It stays in front until the user goes to a project — a click in the Projects panel — or a call brings
one forward (`tabs.openFile`, `project.activate`, `panel.show`, …); the project's tabs, panel and
frames are as they were. Only a visible frame may call it — an active tab, the shown panel, the overlay,
the screen in front: a hidden frame's call is `invalid-params`; over the socket it is
`capability-denied`. `checkOpenScreenParams` holds the rules.

A screen frame is welcomed with `surface: "screen"`, its `screen` and its `key`; `host.info()` answers
them. It belongs to no project: its `welcome.project` is the Workspace scope, and a call from it that
names no project acts there — `tabs.openFile` opens in the Workspace scope and brings it forward. Pomade
does not keep screens across a restart: the app opens its screen again. `host.screen.close()` (a screen
frame only, else `invalid-params`) answers, then the frame goes away; when it was in front the project
comes back. The fake host attaches a screen frame with `fake.createTransport({ surface: "screen",
screen?, key?, route? })` (`attach`, `mountApp` take the same); it welcomes it in the Workspace scope,
records each open in `fake.screenOpens` (`{ screen, key?, route? }`), shows that screen's frame — the
app's other screen frames, and tab and panel frames behind it, are hidden, the route given reaches it as
`route.changed` — and runs a screen frame's `onClose` after `screen.close` is answered. The project comes back
in front after that, and with whatever shows a project (`fake.setActiveProject`, a tab opened, `panel.show`).

**The group row — the app's row in every top-level group.** An app with a screen per group (Crew's first
mate) declares a `groupRow`: Pomade draws it first in every top-level group of the Projects panel —
sub-groups, Ungrouped and the Workspace get none — with the app's number on it, and a click opens the
app's `screen` keyed by the group's id, exactly as `host.screen.open({ screen, key: groupId })` would:

```jsonc
"screens": { "first-mate": { "title": "First mate" } },
"groupRow": { "title": "First mate", "icon": "wheel.svg", "screen": "first-mate" }
```

```ts
const { groups } = await host.project.list();
for (const g of groups.filter((g) => g.parentId === null)) {
  await host.groupRow.setCount({ groupId: g.id, count: waitingCards(g.id) });   // 0 clears it
}
```

`title` (non-empty) is the row's text; `icon` (a path in the build, as a strip icon's; default the app's
icon) is drawn in Pomade's accent; `screen` names one of `screens` (default the first) — a `groupRow`
without a screen to open makes the manifest invalid (`"groupRow.screen"`). The row is drawn in bold accent
text with a line under it, and with an accent border while its screen is in front. The user hides or shows
it per group from the group's menu; that changes nothing else. When one of the app's own frames opens
that screen with a top-level group's id as `key` (`screen.open`), the group unfolds and its row comes into view. `host.groupRow.setCount({ groupId, count })`
sets the red number on the row in one top-level group, from any frame or the backend: a group that is no
group is `not-found`, a sub-group `invalid-params`, an app without a `groupRow` `not-found`. A folded group
shows the rows' numbers in its red bubble — also while the row is hidden — and the rest of its unread count
as a small `+N` at the bubble's corner. Pomade clears the numbers when the app's frames reload, as it clears
badges; the app sets them again. `checkSetGroupRowCountParams` and `groupRowGroupProblem` hold the rules;
the fake host serves the call against its `groups` (`createFakeHost({ groups })`) and keeps the numbers in
`fake.groupRowCounts` (`{ "g-top": 3 }`; a cleared group is absent).

**The workspace row — the app's row under Workspace.** An app with one screen for the whole workspace
(Crew's First Mate) declares a `workspaceRow`: Pomade draws it as a line under Workspace in the Projects
panel, with the app's number right after its title, and a click opens the app's `screen` without a key,
exactly as `host.screen.open({ screen })` would:

```jsonc
"screens": { "mate": { "title": "First Mate" } },
"workspaceRow": { "title": "First Mate", "icon": "wheel.svg", "screen": "mate" },
"events": { "subscribe": ["workspaceRow.changed"] }          // only to hear the user hide or show it
```

```ts
await host.workspaceRow.setCount({ count: waiting });          // 0 clears it
await host.events.subscribe("workspaceRow.changed", ({ hidden }) => follow(hidden));
follow((await host.workspaceRow.get()).hidden);                // subscribe, then ask: no change is missed
```

`title`, `icon` and `screen` are checked as a `groupRow`'s (`"workspaceRow.screen"`); one app may declare
both. The calls and the event need no capability and work from any frame and from the backend; an app
without a `workspaceRow` gets `not-found`. The user can hide the row, and its number is then nowhere to be
seen: `workspaceRow.get` answers `{ hidden }`, and `workspaceRow.changed` `{ hidden }` tells of each change,
only to the app whose row it is, so the app can say in another way that something waits (a strip badge, a
notice). Pomade clears the number when the app's frames reload, as it clears badges; the app sets it again.

**An older Pomade** has no workspace row: it hosts the app without one, answers both calls with
`unknown-method`, and accepts the subscription, for which nothing ever arrives. Take that quietly — no
error to the user, and the app reached by its other ways:

```ts
const row = await host.workspaceRow.get().catch((err: unknown) => {
  if (err instanceof HostError && err.code === "unknown-method") return null;   // no such row here
  throw err;
});
```

`checkSetWorkspaceRowCountParams` and `workspaceRowProblem` hold the rules. In the fake host
`fake.workspaceRowCount` is the number (0 = none), `fake.hideWorkspaceRow(true | false)` the user hiding
and showing the row, `fake.workspaceRowHidden` how it is, and `fake.clickWorkspaceRow()` a click on it: it
opens the screen without a key (`fake.screenOpens`).

**Popups over the screen — a live terminal, a file, the app's card.** From a screen frame the app opens
popups over its screen: a terminal or agent tab (the very tab, kept running), a file in Pomade's own
viewer, a view of its own inside Pomade's frame, or an agent's browser page
(`{ kind: "browser", key }`, "Browser pages for an app's agents" below), as the **main popup** in the middle, or **beside** it. The main popup may be the app's own card,
which Pomade does not draw: it says where (`card`), and the app draws it there.

```ts
await host.popups.open({ main: { kind: "card", key: cardId }, area: { top: 64, right: 24, bottom: 120, left: 24 } });
await host.popups.open({ beside: { kind: "terminal", tabId } });        // the stack: the terminal first, then the rest
await host.popups.open({ beside: { kind: "file", path: "Projects/x/docs/limits.md" } });
await host.popups.open({ beside: { kind: "view", key: "s1", title: "QuizLab · Theme toggle", label: "Session",
  page: { tab: { key: "s1", kind: "session", projectId } } } });   // label and page are optional
host.popups.onChange((p) => {
  drawCard(p.card);                                    // PopupRect | null, px in the screen frame
  drawViews(p.views);                                  // { key, rect }[]: the inside of each view that shows
  waitingList.hidden = p.main?.kind === "card" && p.beside.length > 0;
});
await host.popups.arrange({ swapped: true });          // the stack on the left
await host.popups.close({ item: { kind: "file", path: "Projects/x/docs/limits.md" } });
await host.popups.close();                             // all; what was beside the card is kept for it
await host.popups.forget({ main: { kind: "card", key: cardId } });  // a card that is done
```

Every call answers the screen's `PopupsState` — `{ main, beside, open, swapped, expanded, card, views }`; the
same reaches `host.popups.onChange` on every change, the user's included (a ×, a rolled line, the divider,
a header dragged to swap the sides, ⤢). `beside` is a stack in a fixed order — the terminal first (one; another replaces it), then the views, files and browser pages in the order opened —
with one open (`open`, its index) and the others rolled up to a line each. A **view** `{ kind: "view", key, title, label?, page? }` has Pomade's frame and header: `label`, a word of at
most 24 characters (`POPUP_LABEL_MAX`), stands before `title` as "Terminal" does before a terminal's, and
"Open in project" opens `page`, an `AppPage` of the same app, as its own `tabs.openApp` or `screen.open` from
this screen would (a tab without `projectId` in the Workspace scope; one the app does not declare fails at the
click). Without `label` there is no label, without `page` no button. The app draws
the inside, on its own screen, exactly in the `rect` that `views` gives for its `key` — above the scrim, on an opaque
background, with `border-radius: 0 0 9px 9px`, the inside of the popup's round corners. Pointer, wheel and keys
there are the app's; a view that comes to show gives the keyboard to the app's frame. A view rolled up,
hidden behind an expanded popup or closed is not in `views`: draw nothing for it. The key follows a card's
rule and alone names the view: opening it again replaces its title, label and page as a whole, wherever it stands
— also beside a card kept closed. A view that shows keeps its place and stays expanded, so that is how a title
changes while it is open; one rolled up is opened by it. Alone, a view is 820 px wide.
An older Pomade refuses a view (`invalid-params`), and its `views` is always `[]`. The stack, the open item, the
divider position and the side are kept per main popup (a card by `key`) for the run. `area` is the box the
popups lie in, px in from the frame's edges (default 0). Only a screen frame may call; `popups.open` needs
`tabs.open`. Refused: `beside` with no main popup or equal to it, swapping or expanding what is not open,
malformed items (`invalid-params`); an unknown terminal tab or a missing file (`not-found`); a path outside
the workspace (`outside-workspace`) or under `.pomade` (`capability-denied`). The pure model and layout —
`openPopups`, `closePopups`, `arrangePopups`, `forgetPopups`, `layoutPopups`, `popupsState`, `popupKey` —
are exported from `pomade-kit/protocol`, Pomade's own.

The fake host serves popups for a screen frame, laid out in `fake.popupFrameSize` (default 1280 × 800):
`fake.screenPopups(key?)` is the screen frame's `PopupsState` (of the frame with that key, else the first
screen frame), `fake.closePopup(item?, key?)` is the user's × (`popups.changed` follows), `fake.openPopupPage(viewKey, key?)` a
click on a view's "Open in project". A terminal must be
one of the fake's agent tabs (`agentTabs.list`), a file one of the fake workspace's.

`skills` lists the agent skills the app ships — folders inside the build, each holding a
`SKILL.md`; a folder's last segment is the skill's name (`SKILL_NAME_RE`, unique):

```jsonc
"skills": ["skills/pomade-runner-jobs"]
```

The skill's master copy lives in the app repo, versioned with the format it describes, and ships
in the build. `host.info()` answers `skills: [{ name, path }]` — each folder's absolute path in the
installed (or dev-linked) build, `path: null` for a dev-server link; the fake host answers
`<appFolder>/<path>` (`appFolder` option, default `/fake/apps/<id>`). The reference pattern
(`examples/hello`): say once, in a first-run notice the user dismisses for good (remember it with
`host.state`), "This app ships a skill for agents: <name>, at <path>. To give it to an agent, copy or
link that folder into the agent's skills folder." — and keep the same in the app's About view. Pomade links it nowhere: `pomade apps install` checks each folder holds a `SKILL.md`
and reports where it is in the installed build, so the user can copy or link it into an agent's
skills folder (HOST-API §2). Validation reports every invalid entry as `"skills[i]"`.

`startOnLaunch: true` makes Pomade load the app's panel frame — hidden — when it starts, so the
app can set its badge (and later post notices) before the user opens it; the frame is the same one
its icon shows, welcomed on `surface: "panel"`. It needs a strip icon with action `panel` or
`both` (the first one is the launch panel: `launchPanelIcon(manifest)`); otherwise, and for a
non-boolean value, the field is invalid. The fake host has no launch: open that panel frame with
`fake.createTransport({ surface: "panel", icon })`.

`backend` declares the app's background process — a Node program in the build that Pomade runs
with its own runtime and that talks to it over the socket ("Backends and commands" below):

```jsonc
"backend": { "entry": "backend/main.js", "mode": "with-pomade" }
```

`entry` is a `.js`, `.mjs` or `.cjs` file inside the build; `mode` is `"with-pomade"` (runs while
Pomade runs, restarted after a crash) or `"always-on"` (a login item that keeps running when Pomade
quits); `restartOnUpdate: true` (always-on only) lets an update restart the running backend. Two more keys
are for `with-pomade` only:

- `update`: when a new version of the app takes over. `"now"` (the default) restarts the backend at the
  install; `"next-start"` changes nothing while Pomade runs — backend, frames, commands and manifest stay on
  the version Pomade started with until Pomade starts again. For an app whose agents must not be cut off.
- `stopGraceMs`: the time the backend has from SIGTERM to SIGKILL, a whole number from
  `BACKEND_STOP_GRACE_MIN_MS` (1000) to `BACKEND_STOP_GRACE_MAX_MS` (10000), default `BACKEND_STOP_GRACE_MS`
  (3000). SIGTERM is the only word that the backend must stop; Pomade answers its calls until it has exited.
  The `startId` of `pomade.ready` tells a restart of the backend alone (the same id) from a start of Pomade.

The manifest keeps both as given, absent when not given. A Pomade that does not know them ignores them.
Bundle the backend into its entry — an installed build has no `node_modules`. Invalid keys are
reported as `"backend.mode"` etc. The id `pomade` is reserved for Pomade itself.

`commands` declares command-line entries Pomade puts on `PATH` (its command folder, `~/.pomade/bin`
for the stable Pomade):

```jsonc
"commands": [{ "name": "pomade-planner", "entry": "cli/main.js", "title": "Today's items as JSON" }]
```

`name` is the app id or starts with `<app id>-` (so an app never shadows a system command or
another app's), never `pomade` / `pomade-git` (`RESERVED_COMMANDS`); `entry` is a bundled Node file
in the build; `title` is optional. The command runs with Pomade's runtime, with or without Pomade
running: it reaches its app's API through `connectSocket()` and finds the workspace with
`resolveWorkspace()`.

`outsideWorkspace` lists the paths outside the workspace the app reads or writes — for people:
Pomade shows them at install; it is not a sandbox:

```jsonc
"outsideWorkspace": ["~/.claude/", "~/.codex/", "~/.zshrc"]
```

Each entry is absolute (`/etc/hosts`) or starts with `~/` (the home folder); a trailing `/` marks a
folder; no `.` or `..` segment, no empty segment, no backslash, at most 1024 characters
(`isOutsideWorkspacePath`); unique. Entries are kept as written. Invalid ones are reported as
`"outsideWorkspace[i]"`.

## Write one frontmatter field

```ts
import { setField, setKeyLines, removeField, setBody } from "pomade-kit/frontmatter";

const r = setField(fileText, "status", "done");   // FieldValue: string | number | boolean | null | string[]
if (r.ok) save(r.text);                           // r.changed: false when the bytes are identical
else showError(r.reason);                         // "unreadable-frontmatter" | "unsupported-key" | "invalid-value"
removeField(fileText, "parked");
setKeyLines(fileText, "repeat", "repeat:\n  every: { week: 1 }");   // one key as its own YAML lines (a mapping)
setBody(fileText, "New body\n");                  // keeps the frontmatter block's bytes; getBody(fileText) reads it
```

Only the field's own lines change; every other byte — other keys, their quoting, comments,
blank lines, key order, the body and its line endings — stays identical. A missing key is
appended at the end of the block (a file without frontmatter gets a new block on top). A string
is written plain when it reads back as the same string, otherwise double-quoted (`"true"`,
`"3"`); dates stay plain (`2026-11-09`). A string with a control character (tab and line
breaks included, DEL, C1, U+FFFE/U+FFFF) or a lone surrogate is always double-quoted with JSON
escapes, by `emitScalar` as by `setField`, so a written block always parses. A block that is not a valid YAML mapping, or a first
`---` line that never closes — closing `---` at the very end of the file with no line break
after it included — is refused, never rewritten. `setKeyLines` takes the key's lines verbatim
(`key:` at column 0; every further line indented, a list item at column 0, or a blank or comment
line between those; one key; valid YAML — else `invalid-value`; CRLF or one trailing line break
is fine) and writes them with the file's line endings.

A key's lines are its key line and every line its value runs over: indented lines, a list at
column 0 (`tags:` then `- a`), and the blank or comment lines between them (a blank line inside a
block scalar). Blank and comment lines after the value belong to the gap before the next key and
stay. Every write re-reads the block it produces: when the other keys would not read exactly as
before, or the key would not read back as the value given (a value over lines the writer cannot
follow, such as a flow list `[1,` continued at column 0), it is refused with `unsupported-key`
and nothing is written.

Exceptions on the edited key itself (Pomade's editor has the same ones): a quoted value is
re-emitted plain when safe; a list edit rewrites all of the list's item lines (comments between
items are lost); an emptied block list becomes `key: []`; removing the last key drops the whole
block, its standalone comments and the blank lines after it. A block with mixed line endings is
written back with the block's CRLF.

The block core (`parseFrontmatter`, `setScalarValue`, `setBooleanValue`, `setListValue`,
`addProperty`, `removeProperty`, `moveKey`, `getKeyLines`, `setComplexKeyLines`, `validateYaml`,
`emitScalar`, `splitFrontmatter`) is Pomade's properties-panel logic with identical behavior and
signatures; it works on the LF-normalized block that `splitFrontmatter` returns.

## Schedules

One recurrence format for every piece of the family: Runner jobs write it under `schedule:`,
Planner recurring items under `repeat:`. It is a YAML mapping with **one shape key** and optional
**modifiers**. No cron syntax. Times are `H:MM`, 24-hour, on the Mac's local clock; dates are
`YYYY-MM-DD`.

```yaml
schedule:
  once: 2026-11-20 23:00                         # one run; a Planner item writes the date only
```
```yaml
schedule:
  every: { minutes: 30, from: 9:00, to: 19:00 }  # or { hours: 2 }; from/to optional
  only: weekdays                                 # weekdays (Mon–Fri) | weekends (Sat–Sun)
```
```yaml
schedule:
  daily: { at: [13:00, 20:00] }                  # one time or a list
```
```yaml
schedule:
  weekly: { days: [mon, tue, wed, thu, fri], at: 7:00 }
```
```yaml
schedule:
  weekly: { every: 2, days: [sun], at: 3:00 }    # every other Sunday: every N weeks
  start: 2026-11-22                              # counted from the week of start (required)
```
```yaml
repeat:
  daily: { every: 10 }                           # every 10 days: every N days
  start: 2027-01-03                              # counted from start (required)
```
```yaml
schedule:
  monthly: { days: [1, 15, last, first mon], at: 9:00 }   # numbers 1–31, last, "<nth> <weekday>"
```
```yaml
schedule:
  monthly: { days: [5], months: [jan, apr, jul, oct], at: 9:00 }   # quarterly; one month = yearly
```
```yaml
schedule:
  always: true                                   # services
```
```yaml
repeat:                                          # a Planner recurring item: whole days, no `at`
  monthly: { days: [5] }
  start: 2026-01-01                              # first date with occurrences (inclusive)
  end: 2026-12-31                                # last date with occurrences (inclusive)
  lead-days: 3                                   # shows up 3 days early
```
```yaml
repeat:
  after-completion: { months: 3 }                # or { days: N } / { weeks: N }
```

| Key | Values |
|---|---|
| `once` | `YYYY-MM-DD H:MM`, or `YYYY-MM-DD` in a day schedule |
| `every` | `minutes: 1–1440` or `hours: 1–24`; `from`, `to` (a window inside one day, both ends inclusive) |
| `daily` | `every`: 1–1000 days (default 1); `at`: a time or a list |
| `weekly` | `every`: 1–1000 weeks (default 1); `days`: `mon` … `sun` (full names too); `at` |
| `monthly` | `days`: `1`–`31`, `last`, `first`/`second`/`third`/`fourth`/`fifth`/`last` + weekday; `months`: `jan` … `dec` or `1`–`12`; `at` |
| `after-completion` | exactly one of `days`, `weeks`, `months` |
| `always` | `true` |
| `only` | `weekdays` · `weekends` — with `every` and `daily` |
| `start`, `end` | dates, inclusive — not with `once`, `always`; `start` is required with `every` above 1 |
| `lead-days` | whole days ≥ 0 — not with `always` |

Full day names, `1st`…`5th` and capitalised names are accepted; `formatSchedule` writes the
canonical form above.

**Meaning, where it could be read two ways:**
- **Day 29–31 in a shorter month** happens on that month's last day (`days: [31]` = Jan 31, Feb
  28 or 29, Mar 31, Apr 30 …). Two days that land on the same date are one occurrence. A **fifth
  weekday** happens only in months that have one.
- **`every`** is a grid of wall-clock times that restarts each day at `from` (default 0:00) and
  stops at `to` (default 23:59): `every: { hours: 5 }` = 0:00, 5:00, 10:00, 15:00, 20:00.
- **A time skipped by spring-forward** happens as many minutes later as the change skipped: a
  02:30 daily run on Madrid's 02:00 → 03:00 day runs at 03:30, once. Interval times that land on
  the same instant merge.
- **A time repeated by fall-back** happens once, on its first pass: a 01:30 run on New York's
  02:00 → 01:00 day runs at 01:30 EDT and not again at 01:30 EST. An interval leaves the repeated
  hour empty.
- **`every` in `daily` / `weekly`** counts calendar days or weeks from `start`, which is the first
  occurrence's day or week: `daily: { every: 10 }` from Jan 3 = Jan 3, 13, 23, Feb 2 …; `weekly:
  { every: 2, days: [mon, fri] }` from Wed Nov 25 = Fri Nov 27, then Mon Dec 7, Fri Dec 11 … — weeks
  run Monday to Sunday, the week of `start` is the first, and its days before `start` do not count.
  `only` (with `daily`) filters the cycle's days without shifting it. DST never moves the cycle:
  it counts dates.
- **`after-completion`** has no fixed dates: the next date is the completion date plus the period
  (months keep the day, clamped like above), never before `start`.
- **A day schedule** (no `at`) in the time functions happens at local 0:00.

**Resolution.** `parseSchedule(value, { resolution })` checks what the consumer accepts:
`"day"` (Planner: no `every`, `always` or `at`), `"time"` (Runner: `at` required, `once` needs a
time, no `after-completion` or `lead-days`), or omitted (anything).

```ts
import {
  parseSchedule, formatScheduleError, formatSchedule, describeSchedule,
  nextOccurrence, previousOccurrence, occurrencesBetween, nextDate, datesBetween, leadStart,
} from "pomade-kit/schedule";

const r = parseSchedule(frontmatter.schedule, { resolution: "time" });
if (!r.ok) return r.errors.map((e) => formatScheduleError("schedule", e));
// → 'schedule.weekly.days[1]: "fry" is not a weekday — use mon, tue, wed, thu, fri, sat or sun'
const s = r.schedule;

describeSchedule(s);                          // "every 30 min on weekdays, 9:00–19:00"

// Runner — instants; time is always a parameter, never read inside.
nextOccurrence(s, now);                       // first occurrence > now, or null
occurrencesBetween(s, lastAlive, now);        // missed runs in (lastAlive, now], earliest first, ≤ 1000
previousOccurrence(s, now);                   // the latest occurrence < now

// Planner — whole days, as YYYY-MM-DD, relative to the planner day.
nextDate(s, today, { inclusive: true });      // first date ≥ today (strictly after without inclusive)
nextDate(afterCompletion, doneOn);            // doneOn + the period
datesBetween(s, doOn, today);                 // dates in (doOn, today] — "missed N×" = 1 + length
leadStart(s, doOn);                           // doOn − lead-days: in Today from this date

setComplexKeyLines(block, "repeat", formatSchedule("repeat", s));   // write it back
```

`after-completion` and `always` have no fixed times: the time functions return null / `[]`, and
`datesBetween` returns `[]`. Date helpers used by the engine are exported too (`addDays`,
`addMonths`, `daysBetween`, `localDateOf`, `toInstant`, …).

**Why JS `Date` local time and no time-zone library:** schedules follow the Mac's clock, and the
`Date` local-time APIs are exactly that clock — in Node and in the browser, with no zone database
to ship or keep current. ECMAScript defines how they resolve skipped and repeated wall times (the
rules above), so the DST behavior is specified, not engine-dependent. Calendar arithmetic runs on
UTC day numbers, so it never meets a DST shift. Tests pin a zone through `process.env.TZ`
(`src/schedule/test-helpers.ts`), which Node applies on assignment; the matrix covers
Europe/Madrid and America/New_York across both changes.

## Date phrases

Short typed phrases become dates the same way everywhere — the Planner's quick add, Pomade's
editor, Runner's "Run at…".

```ts
import { parseDatePhrase, currentDay } from "pomade-kit/dates";

const r = parseDatePhrase(input, { now: new Date(), dayBoundary: { hour: 3, minute: 0 } });
// A field for a past day: `fri` is the last Friday, `nov 2` the last Nov 2.
parseDatePhrase(input, { now: new Date(), direction: "back" });
switch (r.kind) {
  case "date":       r.date; break;                  // "2026-11-13" — a whole day
  case "date-time":  r.at; r.date; r.time; break;    // a moment: the instant, its local date and time
  case "invalid":    r.message; break;               // "Nov has no day 31" — looks like a date, isn't one
  case "not-a-date": break;                          // treat the text as text
}
currentDay(now, { hour: 3, minute: 0 });             // the Planner day: at 01:30 still yesterday
```

| Phrase | Result (now = Mon 2026-11-09 14:00) |
|---|---|
| `today` · `tomorrow` · `yesterday` · `tonight` | 2026-11-09 · 2026-11-10 · 2026-11-08 · 2026-11-09 |
| `fri`, `friday` (any weekday name) | 2026-11-13 — the next one after today, 1–7 days ahead (`mon` → 2026-11-16) |
| `nov 20`, `20 nov`, `november 20th` | 2026-11-20 — the first on or after today (`nov 8` → 2027-11-08, `feb 29` → 2028-02-29) |
| `nov 20 2027`, `nov 20, 2027`, `2026-11-20` | that date |
| `+3d` or `in 3 days` · `+2w` or `in 2 weeks` · `+1mo` | 2026-11-12 · 2026-11-23 · 2026-12-09 (months clamp to short months) |
| `-3d` or `3 days ago` · `-2w` or `2 weeks ago` · `-1mo` | 2026-11-06 · 2026-10-26 · 2026-10-09 |
| `+2h` · `+30min` · `in 2 hours` · `in 90 minutes` · `-2h` · `2 hours ago` | `now` plus or minus that much elapsed time |
| `tonight 23:00` · `tonight 1:00` | 2026-11-09 23:00 · 2026-11-10 1:00 (before 12:00 = the next morning) |
| `tomorrow 9:00`, `fri at 9pm`, `nov 20 9:30` | that day at that time |
| `23:00`, `at 7am` (a time alone) | its next occurrence after `now` |
| `2026-11-20T09:30` (`<input type="datetime-local">`) | that local date and time, even if it has passed |

- **Direction.** `direction: "back"` is for a field that holds a past day (the Planner's Came up).
  Only phrases that name no side of today turn around: a weekday is the latest on or before the
  reference day, 0–6 days back (`fri` → 2026-11-06, `mon` → today); a date without a year the
  latest on or before it (`nov 20` → 2025-11-20, `nov 9` → today, `feb 29` → 2024-02-29); a time
  alone its latest occurrence at or before `now`. Phrases with a side keep it — `tomorrow`, `+3d`,
  `in 2 hours` stay ahead, `yesterday`, `-3d`, `2 hours ago` stay behind — and so do dates with a
  year; refusing a day on the wrong side is the caller's. A time after a day phrase never moves the
  day (`fri 9pm` on a Friday morning is tonight). The default, `"forward"`, is the table above.
- **Day boundary.** Day phrases count from the reference day: the calendar date, or with
  `dayBoundary` the Planner's day — at 01:30 with a 03:00 boundary, `today` is still yesterday's
  date and `tomorrow` is today's. Elapsed-time phrases (`+2h`), a time alone and
  `YYYY-MM-DDTHH:MM` ignore it. `currentDay` never moves backwards: on a fall-back night the day
  starts on the first pass of the boundary and stays while the clock repeats the hour before it (a
  02:30 boundary in Madrid: the day starts at 02:30 CEST and stays through 02:00–02:59 CET); a
  boundary skipped by spring-forward is passed when the clock jumps over it.
- **Times** are `H:MM` 24-hour or `9pm` / `9:30am`; they follow the schedule module's DST rules (a
  skipped time moves forward by the gap, a repeated one is its first pass). `date` and `time` in
  the result are where `at` actually falls.
- **Invalid** means the text reads as a date but names none: `nov 31`, `feb 29 2027`,
  `2026-02-30`, `tomorrow 25:00`, `13pm`, `+99999d`, `-99999d`, `2026-11-20T24:00`.
- Case and extra spaces are ignored. Anything else — `buy milk`, `next fri`, `last fri`,
  `fri 20` — is `not-a-date`, in either direction.

## Agent output scanners

Readers of a terminal's output stream, fed chunk by chunk exactly as the pty delivers them. Pomade's
terminals use them, and so does Runner's keeper for the sessions it runs.

```ts
import { AgentStateScanner, AttentionScanner, MarkerScanner } from "pomade-kit/scanners";

const markers = new MarkerScanner((ev) => {
  if (ev.kind === "exec") ev.command;   // a command is about to run at the shell
  else ev.cwd;                          // a prompt was drawn; its $PWD, or null; `ev.status`: the ended command's exit status, when the shell reported it
});
const attention = new AttentionScanner(() => markUnread());   // a bell or an OSC 9/99/777 notification

const agent = new AgentStateScanner({ agent: "claude", cols, rows }, (state) => {
  // { kind: "working" } | { kind: "idle", background: boolean }
  // | { kind: "waiting", prompt: "permission" | "trust" | "background" | "question" | "consent" | "unknown",
  //     lines: string[], highlighted?: string, draft?: true }
  // | { kind: "unknown" }
});

pty.onData((data) => { markers.push(data); attention.push(data); agent.push(data); });
pty.onResize(({ cols, rows }) => agent.resize(cols, rows));
pty.onExit(() => agent.dispose());
```

- **Markers and attention** are synchronous and split-safe: a marker, OSC or BEL cut across two
  chunks is recognised exactly once. A BEL that ends an OSC is not a bell; window titles (OSC
  0/1/2) and Pomade's OSC 7879 markers are never attention.
- **Agent state** replays the stream into a headless terminal of the pty's size
  (`@xterm/headless`) and reads the screen and the window title. Both CLIs redraw only changed
  cells, so a prompt's words are not reliably in the raw bytes, but they are on the screen.

| | claude | codex |
|---|---|---|
| working | title starts with ◐ ◓ ◑ ◒ | title starts with a braille spinner |
| idle | title starts with ✳, and the empty prompt on screen: the composer "❯" row with nothing typed in it, alone between two rules "────…" (a "❯" row with no rule below — the command menu's, under the composer — is not it) | any other title, once a spinner has been seen, and the empty prompt on screen: the last "›" row, at most its footer under it, nothing but its faint placeholder after the "›" |
| idle with `background: true` | idle, and the footer (the last non-blank row) counts background shells: "⏵⏵ bypass permissions on · 1 shell · ← for agents · ↓ to manage" | never |
| waiting: permission | dialog "Do you want to …" · "❯ 1. Yes" · "Esc to cancel", or "… · esc to cancel" | title "[ ! ] Action Required" or dialog "› 1. Yes, proceed" · "Press enter to confirm or esc to cancel" |
| waiting: trust | "Yes, I trust this folder", "Yes, I trust this repository" (started in a subfolder of a git repository) or "Yes, I trust this repository and my home folder" · "Enter to confirm · Esc to cancel" in either case | "› 1. Yes, continue" · "Press enter to continue" |
| waiting: background | "Background work is running" · "❯ 1. Exit and stop tasks" · "Enter to confirm · Esc to cancel" in either case | never |
| waiting: question | the AskUserQuestion form: "☐ <header>" (several questions: a tab row "←  ☐ … ✔ Submit  →") · "❯ 1. …" · "Enter to select · ↑/↓ to navigate · Esc to cancel"; 2.1.355: "Ask · <header>" (several: "Ask  <header>  …  Submit") · "❯ 1. …" · "↑/↓ to navigate · enter to select · esc to cancel" (several: "←/→ to switch ·" before "enter") | never |
| waiting: consent | the Bypass Permissions consent screen, at start of a profile that never accepted it, before any title: "WARNING: Claude Code running in Bypass Permissions mode" · "❯ No, exit" / "Yes, I accept" · "Enter to confirm · Esc to cancel" in either case | never |
| waiting: unknown | the idle title over any other screen; `draft: true` over the composer with text typed in it | the idle title over any other screen; `draft: true` over the "›" row with text typed in it, unless it reads as a numbered option |

- **Idle only on positive evidence: the agent's empty prompt on screen.** The idle title over a
  screen that is neither the empty prompt nor a known dialog — a dialog no rule names (claude's
  plan approval), a dialog whose words a new version changed — is `waiting` with prompt
  `unknown`, its `lines` the screen's last `UNKNOWN_ROWS` (12) rows from the first non-blank one.
  A consumer that acts on `idle` by typing a command and Enter therefore never types into a
  dialog, where the Enter would pick the highlighted option. Text typed into the prompt — the
  person's, or the consumer's own command on its way — keeps an `idle` already reported; before
  one, the prompt with text in it is `unknown` too, marked `draft`. Faint or gray text in the prompt is a
  placeholder: the prompt is empty. claude draws its cursor as an inverse cell, which covers the
  placeholder's first letter (`❯ ` + inverse "T" + gray `ry "edit <filepath> to…"`): an inverse cell
  right before faint or gray text is the placeholder's too.
- **`waiting.draft`** (prompt `unknown`) — the turn is over, and the agent's own prompt is on screen with text
  that has not been sent. For a person that is idle: nothing is asked of them. For a consumer that types it is
  a wait like any `unknown`: a command typed now would go out with that text. It is never set over a dialog,
  known or not, next to a permission dialog that still waits, or over a codex row that may as well be the
  highlighted option of a dialog (`› 1. …`). Moving between a draft and another unnamed screen is a new event.
- **`agent.inputBox()` — may a message be typed now?** `{ typed, stash } | null`, read from the screen
  when asked (`await agent.settled()` first), whatever the title says: a working agent takes a
  message too. `null`: no input box that takes one — a dialog or a menu is up, or claude shows its
  composer beside a permission dialog. `typed`: it holds text that has not been sent, which the next
  Enter would send along. `stash`: whether Ctrl+S sets that text aside until after the next message
  (claude) — `"free"`, `"taken"` (one is set aside already and would be overwritten), or `"none"`
  (codex has no such key).
- **`waiting.highlighted`** (prompts `question` and `consent`): the option the screen highlights —
  the one Enter picks — as its row shows it, without the "❯" and the number ("Yes, append
  (Recommended)", "No, exit"). A moved highlight updates `agent.state` without a new event; the
  form's next question (its rows above the options changed) is a new `waiting` event, reported
  once those rows hold for `NEXT_QUESTION_MS` (100 ms) — a read can end inside claude's redraw of
  the question, its rows half the one, half the next; `agent.state` follows the screen meanwhile.
- **Dialogs are read whatever the title says, none included.** claude draws the consent screen
  before it sets any title, so `consent` is the first state a run of such a profile reports; its
  `lines` run from the warning to the footer. "Yes, I accept" replaces it with claude's start
  screen: `idle` once the empty prompt and the idle title hold. A transcript quoting the warning
  has the composer below it and does not count.
- A dialog counts only while its footer is the **last non-blank row** on screen, where both CLIs
  draw a live prompt. A transcript that quotes a prompt has the composer below it and does not
  count.
- **`waiting.lines` is the prompt as the screen shows it:** the dialog's rows from its top —
  claude: the row under the rule over the dialog; codex: its question ("Would you like …", "> You
  are in …") — down to the footer, right-trimmed, their common indent removed (no top found: from
  the option row). `[]` while only codex's Action Required title says it waits; the wait is
  reported once more when the dialog's rows first show. A redraw of the same dialog (the
  selection moved) updates `agent.state` without a new event.
- **`idle.background` — the turn is over, the job may not be.** `true` while claude's footer
  counts background shells (an item "N shell(s)" among its "·"-separated hints). The agent goes on
  by itself when that work ends: the count leaves the footer in the same read as the working
  title of the turn claude starts on its own. The footer is claude's live status of the work; the turn's
  closing line ("✻ Cooked for 4s · done 10:14 PM · 1 shell still running") is not read — it is
  transcript text written when the turn ends, later turns leave it above their own, and the
  command menu covers it while a command is typed. Other tasks counted under another word are not
  read. codex: always `false`.
- **A lead that waits for background sub-agents is `working`,** though it has answered and its prompt
  is empty: claude keeps its spinner title under "✻ Waiting for 1 background agent to finish", and
  takes a further turn by itself when they report. Idle comes after its last answer.
- **A scanner that starts from a snapshot** of a session it has not read from the start takes
  `sawWorking: true` when the agent is known to have worked: codex's idle title reads as `idle` only
  after a spinner, which the snapshot no longer shows.
- **Exiting with background work going:** claude answers an exit command with its "Background
  work is running" dialog — `waiting` with prompt `background`; its rows list the work that
  would stop and the choices, which vary ("1. Exit and stop tasks · 2. Stay", or with "2. Move
  to background and exit" before "3. Stay"). Esc (its footer's "Esc to cancel") closes it and
  claude stays: `idle` with its background work again, once that holds.
- **A command submitted at the composer is a moment of work:** Enter on `/exit` sets claude's
  working title for ~15 ms, so `working` is reported, then the dialog's `waiting` — or, with no
  background work, `unknown` as claude exits and clears its title. A consumer that typed the
  command reads that `working` as the command's, not as a new turn.
- **Idle — and `waiting` `unknown` — is reported after it holds for `idleAfterMs`** (default
  500 ms). claude shows its idle title a few milliseconds before it draws a permission dialog or
  its question form, and over a frame of its working screen, so a consumer that ends a run on
  idle, or asks the person on a wait, never sees that flash; a redraw of the unnamed screen
  updates the wait's rows without a new event. A change of `background` while idle — the work ended without a
  new turn, or started — is reported the same way, once it has held: a read can end in the
  middle of the footer's redraw. Working and waiting are reported at once (a question form's next
  question aside: above). A finished turn is a
  `working → idle` change.
- Push text decoded with a streaming decoder (node-pty's own string output is): a multi-byte
  character cut across two chunks, each decoded alone, becomes replacement characters that
  shift the rest of its row.
- Events are asynchronous (after the chunk is parsed); `await agent.settled()` waits for
  everything pushed so far. `agent.state` is the last reported state.
- `unknown` until the output says otherwise: before the first title or dialog, or under a codex
  `[tui].terminal_title` without the spinner (the scanner never guesses idle).
- Create the scanner when the agent starts and dispose it when it exits; after an exit the
  screen still holds whatever the CLI left there.
- Evidence: real captures of claude 2.1.355 asking for trust in a folder, a repository and a
  repository that is the home folder (`claude-trust-folder`, `claude-trust-repository`,
  `claude-trust-home`), asking with its question form, one question and two
  (`claude-question-ask`, `claude-question-ask-tabs`), and starting first in Bypass Permissions
  mode — its consent screen, the placeholder under its cursor, a background shell and the exit
  dialog over it (`claude-consent-background`), of claude 2.1.354 taking messages over a draft (`claude-message-draft`), of
  claude 2.1.321 and codex-cli 0.153.2 answering permission prompts,
  of claude 2.1.331 ending turns with a background shell — asked to exit, staying with Esc,
  going on by itself when the shell ends — of claude 2.1.332 asking with its question form, of
  claude 2.1.356 and codex-cli 0.153.2 interrupted with Esc while working, at a permission or
  question prompt, with a queued message, a draft, and (claude) a message not yet answered that
  comes back into the input box (`*-interrupt-*`), of claude 2.1.356 typed into an interactive zsh resting
  with a background shell until its pty is killed (`claude-background-close`), of claude 2.1.358
  leading a background sub-agent to its last answer (`claude-subagent-background`), and
  Runner's pty log of claude's consent screen (`src/scanners/fixtures/`, provenance in each
  file), replay in the unit suite with their recorded timing (`claude-background-exit`'s,
  `claude-question-form`'s and `claude-bypass-consent`'s are reconstructed, as their provenance
  says).

## Cards

`pomade-kit/cards` is the card an agent writes and an app shows: data plus an html body. It is ported from
[Infinitary](https://github.com/infinitary-labs/infinitary-apps) (MIT), so its words are an agent's words there:
"the captain" is the Owner. It runs in Node and in the browser.

```ts
import { cardKind, cardSchema, type Card } from "pomade-kit/cards";

const read = cardSchema.safeParse(JSON.parse(text));
if (!read.success) throw new Error(read.error.message);
const card: Card = read.data;
cardKind(card); // "note" | "decision" | "merge"
```

**Kinds.** A card never says its kind; `cardKind` reads it from the actions: none is a note, one that merges is
a merge card, any other is a decision. `cardWord` gives the word an agent reads, "decision" or "note", and
`cardPresentation` tells a decision from "attention", a question the app itself asks. The schema is strict: a
card with a field it does not have, a `kind` included, is refused. A new kind joins as an optional field and a
rule in `cardKind`, so every card already saved stays valid.

| Export | What |
|---|---|
| `cardSchema`, `Card`, `CardAction`, `CardPicture`, `CardFile`, `LiveAttachment` | the card and its parts |
| `mergeEffectOf`, `settleEffectOf`, `requestWriteEffectOf` | the effect an action carries, if it is that one |
| `cardMessageSchema`, `cardThreadSchema`, `CardMessage`, `CardThread` | the lines of a card's thread |
| `CardAnswer`, `CARD_REPLY_MAX_CHARS` | the answer to one of the body's questions; the most characters the Owner's words and a written-in answer may have, 4,000 |
| `choiceCarriedRecordSchema`, `ChoiceCarriedRecord` | what a choice carried beside its words: notes, text files, pictures, kept files |
| `requiredActionSchema`, `requiredActionsSchema` | a step only the captain can do, as a card keeps it |
| `declaredRequiredActionsSchema`, `newRequiredActionsSchema`, `copiedRequiredActionsSchema` | the same as an author declares it on a card, on a change's story, and as copied from another card |
| `captainActionSchema`, `captainActionResult`, `requiredActionStatusSchema`, `stepWayBackWords` | a step under way, and the words for how it ended and what brings its card back |
| `riskDeclarationSchema`, `riskAssessmentSchema`, `RiskDeclaration` | a merge card's risk ratings: seven dimensions, each `{ level, why }` |
| `RISK_DIMENSIONS`, `RISK_LEVELS`, `RISK_WHY_MAX` | their names and the longest `why` |
| `RISK_WORDS`, `RISK_LABELS`, `riskStep`, `riskTone` | the words of each dimension and level for an agent and for a person; a level's place, 1 to 3, and its tone |

**The parameters of `emit_card`** are JSON Schema, ready for any tool server, with a type for what each accepts:

| Schema | Served to | Type |
|---|---|---|
| `crewmateCardParamsFor(mode?)` | a crewmate | `CrewmateCardParams` |
| `crewmateBrowserCardParamsFor(mode?)` | a crewmate whose task has its own browser | `CrewmateBrowserCardParams` |
| `FIRSTMATE_CARD_PARAMS` | the first mate | `FirstmateCardParams` |

`mode` is how the descriptions name the app's tools: `"tools"` (the default, `emit_card`) or `"commands"`
(`crew-card-axi emit`). The schemas check a call's shape only; `createCard` checks the card.

### Creating a card

`createCard` takes the call and what the app knows, runs the checks, and returns the finished card file or the
refusal, whose words are for the agent. It is pure: the app reads files, copies pictures and looks things up.

```ts
import { createCard, namedCardId } from "pomade-kit/cards";
import { addCardMessage, readCardFile, reviseCardFile, writeCardFile } from "pomade-kit/cards/node";

const writer = { role: "crewmate", session: "s-12", scope: "shelf", taskId: "t1", meta: "Count the shelf" } as const;
const cardId = namedCardId(params.id, writer);              // the card the call names, if any
const read = cardId ? readCardFile(folder, { owner, cardId }) : undefined;
const named = read?.status === "ok" ? read.saved : undefined;

const made = createCard({ params, writer, owner, now: Date.now(), newId: "a1b2", ...(named ? { named } : {}) });
if (!made.ok) return made.refusal;
if (made.kind === "card") {
  const place = { owner: made.saved.owner, cardId: made.saved.card.id };
  const kept = named ? reviseCardFile(folder, made.saved) : writeCardFile(folder, made.saved);
  if (kept.ok && made.reply) addCardMessage(folder, place, made.reply);
}
```

- **The agent gives** the title, the body, the actions and the other parameters. The id, state, times, task,
  owner and revision are the app's. A short `id` ("flour") becomes `card-<scope>-flour`, the first mate's
  `card-fm-flour`, and names that writer's own card again later; a whole id names any card.
- **`named`** is the card on file under that id. With it the result is that card's next revision; it keeps its
  owner. An answered card comes back only as a note, a closed note never, a withdrawn card as anything.
- **`resolved`** is what the app did first: the text of `body_file` (needed when the call has one), the body with
  its pictures copied, the kept `files` (needed when the call has any), the saved story behind `presentation`.
- **`facts`** are what the app can tell: whether a task exists or is closed, the crewmate's open card on a task,
  the message in the thread that waits on an answer. A fact left out leaves its check out.
- **The app words a merge card's buttons** and a write's: the crewmate declares the action alone.
- **`made.emitted`** is the call as read, with what a card does not hold: `allows`, `standing`, `planParts`,
  `stepsNow`, `sinceSeen`, `browserButton`. Acting on those is the app's.
- **`made.kind === "reply"`** is the first mate's `reply` alone: a line for the thread, the card unchanged.

The checks are exported too: `lintCardShape`, `lintCrewmateCard`, `lintFirstmateCard`, and the readers of a
body's questions, `cardChoiceQuestions` and `recommendedAnswers`.

**Not checked here**, because it takes the app's own records: that pictures and files exist and are what they
say; that a question was not asked and answered on another card; a plan's parts against its questions; a merge's
CI, review and blockers; what `allows`, `standing` and the browser fields ask for. An unknown Settings section or
sign-in name passes, since those lists are the app's. The first mate cannot revise another writer's card, only
reply on it.

### The card file

One card is `<cards folder>/<owner>/<card-id>.card.json`. The owner's folder is `project-<id>`, `group-<id>` or
`__workspace__`; the card's pictures and files go in a folder named `<card-id>` beside it.

```json
{
  "format": 1,
  "owner": { "kind": "project", "id": "p1" },
  "relatedProjects": [],
  "session": "s-12",
  "revision": 1,
  "revisedAt": 1800000000000,
  "card": { "id": "card-shelf-flour", "title": "Buy flour?", "body": "<p>One bag left.</p>", "...": "..." },
  "state": "answered",
  "answered": { "button": { "id": "buy", "label": "Buy flour" }, "words": "Two bags.", "at": 1800000060000, "revision": 1 }
}
```

`state` is `open`, `answered`, or `withdrawn` with `withdrawn: { reason?, at }`. `parseCardFile` gives `ok` with the
card, `newer` for a format this kit does not know yet, or `broken` with the reason, also when the name and the
content disagree. Show both of the last two: neither is a card to skip.

`pomade-kit/cards/node` keeps the files. Each function takes the cards folder first; one that cannot do its work
returns `{ ok: false, problem, message }`, its `message` words an agent or a person can act on. `answerCard` is the
same answer on a card in memory.

**A note's button** is saved under `note-done` with the label it shows: "Done" when the card's `noteDone.closesTask`
says its press closes the task, "Got it" otherwise.

| Function | What |
|---|---|
| `readCardFile(folder, place)` | the card, `newer`, `broken` or `missing`; `place` is `{ owner, cardId }`, and `cardPlaceOf(path)` reads it from a file's path under the cards folder |
| `writeCardFile(folder, saved)` | a new card; never over a file that is there |
| `reviseCardFile(folder, saved)` | the next revision: the version on disk goes into the thread whole, then the file is replaced |
| `answerCardFile(folder, place, { button, revision, words?, answers?, at })` | closes an open card with a button of its own, the app's Decline or a note's `note-done`; refused for an older revision, as `too-long` for words or a written-in answer over `CARD_REPLY_MAX_CHARS`, and as `invalid-answer` for answers `CardAnswer` does not take (a name over 200 characters, a value over 16,384, more than 256 answers) |
| `withdrawCardFile(folder, place, { reason?, at })` | closes an open card without an answer |
| `addCardMessage(folder, place, message)` | adds a line to the thread and gives its number |
| `readCardThread(folder, place)` | every line of the thread |

A card file is replaced by a rename, so a reader sees the old card or the new one. **One process writes a cards
folder:** nothing locks it against a second.

**The thread**, `<card-id>.thread.jsonl`, has a message or an earlier version of the card on each line, and only
grows. A line's number, from 1, is the message number `answers_message` takes, so no line holds its own. A line
that does not read keeps its number and is reported as `broken`.

**The index entry.** `cardIndexEntry(saved)` gives the attributes an app's index keeps, flat, with `null` for what
the card does not have: id, title, kind, state, owner, related projects, task, session, revision, dates, answer.

### The risk chart

`pomade-kit/cards/react` draws a merge card's risk ratings as a small radar: a dot for each of the seven
dimensions, farther out and in a warmer color the higher its level. Pointing at a dot, or reaching it with the
keyboard, names it and opens a note with its level in words and its `why`; Esc closes the note and goes no
further. It works in React 18 and 19. React is an optional peer dependency, and `pomade-kit/cards` itself never
loads it.

```tsx
import "pomade-kit/tokens.css";
import { RiskChart, riskChartBox } from "pomade-kit/cards/react";

const { width } = riskChartBox();                             // 216 × 128 px
<article data-response-card="" style={{ position: "relative" }}>
  <h1 style={{ paddingRight: width + 16 }}>{card.title}</h1>
  <div data-card-body="" style={{ overflowY: "auto" }}>…</div>
  {card.risk && (
    <div style={{ position: "absolute", top: 16, right: 16 }}>
      <RiskChart risk={card.risk} />
    </div>
  )}
</article>
```

- **`data-response-card`** marks the card and **`data-card-body`** the part of it that scrolls. The chart sits
  outside the body and finds it by these two: it moves up with the body's scroll, which also closes a note, and a
  dot the keyboard reaches scrolls the body back to the top. The body must be there when the chart first draws.
  Without the attributes the chart stays in place.
- **Room.** A note is 236 px wide and opens to the left of the chart, over the card, so nothing around the chart
  may clip it on that side. The chart lets clicks through, its dots aside. `riskBodyInset()` is the box the body
  keeps clear at its top right under a one-line title, `{ width: 232, height: 89 }`, and `RISK_CHART_GAP` (16 px)
  the air beside the chart, which that width includes.
- **Tokens.** It reads Pomade's: `accent` (the shape and a low dot), `warning` (medium), `danger` (high),
  `selection` (the shape's fill), `border`, `text`, `text-muted`, `panel-raised`, `font-mono`, `fs-xs`, `fs-sm`,
  `radius-md`, `shadow-2`, `space-2`, `space-3`. The note takes its font from the page, and a dot's focus ring is
  the page's `:focus-visible` style.

### The ported code

`src/cards/ported/` is Infinitary's code at the commit in `upstream/infinitary/PIN`, never edited by hand.
`scripts/port/manifest.ts` names what the kit uses of each upstream file; the port keeps those statements and
what they read, cuts the rest whole, and maps Infinitary's names with the word map Crew uses
(`scripts/port/wordMap.ts`, equal in both repos). The risk chart's CSS variables become Pomade's tokens by the
manifest's token map (`TOKEN_MAPS`). Mechanism has small stand-ins in `src/cards/local/`, each with
its reason in the manifest. A unit test builds every ported file again from its verbatim copy in
`upstream/infinitary/` and fails on any difference. Refusals that Infinitary writes inside code the kit does not
port are in `src/cards/refusals.ts`, each held equal to its text in the verbatim copy.

```sh
npm run cards:port    # after a change to the manifest: writes src/cards/ported/
npm run cards:pin     # the verbatim copies equal Infinitary at the pin, byte for byte
```

Both take `-- --repo <Infinitary checkout>` (default: `../Infinitary`). `cards:port` needs the checkout only for an
upstream file the kit has no copy of yet. The upstream copies are not in the published package.

## Comments on a page

`pomade-kit/page-comments` lets a host comment on a rendered page: on its text, and in comment mode on its blocks (a
section, a chart, a button) and on an area of it. A script runs in the page or the frame: it reports what is selected
or picked there, with an **anchor** from which the same place is found again after a reload, and draws the marks. The
host keeps the comments; the page gets ids and anchors, never the words. The host's side is pure and runs in Node and
in the browser; the script is for Chromium.

Two kinds of host, one script and the same messages:

**`pull`: a host that can only run code in the page,** like Pomade's browser tab. The script lives in an isolated
world, where the page can neither see nor change it.

```ts
import { PAGE_COMMENTS_NEXT, pageCommentsCall, pageCommentsScript, readPageMessages, type HostMessage } from "pomade-kit/page-comments";

const run = (code: string): Promise<unknown> => page.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
const send = (message: HostMessage) => run(pageCommentsCall(message));

// Once per document (`dom-ready`), not at a change of route inside the page.
async function watch(isCurrent: () => boolean) {
  await run(pageCommentsScript({ host: "pull" }));
  while (isCurrent()) {
    const next = await run(PAGE_COMMENTS_NEXT);      // resolves once there is something
    if (next === null || !isCurrent()) return;       // the script was stopped, or the page is another
    for (const message of readPageMessages(next)) handle(message);
  }
}
```

When the page loads anew, Electron never settles the promise that was waiting: start a new loop for the new document
and drop the old one, as `isCurrent` does. Of two loops on one document the newer gets the messages.

**`parent`: the page around a frame,** like a card's body in a sandboxed frame. `allow-scripts` is all it needs.

```ts
import { pageCommentsPost, pageCommentsScript, readPageMessages, type HostMessage } from "pomade-kit/page-comments";

frame.srcdoc = `<script>${pageCommentsScript({ host: "parent" })}</script>${body}`;
const send = (message: HostMessage) => frame.contentWindow?.postMessage(pageCommentsPost(message), "*");
addEventListener("message", (event) => {
  if (event.source !== frame.contentWindow) return;
  for (const message of readPageMessages(event.data)) handle(message);
});
```

Put the script before everything else in the frame: comment mode keeps the pointer and the keys only from listeners
that come after it. It shares its world with the frame's own scripts: they can disturb it and send messages in its
name. The host's check of the messages holds all the same.

**What the script tells** (`PageMessage`):

| `type` | When | Fields |
|---|---|---|
| `ready` | the script runs; send the marks now. Again when it is injected a second time | |
| `selection` | text was selected (with the mouse: at the release), or the selection went away | `selection`: `{ address, text, heading, anchor, place }` or `null` |
| `moved` | the same selection is in another place: the page was scrolled, resized or changed | `place` |
| `marks` | after each `marks` of the host, and when an answer changes | `address`, `marks`: `[{ id, found }]` |
| `click` | a click on a mark, the shortest or smallest one where several overlap; the page gets the click too. None in comment mode | `id` |
| `mode` | comment mode is on or off: the answer to the host's `mode`, and when Esc in the page left it | `on` |
| `pick` | a block was clicked or an area drawn in comment mode, which stays on | `pick`, see "Comment mode" |
| `pick-moved` | the last pick is in another place; only while the mode is on | `place` |
| `outlines` | the page is painted with the marks and outlines, or without them | `shown`, `place` of the last pick in that picture, or `null` |

`place` is `{ box, view }` in the page's CSS pixels: `box` is the part of the selection or pick in sight, `null` when
none is; `view` is the size of the page's view, so the host's own size divided by it gives the zoom.

**What the host tells it** (`HostMessage`):

| `type` | Effect | Fields |
|---|---|---|
| `marks` | draws these marks and no others | `marks`: `[{ id, anchor, look }]`, `look` is `comment`, `active` or `draft` |
| `reveal` | scrolls the page, and the scrolled parts in it, until the mark is in sight | `id` |
| `mode` | turns comment mode on or off; always answered with `mode` | `on` |
| `outlines` | paints the marks and outlines, or keeps them out of a picture; always answered with `outlines` | `shown` |
| `stop` | takes the marks and the script out of the page without a trace | |

- **Found or not: text.** An anchor holds the text's own words (its ends and a hash when it is long), the words around it, and
  how like it the other occurrences of the same words were. White space and markup do not count, so reformatted html is
  the same text. Where the words around do not settle which of several occurrences it was, the answer is
  `found: false`, never a guess. A short word that occurs several times is therefore lost as soon as the text right
  beside it changes. Text that is folded away or hidden is found.
- **The same anchors outside the page.** `textAnchor(page, span)` and `findText(page, anchor)` are what the script makes and
  finds text anchors with, for a host that has the page's words from elsewhere, like an html file's source. `page` is a
  `PageText`: the page's text without white space, with a `PAGE_EDGE` before and after it; a `Span` counts in that text.
- **Live pages.** Marks follow a framework that draws its nodes again, and come back when their text does; `found` is
  about the page as it is now, so a page that is loading says `false` first. At most a tenth of a page's time goes into
  reading it.
- **Single-page apps.** When the route changes, send the marks of the new page: `marks` replaces the whole list. Until
  then the old ones are looked for in the new page, so ignore a `marks` whose `address` is not the page they belong to.
- **Untrusted.** Read what a page sends with `readPageMessages` only: it drops whatever is not a message in shape or
  size (`SELECTION_TEXT_MAX`, `SELECTION_HEADING_MAX`, `PAGE_ADDRESS_MAX`, `PAGE_MARKS_MAX`, `MARK_ID_MAX`). `text`,
  `heading` and `address` are still the page's words: clean them before they reach an agent. Look ids up in your own
  list. An anchor goes into a file as JSON; `readPageAnchor` checks one read back, `null` when it is none.
- **The page is not changed.** Marks of text are CSS custom highlights: no element, attribute or layout changes. A page's script
  can see in `CSS.highlights` and `document.adoptedStyleSheets` that marks are drawn and where, not what they say. Marks
  the page removes are drawn again within a second.
- **The menu's word.** macOS selects the word under the pointer as a menu opens. A selection that lies under the
  press of a right-click or Ctrl-click, made within `MENU_WORD_MS` of it, is that word and is not reported; a selection
  anywhere else, or one made with a press after the menu's, is the person's, the same word too.
- **Limits.** Text in the document itself only: none in shadow roots, in frames inside the page, or in form fields.
  Revealing a mark in a folded part does not unfold it.

### Comment mode

While it is on, clicks, keys, hovering and dragging do not reach the page; the wheel scrolls it, and the part of it
under the pointer. The block under the pointer is outlined with its name, a click picks it, a drag draws an area. Esc
in the page leaves the mode, or drops the area being drawn. The mode never takes the focus from the host: until the
page is clicked, Esc is the host's to handle, with `{ type: "mode", on: false }`. Every new document starts with the
mode off: `ready` means off, unless a `mode` follows it. While a mark in the look `draft` is drawn, the pointer outlines
nothing; a click still picks.

```ts
import { pictureBox, type PagePick } from "pomade-kit/page-comments";

send({ type: "mode", on: true });

function handle(message: PageMessage) {
  if (message.type === "mode") setModeButton(message.on);
  if (message.type === "pick") void picked(message.pick);
  if (message.type === "pick-moved") moveEditor(message.place);
}

async function picked(pick: PagePick) {
  if (pick.kind === "block") {
    pick.path;                 // "main > div.two > section:nth-of-type(2)"
    pick.role;                 // "section": one of BLOCK_ROLES, the kit's own word
    pick.label;                // "What it costs": its heading, label or alt text, else its first words, or ""
    pick.text;                 // its text as the page shows it, or ""
  } else {
    pick.blocks;               // [{ path, role, label }], at most AREA_BLOCKS_MAX
    // The picture of the area, without the script's outlines.
    send({ type: "outlines", shown: false });
    const { place } = await nextMessage("outlines");
    const box = place && pictureBox(place, viewSize);        // viewSize: the view's own, from its getBounds()
    const picture = box && await page.capturePage(box);
    send({ type: "outlines", shown: true });
  }
  send({ type: "marks", marks: [...marks, { id: "draft", anchor: pick.anchor, look: "draft" }] });
}
```

- **The picture.** `outlines` with `shown: false` hides the marks of text, the outlines and the name under the pointer,
  and is answered once the page is painted so. The `place` in the answer is where the area is in that picture, also when
  the page was scrolled since the pick. `pictureBox` turns it into whole pixels of the view, at any zoom of the page: a
  rectangle for Electron's `capturePage`, `null` when nothing of it is in sight. A host around a frame adds the frame's
  own offset. Always send `shown: true` afterwards. An area ends at the edge of what is in sight, so one picture holds it.
- **What a block is.** What a person would point at: a word belongs to its sentence, a bar to its chart, a cell to its
  row, an icon to its button; of a wrapper and its content with the same box, the one that says more counts. The page's
  own background is none. An area takes a section, a card or a table as one block when it covers most of it.
- **Found or not: blocks.** A block is found by its `id`, by its text, by a name that only it has (a heading in it, a
  label, a picture's file), or between the same neighbors, so it may be found with other content: a comment often
  asks for that. Ids and names that are numbers tell nothing, for they move to the next row. What does not settle which
  block it was is `found: false`, never a guess.
- **Areas.** An area is known only to the script that reported it: it keeps to the block that takes most of it, and is
  `found: false` after a reload. An area anchor in a file is of no use to a later page.
- **Outlines** follow their block when the page scrolls, changes size or draws it again. Blocks under an open modal
  dialog or a fullscreen element have none until that closes. A click on one is reported from anywhere in the block, but
  not from a button, link or field in it.
- **What the page can notice.** While an outline is drawn or the mode is on, there is one more element,
  `<pomade-comments>`, at the end of `<html>`, with a closed shadow root: page scripts see that it is there and nothing of
  what is in it, and no layout changes. In comment mode the page's window loses the focus and what was hovered no
  longer is, as when the pointer goes to another window. When the host hands the focus back, Chromium at times gives it
  to the page's own document: the mode takes it back in a task right after the page's `focus` event, before a key that
  follows, and the page hears a `blur`; a listener that was on the page's window before the script
  gets one `pointerover` and `mouseover` on that element each time the pointer comes in. A page that opens a dialog in the mode may see the pointer over it
  for a moment. Only over a modal dialog, a fullscreen element or a page whose document has taken the focus does the
  script open a modal dialog of its own: that closes the page's `popover="auto"` elements. `stop` leaves nothing.
- **Limits.** No blocks inside shadow roots or inside frames of the page: the component or the frame is the block.
  Outlines lie over a sticky header their block scrolls under. A page under the policy `sandbox` without
  `allow-same-origin`, in a `pull` host: listeners that were on its window before the script still hear the pointer
  and the keys. In a `pull` host, a key that comes together with the focus the page's document got, before the task
  after its `focus` event, reaches such listeners too.

The script is `src/page-comments/page/`; `npm run page-comments:build` bundles it into `script.generated.ts`, which is
committed. A unit test fails when it is not up to date.

## Calling other apps — the broker

An app offers methods to other apps by naming them in its manifest's `api`, and declares the apps it
calls in `calls` (PLATFORM rule 4: no call cycles). Pomade carries each call to the app's serving
client — its backend, else a frame — and back:

```jsonc
"api": ["jobsForRepo"],          // what this app serves
"calls": ["pomade-agents"]       // whose APIs it calls
```

```ts
// Serve (in the backend, or a frame): one handler per method; return plain JSON.
await host.api.serve({
  jobsForRepo: async (params, { from, client }) => ({ jobs: await jobsFor((params as { repo: string }).repo) }),
});

// Call: reject with HostError — fall back on "app-absent" / "app-not-responding".
try {
  const last = await host.apps.call("pomade-agents", "sessions.last", { cwd }, { timeoutMs: 2000 });
} catch (err) {
  if (err instanceof HostError && (err.code === "app-absent" || err.code === "app-not-responding")) useFallback();
  else throw err;
}
```

- `api` method names match `API_METHOD_RE` (`today`, `jobsForRepo`, `sessions.list`); `calls` are app
  ids, never the app itself — an app always reaches its own API (a frame calling its own backend).
- `apps.call` errors: `capability-denied` (the app is not in `calls`), `app-absent` (not installed,
  or nothing serves its API now), `unknown-method` (not in its `api`, or no handler),
  `app-not-responding` (no answer within `timeoutMs`, 100–60000, default 5000; or the server went
  away), `app-error` (the handler threw something other than `HostError`, or answered non-JSON), or
  the `HostError` code the handler threw. `params` default to `{}`.
- A handler gets `from`: the caller's app id, `"pomade"` for Pomade itself (rule 7 reads).
- It also gets `client`, the kind of client that called (`ClientKind`): `"frame"`, `"command"`, `"backend"`,
  or `"pomade"` for Pomade's own surfaces (its command `pomade-git` is a `"command"` with `from: "pomade"`).
  Pomade sets it from the connection the call came on (`clientKindOf(surface)`); nothing in a call can set
  it, and a socket client is never a `"frame"`. So a method only a person may use checks
  `client === "frame"`. An older Pomade does not say: `client` is absent, which is never proof of a frame.
- Fake host: `createFakeHost({ apps: { "pomade-agents": { "sessions.last": () => ({…}) }, "slow": "not-responding" } })`
  scripts other apps (a `FakeApp` value also says what an app declares, below); `fake.callApi(method, params, { from, client })` calls the app's own served API — its
  backend on the fake host's socket when it serves, else the frame that served last. `client` is by default
  `"pomade"` for the platform and `"backend"` for another app; `null` plays a Pomade that does not say.

## Opening another app's page

`host.apps.open(app, page)` brings a page of another app in front: one of its tabs at a route, or one of
its screens at a key and a route. A page, `AppPage`, has exactly one of two keys, which holds the params
of the app's own call unchanged:

```ts
await host.apps.open("pomade-crew", { screen: { screen: "first-mate", key: groupId } });  // its screen.open
await host.apps.open("pomade-crew", { tab: { route: "board", projectId } });              // its tabs.openApp
```

- What opens is exactly what that app's own `screen.open` or `tabs.openApp` would open — the same tab,
  keyed tab or kept screen frame, navigated in the same way. A tab without `projectId` goes where the
  caller's own `tabs.openApp` without one would go. The app's own id is allowed.
- It needs the `tabs.open` capability. The manifest's `calls` is not needed: it declares whose data the app
  reads, and opening a page reads nothing.
- Only from a visible frame of the caller — an active tab, the shown panel, the overlay, the screen in
  front — for tabs and screens alike: a hidden frame's call is `invalid-params`, a backend's or a
  command's `capability-denied`.
- Refused, with nothing opened and nothing moved: `app-absent` (the app is not installed, or not
  available — the message says why), `not-found` (a screen the app does not declare, an unknown project),
  `invalid-params` (a malformed page, a tab kind the app does not declare). A Pomade that does not know
  the call answers `unknown-method`.
- The rules: `checkAppPage(page)` checks a page's shape alone, for a page met where its app's manifest is
  not at hand (a provider's session report); `checkAppPageOf(page, { id, tabKinds, screens })` checks it
  against its app's manifest too (a parsed `Manifest` fits); `parseAppOpen(params)` reads the call's params.
- Fake host: an `apps` value may be a `FakeApp` — `{ api?, tabKinds?, screens?, unavailable? }` — which
  says what the other app declares; `unavailable` is the reason it cannot be hosted. An app given by its
  handlers alone declares no screens and no tab kinds. `fake.openedPages` lists what was opened; the
  project of a tab becomes active, and the app's own screen frames are hidden behind another app's screen.

```ts
const fake = createFakeHost({ manifest, apps: { "pomade-crew": { screens: { "first-mate": { title: "First mate" } } } } });
// …the click in the app
expect(fake.openedPages).toEqual([{ app: "pomade-crew", page: { screen: { screen: "first-mate", key: "g1" } } }]);

## Browser pages for an app's agents

An app that runs agents opens web pages for them: one **browser** per key — the app's own name for it, such
as a task's id — with at most two pages. Pomade keeps the pages, the addresses that may be opened, the
kept sign-ins and who holds a page; the app keeps its agent's command, its cards and the words it wakes an
agent with. The manifest says so once:

```jsonc
"browsers": { "command": "quiz-browser" }
```

`command` is the word Pomade's answers use ("Run `quiz-browser snapshot`"). It need not be one of the
manifest's `commands`. The key is the permission: without it every `browsers.*` call, `tabs.openBrowser` and a
popup's `browser` item are `capability-denied`. It is no value of `capabilities`, since an older Pomade refuses an app over
a capability it does not know, while it only lists an unknown top-level key.

```ts
// the backend, on every connect
for (const name of ["browsers.changed", "browsers.returned", "browsers.slotFree", "browsers.unanswered"] as const) {
  await host.events.subscribe(name, …);
}
const { browsers, wakes } = await host.browsers.list();   // unknown-method: an older Pomade, go on without pages

const answer = await host.browsers.run({
  key: task.id,
  title: task.title,                                       // the user reads "<project> · <title>" above the page
  projectId: task.projectId,                               // default the Workspace scope
  saveTo: join(taskFolder, "evidence"),                    // absolute: pictures; downloads go into downloads/ below it
  uploadFrom: workingCopy,                                 // absolute; without it the agent uploads nothing
  op: "navigate",
  input: { url: "http://localhost:5173/" },
});
answer.text;                                               // the whole answer, in words for the agent
```

**Who may call.** `run`, `request`, `turn`, `stop`, `close` and `heard` are the backend's
(`BACKEND_ONLY_METHODS`), `take` and `useSignIn` a visible frame's (`FRAME_ONLY_METHODS`; a hidden frame's call
is `invalid-params`), `list`, `get` and `tabs.openBrowser` anyone's in the app. An app reaches only its own browsers.

| `op` | `input` |
|---|---|
| `navigate` | exactly one of `url` (opens the browser when the key has none), `go` (`back`, `forward`, `reload`), `page` (1 or 2) |
| `inspect` | nothing, or `waitFor`, `ref`, `find`, `from` (a line), `full` (with `from` only); `show` (`console`, `network`) alone |
| `act` | `action`: `click`, `hover`, `drag` (`ref`, `to`), `set` (`ref`, `text`), `fill` (1 to 50 `fields`), `press` (`key`), `scroll` (`ref` or `direction`), `upload` (`files`) |
| `capture` | `ref` or `fullPage`, `name`, `reason` — needed once the page may show the user's account |
| `close` | nothing: stop the browser; `page: 2`: close that page; `withdraw: true`: take a waiting request back |
| `pages` | nothing |

The words assume a command with these subcommands: `open`, `back`, `forward`, `reload`, `snapshot`, `wait`,
`click`, `hover`, `drag`, `fill`, `fillform`, `upload`, `press`, `scroll`, `screenshot`, `pages`, `selectpage`,
`closepage`, `console`, `network`, `withdraw`, `stop`. The answer (`BrowserAnswer`) also carries its facts typed: `page`, `body`,
`next`, `picture` (a path, never the bytes), `diagnostics`, `pages`.

**Refusals.** A call the app made wrongly rejects with a `HostError`: `invalid-params`, `not-found` (project, folder),
`capability-denied` and `outside-workspace` (folders). What the agent must hear is an answer: `refused: "invalid"` when it asked wrongly, else
`refused: "refused"` with a `reason`:

| `reason` | |
|---|---|
| `full` | no place for another browser; the key hears `browsers.slotFree` |
| `held` | `held: "waiting"`: the agent asked for help (`close` with nothing or `withdraw` still works); `held: "user"`: the user has the page |
| `no-browser` | none is open; the words say why it stopped |
| `stale-ref` | a ref from before the page moved, the user had it, or of an earlier browser |
| `address` | an address this browser does not open |
| `busy` | another step did not end in time; nothing was done |
| `timeout` | the step did not end in time and may still take effect |
| `other` | the words say |

A page that did not load is an ordinary answer.

**Time.** One step at a time per browser, in the order the calls came. A step takes at most 30 s, opening the
browser included (`BROWSER_STEP_MS`), and a call waits at most 25 s for its turn (`BROWSER_QUEUE_MS`): `run` answers
within 55 s, since an app's command has to end within a minute. There is no cancel. A step that began runs to its end; one
still waiting when the connection ends is dropped. Never send a lost call again: the fact's `did` says what was done last. `browsers.stop` and `close` drop the waiting steps
as `busy`.

**Sizes.** A read shows at most 400 lines or 20,000 characters, `find` 6,000, with `next` to read on; `text` and `body` end at
1,000,000 characters (`BROWSER_TEXT_MAX`).

**Folders.** `saveTo` lies in the app's own folder: `Apps/<app id>/` of the workspace or its state folder
(`POMADE_APP_STATE`); it is made when missing and needs no `files.write`. `uploadFrom` lies there too, or, with `files.read`,
anywhere in the workspace. Of the folders named `.pomade` only the workspace's own top one is closed, but for
its worktrees; one below the app's own folder or in a project is open, such as
`Apps/quiz-lab/engine/g1/.pomade/worktrees/tasks/shop`. Paths are checked with links followed; a file
goes up only from below `uploadFrom` and from no `.git`. `checkBrowserFolder` and `isBrowserUpload` are the rules.

**The fact.** `browsers.changed`, `list` and `get` carry the same one, whole (`BrowserFact`): `state`, `handle`
(`{ session, generation }`, which browser of the key), `site`, `url`, `title`, `pages`, `did`, `watched`, `control`,
`request` and `offer`, or for a stopped one `stopped`, `at` and `quit`. `control` is `waiting` (the agent asked for help),
`taking` (the user pressed Take control, a step still ends) or `user`. While the user has the page the
fact stands still, and nothing of what they type, open or answer crosses the socket. A browser that was open when Pomade quit is
`stopped: "gone"`, `quit: true`, and keeps its handle.

**Help on a card.**

```ts
const asked = await host.browsers.request({ key, site: "shop.example.com",
  reason: "Sign in to see the order", after: "Read the order's number", signIn: true });   // backend
if (asked.paused) putUpCard({ handle: asked.handle });
else tellAgent(asked.text);                                // no-browser, held, or another site

// the card's buttons, in the app's frame: from nothing but the user's press
const taken = await host.browsers.take(key, handle);       // { taken: false, reason: "stopped" | "quit" }: take the card down
await host.browsers.useSignIn({ key, handle, site: fact.offer.site });
```

- `request` pauses the browser and answers once the running step has ended. `reason` and `after` take 1 to 200 characters
  each (`browserRequestTextProblem` checks one, `invalid-params` otherwise). It is withdrawn by `run` with
  `op: "close"`, `input: { withdraw: true }`.
- `take` hands over exactly the browser of `handle`, never a newer one of the key, whether or not a request waits, and shows its page: beside the main popup
  of a screen (as the main one when none is open), from any other frame as a tab.
- `offer` in the fact is a sign-in the user keeps that fits the page: `useSignIn` lets the waiting browser use it and gives it back to
  the agent. Show it on the card and never tell the agent. `signInFailed: true` in a later `request` says that it did not
  work: the browser that may use it already is offered nothing, so `offer.failed` shows at a later browser.
- Frame-only keeps out an agent's shell, the app's commands and its backend. It proves no press: any script in the
  app's visible frame can call, so keep what an agent wrote away from the client.

**Events, and three that wake an agent.** All go only to the app whose browser it is.

| Event | Payload | When |
|---|---|---|
| `browsers.changed` | `{ key, browser }`, `null` once closed | the fact changed: at most four a second per browser, the last state always |
| `browsers.returned` | `{ id, key, handle, site, after?, saved?, kept?, cancelled? }` | the user gave the page back or let a kept sign-in be used (`saved`); `cancelled`: it stopped or crashed, or the app stayed away, while the agent waited or the user had it |
| `browsers.slotFree` | `{ id, key }` | a browser stopped after this key was refused as `full` |
| `browsers.unanswered` | `{ id, key, handle, site, url }` | nothing answers any more at a local address the agent opened, noticed when the user looks; once per outage |

A `changed` still waiting is sent before the answer of `run`, `request`, `take`, `useSignIn`, `stop` and `close`, and before every wake of
its key, whatever the rate: a copy of the facts is right when the answer or the wake arrives.

The last three are **wakes**, kept by Pomade until `browsers.heard` names their ids. So that none is lost or acted on twice:
on every connect subscribe, then `list`; put each wake, from an event or from `list`, in the app's own lasting inbox under its
`id`, dropping an id that is there; then `heard`. An unheard wake never comes again as an event. One that no longer holds is dropped, and
an unheard `returned` outlives Pomade's quit.

**Life.** When the backend's connection ends, its browsers stay for 60 s (`BROWSER_GRACE_MS`) and are found again by key; then
they stop, one the user has only when they give it back. They stop at once when the app is removed, the workspace switched or Pomade
quits — the quit wakes nobody — and after 30 minutes unused, unwatched and not waited for. `browsers.stop` keeps the address, so the user can open the page
again; `browsers.close` forgets the key, for a task that is over. The 200 browsers stopped last are kept.

**In the user's sight.** `host.popups.open({ beside: { kind: "browser", key } })` shows the page over a screen, `host.tabs.openBrowser({ key })`
as a tab of its project (`tabs.open` for both). Pomade draws all of it. A file of the project needs none of this: `tabs.openFile` and a popup's
`file` show an HTML file as its page.

The fake host shows scripted pages instead of a browser, and `fake.browsers` plays the user:

```ts
const fake = createFakeHost({ manifest, browsers: {
  pages: { "http://localhost:5173/": { title: "Shop", controls: [{ role: "link", name: "Cart", opens: "http://localhost:5173/cart" }] } },
  places: 2, signIns: ["example.com"], times: { step: 200, grace: 200 },
} });
await fake.browsers.takeControl("t1");
fake.browsers.returnControl("t1");                         // browsers.returned
```

`facts`, `wakes`, `tabs`, `turns`, `headerOf`, `saved` and `uploads` read; `takeControl`, `userGoes`, `returnControl`, `stopPage`, `openAgain`, `watch`,
`closeTab` and `keepSignIn` are the user; `holdSteps`, `silence`, `crash`, `idle`, `download` and `restartPomade` what happens to the pages. An
address with no scripted page shows a small one of the fake's. `browsers: false` plays a Pomade without browser pages.

## Agent providers — what an app reports about its agent and its sessions

An app that runs agents (a provider) tells the agents app, `SESSIONS_APP_ID` (`"pomade-agents"`), who its
agent is and which sessions are its own. The kit holds the names, shapes and checks; the agents app
publishes and serves the two calls through the broker, so a provider names `"pomade-agents"` in its
manifest's `calls`, and `"pomade-agents:provider.ready"` in its `events.subscribe` ("When to report" below). Whose report it is comes from the broker's caller, never from a field.

| Call | Takes | Answers |
|---|---|---|
| `PROVIDER_REPORT_AGENT_METHOD` (`provider.reportAgent`) | `ProviderAgent` | `{}` |
| `PROVIDER_REPORT_SESSIONS_METHOD` (`provider.reportSessions`) | `{ sessions: ProviderSession[] }`, at most `REPORT_SESSIONS_MAX` (200) | `{ refused: [{ index, id?, message }] }` — every other session was taken |

```ts
import {
  checkReportSessionsResult, PROVIDER_READY_EVENT, PROVIDER_REPORT_AGENT_METHOD, PROVIDER_REPORT_SESSIONS_METHOD,
  SESSIONS_APP_ID, usageQuarterAt, type JsonValue, type ProviderAgent, type ProviderSession,
} from "pomade-kit/protocol";

const agent: ProviderAgent = {
  id: "harbor-crew",
  name: "Harbor",
  role: "Works on tasks in small crews",          // the role line
  icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">…</svg>',
  settings: { tab: { route: "settings" } },        // an AppPage of this app; absent until there is one
  folder: "Harbor-agent",                          // Agents/Harbor-agent is the provider's own, no agent of the roster; optional
};

const session: ProviderSession = {
  id: "lookout-7",
  member: "lookout:quiz-3",                        // who is at work: stays when the session's id changes
  role: { id: "lookout", label: "Lookout", labelMany: "Lookouts" },   // the provider's own, never a fixed list
  task: { id: "quiz-3", label: "QUIZ-3", title: "Shuffle the answers", closed: false },
  place: { project: "alpha" },                     // or { group: "tools" }: Pomade's ids, exactly one
  startedBy: "crew-3",                             // the session that started it; absent = unknown, or the user
  page: { screen: { screen: "bridge", key: "tools" } },               // where this app shows the session
  live: { state: "working", cwd: "/ws/Projects/alpha", pids: [child.pid] },   // it runs now, as this child process; absent = it does not
  own: {                                           // only for a session without a transcript the agents app can read
    title: "Look for repeated questions",
    startedAt: "2026-03-02T09:00:00Z",
    lastActiveAt: "2026-03-02T09:50:00Z",
    state: "working",                              // a SessionLiveState; with model, effort, account, agent, context,
    model: "sonnet",                               // firstMessage and lastMessage: absent when not known
    usage: [{
      quarter: usageQuarterAt(Date.parse("2026-03-02T09:00:00Z")),
      spent: [{ model: "sonnet", tokens: { input: 1000, output: 400, cacheRead: 9000, cacheWrite: 600 }, costUsd: 0.12 }],
    }],
  },
};

// An interface is no JsonValue to TypeScript, hence the casts.
await host.apps.call(SESSIONS_APP_ID, PROVIDER_REPORT_AGENT_METHOD, agent as unknown as JsonValue);
const answer = await host.apps.call(SESSIONS_APP_ID, PROVIDER_REPORT_SESSIONS_METHOD, { sessions: [session] } as unknown as JsonValue);
const refused = checkReportSessionsResult(answer);   // null: a malformed answer, nothing is known of what was taken
```

**When to report.** A provider reports its agent and all its sessions when it starts, **and again each time it
hears `PROVIDER_READY_EVENT`** (`pomade-agents:provider.ready`, payload `{}`): the agents app has begun to serve
its calls, and it knows of no live session until the provider reports it. A provider that starts first gets
`app-absent` until then, and an event is not replayed, so neither alone is enough. It **stays subscribed for as
long as it runs**: with a Pomade that does not send `app.backend`, nobody listening is the agents app's sign that
the provider is gone. In between it reports a session whenever its facts change.

```ts
// manifest: "calls": ["pomade-agents"], "events": { "subscribe": ["pomade-agents:provider.ready"] }
await host.events.subscribe(PROVIDER_READY_EVENT, () => void reportAll());   // in every onConnect
await reportAll();                                                           // app-absent: the event will come
```

**What a report means.** A report is the whole of a session's facts and replaces the one before: a field
left out is cleared, and the same report again changes nothing. One exception: `own.usage` replaces the
quarters it names and leaves the others, so `usage: []` leaves the known ones alone and a long history can go
in several calls. A report without `own` clears it, its usage included. A task that opens again is reported
with `closed: false`.

**A session that runs now** has `live`, with a transcript or without one: `{ state, cwd?, pids? }`.
`state` is `working`, `needs-you` or `idle`. `cwd` is the folder it changes files in (absolute, symlinks
resolved): while it works there, git waits. Without `cwd` the session changes no folder: people see that it is
live, and git never waits for it — provided it names its `pids`: `pomade-git` finds `claude` and `codex` processes
by their working directory, and knows one as this session's only by them. `pids` are root processes of the
session, one is enough: a command the session runs finds itself by its own ancestors, so it never waits for
itself. **A pid belongs to one session only:** name the session's own child process, never the backend
(`process.pid`), from which all its sessions descend — they would count as one caller. They change when the
program restarts; report again then.

**A report without `live` means the session is not running**, from the moment `provider.reportSessions` has
answered. To let git work in a session's folder: end the session, report it without `live`, wait for the
answer, then start git.

**Who counts tokens and cost.** The agents app, from the transcript, whenever there is one. Send `own`, and
with it `usage`, only for a session without a transcript. If both exist, the transcript counts and
`own.usage` is ignored.

**Usage by quarter of an hour.** `quarter` is `floor(ms / USAGE_QUARTER_MS)` from the UTC epoch
(`usageQuarterAt(ms)`); whole quarters sum to the calendar days of any time zone. `spent: []` = active,
nothing spent. Tokens and cost include the session's sub-agents; `costUsd` is the provider's own figure,
`null` when not known. `mergeUsageQuarters(known, reported)` gives the usage after a report.

**The icon** is SVG text that starts with `<svg`, at most `AGENT_ICON_MAX_BYTES` (16 KB). The kit does not
sanitise it: show it only as an image (`<img src="data:image/svg+xml,…">`, the text through
`encodeURIComponent`), never put it into a page as markup.

**Serving** — the checks return only the known fields, texts trimmed; a refusal's message names the field
(`"own.usage[2].quarter" must be …`):

- `checkReportAgentParams(params)` → `{ ok: true, value: ProviderAgent }` or `{ ok: false, message }`.
- `checkReportSessionsParams(params)` → `{ ok: true, value: { sessions, refused } }`: one bad session never
  refuses the others. `{ ok: false, message }` only for a call that is not `{ sessions: [...] }` or has more
  than `REPORT_SESSIONS_MAX`; answer it with `invalid-params`.
- Refused: a session id twice in one call (the first good one is taken), a quarter twice in one session, a
  model twice in one quarter, a `quarter` that is a time in seconds or milliseconds, a time without its
  zone. Ids are at most 128 characters with no slashes; a session's id must also name a file: the agents app
  takes only `[A-Za-z0-9][A-Za-z0-9._-]*` and refuses any other session one by one, in `refused` (the kit's check
  lets it through); names, labels, titles, models and efforts are one
  line of at most `REPORT_LABEL_MAX` (200) characters.
- Not refused: an unknown field is dropped, at every level; an unknown `own.state` is read as none and an
  unknown `live.state` as `working` (`"closed"` there is refused: leave `live` out); a first or last message
  is cut to `REPORT_MESSAGE_MAX` (16,384) characters, and a blank one is none.
- Whether an agent id is free, and whether a project, group, account or agent exists, is the agents app's check.

**Test the app that serves the calls** with the fake host's test provider, an invented app that calls it
through the broker:

```ts
import { createFakeHost, createTestProvider } from "pomade-kit/fake-host";

const fake = createFakeHost({ manifest });          // the agents app's; its backend or a frame serves the calls
const provider = createTestProvider();              // { appId, projectId, groupId, startedAt, sessionIds, cwd, pids }, all optional
await provider.reportAgent(fake);                   // an icon, no settings page
await provider.reportSessions(fake, provider.reports.started);            // resolves with the refused ones
await provider.reportSessions(fake, provider.reports.firstMateRenewed);
```

| `provider.reports` | What it reports |
|---|---|
| `started` | a chain of three, all `live`: a first mate (idle, no folder) started a crewmate (working in `cwd`, with `pids`), both with a transcript; the crewmate started a lookout — a role no app knows, without a transcript (`own` beside `live`), its usage in several quarters |
| `firstMateRenewed` | the first mate under another session id, the same `member`: the old session no longer live, the new one live; its crewmate still works |
| `taskClosed` | the crewmate's task closed and its session ended (no `live`); the lookout over too, its last quarter named again and a new one |
| `taskReopened` | the task open again, the crewmate working |

The same options give the same reports: no clock, no random ids. Two providers with different `appId`s are
two callers. `reportSessions` and `reportAgent` take any other value too, a bad one included.

**Test a provider** against a stand-in agents app, a few lines with the kit's checks:

```ts
const reported: ProviderSession[] = [];
const fake = createFakeHost({
  manifest,                                         // the provider's, with "calls": ["pomade-agents"]
  apps: {
    [SESSIONS_APP_ID]: {
      [PROVIDER_REPORT_AGENT_METHOD]: (params) => {
        const checked = checkReportAgentParams(params);
        if (!checked.ok) throw new HostError("invalid-params", checked.message);
        return {};
      },
      [PROVIDER_REPORT_SESSIONS_METHOD]: (params) => {
        const checked = checkReportSessionsParams(params);
        if (!checked.ok) throw new HostError("invalid-params", checked.message);
        reported.push(...checked.value.sessions);
        return { refused: checked.value.refused.map((r) => ({ ...r })) };
      },
    },
  },
});

```

## Backends and commands — the socket

An app's backend and its commands talk to Pomade over a unix socket in Pomade's user data, with the
same messages and the same typed client as a frame (`Pomade/docs/HOST-API.md` §3 "Socket").

```ts
import { connectSocket, launchPomade, stayConnected, resolveWorkspace } from "pomade-kit/node";

// A command: one connection. Identity and socket come from the environment Pomade gives it
// (POMADE_APP_ID, POMADE_APP_KEY_FILE, POMADE_CLIENT, POMADE_SOCKET / POMADE_HOME).
const r = await connectSocket();                // never throws for a closed Pomade
if (r.status === "not-running") {
  // Pomade is closed: fall back (read your own files under resolveWorkspace())
} else if (r.status === "rejected") {
  r.reason;                                     // "unauthorized" | "needs-newer-pomade" | "app-too-old"
} else {
  const host = r.host;                          // the same HostClient as a frame's
  host.welcome.surface;                         // "backend" | "command"
  await host.files.readFolder({ path: "Projects/x/docs" });
  host.close();
}

// A backend: stay connected across Pomade restarts (back-off 250 ms → 5 s).
const keeper = stayConnected({}, {
  async onConnect(host) { /* register, watch, … — when Pomade quits mid-way, the rejection is dropped and this runs again on the reconnect */ },
  onDisconnect() { /* Pomade quit or restarted */ },
});
keeper.stop();

const root = resolveWorkspace();   // POMADE_WORKSPACE, else the pointer Pomade records; null if none
const state = appStateDir();       // POMADE_APP_STATE: <userData>/app-state/<id>/, Pomade creates it

// An always-on backend (or a command) that needs Pomade: start it the way it recorded, and wait.
const up = await launchPomade({ readyTimeoutMs: 60000 });
if (up.status === "connected") up.host;      // up.launched: this call started it
```

- Test a backend against the fake host's socket ("The fake host's socket side" above).
- `connectSocket()` resolves `connected`, `not-running` (nothing listens, or no answer in 5 s) or
  `rejected`. It throws only when the identity is not configured — no app id, no key.
- Options override the environment: `socketPath`, `appId`, `key` / `keyFile`, `role`
  (`"backend"` | `"command"`, default `POMADE_CLIENT`, else `"command"`), `env`, `timeoutMs`.
- A command run in one of Pomade's terminals names its tab in `hello` — `client.tabId` and
  `client.projectId`, from `POMADE_TAB_ID` and `POMADE_PROJECT_ID` — so the notices it posts belong to
  that tab's project. A backend never names one. `commandTabFromEnv(env)` / `commandTabOf(value)`
  (`CommandTab`, `pomade-kit/protocol`) read it; Pomade validates with the same.
- Over the socket `files.pickFolder`, `files.pickFile`, `git.watch`, `overlay.open`, `overlay.resize`, `overlay.close`, `panel.show` and `pictures.show` are `capability-denied`
  (they need a frame); everything else is as for the app's frames, under its manifest.
- `launchPomade()` connects when Pomade runs; otherwise it runs the launch Pomade recorded in
  `host.json` (`open -a` for the installed app), without `ELECTRON_RUN_AS_NODE`, and retries the
  socket until it answers (`readyTimeoutMs`, default 60 s): `connected` (`launched`, and `pid` for a
  directly started dev build still running), `rejected`, or `failed`. It fails at once when the
  launch cannot start or fails (a non-zero code or a signal) before Pomade answers. A launch that
  exits with code 0 handed Pomade off — `open` to macOS, a second Electron instance to the one
  already starting — so the wait for an answer goes on until the timeout, and its process group is
  left alone. A launch that never gets ready leaves nothing running: the process it started
  directly, still running, is stopped with its process group (SIGTERM, then SIGKILL after
  `stopGraceMs`, default 5 s) before `failed` resolves.
- Pomade's own commands (`pomade-git`) connect as the platform client (`appId: "pomade"`, the
  platform key) and may call `host.agents.liveIn(folder)` →
  `{ live, agents: [{ agentId, cwd, state?, terminalPids? }], noFolderPids? }` (`LiveAgentEntry`) — agents
  that can change an absolute folder: running in it, below it or in a folder that holds it (Pomade's
  terminals, and the agents app's tabs, Runner runs and apps' own sessions);
  `state` (`"working" | "needs-you" | "idle"`) when known, absent = count it as working;
  `terminalPids` the shells of the Pomade terminals it runs in, so an agent process descended from
  one is known as this agent's; `noFolderPids` the root processes of the sessions that change no folder
  (`LiveSession.cwd` `null`), which are no entry of `agents`. For an app it is `capability-denied` (`PLATFORM_CAPABILITY`). They reach app APIs with `host.apps.call` like apps.
- **A backend with agents at work** tells Pomade so. Both last as long as the connection, so do them again in
  every `onConnect`; both are the backend's alone (`BACKEND_ONLY_METHODS`: a frame or a command gets
  `capability-denied`), and an older Pomade answers `unknown-method`:

  ```ts
  // Who is in the middle of work now, one entry per agent: Pomade asks before a quit cuts them off.
  await host.work.report({ agents: [{ place: { project: "alpha" }, label: "crewmate", labelMany: "crewmates" }] });
  await host.work.report({ agents: [] });                  // each report replaces the one before
  // Keep the Mac awake: the screen may go dark, a closed lid still sleeps.
  await host.power.hold({ reason: "Two crewmates at work" });   // one hold per app; again = a new reason
  await host.power.release();                              // nothing held is no error
  await host.events.subscribe("power.wake", () => { /* pick the work up again; "power.sleep" comes before */ });
  ```

  `place` is a `SessionPlace`, a project or a group by Pomade's ids. `power.hold` is `io-error` when
  the system refuses the hold: nothing is held, and calling again is fine. When a backend has two connections,
  the one that reported or held last counts. `checkWorkReport` and `checkPowerHold` hold the rules. In the
  fake host `fake.workingAgents` is the last report, `fake.powerHold` the reason held for or `null`,
  `fake.refusePowerHold(true)` makes the system refuse, and `fake.emitEvent` plays `power.sleep`,
  `power.wake` and `app.backend`.
- `host.onClose(cb)` runs when the client closes — `close()`, or Pomade went away.
- `appStateDir()` is the app's machine-local state folder, `POMADE_APP_STATE`
  (`<userData>/app-state/<id>/`, absolute) — run history, captured output, caches, a control
  socket the backend and its commands share. Pomade sets it for the app's backend (the login item
  too) and every one of its commands, and creates the folder; `null` elsewhere.
- `pomadeHome(env?, { stable? })` is the Pomade home a command belongs to (`POMADE_HOME`, else the
  stable Pomade's `~/.pomade`, or `~/.pomade-dev` with `stable: false`); `readHostRecord()` reads what Pomade records there (`host.json`: its socket and
  how to launch it).
- The framing (`encodeLine`, `createLineDecoder`), the path limit (`socketPathProblem`, 103 bytes
  on macOS), the environment names (`POMADE_ENV`) and the home layout (`HOME_FILES`) are in
  `pomade-kit/protocol`, shared with Pomade.

## Attached terminals — the keeper and the attach protocol

An app that runs things in terminals while Pomade is closed (Runner's services and jobs) keeps
them in a **keeper**: a small Node process that holds the sessions' PTYs and serves the **attach
protocol** on a unix socket (`pomade:E-034`). Pomade's attached tabs, and the owning app itself,
are clients. The app's always-on backend starts the keeper as its own detached process, so the
backend can restart, update or crash while the sessions run on; the keeper runs on Pomade's runtime
(Electron as Node) like the backend.

```js
// backend/keeper.mjs — the keeper's entry: app id, socket and owner key come from the backend's
// environment (POMADE_APP_ID, POMADE_KEEPER_SOCKET, POMADE_APP_KEY_FILE).
import { runKeeper } from "pomade-kit/keeper";
await runKeeper({ version: "1" });
```

```ts
// backend/main.mjs — keep the keeper up and drive it as its owner.
import { startKeeper, connectKeeper, followSession } from "pomade-kit/node";

await startKeeper({ entry: new URL("./keeper.mjs", import.meta.url).pathname });  // no-op when it runs
const r = await connectKeeper({ socketPath: process.env.POMADE_KEEPER_SOCKET, app: "pomade-runner", role: "owner", key });
if (r.status === "connected") {
  const k = r.keeper;
  if (theme) await k.setTheme(theme);          // Pomade's theme for the programs in the sessions, before any starts ("The theme" below)
  await k.spawn({
    id: "svc:coda-web", title: "Coda web",
    command: "npm run dev",                    // run by the user's login shell (`$SHELL -l -c`); or argv: [...]
    cwd: "/Users/me/Projects/coda",
    log: "/…/app-state/pomade-runner/output/run-17.log",   // optional: every output byte, appended; complete when `exit` comes
    background: false,                         // true: macOS background priority (taskpolicy -b)
    actions: [{ id: "restart", title: "Restart" }],        // header actions on attached tabs
    status: "Starting",                        // optional: the attached tab's status, in place of "Running"
  });
  await k.list();                              // SessionInfo[]: id, title, command, cwd, pid, state, exit, clients, actions, status
  const now = await k.watch();                 // the same list, then every session's `info` and `exit` as events, no output
  k.onEvent((e) => { if (e.type === "exit") { /* e.session ended: e.exit.reason */ } });
  await k.stop("svc:coda-web", { reason: "time-limit", graceMs: 3000 });   // SIGTERM, then SIGKILL
  await k.update("svc:coda-web", { title: "Coda web (dev)" });
  await k.update("svc:coda-web", { status: "Waiting for you" });   // null clears it; it clears when the session ends
  await k.forget("svc:coda-web");              // drop an ended session
}

// Any client: follow one session across keeper updates and restarts.
const f = followSession({ socketPath, app: "pomade-agents", session: "svc:coda-web", cols: 120, rows: 30 }, {
  onSnapshot(data, info) { /* draw into an emptied terminal of info.cols × info.rows */ },
  onDelta(data) { /* output missed during a reconnect: write on top */ },
  onOutput(data) { /* live output */ },
  onExit(exit) { /* exit.reason */ },
  onState(state) { /* connecting · attached · unreachable · gone · rejected */ },
});
f.input("q"); f.paste("text"); f.resize(100, 30); await f.stop(); f.close();   // close = detach; the session runs on
```

**Where.** One keeper per app, at a fixed socket: `keeperSocketPath(userData, appId)` =
`<userData>/run/keepers/<appId>.sock` (folder 0700). Pomade gives an app's backend the path as
`POMADE_KEEPER_SOCKET` (`POMADE_ENV.keeperSocket`, in the login item too) and connects there itself,
so attaching never calls the owner (`PLATFORM` rule 4): a **session reference** is
`{ app, session }` (`SessionRef`, `checkSessionRef`). macOS caps a socket path at 103 bytes;
`keeperSocketProblem()` says why a path is too long, and `runKeeper` / `startKeeper` refuse one with
that message. The keeper's own records live in `stateDir` (default `<POMADE_APP_STATE>/keeper`, i.e.
`<userData>/app-state/<appId>/keeper`): one record per session, exit statuses, its log.

**The protocol** (`pomade-kit/protocol`, `ATTACH_PROTOCOL` = 1): one JSON object per line over the
socket — the Host API socket's framing (`encodeLine`, `createLineDecoder`). Requests that carry a
`rid` are answered `result` or `error`.

| Client → keeper | Answer |
|---|---|
| `hello { protocol, client: { app, role: "owner" \| "viewer", key? } }` | `welcome { protocol, app, keeper: { version, pid } }` or `reject { code: "unauthorized" \| "version-mismatch" }` — the owner must be the keeper's app with its key |
| `list` | `SessionInfo[]` |
| `watch` *(owner)* | `SessionInfo[]`, as `list`; from then on the connection gets every session's `info` (it started, or its title, actions or status changed) and `exit` — never its output. It lasts as long as the connection: after `keeper-restarting`, watch again |
| `spawn { spec }` *(owner)* | `SessionInfo`; an id held by an ended session is reused (its clients stay attached and get the new session's screen); a running id is `session-running` |
| `attach { session, cols?, rows?, since?, scrollback? }` | a `snapshot` (or a `delta` when `since: { startedAt, seq }` is still in the keeper's ring), then the session's events |
| `input { session, data }` · `paste { session, text }` · `resize { session, cols, rows }` · `detach { session }` | — (paste is bracketed when the program asked for it) |
| `stop { session, reason?, graceMs? }` | a viewer's stop ends as `stopped-by-you`; the owner names `stopped` (default), `stopped-by-you` or `time-limit` |
| `update { session, title?, actions?, status? }` · `forget { session }` · `upgrade { entry, args? }` *(owner)* | `status: null` clears the status |
| `theme { theme: { base, colours: [text, background, cursor] } }` *(owner)* | the theme the keeper answers its programs with, in every session, now and later; colours as `#rrggbb`. A keeper older than this message answers `bad-request` and goes on as it is |

| Keeper → client | |
|---|---|
| `snapshot { session, info, data, seq, resync }` | the screen serialized: drawn into an empty terminal it reproduces scrollback (up to 1000 lines), the screen (normal or alternate), colours, cursor, modes, scroll region, mouse encoding, cursor visibility and, last, the window title the program set (`OSC 2`, absent when it set none) — so a client reading the title, an agent scanner, learns it with the screen; never a replay of recorded bytes, so it asks the terminal nothing |
| `delta { session, info, data, seq }` · `output { session, data, seq }` | `seq` counts output characters since the session started; a client keeps the last one to resume |
| `resized { session, cols, rows }` · `exit { session, exit }` · `info { session, info }` | another client resized it (last active client wins) · it ended — sent once the session's `log` file holds every byte it printed · the owner changed its title, actions or status (to a watcher also: it started). A client attached to a session it also watches gets each once |
| `keeper-restarting { reconnectAfterMs }` | an update: reconnect and attach again with `since` |

**Exit reasons** (`SessionExit.reason`): `exited` (status 0) · `crashed` (any other status, or a
signal) · `stopped` (the owner) · `stopped-by-you` (an interrupt typed through a client within 5 s
of the exit, or a viewer's Stop) · `time-limit` · `lost-in-keeper-crash`.

**Status.** The owner's short word on how a session stands — `SessionInfo.status`, one line of 1–40
characters (`checkStatus`, `SESSION_STATUS_MAX_LENGTH`), set by `spawn { spec: { status } }` or
`update { status }`, cleared by `update { status: null }` — say "Waiting for you" while Pomade's
attached tab would otherwise say "Running". The keeper clears it when the session ends (an ended
session reports `null` and takes none; the next `spawn` of its id brings its own) and keeps it across
an update. A keeper older than the field leaves it out: read it as `null`.

**The theme.** A program may ask its terminal for the colours (`OSC 10`, `11`, `12`) or light or dark
(`CSI ? 996 n`), and to be told when that changes (mode 2031) — an agent CLI whose theme is "auto" does. The
keeper answers, attached or not, with the theme its owner told last; a client's terminal comes too late, after
the answers that end the program's questions. A keeper that was told no theme answers none of it. So the owner
tells the theme on every connection, before it spawns anything, and on every change. Its backend hears it from
Pomade (`theme.changed` in the manifest's `events.subscribe`):

```js
import { connectKeeper, followTerminalTheme, stayConnected } from "pomade-kit/node";

let theme = null;                              // null until Pomade said it: a backend may start before Pomade
stayConnected({ role: "backend" }, {
  async onConnect(host) {
    await followTerminalTheme(host, (now) => {  // now, and on every change
      theme = now;
      // The owner's connection, when there is one; one that just ended rejects, and the next is told first.
      keeper?.setTheme(now).catch(() => undefined);
    });
  },
});
// … and on every new connection to the keeper, first: if (theme) await keeper.setTheme(theme);
```

The same theme told again changes nothing. `setTheme` answers `false` when the keeper is older than the
message. A report of a change goes only to the program that asked, while it is in front: never to a shell's
prompt. The theme and who asked survive an update. A program that asked while an older keeper held its session
is not known to the next one: it hears of changes once it asks again or is restarted.

**Rules a client follows.** The keeper's headless terminal is the terminal of record and answers
the program's terminal queries (cursor position, device attributes, the theme); a client never sends
its own terminal's answers — only what the user did (keys, mouse, focus reports), and pastes as
`paste`. Header actions a session carries are the owner's: a host calls back into the owner through
its own channel (Pomade publishes `attachedTab.action` to the owner), never over the keeper socket.

**Inside the keeper.**
- Every session runs under a small shell shim that writes its exit status to the state folder, so a
  keeper that is not the session's parent (after an update) still learns how it ended, and that
  hangs the program up when no keeper lives any more ("Crash" below). Sessions get
  a terminal's environment (`TERM=xterm-256color`, `TERM_PROGRAM=Apple_Terminal`, `LANG` when unset —
  as in Pomade's own terminals) without the keeper's runtime switch and the app's identity and state folder
  (`sessionEnv`); a `command` runs in the user's login shell, which brings the user's `PATH`.
- A headless xterm per session parses every byte — the same xterm line (6) and Unicode 11 width
  tables as Pomade's renderer, so both agree on every cell.
- A client's `input` and `paste` reach the program once that terminal has parsed everything the
  program printed before them, so the answers to its queries always come before a key typed after
  the questions were shown — as in a terminal, which answers while it draws.
- **Update** (`upgrade`): the keeper stops reading the PTYs (and drains what it already read — a
  paused stream would lose it), writes the sessions' state to a hand-off file and starts the new
  entry with the PTY masters and the lifelines ("Crash" below) as inherited fds; the new keeper adopts them and binds the socket.
  Clients see a gap of tens of milliseconds and resume. When the new keeper does not answer within
  15 s, the old one kills it and serves again.
- **PTYs:** a session holds one PTY master while it runs and none once it has ended — its process
  exited and the keeper read the PTY's last bytes into the log and to its clients. Then the master
  closes, hanging up whatever the program left on the terminal (a background child that ignores
  SIGHUP runs on, without the keeper's PTY). An ended session's output is read from its `log` and its
  `exit`, never from the PTY, so spawning the id again and viewing the output work as before. An
  update leaves the PTYs with the new keeper only. node-pty 1.1.0 leaves a spare PTY master and a
  copy of the terminal side open on every macOS spawn; the keeper closes them, so a keeper's PTY
  count is its number of running sessions. `keeper.log` gives the count with each session's end
  (`session job ended: exited (code 0, signal null); PTYs open: 1`) — a leak shows there.
- **Flow control:** a client whose unsent bytes pass the high-water mark (default 4 MiB) has its
  output dropped and gets a fresh snapshot (`resync: true`) once it catches up — the keeper's memory
  stays bounded.
- **Crash:** when a keeper dies, however it dies, each running session's process group gets SIGHUP at
  once, so its sessions end with it; the next keeper reads their records and reports them
  `lost-in-keeper-crash`. The kernel alone would tell only the shim, the terminal's session leader. So
  the keeper holds open a FIFO per running session, its **lifeline** (`lifelines/<id>` in the state
  folder), and beside the program a small process of the shim's waits on it, without using the CPU: the
  kernel closes the lifeline with the keeper, and that process sends the SIGHUP — also to an interactive
  shell, which leads a group of its own and hangs up its jobs. An update hands the lifelines on. A session that a
  keeper of kit 0.34.1 or older started watches no lifeline: it may run on until the next keeper starts.
  What outlives the hang-up — a program that ignores SIGHUP, or node-pty's `spawn-helper` caught before
  it reached the terminal — the next keeper SIGKILLs with its process group (the exit then says
  `signal: "SIGKILL"`). The shim catches SIGHUP, so it lives exactly as long as the program and stays
  the group's provable leader. A pid is
  killed only when it is proven to be the session's process: it leads its own group and `ps` says it
  started inside the window the keeper recorded around the spawn; anything else is left alone.
- **One per state folder:** the keeper records its pid and start time in `stateDir/keeper.json`; a
  keeper that is not adopting a hand-off refuses to start while that keeper still runs (an update
  under way, or a keeper that stopped answering) — it would report and kill sessions that are not lost.
- **One per socket:** a keeper refuses a socket another keeper serves; a stale socket file is replaced.
- `node-pty` is a peer dependency of `pomade-kit/keeper` only. Its prebuilt `spawn-helper` sometimes
  loses its executable bit on install; the keeper restores it before the first spawn.

### Run an agent in the keeper

An app runs an agent with no visible tab: the agent works in a session of the app's keeper, the
backend follows its turns, types the exit command when the turn is done, and reads how the run
ended. `pomade-kit/agent-run` holds what that takes above the keeper.

```ts
import { connectKeeper, endKeeper, startKeeper } from "pomade-kit/node";
import {
  AGENT_EXIT_WAIT_MS, agentArgv, agentEnd, answeredEnd, checkKeychain, createAgentTurns, loginShell,
} from "pomade-kit/agent-run";

// 1. The keeper, and the owner's connection to it.
await startKeeper({ entry, socketPath, app });
const r = await connectKeeper({ socketPath, app, role: "owner", key });
if (r.status !== "connected") throw new Error("no keeper");
const k = r.keeper;

// 2. A keeper can lose the macOS keychain while it runs; an agent started there finds no login. Such a
//    keeper is ended and started afresh — once none of its sessions runs — and checked again.
if ((await checkKeychain(k)).status === "unreachable") {
  const ended = await endKeeper({ socketPath, app, key });      // then from step 1 again
}

// 3. The run: `line` is the Agents app's launch spec, `exit` its exit command ("/exit").
const session = `run:${id}`;
await k.watch();                                                // every session's end, as an event
await k.spawn({ id: session, title, argv: agentArgv(loginShell(process.env), line), cwd, log });

// 4. Follow it. `run` is the app's own record, saved at every change: it outlives the backend.
const run = { worked: false, exitSent: false, backgroundAsked: false, worksOn: false };
const turns = createAgentTurns({ socketPath, app, log: (text) => console.log(text) });
let exitWait: NodeJS.Timeout | undefined;
const waitForExit = () => {
  clearTimeout(exitWait);
  exitWait = setTimeout(() => void k.stop(session, { reason: "stopped" }), AGENT_EXIT_WAIT_MS);
};
const exitVoid = () => { clearTimeout(exitWait); run.exitSent = run.backgroundAsked = run.worksOn = false; save(run); };
const follow = () => turns.watch(session, "claude", {
  onWorking() { run.worked = true; save(run); },
  onTurnDone() {                                                // save first, then type
    run.exitSent = true; run.backgroundAsked = run.worksOn = false; save(run);
    turns.type(session, exit);
    waitForExit();
  },
  onWaiting(prompt, highlighted) { /* a prompt waits for the person; null: none does any more */ },
  onPromptLines(lines) { /* the rows of that prompt, for the app's own page */ },
  onBackground(going) { if (going) exitVoid(); },               // it stays for its background work
  onBackgroundQuestion() {                                      // "Background work is running": decline
    run.backgroundAsked = true; save(run);
    turns.press(session, "\x1b");
  },
  onWorksAgain(by) {
    if (by === "prompt") return exitVoid();                     // it did not take the command
    clearTimeout(exitWait); run.worksOn = true; save(run);      // a slow exit, or a new turn: no stop
  },
}, { worked: run.worked });
follow();

// 5. How it ended.
k.onEvent((e) => {
  if (e.type !== "exit" || e.session !== session) return;
  clearTimeout(exitWait);
  turns.unwatch(session);
  let end = agentEnd(e.exit, run, "QuizLab");                   // { state, reason }
  end = answeredEnd(end, answer);                               // "answered" | "none" | "unknown", from the Agents app's sessions.lastMessage
  void k.forget(session);
});
```

- **After the backend restarts,** connect, `watch()`, and go through the runs the app has on record. A
  session with an `exit` ended meanwhile: step 5. One that runs is followed again — with
  `worked: true` when the agent was seen working, so a turn that ended while nobody followed it is
  told as done at once; without it, an agent idle at its empty prompt has not started yet, and
  nothing is told. One whose exit command was typed (`exitSent`, and not `worksOn`) is not followed:
  start the exit wait again. No session in the list: `agentEnd(null, …)`.
- **In a tab, when the person asks:** `host.tabs.openAttached({ session: { app, session } })`
  ("Open tabs" above). The follower and the tab are two viewers of one session; what the person types
  there goes to the agent.
- **The turn is done** when the agent, having worked, is idle at its empty prompt with no background
  work counted on its screen. A prompt is a wait, never an end; a lead that waits for background
  sub-agents works. Background work that never ends — a server the agent left running — holds the
  turn open: that is the app's time limit to end (`stop` with reason `time-limit`).
- **The background-work question** is declined with Escape, and the exit command is void: `onBackground(true)`,
  then the turn's end is told afresh. When the work ended just then, and the agent took a turn of its
  own before it was seen idle, `onBackground(true)`, `onBackground(false)` and `onTurnDone()` come
  together. An agent that rests after the question with no work counted is told as done again after
  `EXIT_AGAIN_MS` (30 s), once its input box is empty.
- **After the exit command** the agent has `AGENT_EXIT_WAIT_MS` (15 s) to end; past it the app stops the
  session, and the run is done all the same. An agent that works on for `WORKS_AGAIN_MS` (3 s) may be
  in a slow exit hook or in a new turn: `onWorksAgain("working")` — do not stop it; its exit is still
  the command's, and a new turn's end is told by `onTurnDone()`. `onWorksAgain("prompt")`: it did not
  take the command.
- **An agent that never works** — a login, an onboarding step no rule of the scanner names — tells no wait. When
  `onWorking` has not come within `NOT_STARTED_MS` (20 s) and no prompt waits, the run waits for the
  person; `onPromptLines` has told the screen's rows.
- **`agentEnd(exit, { exitSent, backgroundAsked }, app)`** gives `done`, `failed` with a reason in words, or
  `stopped-by-you`:

  | The session's exit | Before the exit command | After it |
  |---|---|---|
  | `exited` | failed: "the agent exited before its turn was done" | done |
  | `stopped` | failed: "stopped by QuizLab" | done — with the background-work question still up, failed: "the agent still had background work when QuizLab ended it" |
  | `stopped-by-you` | stopped-by-you | stopped-by-you |
  | `crashed`, `time-limit`, `lost-in-keeper-crash`, `null` (no such session) | failed | failed |

  `answeredEnd` turns a done run whose agent never answered (an API error ends a turn so) into a failed
  one; `lastLinesEnd(end, exitLogBytes)` then says where in the run's log its screen at the turn's end
  stops — the log's size when the exit command was typed.
- **A provider that cannot take a session id** from the app: `lookupWindow(startedAt, now)` is the
  window for the Agents app's `sessions.find`, `pickSession(found, startedAt)` the session that started
  nearest.
- **`checkKeychain(k, { command?, timeoutMs? })`** runs `security list-keychains` as a session
  `check:keychain-<hex>` and forgets it; a `watch`ing connection sees it come and go. `reachable`,
  `unreachable`, or `unknown` when the check could not run, which should hold nothing back. It never
  throws. `processStartedAt(pid)` is for the log line about a keeper that failed. `command` is a
  stand-in for tests.
- **`endKeeper({ socketPath?, app?, key, graceMs? })`** (`pomade-kit/node`) sends SIGTERM to the process
  that answers on the socket, SIGKILL after `graceMs` (5 s), and resolves once it is gone: `ended`,
  `not-running` (no error), or `failed` with a reason — it does not take the key, does not answer, or
  did not end. It works on a keeper of any earlier kit. Stop the running sessions first: one left
  running gets SIGHUP when the keeper is gone, and the next keeper reports it `lost-in-keeper-crash`. One
  that ignores SIGHUP, or that a keeper of kit 0.34.1 or older started, may run on until the next keeper
  starts, which ends it.

`pomade-kit/agent-run` needs no `node-pty`; it loads the headless terminal of `pomade-kit/scanners`.
`turnTracker` is its pure part, from the scanner's states to the handlers, for an app that reads the
session's output itself.

### Ship a backend that uses the kit — bundle it

Pomade runs a backend, its keeper and its commands from the app's build folder — an installed copy
is `<userData>/apps/<id>/`, with no `node_modules` of the app's repo anywhere above it — on its own
runtime, which gives an app no packages. So an entry that imports `pomade-kit/node` or
`pomade-kit/keeper` by name does not start from an installed copy: the build bundles each entry the
manifest names (and the keeper's entry) into one file with the kit code it imports, Node's
built-ins left out (Vite's SSR build with `ssr.noExternal: true`, or esbuild with `bundle: true,
platform: "node"`).

The keeper loads four packages with `require` at run time, which a bundle cannot carry; the build
copies them into `<build>/node_modules/`, where that `require` finds them — the versions the kit
resolves:

| Package | Parts it needs |
|---|---|
| `node-pty` | `package.json`, `LICENSE`, `lib/`, `prebuilds/darwin-arm64/`, `prebuilds/darwin-x64/` — its binary is N-API, so it loads in any Pomade runtime with no rebuild; set `spawn-helper`'s executable bit |
| `@xterm/headless` | `package.json`, `lib-headless/` |
| `@xterm/addon-serialize` | `package.json`, `lib/` |
| `@xterm/addon-unicode11` | `package.json`, `LICENSE`, `lib/` |

A backend without a keeper needs only the bundle. `examples/hello/build.ts` does all of it for hello
(`npm run hello:build`); its test (`src/keeper/hello-backend.test.ts`) builds hello into a folder
outside the repo and runs the backend, its keeper and the ticker from there.

## Example

`examples/hello/` — the smallest app: looks like Pomade (`pomade-kit/tokens.css`, `followTheme`), tells once (and in its About view) where its shipped skill is, lists the active project's `docs/roadmap/` frontmatter rows,
shows the project's git repos, and follows project, file and git events. On the bus it shows the
last platform event it heard (Pomade ready, a project renamed or removed) and publishes `greeted` from a
button that is enabled only while another app listens; "Notify me" posts a notice whose click opens
its roadmap tab in the project the notice is about. "Open Scraper output" / "Open Deploy output" open keyed tabs of its `output` tab kind, which retitle and close themselves. Its About view has a tab of its own (`tabViews[].tab`). It offers two quick actions: "Create a quick note" (the overlay below) and "Greet the project", which the backend runs with the greeting chosen in Settings (`greetings`, `greet`). "Quick note…" opens its Cmd+Shift+J overlay
from the panel or tab (`overlay.open`); "New scratch file" / "Trash scratch files" make files in the
project's `scratch/` folder and move them all to the Trash in one `files.delete`. Its always-on backend (`backend/`) keeps the app's keeper running with a
demo ticker in it; "Open the ticker" opens that session in an attached tab, and the tab's Restart
action reaches the backend as `attachedTab.action`. "Ticker waits for you" has the backend set the
ticker's status (`tickerStatus`, the keeper's `update`) — the attached tab's header says "Waiting for
you" — and posts a notice whose click opens the ticker's tab (`openAttached`); "Clear the ticker's
status" puts "Running" back. "Ask the backend" calls the app's own API
(`status`: the backend's pid and the ticker's state), which the backend serves through Pomade's
broker. `npm run hello:build` (`examples/hello/build.ts`) writes the installable folder
`examples/hello/dist/`: `index.html`, `manifest.json` and assets, the backend's entries bundled with
the kit, and the packages its keeper loads ("Ship a backend that uses the kit" above); it runs
wherever it is copied.

## Develop this repo

```sh
npm install
npm run lint && npm run typecheck && npm run build && npm test
```

`npm test` runs the unit matrix (vitest) and the e2e (Playwright, Chromium); the e2e picks free ports per run, so
several runs can go at once. The chart's e2e runs in both React versions: the kit's own `react` is 19, and
`react-18`, `react-dom-18` and `types-react-18` are aliases of 18. `npm run hello:dev`
serves the example app `examples/hello/` on the fake host; `npm run hello:build` builds it.

## Release

1. On `main`, with the gate green, bump `version` in `package.json` and commit.
2. Tag with the changelog in the tag message and push the tag:
   ```sh
   git tag -a v0.2.0 -m "v0.2.0

   - what changed, one line per change
   - BREAKING: … (a breaking change is a major version)"
   git push origin v0.2.0
   ```
3. Consumers bump their pin: `npm install github:dd-voronov/pomade-kit#v0.2.0`. A breaking change
   is announced in each consumer's backlog.
