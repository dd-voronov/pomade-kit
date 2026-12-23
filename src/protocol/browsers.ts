// Browser pages for an app's agents (Host API §4 `browsers`): the types, the limits and the rules for the
// calls' params, for the folders a call names and for the events' payloads. Pure; Pomade and the fake host
// both serve the calls with these.

import { APP_TAB_KEY_RE } from "./app-tabs.js";
import { isInside, isPomadeFolderPath, isPomadeWorktreePath, normalizeWorkspacePath, pomadeFolderMessage } from "./paths.js";
import { attempt, fail, foreignId, isObj, list, obj, ReportError, type Obj } from "./report-fields.js";
import type { ErrorPayload } from "./types.js";

// ── Limits ──────────────────────────────────────────────────────────────────

/** A step takes at most this long, opening the browser included; then the answer is `timeout`. */
export const BROWSER_STEP_MS = 30_000;
/** A call waits at most this long behind other steps of the same browser; then the answer is `busy`. With
 *  `BROWSER_STEP_MS`, `browsers.run` answers within 55 s: an app's command has to end within a minute. */
export const BROWSER_QUEUE_MS = 25_000;
/** `inspect` `waitFor` waits at most this long for its words. */
export const BROWSER_WAIT_FOR_MS = 10_000;
/** How long an app's browsers stay when its backend's connection has ended. */
export const BROWSER_GRACE_MS = 60_000;
/** A browser that nobody uses, watches or waits for stops after this long. */
export const BROWSER_IDLE_MS = 30 * 60_000;
/** `browsers.changed` comes at most this often per browser, but for the one before an answer or a wake. */
export const BROWSER_CHANGED_MS = 250;
/** The pages one browser holds. */
export const BROWSER_PAGES_MAX = 2;
/** The fields one `fill` takes. */
export const BROWSER_FIELDS_MAX = 50;
/** A read shows at most this many lines and characters; `find` this many characters. */
export const BROWSER_READ_LINES = 400;
export const BROWSER_READ_CHARS = 20_000;
export const BROWSER_FIND_CHARS = 6_000;
/** The longest `BrowserAnswer.text` and `body`, in characters: where a `full` read ends. */
export const BROWSER_TEXT_MAX = 1_000_000;
/** `browsers.request`: the longest `reason` and `after`, in characters. */
export const BROWSER_REQUEST_MAX = 200;
/** How many stopped browsers of one app are kept; the one stopped longest ago goes first. */
export const BROWSER_STOPPED_KEPT = 200;

/** A command's name as the manifest's `browsers.command` gives it: one word an agent types. */
export const BROWSER_COMMAND_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// ── The manifest ────────────────────────────────────────────────────────────

/** Manifest `browsers`: the app opens web pages for its agents. The permission for every `browsers.*` call,
 *  for `tabs.openBrowser` and for a popup's `browser` item. */
export interface AppBrowsers {
  /** The command the app's agents run; Pomade's answers name it. Only a word in those texts: it need not be one
   *  of the manifest's `commands`. */
  command: string;
}

// ── What a browser is ───────────────────────────────────────────────────────

/** One browser per key of an app (`APP_TAB_KEY_RE`): the app's own name for it, such as a task's id. */
export type BrowserKey = string;

/** Which browser of a key: the run of Pomade it was opened in, and a number no other browser of that run has. */
export interface BrowserHandle {
  session: string;
  generation: number;
}

/** Who holds an open browser instead of its agent. `waiting`: the agent asked for help and is paused. `taking`:
 *  the user pressed Take control and the agent's running step finishes. `user`: the user has it. */
export type BrowserControl = "waiting" | "taking" | "user";

export const BROWSER_CONTROLS: readonly BrowserControl[] = ["waiting", "taking", "user"];

/** Why a browser stopped. `user`: in Pomade's view. `agent`: its own stop. `app`: `browsers.stop`, or the app's
 *  backend stayed away. `idle`: unused for 30 minutes. `gone`: its page crashed, or Pomade quit. */
export type BrowserStop = "user" | "agent" | "app" | "idle" | "gone";

export const BROWSER_STOPS: readonly BrowserStop[] = ["user", "agent", "app", "idle", "gone"];

/** What an agent asked the user for. */
export interface BrowserRequest {
  /** Why the agent needs the user, and what it does afterwards. */
  reason: string;
  after: string;
  /** The user is asked to sign in or to make an account: Take control opens the page where a sign-in can be kept. */
  signIn?: true;
}

