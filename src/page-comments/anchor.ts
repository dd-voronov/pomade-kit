// The text anchor: what is kept of a piece of a page's text so that the same piece is found again after
// a reload. Pure string logic; the script in the page (./page/) feeds it.
//
// The page's text is compared without its white space, so an html file that was reformatted, or words that
// moved into a <strong>, stay the same text. A piece is found by its own words and, where the same words
// occur or occurred several times, by the words around it. What does not settle which piece it was is
// "not found": a mark in the wrong place is worse than none.

/** The place of a piece of text in a page. All its strings are the page's text without white space. */
export interface TextAnchor {
  kind: "text";
  /** The first characters of the piece, all of them when it is short. */
  head: string;
  /** Its last characters. */
  tail: string;
  /** Its length, and the hash of all of it: a change in the middle of a long piece is a change. */
  length: number;
  hash: string;
  /** What stands before and after it, long enough that no other occurrence of the piece had the same. */
  before: string;
  after: string;
  /** How many characters of the surroundings on each side the most similar other occurrence of the piece shared;
   *  null when the piece occurred once. */
  twins: { before: number; after: number } | null;
  /** The whole page: when it has not changed, the piece is where it was. */
  page: { start: number; length: number; hash: string };
}

/** The longest `head` and `tail`. */
export const PIECE_END_MAX = 256;
/** The longest `before` and `after`. */
export const CONTEXT_MAX = 512;
/** The shortest `before` and `after`, about three words. */
const CONTEXT_MIN = 16;
/** By how much they go beyond what another occurrence shares, so that a small edit there makes no twin equal. */
const CONTEXT_MARGIN = 8;
/** A piece this long that occurred once and occurs once is the same piece, whatever is around it. */
const LONG_PIECE = 32;
/** With more occurrences than this, none can be told apart in reasonable time. */
const OCCURRENCES_MAX = 5000;

/** Marks both ends of the page's text, so that "nothing stands before it" is a surrounding like any other.
 *  White space, so the text itself never holds it. */
export const PAGE_EDGE = "\n";

/** A piece of a page's text: from `start` up to `end`. */
export interface Span {
  start: number;
  end: number;
}

/** A page's text without white space, between two `PAGE_EDGE`s. */
export class PageText {
  private hashed: string | undefined;
  private shaped: string | undefined;

  constructor(readonly text: string) {}

  get hash(): string {
    return (this.hashed ??= hashOf(this.text));
  }

  /** The same for the text without its digits: on a page where only clocks and counters run, it stays. */
  get shape(): string {
    return (this.shaped ??= shapeOf(this.text));
  }
}

/** cyrb53, a 53-bit string hash (public domain, bryc): it tells texts apart, it protects nothing. */
export function hashOf(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The hash of a text without its digits. */
export const shapeOf = (text: string): string => hashOf(text.replace(/\d+/g, ""));

/** Whether `at` lies between the two halves of one character. A half does not survive being stored. */
function inCharacter(text: string, at: number): boolean {
  const before = text.charCodeAt(at - 1);
  const after = text.charCodeAt(at);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

const backward = (text: string, at: number): number => (inCharacter(text, at) ? at - 1 : at);
const forward = (text: string, at: number): number => (inCharacter(text, at) ? at + 1 : at);

/** How many characters before `i` in `a` equal those before `j` in `b`. */
function sharedBefore(a: string, i: number, b: string, j: number): number {
  let n = 0;
  while (n < CONTEXT_MAX && n < i && n < j && a[i - 1 - n] === b[j - 1 - n]) n++;
  return n;
}

/** How many characters from `i` on in `a` equal those from `j` on in `b`. */
function sharedAfter(a: string, i: number, b: string, j: number): number {
  let n = 0;
  while (n < CONTEXT_MAX && i + n < a.length && j + n < b.length && a[i + n] === b[j + n]) n++;
  return n;
}

function contextLength(twin: number): number {
  return Math.min(CONTEXT_MAX, Math.max(CONTEXT_MIN, twin + CONTEXT_MARGIN));
}

/** The anchor of a piece of the page's text. The span lies between the two `PAGE_EDGE`s and is not empty. */
export function textAnchor(page: PageText, span: Span): TextAnchor {
  const { text } = page;
  const start = backward(text, span.start);
  const end = forward(text, span.end);
  const piece = text.slice(start, end);

  let twins = null as TextAnchor["twins"];
  let tried = 0;
  for (let at = text.indexOf(piece); at !== -1; at = text.indexOf(piece, at + 1)) {
    if (at === start) continue;
    if (++tried > OCCURRENCES_MAX) {
      twins = { before: CONTEXT_MAX, after: CONTEXT_MAX };
      break;
    }
    twins = {
      before: Math.max(twins?.before ?? 0, sharedBefore(text, start, text, at)),
      after: Math.max(twins?.after ?? 0, sharedAfter(text, end, text, at + piece.length)),
    };
  }

  const from = Math.max(0, start - contextLength(twins?.before ?? 0));
  const to = Math.min(text.length, end + contextLength(twins?.after ?? 0));
  return {
    kind: "text",
    head: piece.slice(0, forward(piece, PIECE_END_MAX)),
    tail: piece.slice(backward(piece, Math.max(0, piece.length - PIECE_END_MAX))),
    length: piece.length,
    hash: hashOf(piece),
    before: text.slice(backward(text, from), start),
    after: text.slice(end, forward(text, to)),
    twins,
    page: { start, length: text.length, hash: page.hash },
  };
}

/** Whether the anchor's piece stands at `at`. */
export function isPieceAt(text: string, { head, tail, length, hash }: TextAnchor, at: number): boolean {
  return text.startsWith(head, at) && text.endsWith(tail, at + length) && hashOf(text.slice(at, at + length)) === hash;
}

/** Where the anchor's piece is in the page's text now; null when it is gone, changed, or not certain. */
export function findText(page: PageText, anchor: TextAnchor): Span | null {
  const { text } = page;
  const { head, length, before, after, twins } = anchor;
  const isPiece = (at: number): boolean => isPieceAt(text, anchor, at);
  const spanAt = (start: number): Span => ({ start, end: start + length });

  if (text.length === anchor.page.length && page.hash === anchor.page.hash && isPiece(anchor.page.start))
    return spanAt(anchor.page.start);

  const all: number[] = [];
  let tried = 0;
  for (let at = text.indexOf(head); at !== -1; at = text.indexOf(head, at + 1)) {
    if (++tried > OCCURRENCES_MAX) return null;
    if (isPiece(at)) all.push(at);
  }
  if (!twins && length >= LONG_PIECE && all.length === 1 && all[0] !== undefined) return spanAt(all[0]);

  const whole: number[] = []; // the same surroundings on both sides
  const half: number[] = []; // on one side, and enough of the other
  for (const at of all) {
    const full = { before: text.endsWith(before, at), after: text.startsWith(after, at + length) };
    if (twins) {
      // When the piece itself is removed, a twin beside it gets its surroundings on one side. So each side has to
      // show more than any twin had, unless the twins had all that is kept of it.
      const own = {
        before: sharedBefore(before, before.length, text, at) > twins.before,
        after: sharedAfter(after, 0, text, at + length) > twins.after,
      };
      if (!(own.before || own.after) || !(own.before || full.before) || !(own.after || full.after)) continue;
    }
    if (full.before && full.after) whole.push(at);
    else if (full.before || full.after) half.push(at);
  }
  const likely = whole.length > 0 ? whole : half;
  return likely.length === 1 && likely[0] !== undefined ? spanAt(likely[0]) : null;
}
