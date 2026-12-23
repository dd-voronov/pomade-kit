// Popups over an app's screen (Host API §4 `popups`): the rules for the calls' params, the model of
// what is open — a main popup and a stack beside it — with what is kept per main popup, and the
// layout that places them inside the screen frame. Pure; Pomade and the fake host both serve the
// calls with these, so an app sees the same popups in both.

import { checkAppPage } from "./app-page.js";
import { APP_TAB_KEY_RE } from "./app-tabs.js";
import { isPomadeFolderPath, normalizeWorkspacePath, pomadeFolderMessage } from "./paths.js";
import type {
  ArrangePopupsParams,
  ClosePopupsParams,
  ErrorPayload,
  ForgetPopupsParams,
  OpenPopupsParams,
  PopupArea,
  PopupExpanded,
  PopupItem,
  PopupMain,
  PopupRect,
  PopupView,
  PopupViewRect,
  PopupsState,
} from "./types.js";

/** A card's and a view's key: the same rule as a keyed tab's key. */
export const POPUP_CARD_KEY_RE = APP_TAB_KEY_RE;

/** The longest label of a view, in characters: a word, as "Terminal" is. */
export const POPUP_LABEL_MAX = 24;

/** The width of a card alone: the app's card when nothing is beside it. */
export const POPUP_CARD_WIDTH = 560;
/** The width of an item alone: a terminal, a file, a view or a browser page. */
export const POPUP_WIDE_WIDTH = 820;
/** A popup's frame around an item: the line at its edge and the header above the inside. */
export const POPUP_BORDER_WIDTH = 1;
export const POPUP_HEADER_HEIGHT = 40;
/** In the stack: the height of an item rolled up to a line, its edge included, and the space between two items. */
export const POPUP_ROLLED_HEIGHT = 34;
export const POPUP_STACK_GAP = 6;
/** The divider between the two sides. */
export const POPUP_DIVIDER_WIDTH = 14;
/** The narrowest a side gets while the area has room for two at this width. */
export const POPUP_MIN_WIDTH = 320;
/** The share of the width the main popup takes at most and at least; the divider stays inside. */
export const POPUP_RATIO_MIN = 0.3;
export const POPUP_RATIO_MAX = 0.7;
/** The main popup's share when nothing was kept for it. */
export const POPUP_RATIO_DEFAULT = 0.5;
/** How many main popups Pomade keeps what was beside them for; the one left longest ago goes first. */
export const POPUP_MEMORY_MAX = 200;

export const NO_POPUP_AREA: PopupArea = { top: 0, right: 0, bottom: 0, left: 0 };

type Refusal = { ok: false; error: ErrorPayload };
type Checked<T> = { ok: true; value: T } | Refusal;

const no = (code: ErrorPayload["code"], message: string): Refusal => ({ ok: false, error: { code, message } });

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A popup's item: a terminal by its tab id, a file by its workspace-relative path (normalized), a view by its key,
 *  with its title and label (trimmed) and its page (`checkAppPage`: its shape alone — what the app does not declare
 *  fails when the page opens), an agent's browser page by its key. */
