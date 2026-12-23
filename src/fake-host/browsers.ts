// The fake host's browser pages (HOST-API §4 `browsers`): scripted pages instead of a browser, with the
// contract's rules around them — one step at a time, who holds the page, the places, the facts and the
// wakes — and the user, whom a test plays through `FakeBrowsers`.

import {
  BROWSER_CHANGED_MS,
  BROWSER_FIND_CHARS,
  BROWSER_GRACE_MS,
  BROWSER_PAGES_MAX,
  BROWSER_QUEUE_MS,
  BROWSER_READ_CHARS,
  BROWSER_READ_LINES,
  BROWSER_STEP_MS,
  BROWSER_STOPPED_KEPT,
  BROWSER_TEXT_MAX,
  bareBrowserAddress,
  browserSiteOf,
  checkBrowserFolder,
  checkBrowserKey,
  checkBrowsersHeard,
  checkBrowsersRequest,
  checkBrowsersRun,
  checkBrowsersTake,
  checkBrowsersTurn,
  checkBrowsersUseSignIn,
  checkOpenBrowserTab,
  isBrowserUpload,
  normalizeWorkspacePath,
  type BrowserActInput,
  type BrowserAnswer,
  type BrowserCaptureInput,
  type BrowserChangedPayload,
  type BrowserControl,
  type BrowserFact,
  type BrowserFolderScope,
  type BrowserHandle,
  type BrowserInspectInput,
  type BrowserRefusal,
  type BrowserRequest,
  type BrowsersListResult,
  type BrowsersRequestResult,
  type BrowsersRunParams,
  type BrowsersTakeResult,
  type BrowsersUseSignInResult,
  type BrowserStop,
  type BrowserWake,
  type FileChange,
  type MethodName,
  type OpenBrowserFact,
  type StoppedBrowserFact,
} from "../protocol/index.js";
import { CallError } from "./params.js";
import type { Workspace } from "./workspace.js";

/** A control of a scripted page, in the outline as `- <role> "<name>" [g1:e1]`. */
export interface FakeBrowserControl {
  /** `textbox` takes text; one with `options` takes an option's label. */
  role: string;
  name: string;
  value?: string;
  options?: string[];
  /** A click goes to this address. */
  opens?: string;
  /** A click opens this address as a second page. */
  opensPage?: string;
  /** A click makes the page ask for a file, or for several. */
  asksFile?: "one" | "many";
}

/** What an address shows. */
export interface FakeBrowserPage {
  title: string;
  /** The page's lines before its controls. */
  text?: string[];
  controls?: FakeBrowserControl[];
  console?: { level: string; text: string }[];
  network?: { method: string; url: string; type: string; result: string }[];
}

export interface FakeBrowserOptions {
  /** Scripted pages by address. Any other address shows a small page of the fake host's: a link "More", a textbox
   *  "Email" and the buttons "Send" and "Choose file". */
  pages?: Record<string, FakeBrowserPage>;
  /** How many browsers may be open at once. Default 4. */
  places?: number;
  /** The sites the user keeps a sign-in for. Default none. */
  signIns?: string[];
  /** Shorter times for a test, in ms. Default the contract's (`BROWSER_STEP_MS` …). */
  times?: { step?: number; queue?: number; grace?: number; changed?: number };
}

/** A browser's tab in Pomade's tab strip (`tabs.openBrowser`, or `browsers.take` from a tab or a panel). */
export interface FakeBrowserTab {
  key: string;
  projectId: string;
}

/** The user, the pages and the platform around an app's browsers (`fake.browsers`). A control that cannot be, such
 *  as giving back a page the user does not have, throws. */
export interface FakeBrowsers {
  /** Every browser's fact now, as `browsers.list` answers it. */
  readonly facts: BrowserFact[];
  /** The wakes the app has not heard. */
  readonly wakes: BrowserWake[];
  /** The browsers' tabs, in open order. */
  readonly tabs: FakeBrowserTab[];
  /** The keys whose agent is on a turn. */
  readonly turns: string[];
  /** What the view shows above the page: the project's name and the title of the last call. */
  headerOf(key: string): { project: string; title: string };
  /** The absolute path of every picture and download, in order. */
  readonly saved: string[];
  /** The absolute path of every uploaded file, in order. */
  readonly uploads: string[];
  /** The key's steps do not end until the returned function is called. */
  holdSteps(key: string): () => void;
  /** The user presses Take control in the view; resolves once they have it. */
  takeControl(key: string): Promise<void>;
  /** The user goes to an address while they have the page: the app hears nothing of it. */
  userGoes(key: string, address: string): void;
  /** The user presses Return control. */
  returnControl(key: string): void;
  /** The user presses Stop this page. */
  stopPage(key: string): void;
  /** The user presses Open again on a stopped browser. */
  openAgain(key: string): void;
  /** A view of the page comes on the user's screen, or leaves it. A popup that shows and a tab in front count without this. */
  watch(key: string, watched: boolean): void;
  /** The browser's page crashes. */
  crash(key: string): void;
  /** Half an hour passes in which nobody uses the browser. Throws for one that would not stop. */
  idle(key: string): void;
  /** Nothing answers at a site any more (`true`), or it answers again. The app hears of it only once the user looks. */
  silence(site: string, silent: boolean): void;
  /** The user keeps a sign-in for a site, or signs in there anew. */
  keepSignIn(site: string): void;
  /** A file arrives from the page, whoever asked for it: it is saved below `saveTo`, and the next answer names it. */
  download(key: string, name: string): void;
  /** The user closes the browser's tab. */
  closeTab(key: string): void;
  /** Pomade quits and starts again: every browser is stopped with `quit`, nothing is said, and only `returned` wakes are
   *  kept. The connections are the test's to close. */
  restartPomade(): void;
}

/** What the browsers need of the fake host. */
export interface BrowserContext {
  appId: string;
  /** The manifest's `browsers.command`. */
  command: string;
  filesRead: boolean;
  startId: string;
  workspace: Workspace;
  workspaceRoot: string;
  appState(): string;
  project(id: string): { id: string; name: string };
  emit(changes: FileChange[]): void;
  publish(event: "changed" | BrowserWake["event"], payload: BrowserChangedPayload | Omit<BrowserWake, "event">): void;
  /** A backend of the app is connected. */
  backend(): boolean;
  /** The project's tabs are what the user sees. */
  inFront(projectId: string): boolean;
  /** Bring a project in front. */
  activate(projectId: string): void;
  /** A popup with the key's page shows. */
  popupShows(key: string): boolean;
  dropPopups(key: string): void;
}

/** One connection, as the host tells them apart. */
type Connection = object;

interface Page {
  address: string;
  title: string;
  loaded: boolean;
  lines: string[];
  controls: FakeBrowserControl[];
  console: { level: string; text: string }[];
  network: { method: string; url: string; type: string; result: string }[];
  /** Console errors no answer has counted. */
  errors: number;
  history: string[];
  at: number;
  book: number | null;
  asks?: "one" | "many";
}