/** A sign-in the user keeps in Pomade that fits a browser's page and that the browser may not use yet. For the
 *  user's card only: the agent never learns which sites are kept. */
export interface BrowserSignInOffer {
  /** The site it is kept for, which can be wider than the page's own: "example.com". */
  site: string;
  /** An agent said that it did not sign its page in. The user's next sign-in there clears it. */
  failed?: true;
}

interface BrowserFactBase {
  key: BrowserKey;
  /** A stopped browser keeps the handle it had, also over Pomade's quit. */
  handle: BrowserHandle;
  /** The current page's host and port, as its address names them: "localhost:5173". */
  site: string;
  /** Without query and fragment once the page may show the user's account. */
  url: string;
}

/** An open browser. While the user has it (`taking`, `user`), `site`, `url`, `title`, `pages`, `page` and `did`
 *  stand still. */
export interface OpenBrowserFact extends BrowserFactBase {
  state: "open";
  title: string;
  /** Only with two pages: each, in the order opened, and the place of the current one, from 1. */
  pages?: { site: string; title: string }[];
  page?: number;
  /** The agent's last action in a few words, never what it typed: `typed into "Email"`. */
  did?: string;
  /** Absent while the agent has it. */
  control?: BrowserControl;
  /** From `browsers.request` until control comes back or the request is withdrawn. */
  request?: BrowserRequest;
  /** A view of the page is on the user's screen now. */
  watched: boolean;
  /** Absent while the user has the page. */
  offer?: BrowserSignInOffer;
}

/** A stopped browser: its address is kept, so that the user can open it again. */
export interface StoppedBrowserFact extends BrowserFactBase {
  state: "stopped";
  stopped: BrowserStop;
  /** ISO 8601. */
  at: string;
  /** It was open when Pomade quit; `stopped` is then `gone`. */
  quit?: true;
}

export type BrowserFact = OpenBrowserFact | StoppedBrowserFact;

// ── `browsers.run` ──────────────────────────────────────────────────────────

export type BrowserOp = "navigate" | "inspect" | "act" | "capture" | "close" | "pages";

export const BROWSER_OPS: readonly BrowserOp[] = ["navigate", "inspect", "act", "capture", "close", "pages"];

/** Open an address, move in the history, or switch pages: exactly one of `url`, `go`, `page`. `url` opens the
 *  browser when the key has none. */
export interface BrowserNavigateInput {
  url?: string;
  go?: "back" | "forward" | "reload";
  /** From 1. */
  page?: number;
}

/** Read the page: with no field, from its top. `show` stands alone; `full` goes with `from` only. */
export interface BrowserInspectInput {
  show?: "console" | "network";
  waitFor?: string;
  ref?: string;
  find?: string;
  /** A line, from 1. */
  from?: number;
  full?: boolean;
}

export type BrowserAction = "click" | "hover" | "drag" | "set" | "fill" | "press" | "scroll" | "upload";

export const BROWSER_ACTIONS: readonly BrowserAction[] = ["click", "hover", "drag", "set", "fill", "press", "scroll", "upload"];

export interface BrowserActInput {
  /** `set` puts text in one field or chooses a list's option by its label; `fill` fills several fields. */
  action: BrowserAction;
  /** `click`, `hover`, `drag` and `set` need it; `scroll` takes it instead of `direction`. */
  ref?: string;
  /** `drag`: the ref to drop on. */
  to?: string;
  /** `set`; empty clears a field. */
  text?: string;
  /** `fill`: 1 to `BROWSER_FIELDS_MAX`. */
  fields?: { ref: string; text: string }[];
  /** `press`. */
  key?: string;
  /** `scroll`. */
  direction?: "up" | "down" | "top" | "bottom";
  /** `upload`: paths inside `uploadFrom`. */
  files?: string[];
}

/** A picture of what shows, of one element (`ref`) or of the whole page (`fullPage`), not both. */
export interface BrowserCaptureInput {
  ref?: string;
  fullPage?: boolean;
  /** The file's name without `.png`. */
  name?: string;
  /** What the picture is for: needed once the page may show the user's account. */
  reason?: string;
}

/** With no field: stop the browser. `page`: close the second page. `withdraw`: take a waiting request back. */
export interface BrowserCloseInput {
  page?: number;
  withdraw?: true;
}