export function checkPopupItem(v: unknown, name: string): Checked<PopupItem> {
  if (!isObject(v)) return no("invalid-params", `"${name}" must be an object`);
  if (v.kind === "terminal") {
    if (typeof v.tabId !== "string" || v.tabId === "") return no("invalid-params", `"${name}.tabId" must be a tab id`);
    return { ok: true, value: { kind: "terminal", tabId: v.tabId } };
  }
  if (v.kind === "file") {
    if (typeof v.path !== "string") return no("invalid-params", `"${name}.path" must be a workspace-relative path`);
    const n = normalizeWorkspacePath(v.path);
    if (!n.ok) return no("outside-workspace", `${JSON.stringify(v.path)} is outside the workspace`);
    if (n.path === "") return no("io-error", `"${name}.path" names the workspace folder, not a file`);
    if (isPomadeFolderPath(n.path)) return no("capability-denied", pomadeFolderMessage(n.path));
    return { ok: true, value: { kind: "file", path: n.path } };
  }
  if (v.kind === "view") {
    if (typeof v.key !== "string" || !POPUP_CARD_KEY_RE.test(v.key)) {
      return no("invalid-params", `"${name}.key" must match ${POPUP_CARD_KEY_RE.source}`);
    }
    if (typeof v.title !== "string" || v.title.trim() === "") return no("invalid-params", `"${name}.title" must be a non-empty string`);
    const value: PopupView = { kind: "view", key: v.key, title: v.title.trim() };
    if (v.label !== undefined) {
      const label = typeof v.label === "string" ? v.label.trim() : "";
      if (label === "" || label.length > POPUP_LABEL_MAX) {
        return no("invalid-params", `"${name}.label" must be a non-empty string of at most ${POPUP_LABEL_MAX} characters`);
      }
      value.label = label;
    }
    if (v.page !== undefined) {
      const page = checkAppPage(v.page);
      if (!page.ok) return no("invalid-params", `"${name}.page": ${page.message}`);
      value.page = page.value;
    }
    return { ok: true, value };
  }
  if (v.kind === "browser") {
    if (typeof v.key !== "string" || !POPUP_CARD_KEY_RE.test(v.key)) {
      return no("invalid-params", `"${name}.key" must match ${POPUP_CARD_KEY_RE.source}`);
    }
    return { ok: true, value: { kind: "browser", key: v.key } };
  }
  return no("invalid-params", `"${name}.kind" must be "terminal", "file", "view" or "browser"`);
}

/** The main popup: the app's card by its key, or an item. */
export function checkPopupMain(v: unknown, name: string): Checked<PopupMain> {
  if (isObject(v) && v.kind === "card") {
    if (typeof v.key !== "string" || !POPUP_CARD_KEY_RE.test(v.key)) {
      return no("invalid-params", `"${name}.key" must match ${POPUP_CARD_KEY_RE.source}`);
    }
    return { ok: true, value: { kind: "card", key: v.key } };
  }
  if (isObject(v) && v.kind !== "terminal" && v.kind !== "file" && v.kind !== "view" && v.kind !== "browser") {
    return no("invalid-params", `"${name}.kind" must be "card", "terminal", "file", "view" or "browser"`);
  }
  return checkPopupItem(v, name);
}

/** The area: four finite px values, none negative. */
export function checkPopupArea(v: unknown): Checked<PopupArea> {
  if (!isObject(v)) return no("invalid-params", '"area" must be an object');
  const out: Record<string, number> = {};
  for (const side of ["top", "right", "bottom", "left"] as const) {
    const n = v[side];
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return no("invalid-params", `"area.${side}" must be a number of px, 0 or more`);
    out[side] = n;
  }
  return { ok: true, value: out as unknown as PopupArea };
}

function paramsObject(params: unknown): Checked<Record<string, unknown>> {
  const p = params === undefined || params === null ? {} : params;
  return isObject(p) ? { ok: true, value: p } : no("invalid-params", "params must be an object");
}

/** `popups.open` params: `main`, `beside` and `area` checked, at least one of `main` and `beside`. Whether a
 *  terminal's tab exists and a file is there is the host's to check. */
export function checkOpenPopups(params: unknown): Checked<OpenPopupsParams> {
  const p = paramsObject(params);
  if (!p.ok) return p;
  const o = p.value;
  const value: OpenPopupsParams = {};
  if (o.main !== undefined) {
    const m = checkPopupMain(o.main, "main");
    if (!m.ok) return m;
    value.main = m.value;
  }
  if (o.beside !== undefined) {
    const b = checkPopupItem(o.beside, "beside");
    if (!b.ok) return b;
    value.beside = b.value;
  }
  if (value.main === undefined && value.beside === undefined) return no("invalid-params", 'Give "main", "beside" or both');
  if (value.main !== undefined && value.beside !== undefined && samePopup(value.main, value.beside)) {
    return no("invalid-params", '"beside" is the main popup itself');
  }
  if (o.area !== undefined) {
    const a = checkPopupArea(o.area);
    if (!a.ok) return a;
    value.area = a.value;
  }
  return { ok: true, value };
}

/** `popups.close` params. */
export function checkClosePopups(params: unknown): Checked<ClosePopupsParams> {
  const p = paramsObject(params);
  if (!p.ok) return p;
  if (p.value.item === undefined) return { ok: true, value: {} };
  const m = checkPopupMain(p.value.item, "item");
  return m.ok ? { ok: true, value: { item: m.value } } : m;
}