interface Open {
  handle: BrowserHandle;
  pages: Page[];
  current: Page;
  did?: string;
  control?: BrowserControl;
  request?: BrowserRequest;
  /** The fact as the user took the page. */
  frozen?: OpenBrowserFact;
  /** The user gave it back at least once, or it uses a kept sign-in: the page may show their account. */
  account: boolean;
  notices: string[];
  /** The kept sign-in it uses. */
  signIn?: string;
  silent: boolean;
  stopOnReturn: boolean;
  /** What the app or a view last knew of `watched`. */
  watched: boolean;
  ended: Promise<void>;
  end(): void;
}

interface Waiting {
  connection: Connection;
  start(): void;
  drop(): void;
}

interface Lane {
  running: Promise<void> | null;
  waiting: Waiting[];
}

interface Known {
  key: string;
  title: string;
  projectId: string;
  saveTo: string;
  uploadFrom?: string;
  open: Open | null;
  /** The last browser, when none is open: its fact and the address the user's Open again goes to. */
  stopped: { fact: StoppedBrowserFact; address: string } | null;
  /** The kept sign-ins its browsers may use. */
  allowed: Set<string>;
  /** What the app was last told (JSON), when, and the timer of what waits. */
  told: string;
  toldAt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

const EDITABLE = ["textbox", "searchbox", "spinbutton"];

const refusal = (reason: BrowserRefusal, text: string): BrowserAnswer => ({ text, refused: "refused", reason });

/** A timer that never keeps a test process alive. */
function later(run: () => void, ms: number): ReturnType<typeof setTimeout> {
  const timer = setTimeout(run, ms);
  (timer as unknown as { unref?: () => void }).unref?.();
  return timer;
}

const isLoopback = (host: string): boolean => host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]";

/** An address the fake host's browser does not open. Pomade's own list of private addresses is longer. */
function addressProblem(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return `${JSON.stringify(address)} is not a web address. Give the full address, such as https://example.com/ or http://localhost:5173/.`;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return `This browser opens web pages over http or https; ${url.protocol} addresses are not opened.`;
  if (isLoopback(url.hostname)) return null;
  if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[f[cd])/.test(url.hostname) || url.hostname.endsWith(".local")) {
    return `${url.hostname} is an address on a private network, which this browser does not open.`;
  }
  return url.protocol === "http:" ? `This browser opens a site over https only. Open https://${url.host}${url.pathname}${url.search} instead.` : null;
}

const siteOf = (address: string): string => browserSiteOf(address) ?? address;

/** The calls the model serves. */
type BrowserMethod = Extract<MethodName, `browsers.${string}` | "tabs.openBrowser">;

/** Who holds the page now: a read after a wait, when the user may have acted meanwhile. */
function controlOf(open: Open): BrowserControl | undefined {
  return open.control;
}

export class FakeBrowserModel implements FakeBrowsers {
  private readonly known = new Map<string, Known>();
  private readonly lanes = new Map<string, Lane>();
  private readonly unheard: BrowserWake[] = [];
  /** Keys refused as `full`, in the order they were. */
  private readonly waitForPlace = new Set<string>();
  private readonly turnsBy = new Map<string, Connection>();
  private readonly gates = new Map<string, { opened: Promise<void> }>();
  private readonly watchedByHand = new Set<string>();
  private readonly silent = new Set<string>();
  private readonly signIns = new Map<string, { failed: boolean }>();
  private readonly books = new Map<number, string>();
  private readonly tabList: FakeBrowserTab[] = [];
  /** The browser tab in front of each project. */
  private readonly frontTabs = new Map<string, string>();
  private readonly times: { step: number; queue: number; grace: number; changed: number };
  private readonly places: number;
  private session: string;
  private runs = 1;
  private nextGeneration = 1;
  private nextBook = 1;
  private nextWake = 1;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  readonly saved: string[] = [];
  readonly uploads: string[] = [];

  constructor(
    private readonly host: BrowserContext,
    private readonly options: FakeBrowserOptions,
  ) {
    const { step, queue, grace, changed } = options.times ?? {};
    this.times = { step: step ?? BROWSER_STEP_MS, queue: queue ?? BROWSER_QUEUE_MS, grace: grace ?? BROWSER_GRACE_MS, changed: changed ?? BROWSER_CHANGED_MS };
    this.places = options.places ?? 4;
    this.session = host.startId;
    for (const site of options.signIns ?? []) this.signIns.set(site, { failed: false });
  }

  // ── The calls ─────────────────────────────────────────────────────────────

  /** Serve one call. `show` puts the page of a key in front of the user, where the calling frame is. */
  dispatch(connection: Connection, method: BrowserMethod, params: unknown, show: (key: string) => void): unknown {
    switch (method) {
      case "browsers.run":
        return this.run(connection, params);
      case "browsers.request":
        return this.request(params);
      case "browsers.turn": {
        const { key, running } = ok(checkBrowsersTurn(params));
        if (running) this.turnsBy.set(key, connection);
        else this.turnsBy.delete(key);
        return {};
      }
      case "browsers.stop": {
        const known = this.known.get(ok(checkBrowserKey(params)).key);
        if (known?.open) {
          this.dropWaiting(known.key);
          this.stop(known, "app");
        }
        return {};
      }
      case "browsers.close":
        this.close(ok(checkBrowserKey(params)).key);
        return {};
      case "browsers.heard": {
        const { ids } = ok(checkBrowsersHeard(params));
        this.dropWakes((w) => ids.includes(w.id));
        return {};
      }
      case "browsers.list":
        return { browsers: this.facts, wakes: this.wakes } satisfies BrowsersListResult;
      case "browsers.get": {
        const known = this.known.get(ok(checkBrowserKey(params)).key);
        return { browser: known ? this.fact(known) : null };
      }
      case "browsers.take":
        return this.take(params, show);
      case "browsers.useSignIn":
        return this.useSignIn(params, show);
      case "tabs.openBrowser": {
        const { key, background } = ok(checkOpenBrowserTab(params));
        if (!this.known.has(key)) throw new CallError("not-found", `No browser for ${JSON.stringify(key)}`);
        this.showTab(key, background !== true);
        return {};
      }
      default:
        throw new CallError("unknown-method", `no method ${JSON.stringify(method)}`);
    }
  }

  private async run(connection: Connection, params: unknown): Promise<BrowserAnswer> {
    const checked = checkBrowsersRun(params);
    if (!checked.ok) throw new CallError("invalid-params", checked.message);
    const { value, invalid } = checked;
    const projectId = this.host.project(value.projectId ?? "__workspace__").id;
    const saveTo = this.folder("saveTo", value.saveTo);
    const uploadFrom = value.uploadFrom === undefined ? undefined : this.folder("uploadFrom", value.uploadFrom);
    const { key } = value;
    const answer = await this.inLane(key, connection, async () => {
      const known = this.known.get(key);
      const at = { title: value.title, projectId, saveTo, uploadFrom };
      if (known) place(known, at);
      this.turnsBy.set(key, connection);
      const held = known?.open && this.heldAnswer(known.open, value);
      if (held) return held;
      if (invalid !== undefined) return { text: invalid, refused: "invalid" };
      const done = this.perform(value, at);
      return (await this.untilDone(key)) ?? done;
    });
    this.flush(key);
    return answer;
  }