export interface BrowserOpInput {
  navigate: BrowserNavigateInput;
  inspect: BrowserInspectInput;
  act: BrowserActInput;
  capture: BrowserCaptureInput;
  close: BrowserCloseInput;
  pages: Record<string, never>;
}

interface BrowserRunBase {
  key: BrowserKey;
  /** What the user reads above the page: "Discount code in the cart". Trimmed, non-empty. */
  title: string;
  /** The project whose name stands before the title and whose tab strip gets the tab. Default the Workspace scope. */
  projectId?: string;
  /** Absolute, inside the app's own folder (`checkBrowserFolder`): pictures go here, downloads into `downloads/` below. */
  saveTo: string;
  /** Absolute: the working copy uploads come from. Without it the agent uploads nothing. */
  uploadFrom?: string;
}

/** `browsers.run` — one operation of an agent on the browser of `key`. */
export type BrowsersRunParams = { [Op in BrowserOp]: BrowserRunBase & { op: Op; input: BrowserOpInput[Op] } }[BrowserOp];

/** Which refusal an answer is. `full`: no place for another browser, and the key hears `browsers.slotFree`.
 *  `held`: `BrowserAnswer.held` has it. `no-browser`: none is open for the key. `stale-ref`: a ref of a page as it
 *  was. `address`: an address this browser does not open. `busy`: another step did not end in time, nothing was done.
 *  `timeout`: the step did not end in time and may still take effect. `other`: the words say. */
export type BrowserRefusal = "full" | "held" | "no-browser" | "stale-ref" | "address" | "busy" | "timeout" | "other";

export const BROWSER_REFUSALS: readonly BrowserRefusal[] = ["full", "held", "no-browser", "stale-ref", "address", "busy", "timeout", "other"];

export interface BrowserPageFacts {
  title: string;
  url: string;
  /** The page's book of refs, "g3", or "none". */
  refs: string;
  /** How many controls the page has. */
  controls?: number;
  /** Which of the browser's pages, when it holds two. */
  page?: { place: number; of: number };
  /** Errors in the page's console since the last answer. */
  errors: number;
  did: string;
  /** The page may show the user's account. */
  signedIn?: true;
}

export type BrowserDiagnostics =
  | { show: "console"; total: number; counts: Record<string, number>; rows?: { level: string; text: string }[] }
  | { show: "network"; total: number; rows: { method: string; url: string; type: string; result: string }[] };

/** What `browsers.run` answers: words for the agent, and the same facts typed. A page that did not load is an
 *  ordinary answer. */
export interface BrowserAnswer {
  /** The whole answer in words, for the agent. */
  text: string;
  /** Set when nothing was done. `invalid`: the agent asked wrongly. `refused`: the words say what to do instead. */
  refused?: "refused" | "invalid";
  /** With `refused: "refused"`. */
  reason?: BrowserRefusal;
  /** With `reason: "held"`: who has the page; `user` stands for `taking` too. */
  held?: "waiting" | "user";
  page?: BrowserPageFacts;
  /** What follows the page's facts in `text`. */
  body?: string;
  /** Commands that read on. */
  next?: string[];
  /** A picture saved below `saveTo`; `path` is absolute. */
  picture?: { path: string; width: number; height: number; what: string };
  diagnostics?: BrowserDiagnostics;
  /** `op: "pages"`: each page, places from 1. */
  pages?: { place: number; title: string; url: string; current: boolean }[];
}

// ── The other calls ─────────────────────────────────────────────────────────

/** `browsers.request` — pause the browser and ask the user for help. A second one replaces the first's words. */
export interface BrowsersRequestParams {
  key: BrowserKey;
  /** The site the agent believes its page is on. */
  site: string;
  /** Why the agent needs the user, and what it does afterwards: trimmed, 1 to `BROWSER_REQUEST_MAX` characters. */
  reason: string;
  after: string;
  signIn?: boolean;
  /** The agent says that the kept sign-in this browser was given did not sign the page in. */
  signInFailed?: boolean;
}

/** `marked`, only with `signInFailed`: whether this browser had a kept sign-in to mark. `text` is for the agent. */
export type BrowsersRequestResult =
  | { paused: true; handle: BrowserHandle; marked?: boolean }
  | { paused: false; reason: "no-browser" | "held" | "site"; text: string };

/** `browsers.turn` — the agent's turn began or ended. */
export interface BrowsersTurnParams {
  key: BrowserKey;
  running: boolean;
}

