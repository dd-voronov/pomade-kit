// What the script in a page and its host say to each other. The page's side is untrusted: a host reads it
// only through `readPageMessages`, and an anchor it kept through `readPageAnchor`.

import { CONTEXT_MAX, PIECE_END_MAX, type TextAnchor } from "./anchor.js";

/** Where a comment belongs in a page. Told apart by `kind`; a host stores it and hands it back as it is. */
export type PageAnchor = TextAnchor;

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
  /** Remove the marks and the script. */
  | { type: "stop" };

/** A rectangle in the page's CSS pixels, from the top left of the page's view. */
export interface PageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the selection is. */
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
  anchor: PageAnchor;
  place: SelectionPlace;
}

/** What the script tells the host. */
export type PageMessage =
  /** The script runs and has no marks yet, or a second injection found it running. */
  | { type: "ready" }
  /** The text the person has selected, once they are done selecting; null when it goes away. */
  | { type: "selection"; selection: PageSelection | null }
  /** The selection is the same and its place is another. */
  | { type: "moved"; place: SelectionPlace }
  /** For each mark, whether its text is in the page: after the host's `marks`, and when it changes. `address` is the
   *  page's when it was read: a single-page app changes it under the marks of the page before. */
  | { type: "marks"; address: string; marks: { id: string; found: boolean }[] }
  /** A mark was clicked. The click reached the page too. */
  | { type: "click"; id: string };

export const SELECTION_TEXT_MAX = 30_000;
export const SELECTION_HEADING_MAX = 1000;
/** An address is cut here. */
export const PAGE_ADDRESS_MAX = 4000;
/** The most marks one page has, and the longest id of one. */
export const PAGE_MARKS_MAX = 1000;
export const MARK_ID_MAX = 200;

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

/** An anchor from outside (the page, a file) with nothing in it but its fields; null when it is none. */
export function readPageAnchor(value: unknown): PageAnchor | null {
  if (!isFields(value) || value.kind !== "text") return null;
  const { head, tail, length, hash, before, after, twins, page } = value;
  // One more than the caps: a cut never falls inside a character.
  if (!isText(head, PIECE_END_MAX + 1) || !isText(tail, PIECE_END_MAX + 1)) return null;
  if (!isText(before, CONTEXT_MAX + 1) || !isText(after, CONTEXT_MAX + 1)) return null;
  if (!isCount(length) || head.length === 0 || head.length > length || tail.length > length) return null;
  if (!isHash(hash) || !isFields(page)) return null;
  const { start, length: pageLength, hash: pageHash } = page;
  if (!isCount(start) || !isCount(pageLength) || !isHash(pageHash)) return null;
  let others: PageAnchor["twins"] = null;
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
  return anchor && place ? { address, text, heading, anchor, place } : null;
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
    default:
      return null;
  }
}

/** The messages in what came from a page: the answer to `PAGE_COMMENTS_NEXT`, or a frame's `event.data`. Whatever is
 *  not one of them, in shape or in size, is left out. An id in them is the page's word: the host looks it up in its own. */
export function readPageMessages(data: unknown): PageMessage[] {
  if (!isFields(data) || !Array.isArray(data.pomadeComments)) return [];
  return (data.pomadeComments as unknown[]).slice(0, DELIVERY_MAX).flatMap((message) => readMessage(message) ?? []);
}