  /** The step's time: none, or as long as a test holds the key's steps. The effect is there already, as a page that
   *  goes on after a step's time is up; only the answer waits. */
  private async untilDone(key: string): Promise<BrowserAnswer | null> {
    const gate = this.gates.get(key);
    const open = this.known.get(key)?.open;
    if (!gate) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = await Promise.race([
      gate.opened.then(() => "done" as const),
      ...(open ? [open.ended.then(() => "gone" as const)] : []),
      new Promise<"late">((resolve) => {
        timer = later(() => resolve("late"), this.times.step);
      }),
    ]);
    clearTimeout(timer);
    if (end === "done") return null;
    if (end === "gone") return this.noBrowser(key);
    return refusal(
      "timeout",
      `The browser did not finish within ${this.times.step / 1000} seconds. The step may still take effect: run ${this.command("snapshot")} to see where the page stands before you act again.`,
    );
  }

  /** One step at a time per key, in the order the calls came. */
  private inLane(key: string, connection: Connection, step: () => Promise<BrowserAnswer>): Promise<BrowserAnswer> {
    const lane = this.lane(key);
    return new Promise((resolve, reject) => {
      const start = (): void => {
        lane.running = step()
          .then(resolve, reject)
          .then(() => {
            lane.running = null;
            lane.waiting.shift()?.start();
          });
      };
      if (lane.running === null) return start();
      const leave = (): void => {
        clearTimeout(timer);
        const at = lane.waiting.indexOf(waiting);
        if (at >= 0) lane.waiting.splice(at, 1);
      };
      const busy = (): void => {
        leave();
        resolve(refusal("busy", "Another step of this browser has not ended, so nothing was done. Try again in a moment."));
      };
      const timer = later(busy, this.times.queue);
      const waiting: Waiting = {
        connection,
        start: () => {
          clearTimeout(timer);
          start();
        },
        drop: busy,
      };
      lane.waiting.push(waiting);
    });
  }

  private lane(key: string): Lane {
    let lane = this.lanes.get(key);
    if (!lane) this.lanes.set(key, (lane = { running: null, waiting: [] }));
    return lane;
  }

  private dropWaiting(key: string): void {
    for (const waiting of [...this.lane(key).waiting]) waiting.drop();
  }

  private heldAnswer(open: Open, { op, input }: BrowsersRunParams): BrowserAnswer | null {
    if (open.control === undefined) return null;
    if (open.control === "waiting") {
      if (op === "close" && input.page === undefined) return null;
      return {
        ...refusal("held", `You asked the user for help, so your browser waits for them. Run ${this.command("withdraw")} to take the request back, or end your turn.`),
        held: "waiting",
      };
    }
    return { ...refusal("held", "The user has this browser now. End your turn: you are woken when they give it back."), held: "user" };
  }

  // ── One step ──────────────────────────────────────────────────────────────

  private perform(value: BrowsersRunParams, at: Place): BrowserAnswer {
    const { key, op, input } = value;
    if (op === "navigate" && input.url !== undefined) return this.goTo(key, input.url, at);
    const known = this.known.get(key);
    const open = known?.open;
    if (op === "close" && input.page === undefined) return this.closeStep(known, input.withdraw === true);
    if (!known || !open) return this.noBrowser(key);
    switch (op) {
      case "navigate":
        return input.page !== undefined ? this.switchPage(known, open, input.page) : this.move(known, open, input.go ?? "reload");
      case "inspect":
        return this.inspect(known, open, input);
      case "act":
        return this.act(known, open, input);
      case "capture":
        return this.capture(known, open, input);
      case "close":
        return this.closePage(known, open, input.page!);
      case "pages": {
        const pages = open.pages.map((p, i) => ({ place: i + 1, title: p.title, url: shownAddress(open, p), current: p === open.current }));
        return { text: pages.map((p) => `${p.current ? "*" : " "} ${p.place}. ${p.title} ${p.url}`).join("\n"), pages };
      }
    }
  }

  private goTo(key: string, address: string, at: Place): BrowserAnswer {
    const problem = addressProblem(address);
    if (problem !== null) return refusal("address", problem);
    let known = this.known.get(key);
    if (!known?.open) {
      if (this.openCount() >= this.places) {
        this.waitForPlace.add(key);
        this.dropWakes((w) => w.event === "slotFree" && w.key === key);
        return refusal("full", "Every browser place on this Mac is taken. Go on without a page or end your turn: you are woken once when a place is free.");
      }
      known ??= { key, title: "", projectId: "", saveTo: "", open: null, stopped: null, allowed: new Set(), told: "", toldAt: 0, timer: null };
      place(known, at);
      this.known.set(key, known);
      this.openBrowser(known, new URL(address.trim()).href);
    } else this.load(known, known.open.current, new URL(address.trim()).href);
    const open = known.open!;
    return this.did(known, open, `opened ${siteOf(open.current.address)}`, open.current.loaded ? "Opened the page." : NOT_LOADED, this.outline(open.current));
  }

  private openBrowser(known: Known, address: string): Open {
    let end = (): void => undefined;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const page: Page = { address, title: "", loaded: true, lines: [], controls: [], console: [], network: [], errors: 0, history: [], at: -1, book: null };
    const handle = { session: this.session, generation: this.nextGeneration++ };
    const open: Open = { handle, pages: [page], current: page, account: false, notices: [], silent: false, stopOnReturn: false, watched: false, ended, end };
    known.open = open;
    known.stopped = null;
    this.waitForPlace.delete(known.key);
    this.dropWakes((w) => w.event === "slotFree" && w.key === known.key);
    this.load(known, page, address);
    open.watched = this.isWatched(known.key);
    return open;
  }

  /** The page shows an address, as a new entry of its history unless `at` moves in it. */
  private load(known: Known, page: Page, address: string, at?: number): void {
    const scripted = this.options.pages?.[address] ?? defaultPage(address);
    this.endBook(page, "the page has moved on since");
    page.address = address;
    page.loaded = !this.silent.has(siteOf(address));
    page.title = page.loaded ? scripted.title : siteOf(address);
    page.lines = page.loaded ? [...(scripted.text ?? [])] : [];
    page.controls = page.loaded ? structuredClone(scripted.controls ?? []) : [];
    page.console = page.loaded ? [...(scripted.console ?? [])] : [];
    page.network = page.loaded ? [...(scripted.network ?? [])] : [];
    page.errors = page.console.filter((c) => c.level === "error").length;
    delete page.asks;
    if (at === undefined) {
      page.history.splice(page.at + 1);
      page.history.push(address);
      page.at = page.history.length - 1;
    } else page.at = at;
    const open = known.open;
    if (!open) return;
    const allowed = [...known.allowed].find((site) => fits(site, address));
    if (allowed !== undefined) {
      open.signIn = allowed;
      open.account = true;
    }
  }