/** `browsers.stop`, `browsers.close`, `browsers.get`. */
export interface BrowserKeyParams {
  key: BrowserKey;
}

export interface BrowsersGetResult {
  browser: BrowserFact | null;
}

export interface BrowsersListResult {
  /** Every browser of the calling app, stopped ones included, in the order their keys were first used. */
  browsers: BrowserFact[];
  /** The wakes the app has not heard (`browsers.heard`), oldest first. */
  wakes: BrowserWake[];
}

/** `browsers.heard` — these wakes arrived. An unknown id is no error. */
export interface BrowsersHeardParams {
  ids: string[];
}

/** `browsers.take` — the user takes control of exactly the browser of `handle`, and its page shows. */
export interface BrowsersTakeParams {
  key: BrowserKey;
  handle: BrowserHandle;
}

/** `quit`: that browser is from an earlier run of Pomade. `stopped`: it stopped or was replaced. */
export type BrowsersTakeResult = { taken: true } | { taken: false; reason: "stopped" | "quit" };

/** `browsers.useSignIn` — the user lets the waiting browser use a kept sign-in. */
export interface BrowsersUseSignInParams {
  key: BrowserKey;
  handle: BrowserHandle;
  /** The offer's site, as the card showed it (`BrowserSignInOffer.site`). */
  site: string;
}

export type BrowserSignInRefusal = "stopped" | "quit" | "not-waiting" | "no-sign-in" | "failed";

/** `text` is for the user. */
export type BrowsersUseSignInResult = { used: true } | { used: false; reason: BrowserSignInRefusal; text: string };

/** `tabs.openBrowser` — open or focus the browser's tab in its project. */
export interface OpenBrowserTabParams {
  key: BrowserKey;
  /** Open it without coming in front. Default `false`. */
  background?: boolean;
}

// ── Events ──────────────────────────────────────────────────────────────────

/** `browsers.changed` — a browser's fact as it is now; `null` once the app closed it. */
export interface BrowserChangedPayload {
  key: BrowserKey;
  browser: BrowserFact | null;
}

interface BrowserWakeBase {
  /** Unique over every run of Pomade: the app acts on an id once, and says it with `browsers.heard`. */
  id: string;
  key: BrowserKey;
}

/** `browsers.returned` — the user gave control back, or let a kept sign-in be used. Every ref is gone. */
export interface BrowserReturnedPayload extends BrowserWakeBase {
  handle: BrowserHandle;
  site: string;
  /** What the agent said it would do next, when it had asked. */
  after?: string;
  /** The browser uses a kept sign-in; the user did not take control. */
  saved?: true;
  /** With `saved`: the kept site, when it is not the page's own. */
  kept?: string;
  /** Control will not come back: the browser ended while the agent waited or the user had it. */
  cancelled?: true;
}

/** `browsers.slotFree` — a browser stopped after this key had been refused as `full`. */
export type BrowserSlotFreePayload = BrowserWakeBase;

/** `browsers.unanswered` — nothing answers any more at a local address the agent opened. */
export interface BrowserUnansweredPayload extends BrowserWakeBase {
  handle: BrowserHandle;
  site: string;
  /** Without query and fragment. */
  url: string;
}

/** An event an agent is woken for, kept in `browsers.list` until the app heard it. */
export type BrowserWake =
  | ({ event: "returned" } & BrowserReturnedPayload)
  | ({ event: "slotFree" } & BrowserSlotFreePayload)
  | ({ event: "unanswered" } & BrowserUnansweredPayload);

// ── Checking the calls ──────────────────────────────────────────────────────

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

function params(v: unknown): Obj {
  if (!isObj(v)) throw new ReportError("params must be an object");
  return v;
}

function keyOf(o: Obj): BrowserKey {
  return typeof o.key === "string" && APP_TAB_KEY_RE.test(o.key) ? o.key : fail("key", `must match ${APP_TAB_KEY_RE.source}`);
}

function text(v: unknown, field: string): string {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : fail(field, "must be a non-empty string");
}

function handleOf(v: unknown): BrowserHandle {
  const h = pickHandle(v);
  return h ?? fail("handle", 'must be a browser\'s handle: { "session", "generation" }');
}

function optional<T>(o: Obj, name: string, read: (v: unknown, field: string) => T, at = ""): Record<string, T> {
  return o[name] === undefined ? {} : { [name]: read(o[name], `${at}${name}`) };
}