/** `popups.arrange` params. */
export function checkArrangePopups(params: unknown): Checked<ArrangePopupsParams> {
  const p = paramsObject(params);
  if (!p.ok) return p;
  const o = p.value;
  const value: ArrangePopupsParams = {};
  if (o.swapped !== undefined) {
    if (typeof o.swapped !== "boolean") return no("invalid-params", '"swapped" must be true or false');
    value.swapped = o.swapped;
  }
  if (o.expanded !== undefined) {
    if (o.expanded !== null && o.expanded !== "main" && o.expanded !== "beside") {
      return no("invalid-params", '"expanded" must be "main", "beside" or null');
    }
    value.expanded = o.expanded;
  }
  if (o.area !== undefined) {
    const a = checkPopupArea(o.area);
    if (!a.ok) return a;
    value.area = a.value;
  }
  return { ok: true, value };
}

/** `popups.forget` params. */
export function checkForgetPopups(params: unknown): Checked<ForgetPopupsParams> {
  const p = paramsObject(params);
  if (!p.ok) return p;
  const m = checkPopupMain(p.value.main, "main");
  return m.ok ? { ok: true, value: { main: m.value } } : m;
}

// ── The model ────────────────────────────────────────────────────────────────

/** True when `a` and `b` are the same popup: the same card, tab, file, view (whatever its texts and page) or browser page. */
export function samePopup(a: PopupMain, b: PopupMain): boolean {
  if (a.kind === "card") return b.kind === "card" && a.key === b.key;
  if (a.kind === "view") return b.kind === "view" && a.key === b.key;
  if (a.kind === "browser") return b.kind === "browser" && a.key === b.key;
  if (a.kind === "terminal") return b.kind === "terminal" && a.tabId === b.tabId;
  return b.kind === "file" && a.path === b.path;
}

/** A main popup's identity: what Pomade keeps its stack, divider and side under. */
export function popupKey(m: PopupMain): string {
  return m.kind === "card" || m.kind === "view" || m.kind === "browser" ? `${m.kind}:${m.key}` : m.kind === "terminal" ? `terminal:${m.tabId}` : `file:${m.path}`;
}

/** What is kept for a main popup while another is open or none is. */
export interface KeptPopups {
  beside: PopupItem[];
  open: number;
  ratio: number;
  swapped: boolean;
}

/** Everything about the popups of one screen frame. */
export interface PopupsModel {
  main: PopupMain | null;
  beside: PopupItem[];
  open: number;
  /** The main popup's share of the width while two are open. */
  ratio: number;
  swapped: boolean;
  expanded: PopupExpanded;
  area: PopupArea;
  /** What was beside each main popup that is not open, by `popupKey`, the latest left last. */
  kept: Map<string, KeptPopups>;
}

export function emptyPopups(): PopupsModel {
  return {
    main: null,
    beside: [],
    open: -1,
    ratio: POPUP_RATIO_DEFAULT,
    swapped: false,
    expanded: null,
    area: { ...NO_POPUP_AREA },
    kept: new Map(),
  };
}

/** The outcome of a change: the new model, or why the call is refused (the model unchanged). */
export type PopupsChange = { ok: true; model: PopupsModel } | Refusal;

function copy(m: PopupsModel): PopupsModel {
  return { ...m, beside: [...m.beside], area: { ...m.area }, kept: new Map(m.kept) };
}

/** Keep what is beside the main popup, the divider and the side, under the main popup. */
function keep(m: PopupsModel): void {
  if (m.main === null) return;
  const key = popupKey(m.main);
  m.kept.delete(key);
  m.kept.set(key, { beside: [...m.beside], open: m.open, ratio: m.ratio, swapped: m.swapped });
  while (m.kept.size > POPUP_MEMORY_MAX) m.kept.delete(m.kept.keys().next().value as string);
}