  private move(known: Known, open: Open, go: "back" | "forward" | "reload"): BrowserAnswer {
    const page = open.current;
    const at = page.at + { back: -1, forward: 1, reload: 0 }[go];
    const address = page.history[at];
    if (address === undefined) return this.did(known, open, `went ${go}`, `There is no page to go ${go} to.`);
    this.load(known, page, address, at);
    return this.did(known, open, go === "reload" ? "reloaded the page" : `went ${go}`, page.loaded ? "Loaded the page." : NOT_LOADED, this.outline(page));
  }

  private switchPage(known: Known, open: Open, place: number): BrowserAnswer {
    const page = open.pages[place - 1];
    if (!page) return refusal("other", `This browser has no page ${place}. Run ${this.command("pages")} to see its pages.`);
    open.current = page;
    return this.did(known, open, `switched to ${siteOf(page.address)}`, `Switched to page ${place}.`);
  }

  private closePage(known: Known, open: Open, place: number): BrowserAnswer {
    if (place === 1) return refusal("other", `Page 1 is this browser's own page. Run ${this.command("stop")} to stop the whole browser.`);
    const page = open.pages[place - 1];
    if (!page) return refusal("other", `This browser has no page ${place}. Run ${this.command("pages")} to see its pages.`);
    this.endBook(page, "its page is closed");
    open.pages.splice(place - 1, 1);
    open.current = open.pages[0]!;
    return this.did(known, open, `closed the page at ${siteOf(page.address)}`, `Closed page ${place}; your steps act on page 1.`);
  }

  private closeStep(known: Known | undefined, withdraw: boolean): BrowserAnswer {
    const open = known?.open;
    if (withdraw) {
      if (!known || !open) return this.noBrowser(known?.key ?? "");
      if (open.control !== "waiting") return refusal("other", "No request to the user is waiting.");
      delete open.control;
      delete open.request;
      this.changed(known);
      return { text: "Took your request back; your browser is yours again." };
    }
    if (!known || !open) return { text: "No browser is open." };
    this.stop(known, "agent");
    return { text: `Stopped your browser. Run ${this.command("open <url>")} to open a fresh one.` };
  }

  private inspect(known: Known, open: Open, input: BrowserInspectInput): BrowserAnswer {
    const page = open.current;
    if (input.show !== undefined) {
      const answer = this.did(known, open, `read the ${input.show} list`, `Read the ${input.show} list.`);
      const clip = (t: string): string => t.slice(0, 300);
      if (input.show === "console") {
        const counts: Record<string, number> = {};
        for (const { level } of page.console) counts[level] = (counts[level] ?? 0) + 1;
        const rows = page.console.slice(-100).map((r) => ({ level: r.level, text: clip(r.text) }));
        return { ...answer, diagnostics: { show: "console", total: page.console.length, counts, rows } };
      }
      const rows = page.network.slice(-100).map((r) => ({ ...r, url: clip(r.url) }));
      return { ...answer, diagnostics: { show: "network", total: page.network.length, rows } };
    }
    const lines = this.outline(page);
    if (input.ref !== undefined) {
      const found = this.resolve(page, input.ref);
      return "control" in found ? this.did(known, open, "read a passage", "Read one element.", [this.lineOf(page, found.index)]) : found;
    }
    if (input.waitFor !== undefined) {
      const seen = lines.some((l) => l.includes(input.waitFor!));
      return this.did(known, open, `waited for "${input.waitFor}"`, seen ? "The page shows it." : "The page did not show it in time.", lines);
    }
    if (input.find !== undefined) {
      const words = input.find.toLowerCase();
      const hits = lines.flatMap((l, i) => (l.toLowerCase().includes(words) ? [`${i + 1}: ${l}`] : []));
      return this.did(known, open, `looked for "${input.find}"`, hits.length > 0 ? `Found ${hits.length}.` : "Found nothing.", hits, { chars: BROWSER_FIND_CHARS });
    }
    const from = input.from ?? 1;
    const how = input.full ? { from, chars: BROWSER_TEXT_MAX - TEXT_HEAD, lines: Infinity } : { from };
    return this.did(known, open, from > 1 ? `read from line ${from}` : "read the page", "Read the page.", lines, how);
  }

  private act(known: Known, open: Open, input: BrowserActInput): BrowserAnswer {
    const page = open.current;
    const { action } = input;
    let target: FakeBrowserControl | undefined;
    for (const ref of [input.ref, input.to, ...(input.fields ?? []).map((f) => f.ref)]) {
      if (ref === undefined) continue;
      const found = this.resolve(page, ref);
      if (!("control" in found)) return found;
      if (ref === input.ref) target = found.control;
    }
    const name = JSON.stringify(target?.name ?? "");
    switch (action) {
      case "click": {
        if (target!.asksFile !== undefined) page.asks = target!.asksFile;
        if (target!.opensPage !== undefined) this.openSecond(known, open, target!.opensPage);
        else if (target!.opens !== undefined) this.load(known, page, target!.opens);
        return this.did(known, open, `clicked ${name}`, `Clicked ${name}.`, this.outline(open.current));
      }
      case "set": {
        if (target!.options) {
          if (!target!.options.includes(input.text!)) return refusal("other", `${name} has no option ${JSON.stringify(input.text)}.`);
          target!.value = input.text!;
          return this.did(known, open, `chose an option in ${name}`, `Chose ${JSON.stringify(input.text)}.`, this.outline(page));
        }
        if (!EDITABLE.includes(target!.role)) return refusal("other", `${name} takes no text.`);
        target!.value = input.text!;
        return this.did(known, open, `typed into ${name}`, `Set ${name}.`, this.outline(page));
      }
      case "fill": {
        const fields = input.fields!.map((f) => ({ text: f.text, control: page.controls[refIndex(f.ref)]! }));
        const wrong = fields.find((f) => !EDITABLE.includes(f.control.role));
        if (wrong) return refusal("other", `${JSON.stringify(wrong.control.name)} takes no text; no field was filled.`);
        for (const f of fields) f.control.value = f.text;
        return this.did(known, open, `filled ${fields.length} fields`, `Filled ${fields.length} fields.`, this.outline(page));
      }
      case "upload":
        return this.upload(known, open, input.files!);
      case "press":
        return this.did(known, open, `pressed ${input.key}`, `Pressed ${input.key}.`);
      case "scroll":
        return this.did(known, open, "scrolled the page", "Scrolled.");
      case "hover":
        return this.did(known, open, `hovered over ${name}`, `Hovered over ${name}.`);
      case "drag":
        return this.did(known, open, `dragged ${name}`, `Dragged ${name}.`);
    }
  }

