// What the script in a page and its host say to each other. The page's side is untrusted: a host reads it
// only through `readPageMessages`, and an anchor it kept through `readPageAnchor`.

import { CONTEXT_MAX, PIECE_END_MAX, type TextAnchor } from "./anchor.js";
import type { BlockAnchor } from "./block-anchor.js";

/** An area drawn in a page: known to the script that reported it, and to no other. So it is found until the page
 *  loads anew. */
export interface AreaAnchor {
  kind: "area";
  id: string;
}

/** Where a comment belongs in a page. Told apart by `kind`; a host stores it and hands it back as it is. */
export type PageAnchor = TextAnchor | BlockAnchor | AreaAnchor;

/** How a mark is drawn: a comment, the one the host shows as current, or the one being written. */
export type MarkLook = "comment" | "active" | "draft";

/** A mark to draw. The page gets the id and the anchor, never the comment's words. */
export interface PageMark {
  id: string;
  anchor: PageAnchor;
  look: MarkLook;
}

/** What the host tells the script. */
export type HostMessage =
  /** All the marks to draw; it replaces the earlier ones. Always answered with `marks`. */
  | { type: "marks"; marks: PageMark[] }
  /** Scroll until the mark is in sight. */
  | { type: "reveal"; id: string }
  /** Comment mode on or off. Always answered with `mode`. */
  | { type: "mode"; on: boolean }
  /** Whether the marks and the mode's outlines are painted: `false` before a picture of the page is taken, `true`
   *  after it. Always answered with `outlines`, once the page is painted so. */
  | { type: "outlines"; shown: boolean }
  /** Remove the marks and the script. */
  | { type: "stop" };

/** A rectangle in the page's CSS pixels, from the top left of the page's view. */
export interface PageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the selection, the picked block or the drawn area is. */
export interface SelectionPlace {
  /** The part of it that is in sight; null when none is. */
  box: PageBox | null;
  /** The size of the page's view in the same pixels: the host's own size divided by it is the page's zoom. */
  view: { width: number; height: number };
}

export interface PageSelection {
  /** The page's address when it was read. */
  address: string;
  /** The selected text as the page shows it, without empty lines around it, cut at `SELECTION_TEXT_MAX`. The page's words: not cleaned. */
  text: string;
  /** The nearest heading at or above its start; "" for none. The page's words: not cleaned. */
  heading: string;
  anchor: TextAnchor;
  place: SelectionPlace;
}

/** What a block is, in the kit's own words. */
export const BLOCK_ROLES = [
  "article",
  "block",
  "button",
  "chart",
  "code",
  "dialog",
  "field",
  "figure",
  "footer",
  "form",
  "frame",
  "header",
  "heading",
  "icon",
  "link",
  "list",
  "list item",
  "main part",
  "menu",
  "paragraph",
  "picture",
  "quote",
  "row",
  "section",
  "sidebar",
  "table",
  "text",
  "video",
] as const;
export type BlockRole = (typeof BLOCK_ROLES)[number];

/** A part of the page that a person means as one thing: a section, a chart, a picture, a button, a paragraph. */
export interface PageBlock {
  /** A CSS path that leads to it alone, like `main > div.two > section:nth-of-type(2)`. The page's words: not cleaned. */
  path: string;
  role: BlockRole;
  /** Its heading, label or alternative text, else its first words; "" for none. The page's words: not cleaned. */
  label: string;
}

/** What was picked in comment mode. */
export type PagePick =
  | (PageBlock & {
      kind: "block";
      /** The page's address when it was picked. */
      address: string;
      /** Its text as the page shows it, cut at `SELECTION_TEXT_MAX`; "" for none. The page's words: not cleaned. */
      text: string;
      anchor: BlockAnchor;
      place: SelectionPlace;
    })
  | {
      kind: "area";
      address: string;
      /** The blocks in it, in the page's order, at most `AREA_BLOCKS_MAX`. */
      blocks: PageBlock[];
      anchor: AreaAnchor;
      /** `box` is the drawn rectangle. */
      place: SelectionPlace;
    };

/** What the script tells the host. */
export type PageMessage =
  /** The script runs and has no marks yet, or a second injection found it running. Comment mode is off, unless a
   *  `mode` follows. */
  | { type: "ready" }
  /** The text the person has selected, once they are done selecting; null when it goes away. */
  | { type: "selection"; selection: PageSelection | null }
  /** The selection is the same and its place is another. */
  | { type: "moved"; place: SelectionPlace }
  /** For each mark, whether its text is in the page: after the host's `marks`, and when it changes. `address` is the
   *  page's when it was read: a single-page app changes it under the marks of the page before. */
  | { type: "marks"; address: string; marks: { id: string; found: boolean }[] }
  /** A mark was clicked. The click reached the page too. */
  | { type: "click"; id: string }
  /** Comment mode is on or off now: the answer to the host's `mode`, and when Esc in the page left it. */
  | { type: "mode"; on: boolean }
  /** A block was clicked or an area drawn in comment mode, which stays on. */
  | { type: "pick"; pick: PagePick }
  /** The last pick is in another place. Told while comment mode is on. */
  | { type: "pick-moved"; place: SelectionPlace }
  /** The page is painted with the marks and outlines, or without them. `place` is that of the last pick in this
   *  picture; null without a pick, or when it is gone. */
  | { type: "outlines"; shown: boolean; place: SelectionPlace | null };