/** `main` becomes the main popup, with what was kept for it (else nothing beside, the divider in the middle). */
function becomeMain(m: PopupsModel, main: PopupMain): void {
  keep(m);
  const kept = m.kept.get(popupKey(main));
  m.main = main;
  m.beside = kept ? kept.beside.filter((b) => !samePopup(b, main)) : [];
  m.open = m.beside.length === 0 ? -1 : Math.min(Math.max(kept?.open ?? 0, 0), m.beside.length - 1);
  m.ratio = kept?.ratio ?? POPUP_RATIO_DEFAULT;
  m.swapped = kept?.swapped ?? false;
  m.expanded = null;
  if (m.beside.length === 0) m.swapped = false;
}

/** Put `item` in the stack beside the main popup and make it the open one: the stack holds one terminal, first (a
 *  new one replaces it), then the views, files and browser pages in the order they came. A view already there takes the new texts and page; one that already shows, expanded, stays expanded. */
function addBeside(m: PopupsModel, item: PopupItem): void {
  let at = m.beside.findIndex((b) => samePopup(b, item));
  if (at < 0) {
    if (item.kind === "terminal") {
      m.beside = [item, ...m.beside.filter((b) => b.kind !== "terminal")];
      at = 0;
    } else {
      m.beside.push(item);
      at = m.beside.length - 1;
    }
  }
  m.beside[at] = item;
  const shows = item.kind === "view" && at === m.open && m.expanded === "beside";
  m.open = at;
  if (!shows) m.expanded = null;
}

/** A view is one wherever it stands: its new texts and page go to every stack kept with it, too. */
function renewKept(m: PopupsModel, item: PopupMain | undefined): void {
  if (item?.kind !== "view") return;
  for (const [key, kept] of m.kept) {
    if (kept.beside.some((b) => samePopup(b, item))) {
      m.kept.set(key, { ...kept, beside: kept.beside.map((b) => (samePopup(b, item) ? item : b)) });
    }
  }
}

/** `popups.open`. Refused: something beside with no main popup open or named. */
export function openPopups(model: PopupsModel, params: OpenPopupsParams): PopupsChange {
  const main = params.main ?? model.main;
  if (params.beside !== undefined) {
    if (main === null) return no("invalid-params", 'Nothing is open to put "beside" beside: give "main" too');
    if (samePopup(main, params.beside)) return no("invalid-params", '"beside" is the main popup itself');
  }
  const m = copy(model);
  if (params.area) m.area = { ...params.area };
  if (params.main && (m.main === null || !samePopup(m.main, params.main))) becomeMain(m, params.main);
  else if (params.main) m.main = params.main;
  if (params.beside) addBeside(m, params.beside);
  renewKept(m, params.main);
  renewKept(m, params.beside);
  return { ok: true, model: m };
}

/** `popups.close`: all (no item, or the main popup), or one beside. One that is not open changes nothing. */
export function closePopups(model: PopupsModel, params: ClosePopupsParams): PopupsModel {
  const m = copy(model);
  const item = params.item;
  if (item === undefined || (m.main !== null && samePopup(m.main, item))) {
    keep(m);
    m.main = null;
    m.beside = [];
    m.open = -1;
    m.ratio = POPUP_RATIO_DEFAULT;
    m.swapped = false;
    m.expanded = null;
    return m;
  }
  const at = m.beside.findIndex((b) => samePopup(b, item));
  if (at < 0) return model;
  m.beside.splice(at, 1);
  if (m.beside.length === 0) {
    m.open = -1;
    m.swapped = false;
    if (m.expanded === "beside") m.expanded = null;
  } else {
    if (m.open >= at) m.open = Math.max(0, m.open - 1);
    m.open = Math.min(m.open, m.beside.length - 1);
  }
  return m;
}

/** A popup's tab, file or browser is gone (the tab closed): it leaves the open popups and everything kept. */
export function dropPopupItem(model: PopupsModel, item: PopupItem): PopupsModel {
  let m = closePopups(model, { item });
  if (m === model) m = copy(model);
  for (const [key, kept] of m.kept) {
    if (key === popupKey(item)) {
      m.kept.delete(key);
      continue;
    }
    const at = kept.beside.findIndex((b) => samePopup(b, item));
    if (at < 0) continue;
    const beside = kept.beside.filter((_, i) => i !== at);
    const open = beside.length === 0 ? -1 : Math.min(kept.open >= at ? Math.max(0, kept.open - 1) : kept.open, beside.length - 1);
    m.kept.set(key, { ...kept, beside, open });
  }
  return m;
}