  private openSecond(known: Known, open: Open, address: string): void {
    if (open.pages.length >= BROWSER_PAGES_MAX) {
      open.notices.push(`The page tried to open another page, ${address}; this browser holds ${BROWSER_PAGES_MAX}, so it was not opened.`);
      return;
    }
    const page: Page = { address, title: "", loaded: true, lines: [], controls: [], console: [], network: [], errors: 0, history: [], at: -1, book: null };
    this.load(known, page, address);
    open.pages.push(page);
    open.current = page;
  }

  private upload(known: Known, open: Open, files: string[]): BrowserAnswer {
    const page = open.current;
    if (page.asks === undefined) return refusal("other", `The page has not asked for a file. Click its file button first, then run ${this.command("upload <path>")}.`);
    if (page.asks === "one" && files.length > 1) return { text: "The page's file field takes one file.", refused: "invalid" };
    const { uploadFrom } = known;
    if (uploadFrom === undefined) return refusal("other", "This task has no working copy to upload from.");
    const from = this.realPath(uploadFrom);
    const paths: string[] = [];
    for (const file of files) {
      const path = this.realPath(file.startsWith("/") ? file : `${uploadFrom}/${file}`);
      const rel = this.inWorkspace(path);
      if (!isBrowserUpload(path, from, this.host) || rel === null || this.host.workspace.kindOf(rel) !== "file") {
        return refusal("other", `${file} is no file in your working copy that can be uploaded; nothing was uploaded.`);
      }
      paths.push(path);
    }
    delete page.asks;
    this.uploads.push(...paths);
    return this.did(known, open, `uploaded ${paths.length === 1 ? "a file" : `${paths.length} files`}`, "Gave the page its files.");
  }

