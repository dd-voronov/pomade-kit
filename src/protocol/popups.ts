// Popups over an app's screen (Host API §4 `popups`): the rules for the calls' params, the model of
// what is open — a main popup and a stack beside it — with what is kept per main popup, and the
// layout that places them inside the screen frame. Pure; Pomade and the fake host both serve the
// calls with these, so an app sees the same popups in both.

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
  PopupsState,
} from "./types.js";

/** A card's key: the same rule as a keyed tab's key. */
export const POPUP_CARD_KEY_RE = APP_TAB_KEY_RE;

/** The width of a card alone: the app's card when nothing is beside it. */
export const POPUP_CARD_WIDTH = 560;
/** The width of a popup Pomade draws alone: a terminal or a file. */
export const POPUP_WIDE_WIDTH = 820;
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

/** A popup's item: a terminal by its tab id, a file by its workspace-relative path (normalized). */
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
  return no("invalid-params", `"${name}.kind" must be "terminal" or "file"`);
}

/** The main popup: the app's card by its key, or an item. */
export function checkPopupMain(v: unknown, name: string): Checked<PopupMain> {
  if (isObject(v) && v.kind === "card") {
    if (typeof v.key !== "string" || !POPUP_CARD_KEY_RE.test(v.key)) {
      return no("invalid-params", `"${name}.key" must match ${POPUP_CARD_KEY_RE.source}`);
    }
    return { ok: true, value: { kind: "card", key: v.key } };
  }
  if (isObject(v) && v.kind !== "terminal" && v.kind !== "file") {
    return no("invalid-params", `"${name}.kind" must be "card", "terminal" or "file"`);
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

/** True when `a` and `b` are the same popup: the same card, tab or file. */
export function samePopup(a: PopupMain, b: PopupMain): boolean {
  if (a.kind === "card") return b.kind === "card" && a.key === b.key;
  if (a.kind === "terminal") return b.kind === "terminal" && a.tabId === b.tabId;
  return b.kind === "file" && a.path === b.path;
}

/** A main popup's identity: what Pomade keeps its stack, divider and side under. */
export function popupKey(m: PopupMain): string {
  return m.kind === "card" ? `card:${m.key}` : m.kind === "terminal" ? `terminal:${m.tabId}` : `file:${m.path}`;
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
 *  new one replaces it), then the files in the order they came. */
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
  m.open = at;
  m.expanded = null;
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
  if (params.beside) addBeside(m, params.beside);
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

/** A popup's tab or file is gone (the tab closed): it leaves the open popups and everything kept. */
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
 * centred, a card 560 px wide, a terminal or a file 820, narrower when the area is; two share the area's width,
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

/** What an app hears: the open popups and where its card is. */
export function popupsState(model: PopupsModel, width: number, height: number): PopupsState {
  const layout = layoutPopups(model, width, height);
  return {
    main: model.main,
    beside: [...model.beside],
    open: model.open,
    swapped: model.swapped,
    expanded: model.expanded,
    card: model.main?.kind === "card" ? layout.main : null,
  };
}

function isRect(v: unknown): v is PopupRect {
  return isObject(v) && ["left", "top", "width", "height"].every((k) => typeof v[k] === "number" && Number.isFinite(v[k]));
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
  return {
    main: main === null ? null : main.value,
    beside,
    open: v.open,
    swapped: v.swapped,
    expanded: v.expanded,
    card: v.card === null ? null : { left: v.card.left, top: v.card.top, width: v.card.width, height: v.card.height },
  };
}