/** The stack's `index` becomes the open one (a click on its rolled-up line). */
export function openBesideAt(model: PopupsModel, index: number): PopupsModel {
  if (index < 0 || index >= model.beside.length || index === model.open) return model;
  return { ...copy(model), open: index, expanded: null };
}

/** `popups.arrange`. Refused: swapping or expanding what is not open. */
export function arrangePopups(model: PopupsModel, params: ArrangePopupsParams): PopupsChange {
  if (params.swapped !== undefined && params.swapped !== model.swapped && model.beside.length === 0) {
    return no("invalid-params", 'Nothing is beside the main popup: "swapped" needs two popups');
  }
  if (params.expanded === "main" && model.main === null) return no("invalid-params", 'No main popup is open to expand');
  if (params.expanded === "beside" && model.beside.length === 0) return no("invalid-params", 'Nothing is beside the main popup to expand');
  const m = copy(model);
  if (params.swapped !== undefined) m.swapped = params.swapped;
  if (params.expanded !== undefined) m.expanded = params.expanded;
  if (params.area) m.area = { ...params.area };
  return { ok: true, model: m };
}

/** `popups.forget`: what was kept for a main popup goes; the open main popup's own stack stays as it is. */
export function forgetPopups(model: PopupsModel, params: ForgetPopupsParams): PopupsModel {
  const key = popupKey(params.main);
  if (!model.kept.has(key)) return model;
  const m = copy(model);
  m.kept.delete(key);
  return m;
}

/** The main popup's share from where the divider is dragged to: `x` in the frame's viewport px. */
export function popupRatioAt(model: PopupsModel, frameWidth: number, x: number): number {
  const { left, right } = model.area;
  const avail = Math.max(1, frameWidth - left - right - POPUP_DIVIDER_WIDTH);
  const leftShare = (x - left - POPUP_DIVIDER_WIDTH / 2) / avail;
  return clampRatio(model.swapped ? 1 - leftShare : leftShare);
}

export function clampRatio(r: number): number {
  return Math.min(POPUP_RATIO_MAX, Math.max(POPUP_RATIO_MIN, Number.isFinite(r) ? r : POPUP_RATIO_DEFAULT));
}

// ── Layout ───────────────────────────────────────────────────────────────────

/** Where each part lies in the screen frame's viewport: the main popup, the stack beside it, the divider. */
export interface PopupsLayout {
  main: PopupRect | null;
  beside: PopupRect | null;
  divider: PopupRect | null;
}

/**
 * Place the popups in a screen frame of `width` × `height` px, inside the model's area. One popup alone is
 * centred, a card 560 px wide, a terminal, a file, a view or a browser page 820, narrower when the area is; two share the area's width,
 * the main one `ratio` of it (each at least 320 px while there is room), with the divider between; an expanded one
 * fills the area and the other is not placed. Whole px.
 */
export function layoutPopups(model: PopupsModel, width: number, height: number): PopupsLayout {
  const none: PopupsLayout = { main: null, beside: null, divider: null };
  if (model.main === null) return none;
  const x0 = Math.round(model.area.left);
  const y0 = Math.round(model.area.top);
  const w = Math.max(0, Math.round(width - model.area.left - model.area.right));
  const h = Math.max(0, Math.round(height - model.area.top - model.area.bottom));
  const whole: PopupRect = { left: x0, top: y0, width: w, height: h };
  const two = model.beside.length > 0;
  if (model.expanded === "main" || (model.expanded === "beside" && two)) {
    return model.expanded === "main" ? { ...none, main: whole } : { ...none, beside: whole };
  }
  if (!two) {
    const alone = Math.min(w, model.main.kind === "card" ? POPUP_CARD_WIDTH : POPUP_WIDE_WIDTH);
    return { ...none, main: { left: x0 + Math.round((w - alone) / 2), top: y0, width: alone, height: h } };
  }
  const avail = Math.max(0, w - POPUP_DIVIDER_WIDTH);
  let mainW = Math.round(avail * clampRatio(model.ratio));
  if (avail >= 2 * POPUP_MIN_WIDTH) mainW = Math.min(avail - POPUP_MIN_WIDTH, Math.max(POPUP_MIN_WIDTH, mainW));
  const besideW = avail - mainW;
  const leftW = model.swapped ? besideW : mainW;
  const leftBox: PopupRect = { left: x0, top: y0, width: leftW, height: h };
  const divider: PopupRect = { left: x0 + leftW, top: y0, width: POPUP_DIVIDER_WIDTH, height: h };
  const rightBox: PopupRect = { left: x0 + leftW + POPUP_DIVIDER_WIDTH, top: y0, width: avail - leftW, height: h };
  return model.swapped ? { main: rightBox, beside: leftBox, divider } : { main: leftBox, beside: rightBox, divider };
}