export const SELECTION_TEXT_MAX = 30_000;
export const SELECTION_HEADING_MAX = 1000;
/** An address is cut here. */
export const PAGE_ADDRESS_MAX = 4000;
/** The most marks one page has, and the longest id of one. */
export const PAGE_MARKS_MAX = 1000;
export const MARK_ID_MAX = 200;
/** A block's path and label are cut here. */
export const BLOCK_PATH_MAX = 1000;
export const BLOCK_LABEL_MAX = 200;
/** The most blocks an area names. */
export const AREA_BLOCKS_MAX = 50;
/** macOS selects the word under the pointer as a menu opens, this long after the press at most. A selection of that
 *  word in this time is not reported; one anywhere else, or made with a press after the menu's, is. */
export const MENU_WORD_MS = 500;

/** The messages one delivery holds at most; the script sends one of each type. */
const DELIVERY_MAX = 16;
const NUMBER_MAX = 1e9;

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null;
const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= NUMBER_MAX;
const isNumber = (value: unknown): value is number => typeof value === "number" && Math.abs(value) <= NUMBER_MAX;
const isHash = (value: unknown): value is string => typeof value === "string" && /^[0-9a-z]{1,11}$/.test(value);

/** A hash, or "" for what there was not. */
const isMaybeHash = (value: unknown): value is string => value === "" || isHash(value);

/** An anchor from outside (the page, a file) with nothing in it but its fields; null when it is none. */
export function readPageAnchor(value: unknown): PageAnchor | null {
  if (!isFields(value)) return null;
  switch (value.kind) {
    case "text":
      return readTextAnchor(value);
    case "block":
      return readBlockAnchor(value);
    case "area":
      return isText(value.id, 40) && /^[0-9a-z-]+$/.test(value.id) ? { kind: "area", id: value.id } : null;
    default:
      return null;
  }
}

function readBlockAnchor(value: Fields): BlockAnchor | null {
  const { tag, id, label, media, place, around, near, shape, page, beside, alone, once } = value;
  if (!isText(tag, 100) || !/^[a-z][^\s<>]*$/i.test(tag)) return null;
  if (!isMaybeHash(id) || !isMaybeHash(label) || !isMaybeHash(media)) return null;
  if (!isHash(place) || !isHash(around) || !isHash(near) || !isHash(shape) || !isHash(page)) return null;
  if (!isCount(beside)) return null;
  if (typeof alone !== "boolean" || typeof once !== "boolean") return null;
  const text = isFields(value.text) ? readTextAnchor(value.text) : null;
  if (!text && value.text !== null) return null;
  return { kind: "block", tag, id, label, media, place, around, near, shape, page, beside, alone, once, text };
}

function readTextAnchor(value: Fields): TextAnchor | null {
  if (value.kind !== "text") return null;
  const { head, tail, length, hash, before, after, twins, page } = value;
  // One more than the caps: a cut never falls inside a character.
  if (!isText(head, PIECE_END_MAX + 1) || !isText(tail, PIECE_END_MAX + 1)) return null;
  if (!isText(before, CONTEXT_MAX + 1) || !isText(after, CONTEXT_MAX + 1)) return null;
  if (!isCount(length) || head.length === 0 || head.length > length || tail.length > length) return null;
  if (!isHash(hash) || !isFields(page)) return null;
  const { start, length: pageLength, hash: pageHash } = page;
  if (!isCount(start) || !isCount(pageLength) || !isHash(pageHash)) return null;
  let others: TextAnchor["twins"] = null;
  if (twins !== null) {
    if (!isFields(twins) || !isCount(twins.before) || !isCount(twins.after)) return null;
    others = { before: twins.before, after: twins.after };
  }
  return {
    kind: "text",
    head,
    tail,
    length,
    hash,
    before,
    after,
    twins: others,
    page: { start, length: pageLength, hash: pageHash },
  };
}

function readBox(value: unknown): PageBox | null {
  if (!isFields(value)) return null;
  const { x, y, width, height } = value;
  if (!isNumber(x) || !isNumber(y) || !isNumber(width) || !isNumber(height) || width < 0 || height < 0) return null;
  return { x, y, width, height };
}

function readPlace(value: unknown): SelectionPlace | null {
  if (!isFields(value) || !isFields(value.view)) return null;
  const { width, height } = value.view;
  if (!isNumber(width) || !isNumber(height) || width < 0 || height < 0) return null;
  const box = readBox(value.box);
  if (!box && value.box !== null) return null;
  return { box, view: { width, height } };
}