const string = (v: unknown, field: string): string => (typeof v === "string" ? v : fail(field, "must be a string"));
const boolean = (v: unknown, field: string): boolean => (typeof v === "boolean" ? v : fail(field, "must be true or false"));
const fromOne = (v: unknown, field: string): number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : fail(field, "must be a whole number, 1 or more");
const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown, field: string): T =>
    values.find((x) => x === v) ?? fail(field, `must be one of ${values.join(", ")}`);
const absolute = (v: unknown, field: string): string =>
  typeof v === "string" && v.startsWith("/") ? v : fail(field, "must be an absolute path");

const READ_INPUT: { [Op in BrowserOp]: (o: Obj) => BrowserOpInput[Op] } = {
  navigate: (o) => ({
    ...optional(o, "url", string, "input."),
    ...optional(o, "go", oneOf(["back", "forward", "reload"]), "input."),
    ...optional(o, "page", fromOne, "input."),
  }),
  inspect: (o) => ({
    ...optional(o, "show", oneOf(["console", "network"]), "input."),
    ...optional(o, "waitFor", string, "input."),
    ...optional(o, "ref", string, "input."),
    ...optional(o, "find", string, "input."),
    ...optional(o, "from", fromOne, "input."),
    ...optional(o, "full", boolean, "input."),
  }),
  act: (o) => ({
    action: oneOf(BROWSER_ACTIONS)(o.action, "input.action"),
    ...optional(o, "ref", string, "input."),
    ...optional(o, "to", string, "input."),
    ...optional(o, "text", string, "input."),
    ...optional(
      o,
      "fields",
      (v, field) =>
        list(v, field).map((entry, i) => {
          const f = obj(entry, `${field}[${i}]`);
          return { ref: string(f.ref, `${field}[${i}].ref`), text: string(f.text, `${field}[${i}].text`) };
        }),
      "input.",
    ),
    ...optional(o, "key", string, "input."),
    ...optional(o, "direction", oneOf(["up", "down", "top", "bottom"]), "input."),
    ...optional(o, "files", (v, field) => list(v, field).map((f, i) => string(f, `${field}[${i}]`)), "input."),
  }),
  capture: (o) => ({
    ...optional(o, "ref", string, "input."),
    ...optional(o, "fullPage", boolean, "input."),
    ...optional(o, "name", string, "input."),
    ...optional(o, "reason", string, "input."),
  }),
  close: (o) => ({
    ...optional(o, "page", fromOne, "input."),
    ...(o.withdraw === undefined || o.withdraw === false ? {} : boolean(o.withdraw, "input.withdraw") ? { withdraw: true as const } : {}),
  }),
  pages: () => ({}),
};

const given = (...values: unknown[]): number => values.filter((v) => v !== undefined).length;

/** Why an operation's fields do not go together, in words for the agent (`refused: "invalid"`), or null. `raw` is
 *  the input as it came. */
function asksWrongly({ op, input }: BrowsersRunParams, raw: Obj): string | null {
  switch (op) {
    case "navigate": {
      if (raw.start !== undefined) return "This browser starts no server: start it yourself, then open its address.";
      const n = given(input.url, input.go, input.page);
      if (n === 0) return "Give url to open a page, go to move back, forward or reload, or page to switch to another page.";
      return n > 1 ? "Give one of url, go or page, not more than one." : null;
    }
    case "inspect":
      if (input.show !== undefined && given(input.waitFor, input.ref, input.find, input.from, input.full) > 0) {
        return "Give show alone to read the console or the network, without words, lines or a ref.";
      }
      return input.full && given(input.waitFor, input.ref, input.find) > 0
        ? "A full read shows every line from the top or from a line; it takes no words or ref."
        : null;
    case "act":
      return actsWrongly(input);
    case "capture":
      return input.ref !== undefined && input.fullPage ? "Give an element's ref or the whole page, not both." : null;
    case "close":
      return input.page !== undefined && input.withdraw ? "Give page or withdraw, not both." : null;
    case "pages":
      return null;
  }
}