/** Where the app draws its views that show: the main popup, and the open one of the stack, each inside its frame. */
function viewRects(model: PopupsModel, layout: PopupsLayout): PopupViewRect[] {
  const out: PopupViewRect[] = [];
  if (model.main?.kind === "view" && layout.main) out.push({ key: model.main.key, rect: insideFrame(layout.main) });
  const open = model.beside[model.open];
  if (open?.kind === "view" && layout.beside) {
    // The stack's other items are rolled up to a line each, in their places above and below the open one.
    const line = POPUP_ROLLED_HEIGHT + POPUP_STACK_GAP;
    const { left, top, width, height } = layout.beside;
    const box = { left, top: top + model.open * line, width, height: height - (model.beside.length - 1) * line };
    out.push({ key: open.key, rect: insideFrame(box) });
  }
  return out;
}

function insideFrame({ left, top, width, height }: PopupRect): PopupRect {
  const above = POPUP_BORDER_WIDTH + POPUP_HEADER_HEIGHT;
  return {
    left: left + POPUP_BORDER_WIDTH,
    top: top + above,
    width: Math.max(0, width - 2 * POPUP_BORDER_WIDTH),
    height: Math.max(0, height - above - POPUP_BORDER_WIDTH),
  };
}

/** What an app hears: the open popups and where its card and its views are. */
export function popupsState(model: PopupsModel, width: number, height: number): PopupsState {
  const layout = layoutPopups(model, width, height);
  return {
    main: model.main,
    beside: [...model.beside],
    open: model.open,
    swapped: model.swapped,
    expanded: model.expanded,
    card: model.main?.kind === "card" ? layout.main : null,
    views: viewRects(model, layout),
  };
}

function isRect(v: unknown): v is PopupRect {
  return isObject(v) && ["left", "top", "width", "height"].every((k) => typeof v[k] === "number" && Number.isFinite(v[k]));
}

function copyRect({ left, top, width, height }: PopupRect): PopupRect {
  return { left, top, width, height };
}

/** `PopupsState.views` as it came: `[]` when a Pomade without views leaves it out, `null` when malformed. */
function parseViews(v: unknown): PopupViewRect[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return null;
  const out: PopupViewRect[] = [];
  for (const entry of v) {
    if (!isObject(entry) || typeof entry.key !== "string" || !isRect(entry.rect)) return null;
    out.push({ key: entry.key, rect: copyRect(entry.rect) });
  }
  return out;
}

/** A `popups.changed` payload as it crossed postMessage, or `null` when it is not one. */
export function parsePopupsState(v: unknown): PopupsState | null {
  if (!isObject(v)) return null;
  const main = v.main === null ? null : checkPopupMain(v.main, "main");
  if (main !== null && !main.ok) return null;
  if (!Array.isArray(v.beside)) return null;
  const beside: PopupItem[] = [];
  for (const b of v.beside) {
    const c = checkPopupItem(b, "beside");
    if (!c.ok) return null;
    beside.push(c.value);
  }
  if (typeof v.open !== "number" || !Number.isInteger(v.open) || v.open < -1 || v.open >= beside.length) return null;
  if (typeof v.swapped !== "boolean") return null;
  if (v.expanded !== null && v.expanded !== "main" && v.expanded !== "beside") return null;
  if (v.card !== null && !isRect(v.card)) return null;
  const views = parseViews(v.views);
  if (views === null) return null;
  return {
    main: main === null ? null : main.value,
    beside,
    open: v.open,
    swapped: v.swapped,
    expanded: v.expanded,
    card: v.card === null ? null : copyRect(v.card),
    views,
  };
}