function readSelection(value: unknown): PageSelection | null {
  if (!isFields(value)) return null;
  const { address, text, heading } = value;
  const anchor = readPageAnchor(value.anchor);
  const place = readPlace(value.place);
  if (!isText(address, PAGE_ADDRESS_MAX) || !isText(heading, SELECTION_HEADING_MAX)) return null;
  if (!isText(text, SELECTION_TEXT_MAX) || !text.trim()) return null;
  return anchor?.kind === "text" && place ? { address, text, heading, anchor, place } : null;
}

function readBlock(value: unknown): PageBlock | null {
  if (!isFields(value)) return null;
  const { path, label } = value;
  const role = BLOCK_ROLES.find((one) => one === value.role);
  if (!role || !isText(path, BLOCK_PATH_MAX) || !path || !isText(label, BLOCK_LABEL_MAX)) return null;
  return { path, role, label };
}

function readPick(value: unknown): PagePick | null {
  if (!isFields(value)) return null;
  const { kind, address, text, blocks } = value;
  const anchor = readPageAnchor(value.anchor);
  const place = readPlace(value.place);
  if (!isText(address, PAGE_ADDRESS_MAX) || !anchor || !place) return null;
  if (kind === "block" && anchor.kind === "block") {
    const block = readBlock(value);
    return block && isText(text, SELECTION_TEXT_MAX) ? { kind, address, ...block, text, anchor, place } : null;
  }
  if (kind === "area" && anchor.kind === "area") {
    if (!Array.isArray(blocks) || blocks.length > AREA_BLOCKS_MAX) return null;
    const read = (blocks as unknown[]).map(readBlock);
    return read.every((block) => block !== null) ? { kind, address, blocks: read, anchor, place } : null;
  }
  return null;
}

function readMessage(value: unknown): PageMessage | null {
  if (!isFields(value)) return null;
  switch (value.type) {
    case "ready":
      return { type: "ready" };
    case "selection": {
      if (value.selection === null) return { type: "selection", selection: null };
      const selection = readSelection(value.selection);
      return selection && { type: "selection", selection };
    }
    case "moved": {
      const place = readPlace(value.place);
      return place && { type: "moved", place };
    }
    case "marks": {
      if (!Array.isArray(value.marks) || value.marks.length > PAGE_MARKS_MAX) return null;
      if (!isText(value.address, PAGE_ADDRESS_MAX)) return null;
      const marks: { id: string; found: boolean }[] = [];
      for (const mark of value.marks as unknown[]) {
        if (!isFields(mark) || !isText(mark.id, MARK_ID_MAX) || typeof mark.found !== "boolean") return null;
        marks.push({ id: mark.id, found: mark.found });
      }
      return { type: "marks", address: value.address, marks };
    }
    case "click":
      return isText(value.id, MARK_ID_MAX) ? { type: "click", id: value.id } : null;
    case "mode":
      return typeof value.on === "boolean" ? { type: "mode", on: value.on } : null;
    case "pick": {
      const pick = readPick(value.pick);
      return pick && { type: "pick", pick };
    }
    case "pick-moved": {
      const place = readPlace(value.place);
      return place && { type: "pick-moved", place };
    }
    case "outlines": {
      const place = value.place === null ? null : readPlace(value.place);
      if (typeof value.shown !== "boolean" || (!place && value.place !== null)) return null;
      return { type: "outlines", shown: value.shown, place };
    }
    default:
      return null;
  }
}

/** The part of a picture of the page's view that `place.box` takes, in whole pixels of the view's own `size`: what
 *  Electron's `capturePage` takes, whatever the page's zoom. Null when nothing of it is in sight. */
export function pictureBox({ box, view }: SelectionPlace, size: { width: number; height: number }): PageBox | null {
  if (!box || view.width <= 0 || view.height <= 0) return null;
  const across = (at: number): number => Math.min(size.width, Math.max(0, Math.round((at * size.width) / view.width)));
  const down = (at: number): number => Math.min(size.height, Math.max(0, Math.round((at * size.height) / view.height)));
  const [x, y] = [across(box.x), down(box.y)];
  const [width, height] = [across(box.x + box.width) - x, down(box.y + box.height) - y];
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** The messages in what came from a page: the answer to `PAGE_COMMENTS_NEXT`, or a frame's `event.data`. Whatever is
 *  not one of them, in shape or in size, is left out. An id in them is the page's word: the host looks it up in its own. */
export function readPageMessages(data: unknown): PageMessage[] {
  if (!isFields(data) || !Array.isArray(data.pomadeComments)) return [];
  return (data.pomadeComments as unknown[]).slice(0, DELIVERY_MAX).flatMap((message) => readMessage(message) ?? []);
}