function actsWrongly(input: BrowserActInput): string | null {
  const { action } = input;
  if (["click", "hover", "drag", "set"].includes(action) && !input.ref) return `${action} needs the ref of what to ${action}.`;
  if (action === "drag" && !input.to) return "drag needs to: the ref of the element to drop on.";
  if (action === "set" && input.text === undefined) return "set needs text: what to enter, empty to clear.";
  if (action === "press" && !input.key) return "press needs key: the key to press.";
  if (action === "scroll" && given(input.ref, input.direction) !== 1) return "scroll needs a ref or a direction, one of the two.";
  if (action === "upload" && !input.files?.length) return "upload needs the path of a file in your working copy.";
  if (action === "fill" && (!input.fields?.length || input.fields.length > BROWSER_FIELDS_MAX)) {
    return `fill needs between 1 and ${BROWSER_FIELDS_MAX} fields, each with ref and text.`;
  }
  return null;
}

/** Check `browsers.run` params: the known fields, `title` trimmed, or why they are `invalid-params`. `invalid` says
 *  in words for the agent why the operation's fields do not go together: the call then answers
 *  `refused: "invalid"`, unless the page is held. The project and the folders are the host's to check. */
export function checkBrowsersRun(v: unknown): { ok: true; value: BrowsersRunParams; invalid?: string } | { ok: false; message: string } {
  return attemptRun(() => {
    const o = params(v);
    const op = oneOf(BROWSER_OPS)(o.op, "op");
    const raw = obj(o.input, "input");
    const value = {
      key: keyOf(o),
      title: text(o.title, "title"),
      ...optional(o, "projectId", (p, field) => foreignId(p, field, "a project id")),
      saveTo: absolute(o.saveTo, "saveTo"),
      ...optional(o, "uploadFrom", absolute),
      op,
      input: READ_INPUT[op](raw),
    } as BrowsersRunParams;
    return { value, invalid: asksWrongly(value, raw) };
  });
}

function attemptRun(
  read: () => { value: BrowsersRunParams; invalid: string | null },
): { ok: true; value: BrowsersRunParams; invalid?: string } | { ok: false; message: string } {
  const r = attempt(read);
  if (!r.ok) return r;
  const { value, invalid } = r.value;
  return { ok: true, value, ...(invalid !== null ? { invalid } : {}) };
}

/** Why `v` is no `reason` or `after` of a request, or null when it is one: an app's own check of a card uses it
 *  before it calls. */
export function browserRequestTextProblem(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  if (t === "") return "must be a non-empty string";
  return [...t].length > BROWSER_REQUEST_MAX ? `must be at most ${BROWSER_REQUEST_MAX} characters` : null;
}

function requestText(v: unknown, field: string): string {
  const problem = browserRequestTextProblem(v);
  return problem === null ? (v as string).trim() : fail(field, problem);
}

/** Check `browsers.request` params: texts trimmed; `signIn` and `signInFailed` left out unless true. */
export function checkBrowsersRequest(v: unknown): Checked<BrowsersRequestParams> {
  return attempt(() => {
    const o = params(v);
    return {
      key: keyOf(o),
      site: text(o.site, "site"),
      reason: requestText(o.reason, "reason"),
      after: requestText(o.after, "after"),
      ...(o.signIn !== undefined && boolean(o.signIn, "signIn") ? { signIn: true } : {}),
      ...(o.signInFailed !== undefined && boolean(o.signInFailed, "signInFailed") ? { signInFailed: true } : {}),
    };
  });
}

/** Check `browsers.turn` params. */
export function checkBrowsersTurn(v: unknown): Checked<BrowsersTurnParams> {
  return attempt(() => {
    const o = params(v);
    return { key: keyOf(o), running: boolean(o.running, "running") };
  });
}

/** Check the params of `browsers.stop`, `browsers.close` and `browsers.get`. */
export function checkBrowserKey(v: unknown): Checked<BrowserKeyParams> {
  return attempt(() => ({ key: keyOf(params(v)) }));
}

/** Check `browsers.heard` params. */
export function checkBrowsersHeard(v: unknown): Checked<BrowsersHeardParams> {
  return attempt(() => ({ ids: list(params(v).ids, "ids").map((id, i) => string(id, `ids[${i}]`)) }));
}

/** Check `browsers.take` params. */
export function checkBrowsersTake(v: unknown): Checked<BrowsersTakeParams> {
  return attempt(() => {
    const o = params(v);
    return { key: keyOf(o), handle: handleOf(o.handle) };
  });
}

/** Check `browsers.useSignIn` params. */
export function checkBrowsersUseSignIn(v: unknown): Checked<BrowsersUseSignInParams> {
  return attempt(() => {
    const o = params(v);
    return { key: keyOf(o), handle: handleOf(o.handle), site: text(o.site, "site") };
  });
}