  private capture(known: Known, open: Open, input: BrowserCaptureInput): BrowserAnswer {
    const page = open.current;
    if (input.ref !== undefined) {
      const found = this.resolve(page, input.ref);
      if (!("control" in found)) return found;
    }
    if (open.account && !input.reason?.trim()) {
      return refusal("other", `The page may show the user's account: run ${this.command("screenshot")} again with a reason, saying what the task needs the picture for.`);
    }
    const what = input.ref !== undefined ? "one element" : input.fullPage ? "the whole page" : "the visible page";
    const name = input.name?.trim().toLowerCase().replace(/\.png$/, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    const path = this.save(known, name ? `${name}.png` : `page-${this.saved.length + 1}.png`, "a picture");
    return { ...this.did(known, open, "photographed the page", `Saved a picture of ${what}: ${path}`), picture: { path, width: 1280, height: 800, what } };
  }

  /** The answer after a step on the page: the page's facts, the notices no answer has told, and what it reads. */
  private did(known: Known, open: Open, did: string, lead: string, lines?: string[], how: Window = {}): BrowserAnswer {
    open.did = did;
    this.changed(known);
    const page = open.current;
    const errors = page.errors;
    page.errors = 0;
    const notices = open.notices.splice(0);
    const { shown, next } = lines === undefined ? { shown: "", next: undefined } : this.window(lines, how);
    const body = [...notices, shown].filter((t) => t !== "").join("\n");
    const facts = {
      title: page.title,
      url: shownAddress(open, page),
      refs: page.book === null ? "none" : `g${page.book}`,
      controls: page.controls.length,
      ...(open.pages.length > 1 ? { page: { place: open.pages.indexOf(page) + 1, of: open.pages.length } } : {}),
      errors,
      did: lead,
      ...(open.account ? { signedIn: true as const } : {}),
    };
    const head = `page: ${facts.title}\nurl: ${facts.url}\nrefs: ${facts.refs}\ndid: ${lead}`;
    return {
      text: [head, body, ...(next ?? [])].filter((t) => t !== "").join("\n"),
      page: facts,
      ...(body !== "" ? { body } : {}),
      ...(next !== undefined ? { next } : {}),
    };
  }

  private window(lines: string[], { from = 1, chars = BROWSER_READ_CHARS, lines: most = BROWSER_READ_LINES }: Window): { shown: string; next?: string[] } {
    const out: string[] = [];
    let used = 0;
    let at = from - 1;
    for (; at < lines.length && out.length < most; at++) {
      const line = lines[at]!.slice(0, chars);
      if (used + line.length + 1 > chars && out.length > 0) break;
      out.push(line);
      used += line.length + 1;
    }
    return { shown: out.join("\n"), ...(at < lines.length ? { next: [this.command(`snapshot --from ${at + 1}`)] } : {}) };
  }

  // ── Refs ──────────────────────────────────────────────────────────────────

  private outline(page: Page): string[] {
    if (page.book === null && page.loaded) this.books.set((page.book = this.nextBook++), "");
    return [...page.lines, ...page.controls.map((_, i) => this.lineOf(page, i))];
  }

  private lineOf(page: Page, index: number): string {
    const { role, name, value } = page.controls[index]!;
    return `- ${role} ${JSON.stringify(name)} [g${page.book}:e${index + 1}]${value ? `: ${JSON.stringify(value)}` : ""}`;
  }

  private resolve(page: Page, ref: string): { control: FakeBrowserControl; index: number } | BrowserAnswer {
    const book = Number(/^g(\d+):e\d+$/.exec(ref.trim())?.[1] ?? NaN);
    const index = refIndex(ref);
    const control = book === page.book ? page.controls[index] : undefined;
    if (control) return { control, index };
    const why = this.books.get(book) || "the page has no such element";
    return refusal("stale-ref", `${ref} cannot be used: ${why}. Run ${this.command("snapshot")} for the page as it is now.`);
  }

  private endBook(page: Page, why: string): void {
    if (page.book !== null) this.books.set(page.book, why);
    page.book = null;
  }

  // ── Help, control and sign-ins ────────────────────────────────────────────

  private async request(params: unknown): Promise<BrowsersRequestResult> {
    const { key, site, reason, after, signIn, signInFailed } = ok(checkBrowsersRequest(params));
    const known = this.known.get(key);
    const open = known?.open;
    const gone = { paused: false, reason: "no-browser", text: this.noBrowser(key).text } as const;
    if (!known || !open) return gone;
    if (open.control === "taking" || open.control === "user") {
      return { paused: false, reason: "held", text: "The user has this browser already. End your turn: you are woken when they give it back." };
    }
    const elsewhere = (): BrowsersRequestResult | null => {
      const at = siteOf(open.current.address);
      return browserSiteOf(site) === at ? null : { paused: false, reason: "site", text: `Your browser's page is on ${at}, not on ${site}. Ask for help on the site the page is on.` };
    };
    const wrong = elsewhere();
    if (wrong) return wrong;
    const before = open.request;
    open.control = "waiting";
    open.request = { reason, after, ...(signIn ? { signIn: true } : {}) };
    this.changed(known);
    await this.lane(key).running;
    if (known.open !== open) return gone;
    // The step that was running may have left the site.
    const moved = controlOf(open) === "waiting" ? elsewhere() : null;
    if (moved) {
      if (before) open.request = before;
      else {
        delete open.control;
        delete open.request;
      }
      this.changed(known);
      this.flush(key);
      return moved;
    }
    const used = open.signIn !== undefined && fits(open.signIn, open.current.address) ? this.signIns.get(open.signIn) : undefined;
    if (signInFailed && used) used.failed = true;
    this.flush(key);
    return { paused: true, handle: { ...open.handle }, ...(signInFailed ? { marked: used !== undefined } : {}) };
  }

  /** The user gets the page once the running step has ended; false when the browser went meanwhile. */
  private async hand(known: Known, open: Open): Promise<boolean> {
    if (open.control === "user") return true;
    if (open.control !== "taking") {
      const { offer: _offer, ...fact } = this.openFact(known, open);
      open.frozen = fact;
      open.control = "taking";
      this.changed(known);
    }
    await this.lane(known.key).running;
    if (known.open !== open) return false;
    if (controlOf(open) === "taking") {
      open.control = "user";
      this.changed(known);
    }
    return true;
  }

  /** Why the browser of `handle` is not the key's open one, or null when it is. */
  private gone(key: string, handle: BrowserHandle): "stopped" | "quit" | null {
    const now = this.known.get(key)?.open?.handle;
    if (now?.session === handle.session && now.generation === handle.generation) return null;
    return handle.session === this.session ? "stopped" : "quit";
  }

  private async take(params: unknown, show: (key: string) => void): Promise<BrowsersTakeResult> {
    const { key, handle } = ok(checkBrowsersTake(params));
    const gone = this.gone(key, handle);
    if (gone) return { taken: false, reason: gone };
    const known = this.known.get(key)!;
    show(key);
    const taken = await this.hand(known, known.open!);
    this.flush(key);
    return taken ? { taken: true } : { taken: false, reason: this.gone(key, handle) ?? "stopped" };
  }

  private async useSignIn(params: unknown, show: (key: string) => void): Promise<BrowsersUseSignInResult> {
    const { key, handle, site } = ok(checkBrowsersUseSignIn(params));
    const check = (): BrowsersUseSignInResult | null => {
      const gone = this.gone(key, handle);
      if (gone) return { used: false, reason: gone, text: gone === "quit" ? "That page ended when Pomade quit." : "That page is stopped." };
      const { open } = this.known.get(key)!;
      if (open!.control !== "waiting") return { used: false, reason: "not-waiting", text: "The agent does not wait for help on this page now." };
      return this.offer(this.known.get(key)!, open!)?.site === site ? null : { used: false, reason: "no-sign-in", text: `There is no kept sign-in for ${site} to use on this page.` };
    };
    const refused = check();
    if (refused) return refused;
    await this.lane(key).running;
    const late = check();
    if (late) return late;
    const known = this.known.get(key)!;
    const open = known.open!;
    const page = open.current;
    const at = siteOf(page.address);
    if (this.silent.has(at)) return { used: false, reason: "failed", text: `Nothing answers at ${at}, so the page did not load with the sign-in.` };
    known.allowed.add(site);
    this.load(known, page, page.address, page.at);
    const after = open.request?.after;
    this.giveBack(known, open);
    show(key);
    this.wake({ event: "returned", ...this.base(key), handle: { ...open.handle }, site: at, ...(after !== undefined ? { after } : {}), saved: true, ...(site !== at ? { kept: site } : {}) });
    return { used: true };
  }

  private giveBack(known: Known, open: Open): void {
    delete open.control;
    delete open.request;
    delete open.frozen;
    open.account = true;
    for (const page of open.pages) this.endBook(page, "the user had the page since");
    this.changed(known);
  }

  private offer(known: Known, open: Open): OpenBrowserFact["offer"] {
    const site = [...this.signIns.keys()].filter((s) => fits(s, open.current.address)).sort((a, b) => b.length - a.length)[0];
    if (site === undefined || known.allowed.has(site)) return undefined;
    return { site, ...(this.signIns.get(site)!.failed ? { failed: true } : {}) };
  }

  // ── Facts ─────────────────────────────────────────────────────────────────

  private fact(known: Known): BrowserFact {
    return known.open ? this.openFact(known, known.open) : structuredClone(known.stopped!.fact);
  }

  private openFact(known: Known, open: Open): OpenBrowserFact {
    const { key } = known;
    const now = {
      watched: this.isWatched(key),
      ...(open.control !== undefined ? { control: open.control } : {}),
      ...(open.request ? { request: { ...open.request } } : {}),
    };
    if (open.frozen) return { ...structuredClone(open.frozen), ...now };
    const page = open.current;
    const offer = this.offer(known, open);
    return {
      state: "open",
      key,
      handle: { ...open.handle },
      site: siteOf(page.address),
      url: shownAddress(open, page),
      title: page.title,
      ...(open.pages.length > 1 ? { pages: open.pages.map((p) => ({ site: siteOf(p.address), title: p.title })), page: open.pages.indexOf(page) + 1 } : {}),
      ...(open.did !== undefined ? { did: open.did } : {}),
      ...now,
      ...(offer ? { offer } : {}),
    };
  }

  /** The key's fact changed: the app hears it now, or when `times.changed` has passed since the last time. */
  private changed(known: Known): void {
    if (known.timer !== null) return;
    const wait = known.toldAt + this.times.changed - Date.now();
    if (wait <= 0) this.tell(known);
    else known.timer = later(() => this.tell(known), wait);
  }

  /** What waits to be told goes out now. */
  private flush(key: string): void {
    const known = this.known.get(key);
    if (known?.timer != null) this.tell(known);
  }

  private tell(known: Known): void {
    if (known.timer !== null) clearTimeout(known.timer);
    known.timer = null;
    const browser = this.fact(known);
    const text = JSON.stringify(browser);
    if (text === known.told) return;
    known.told = text;
    known.toldAt = Date.now();
    this.host.publish("changed", { key: known.key, browser });
  }

  private base(key: string): { id: string; key: string } {
    return { id: `${this.session}:${this.nextWake++}`, key };
  }

  private wake(wake: BrowserWake): void {
    this.flush(wake.key);
    this.unheard.push(wake);
    const { event, ...payload } = structuredClone(wake);
    this.host.publish(event, payload);
  }

  private dropWakes(which: (wake: BrowserWake) => boolean): void {
    for (const wake of [...this.unheard]) if (which(wake)) this.unheard.splice(this.unheard.indexOf(wake), 1);
  }

  // ── Stopping ──────────────────────────────────────────────────────────────

  /** `cancels`: the agent waited for a return that will not come. */
  private stop(known: Known, why: BrowserStop, cancels = false): void {
    const open = known.open!;
    const { key } = known;
    const { site, url } = this.openFact(known, open);
    const { control, request } = open;
    known.stopped = {
      fact: { state: "stopped", key, handle: { ...open.handle }, site, url, stopped: why, at: new Date().toISOString() },
      address: open.current.address,
    };
    this.endOpen(known, open);
    if (why === "user") known.allowed.clear();
    this.dropWakes((w) => w.event === "unanswered" && w.key === key);
    this.changed(known);
    this.flush(key);
    if (cancels && control !== undefined) {
      this.wake({ event: "returned", ...this.base(key), handle: { ...open.handle }, site, ...(request ? { after: request.after } : {}), cancelled: true });
    }
    this.placeFree();
    this.forgetOldest();
  }

  private endOpen(known: Known, open: Open): void {
    for (const page of open.pages) this.endBook(page, "it is of an earlier browser");
    known.open = null;
    open.end();
  }

  private placeFree(): void {
    const keys = [...this.waitForPlace];
    this.waitForPlace.clear();
    for (const key of keys) this.wake({ event: "slotFree", ...this.base(key) });
  }

  private forgetOldest(): void {
    const stopped = [...this.known.values()].filter((k) => k.stopped).sort((a, b) => (a.stopped!.fact.at < b.stopped!.fact.at ? -1 : 1));
    for (const known of stopped.slice(0, Math.max(0, stopped.length - BROWSER_STOPPED_KEPT))) this.close(known.key);
  }

  private close(key: string): void {
    const known = this.known.get(key);
    this.dropWaiting(key);
    this.waitForPlace.delete(key);
    this.turnsBy.delete(key);
    this.watchedByHand.delete(key);
    this.dropWakes((w) => w.key === key);
    this.closeTabs(key);
    this.host.dropPopups(key);
    if (!known) return;
    const { open } = known;
    if (open) this.endOpen(known, open);
    if (known.timer !== null) clearTimeout(known.timer);
    this.known.delete(key);
    this.host.publish("changed", { key, browser: null });
    if (open) this.placeFree();
  }

  // ── Connections ───────────────────────────────────────────────────────────

  /** A connection ended (or began anew): its waiting steps are dropped, its turns over; without a backend the
   *  browsers have `times.grace` left. */
  connectionEnded(connection: Connection): void {
    for (const lane of this.lanes.values()) for (const w of [...lane.waiting]) if (w.connection === connection) w.drop();
    for (const [key, by] of [...this.turnsBy]) if (by === connection) this.turnsBy.delete(key);
    if (this.host.backend() || this.graceTimer !== null || this.openCount() === 0) return;
    this.graceTimer = later(() => {
      this.graceTimer = null;
      for (const known of [...this.known.values()]) {
        if (known.open?.control === "taking" || known.open?.control === "user") known.open.stopOnReturn = true;
        else if (known.open) this.stop(known, "app", true);
      }
    }, this.times.grace);
  }

  /** The app's backend is connected. */
  backendCame(): void {
    if (this.graceTimer !== null) clearTimeout(this.graceTimer);
    this.graceTimer = null;
    for (const { open } of this.known.values()) if (open) open.stopOnReturn = false;
  }

  // ── What the user sees ────────────────────────────────────────────────────

  private isWatched(key: string): boolean {
    const tab = this.tabList.find((t) => t.key === key);
    return this.watchedByHand.has(key) || this.host.popupShows(key) || (tab !== undefined && this.frontTabs.get(tab.projectId) === key && this.host.inFront(tab.projectId));
  }

  /** What is on the user's screen may have changed. */
  look(): void {
    for (const known of this.known.values()) {
      const { open } = known;
      const watched = this.isWatched(known.key);
      if (!open || open.watched === watched) continue;
      open.watched = watched;
      this.changed(known);
      if (watched) this.checkAnswers(known, open);
    }
  }

  /** The view loads the page: nothing answers at a local address any more, which wakes the agent once per outage. */
  private checkAnswers(known: Known, open: Open): void {
    const { address } = open.current;
    if (open.control === "taking" || open.control === "user" || open.silent) return;
    if (!this.silent.has(siteOf(address)) || !isLoopback(new URL(address).hostname)) return;
    open.silent = true;
    this.wake({ event: "unanswered", ...this.base(known.key), handle: { ...open.handle }, site: siteOf(address), url: bareBrowserAddress(address) });
  }

  showTab(key: string, front: boolean): void {
    const { projectId } = this.known.get(key)!;
    let tab = this.tabList.find((t) => t.key === key);
    if (!tab) this.tabList.push((tab = { key, projectId }));
    if (front) {
      this.frontTabs.set(tab.projectId, key);
      this.host.activate(tab.projectId);
    }
    this.look();
  }

  /** Another tab of the project came in front. */
  tabLeftFront(projectId: string): void {
    this.frontTabs.delete(projectId);
  }

  private closeTabs(key: string): void {
    const at = this.tabList.findIndex((t) => t.key === key);
    if (at < 0) return;
    const [tab] = this.tabList.splice(at, 1);
    if (this.frontTabs.get(tab!.projectId) === key) this.frontTabs.delete(tab!.projectId);
  }

  // ── Test controls (`FakeBrowsers`) ────────────────────────────────────────

  get facts(): BrowserFact[] {
    return [...this.known.values()].map((k) => this.fact(k));
  }

  get wakes(): BrowserWake[] {
    return structuredClone(this.unheard);
  }

  get tabs(): FakeBrowserTab[] {
    return this.tabList.map((t) => ({ ...t }));
  }

  get turns(): string[] {
    return [...this.turnsBy.keys()];
  }

  headerOf(key: string): { project: string; title: string } {
    const known = this.known.get(key);
    if (!known) throw new Error(`fake host: no browser ${JSON.stringify(key)}`);
    return { project: this.host.project(known.projectId).name, title: known.title };
  }

  holdSteps(key: string): () => void {
    let release = (): void => undefined;
    const gate = {
      opened: new Promise<void>((resolve) => {
        release = resolve;
      }),
    };
    this.gates.set(key, gate);
    return () => {
      if (this.gates.get(key) === gate) this.gates.delete(key);
      release();
    };
  }

  async takeControl(key: string): Promise<void> {
    const [known, open] = this.mustBeOpen(key);
    if (!(await this.hand(known, open))) throw new Error(`fake host: the browser ${JSON.stringify(key)} went while the user took it`);
  }

  userGoes(key: string, address: string): void {
    const [known, open] = this.mustBeOpen(key, "user");
    this.load(known, open.current, address);
  }

  returnControl(key: string): void {
    const [known, open] = this.mustBeOpen(key, "user");
    const after = open.request?.after;
    this.giveBack(known, open);
    this.wake({ event: "returned", ...this.base(key), handle: { ...open.handle }, site: siteOf(open.current.address), ...(after !== undefined ? { after } : {}) });
    if (open.stopOnReturn) this.stop(known, "app");
  }

  stopPage(key: string): void {
    this.stop(this.mustBeOpen(key)[0], "user", true);
  }

  openAgain(key: string): void {
    const known = this.known.get(key);
    if (!known?.stopped) throw new Error(`fake host: no stopped browser ${JSON.stringify(key)}`);
    if (this.openCount() >= this.places) throw new Error("fake host: every browser place is taken");
    const open = this.openBrowser(known, known.stopped.address);
    this.changed(known);
    this.checkAnswers(known, open);
  }

  watch(key: string, watched: boolean): void {
    if (watched) this.watchedByHand.add(key);
    else this.watchedByHand.delete(key);
    this.look();
  }

  crash(key: string): void {
    this.stop(this.mustBeOpen(key)[0], "gone", true);
  }

  idle(key: string): void {
    const [known, open] = this.mustBeOpen(key);
    if (open.control !== undefined || this.isWatched(key)) throw new Error(`fake host: the browser ${JSON.stringify(key)} is waited for, held or watched: it does not stop unused`);
    this.stop(known, "idle");
  }

  silence(site: string, silent: boolean): void {
    if (silent) {
      this.silent.add(site);
      return;
    }
    this.silent.delete(site);
    for (const { open } of this.known.values()) if (open && siteOf(open.current.address) === site) open.silent = false;
    this.dropWakes((w) => w.event === "unanswered" && w.site === site);
  }

  keepSignIn(site: string): void {
    this.signIns.set(site, { failed: false });
    for (const known of this.known.values()) if (known.open) this.changed(known);
  }

  download(key: string, name: string): void {
    const [known, open] = this.mustBeOpen(key);
    open.notices.push(`Downloaded ${this.save(known, `downloads/${name}`, "a download")}`);
  }

  closeTab(key: string): void {
    this.closeTabs(key);
    this.look();
  }

  restartPomade(): void {
    if (this.graceTimer !== null) clearTimeout(this.graceTimer);
    this.graceTimer = null;
    for (const known of this.known.values()) {
      if (known.timer !== null) clearTimeout(known.timer);
      known.timer = null;
      this.dropWaiting(known.key);
      known.allowed.clear();
      const { open } = known;
      if (!open) continue;
      const { site, url } = this.openFact(known, open);
      known.stopped = {
        fact: { state: "stopped", key: known.key, handle: { ...open.handle }, site, url, stopped: "gone", at: new Date().toISOString(), quit: true },
        address: open.current.address,
      };
      this.endOpen(known, open);
    }
    this.dropWakes((w) => w.event !== "returned");
    this.waitForPlace.clear();
    this.turnsBy.clear();
    this.watchedByHand.clear();
    this.session = `${this.host.startId}-${++this.runs}`;
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private mustBeOpen(key: string, control?: BrowserControl): [Known, Open] {
    const known = this.known.get(key);
    if (!known?.open) throw new Error(`fake host: no open browser ${JSON.stringify(key)}`);
    if (control !== undefined && known.open.control !== control) throw new Error(`fake host: the user does not have the browser ${JSON.stringify(key)}`);
    return [known, known.open];
  }

  private openCount(): number {
    return [...this.known.values()].filter((k) => k.open).length;
  }

  private command(rest: string): string {
    return `\`${this.host.command} ${rest}\``;
  }

  private noBrowser(key: string): BrowserAnswer {
    const why = { user: "the user stopped it", agent: "you stopped it", app: "its app stopped it", idle: "it was not used for half an hour", gone: "its page went away" };
    const stopped = this.known.get(key)?.stopped?.fact.stopped;
    return refusal("no-browser", `You have no browser open${stopped ? `: ${why[stopped]}` : ""}. Run ${this.command("open <url>")} to open one.`);
  }

  /** A folder of the call, checked on its real path; `saveTo` is made when missing. */
  private folder(name: "saveTo" | "uploadFrom", given: string): string {
    const n = normalizeWorkspacePath(given.slice(1));
    if (!n.ok) throw new CallError("invalid-params", `"${name}" must be an absolute path`);
    const path = `/${n.path}`;
    const real = this.realPath(path);
    const { workspace, workspaceRoot, appId, filesRead } = this.host;
    const scope: BrowserFolderScope = { workspaceRoot, appId, filesRead, appState: this.host.appState() };
    const problem = checkBrowserFolder(name, real, scope);
    if (problem) throw new CallError(problem.code, problem.message);
    const rel = this.inWorkspace(real);
    // The app's state folder is outside the fake workspace: nothing is known of what is there.
    if (rel === null) return path;
    const kind = workspace.kindOf(rel);
    if (kind === "file") throw new CallError("io-error", `${JSON.stringify(given)} is not a folder`);
    if (kind === null && name === "uploadFrom") throw new CallError("not-found", `${JSON.stringify(given)} does not exist`);
    if (kind === null) this.host.emit(workspace.createFolder(rel));
    return path;
  }

  private save(known: Known, name: string, content: string): string {
    const path = `${known.saveTo}/${name}`;
    const rel = this.inWorkspace(this.realPath(path));
    if (rel !== null) this.host.emit(this.host.workspace.writeFile(rel, content));
    this.saved.push(path);
    return path;
  }

  private inWorkspace(path: string): string | null {
    const { workspaceRoot } = this.host;
    if (path === workspaceRoot) return "";
    return path.startsWith(`${workspaceRoot}/`) ? path.slice(workspaceRoot.length + 1) : null;
  }

  /** An absolute path with every link of the fake workspace on it followed. */
  private realPath(path: string): string {
    const rel = this.inWorkspace(path);
    if (rel === null) return path;
    let real = "";
    for (const part of (normalizeWorkspacePath(rel) as { path: string }).path.split("/")) {
      real = this.host.workspace.realPath(real === "" ? part : `${real}/${part}`);
    }
    return real === "" ? this.host.workspaceRoot : `${this.host.workspaceRoot}/${real}`;
  }
}

interface Window {
  from?: number;
  chars?: number;
  lines?: number;
}

type Place = { title: string; projectId: string; saveTo: string; uploadFrom: string | undefined };

/** What stands before the lines in an answer's text at most. */
const TEXT_HEAD = 10_000;

const NOT_LOADED = "The page did not load: nothing answers at its address.";

/** The latest call says where the browser belongs: a renamed task is right at its next step. */
function place(known: Known, { uploadFrom, ...rest }: Place): void {
  Object.assign(known, rest);
  if (uploadFrom === undefined) delete known.uploadFrom;
  else known.uploadFrom = uploadFrom;
}

const refIndex = (ref: string): number => Number(/^g\d+:e(\d+)$/.exec(ref.trim())?.[1] ?? 0) - 1;

const shownAddress = (open: Open, page: Page): string => (open.account ? bareBrowserAddress(page.address) : page.address);

/** Whether a sign-in kept for `site` fits an address: the site itself or one below it. */
function fits(site: string, address: string): boolean {
  const at = siteOf(address);
  return at === site || at.endsWith(`.${site}`);
}

function defaultPage(address: string): FakeBrowserPage {
  return {
    title: siteOf(address),
    text: [`A page of the fake host at ${bareBrowserAddress(address)}`],
    controls: [
      { role: "link", name: "More", opens: new URL("/more", address).href },
      { role: "textbox", name: "Email" },
      { role: "button", name: "Send" },
      { role: "button", name: "Choose file", asksFile: "one" },
    ],
  };
}

function ok<T>(checked: { ok: true; value: T } | { ok: false; message: string }): T {
  if (!checked.ok) throw new CallError("invalid-params", checked.message);
  return checked.value;
}