/** Check `tabs.openBrowser` params; `background` is left out unless true. */
export function checkOpenBrowserTab(v: unknown): Checked<OpenBrowserTabParams> {
  return attempt(() => {
    const o = params(v);
    return { key: keyOf(o), ...(o.background !== undefined && boolean(o.background, "background") ? { background: true } : {}) };
  });
}

/** A site as facts name it, from an address or from a site as an agent writes it: host and port in lower case, the
 *  scheme's own port left out. `null` when it names none. */
export function browserSiteOf(address: string): string | null {
  const t = address.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
    return url.host === "" ? null : url.host;
  } catch {
    return null;
  }
}

/** An address without its query and fragment (`BrowserFactBase.url`, `BrowserUnansweredPayload.url`). */
export function bareBrowserAddress(address: string): string {
  return address.replace(/[?#].*$/s, "");
}

// ── Folders ─────────────────────────────────────────────────────────────────

/** Where the calling app may read and write, as absolute real paths. */
export interface BrowserFolderScope {
  workspaceRoot: string;
  appId: string;
  /** The app's state folder (`POMADE_APP_STATE`). */
  appState: string;
  /** The app has `files.read`. */
  filesRead: boolean;
}

/** `path` relative to `folder` when it is that folder or below it (`""` = itself), else null. Both absolute. */
function below(path: string, folder: string): string | null {
  const p = normalizeWorkspacePath(path.replace(/^\/+/, ""));
  const f = normalizeWorkspacePath(folder.replace(/^\/+/, ""));
  if (!p.ok || !f.ok || !isInside(p.path, f.path)) return null;
  return f.path === "" ? p.path : p.path.slice(f.path.length + 1);
}

/** Whether `path` (absolute) is in the app's own folder: `Apps/<app id>/` of the workspace, or its state folder. A
 *  `.pomade` folder below those is the app's as well. */
export function isBrowserAppFolder(path: string, scope: BrowserFolderScope): boolean {
  if (below(path, scope.appState) !== null) return true;
  const rel = below(path, scope.workspaceRoot);
  return rel !== null && isInside(rel, `Apps/${scope.appId}`);
}

/** Why a folder of `browsers.run` may not be used, or null when it may. `path` is the real path, links followed.
 *  `saveTo` is in the app's own folder. `uploadFrom` is there too, or — with `files.read` — anywhere in the
 *  workspace but its own `.pomade` folder, whose worktrees are open. */
export function checkBrowserFolder(name: "saveTo" | "uploadFrom", path: string, scope: BrowserFolderScope): ErrorPayload | null {
  const no = (code: ErrorPayload["code"], message: string): ErrorPayload => ({ code, message });
  if (!path.startsWith("/")) return no("invalid-params", `"${name}" must be an absolute path`);
  if (isBrowserAppFolder(path, scope)) return null;
  if (name === "saveTo") {
    return no("capability-denied", `"saveTo" must be in the app's own folder: Apps/${scope.appId} in the workspace, or its state folder`);
  }
  const rel = below(path, scope.workspaceRoot);
  if (rel === null) return no("outside-workspace", `${JSON.stringify(path)} is outside the workspace`);
  if (isPomadeFolderPath(rel) && !isPomadeWorktreePath(rel)) return no("capability-denied", pomadeFolderMessage(rel));
  return scope.filesRead ? null : no("capability-denied", '"uploadFrom" in the workspace needs the "files.read" capability');
}

/** Whether a file may be uploaded: `file` and `uploadFrom` are real paths, links followed. It lies below `uploadFrom`,
 *  in no `.git` there, and not in the workspace's own `.pomade` folder unless `uploadFrom` is a worktree there. */
export function isBrowserUpload(file: string, uploadFrom: string, scope: Pick<BrowserFolderScope, "workspaceRoot">): boolean {
  const inside = below(file, uploadFrom);
  if (inside === null || inside === "" || inside.split("/").some((s) => s.toLowerCase() === ".git")) return false;
  const rel = below(file, scope.workspaceRoot);
  const from = below(uploadFrom, scope.workspaceRoot);
  return rel === null || !isPomadeFolderPath(rel) || (from !== null && isPomadeWorktreePath(from));
}

// ── Reading the events ──────────────────────────────────────────────────────

const isText = (v: unknown): v is string => typeof v === "string";
const isKey = (v: unknown): v is BrowserKey => isText(v) && APP_TAB_KEY_RE.test(v);

function pickHandle(v: unknown): BrowserHandle | null {
  return isObj(v) && isText(v.session) && v.session !== "" && typeof v.generation === "number" && Number.isInteger(v.generation)
    ? { session: v.session, generation: v.generation }
    : null;
}

/** A browser's fact as it crossed the channel, its known fields alone, or `null` when it is not one. */
export function parseBrowserFact(v: unknown): BrowserFact | null {
  if (!isObj(v) || !isKey(v.key) || !isText(v.site) || !isText(v.url)) return null;
  const handle = pickHandle(v.handle);
  if (handle === null) return null;
  const base = { key: v.key, handle, site: v.site, url: v.url };
  if (v.state === "stopped") {
    const stopped = BROWSER_STOPS.find((s) => s === v.stopped);
    if (stopped === undefined || !isText(v.at)) return null;
    return { state: "stopped", ...base, stopped, at: v.at, ...(v.quit === true ? { quit: true } : {}) };
  }
  if (v.state !== "open" || !isText(v.title) || typeof v.watched !== "boolean") return null;
  const fact: OpenBrowserFact = { state: "open", ...base, title: v.title, watched: v.watched };
  if (v.pages !== undefined) {
    if (!Array.isArray(v.pages) || !v.pages.every((p) => isObj(p) && isText(p.site) && isText(p.title)) || typeof v.page !== "number") return null;
    fact.pages = (v.pages as { site: string; title: string }[]).map(({ site, title }) => ({ site, title }));
    fact.page = v.page;
  }
  if (isText(v.did)) fact.did = v.did;
  if (v.control !== undefined) {
    const control = BROWSER_CONTROLS.find((c) => c === v.control);
    if (control === undefined) return null;
    fact.control = control;
  }
  if (v.request !== undefined) {
    if (!isObj(v.request) || !isText(v.request.reason) || !isText(v.request.after)) return null;
    fact.request = { reason: v.request.reason, after: v.request.after, ...(v.request.signIn === true ? { signIn: true } : {}) };
  }
  if (v.offer !== undefined) {
    if (!isObj(v.offer) || !isText(v.offer.site)) return null;
    fact.offer = { site: v.offer.site, ...(v.offer.failed === true ? { failed: true } : {}) };
  }
  return fact;
}

/** A `browsers.changed` payload, or `null` when it is not one. */
export function parseBrowserChanged(v: unknown): BrowserChangedPayload | null {
  if (!isObj(v) || !isKey(v.key)) return null;
  if (v.browser === null) return { key: v.key, browser: null };
  const browser = parseBrowserFact(v.browser);
  return browser !== null && browser.key === v.key ? { key: v.key, browser } : null;
}

const wakeBase = (v: unknown): (Obj & { id: string; key: string }) | null =>
  isObj(v) && isText(v.id) && v.id !== "" && isKey(v.key) ? (v as Obj & { id: string; key: string }) : null;

/** A `browsers.returned` payload, or `null` when it is not one. */
export function parseBrowserReturned(v: unknown): BrowserReturnedPayload | null {
  const o = wakeBase(v);
  const handle = pickHandle(o?.handle);
  if (o === null || handle === null || !isText(o.site)) return null;
  return {
    id: o.id,
    key: o.key,
    handle,
    site: o.site,
    ...(isText(o.after) ? { after: o.after } : {}),
    ...(o.saved === true ? { saved: true } : {}),
    ...(isText(o.kept) ? { kept: o.kept } : {}),
    ...(o.cancelled === true ? { cancelled: true } : {}),
  };
}

/** A `browsers.slotFree` payload, or `null` when it is not one. */
export function parseBrowserSlotFree(v: unknown): BrowserSlotFreePayload | null {
  const o = wakeBase(v);
  return o === null ? null : { id: o.id, key: o.key };
}

/** A `browsers.unanswered` payload, or `null` when it is not one. */
export function parseBrowserUnanswered(v: unknown): BrowserUnansweredPayload | null {
  const o = wakeBase(v);
  const handle = pickHandle(o?.handle);
  if (o === null || handle === null || !isText(o.site) || !isText(o.url)) return null;
  return { id: o.id, key: o.key, handle, site: o.site, url: o.url };
}
