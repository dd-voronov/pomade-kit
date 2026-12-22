// The block anchor: what is kept of a block of a page (a section, a chart, a button) so that the same block is found
// again after a reload. Pure logic over the page's text and what the script in the page (./page/) reads of each
// element.
//
// A comment on a block often asks for a change inside it, so a block may be found with other content: by its id, by a
// name that only it has, or by standing between the same neighbours. What does not settle which block it was is "not
// found": an outline around another block is worse than none.

import { findText, hashOf, isPieceAt, shapeOf, textAnchor, type PageText, type Span, type TextAnchor } from "./anchor.js";

/** What is known of an element. The page's text in it is a span of the page's, empty where it holds none. */
export interface BlockFacts {
  span: Span;
  /** Its id; "" for none. */
  id: string;
  /** What names it apart from its text: a heading in it, a label, alternative text; "" for none. */
  name: string;
  /** What a picture, a video or a frame shows; "" for others. */
  media: string;
  /** Its way down from the root, by tags and numbers. */
  place: string;
  /** Whether no sibling has its tag: it is no row or card of many. */
  alone: boolean;
}

/** The place of a block in a page. Its strings are hashes but for `tag` and those of `text`. */
export interface BlockAnchor {
  kind: "block";
  tag: string;
  /** Its id, its name and what it shows; "" for each that did not tell it from every other element of its tag. */
  id: string;
  label: string;
  media: string;
  /** Its way down from the root, and the page's text right before and after it. */
  place: string;
  around: string;
  /** The same for the few characters next to it. */
  near: string;
  /** Its text without the digits, and the whole page's: where only numbers changed, all is where it was. */
  shape: string;
  page: string;
  /** How many elements of its tag stood between the same two characters of the page's text, itself included. */
  beside: number;
  alone: boolean;
  /** Whether no other element of its tag had its text. */
  once: boolean;
  /** Its text; null for a block without any. */
  text: TextAnchor | null;
}

/** How much of the page's text on each side makes `around`, and `near`. */
const AROUND = 32;
const NEAR = 8;
/** A text shorter than this is found by what is around it, also when it occurs once. */
const SHORT_TEXT = 8;
/** Graphics: their words are numbers on axes, and change with the data. */
const GRAPHICS = new Set(["svg", "canvas"]);

const maybeHash = (text: string): string => (text ? hashOf(text) : "");
/** One that counts (`row-3`, `:r7:`) belongs to another element once something before it goes. */
const tellingId = ({ id }: BlockFacts): string => (/\d/.test(id) ? "" : maybeHash(id));
/** So does a name that is only a number. */
const tellingName = ({ name }: BlockFacts): string => (/\p{L}{2}/u.test(name) ? hashOf(name) : "");
const showing = ({ media }: BlockFacts): string => maybeHash(media);

const textOf = (page: PageText, { start, end }: Span): string => page.text.slice(start, end);
const sameSpan = (a: Span, b: Span): boolean => a.start === b.start && a.end === b.end;
const besides = (span: Span, all: readonly BlockFacts[]): number => all.filter((one) => sameSpan(one.span, span)).length;

function aroundOf(page: PageText, { start, end }: Span, length = AROUND): string {
  // White space parts the two: the page's text holds none.
  return hashOf(`${page.text.slice(Math.max(0, start - length), start)} ${page.text.slice(end, end + length)}`);
}

/** The anchor of `facts`, one of `all`: the page's elements with this tag, in the page's order. */
export function blockAnchor(page: PageText, tag: string, facts: BlockFacts, all: readonly BlockFacts[]): BlockAnchor {
  const only = (tell: (one: BlockFacts) => string): string => {
    const told = tell(facts);
    return told && all.every((one) => one === facts || tell(one) !== told) ? told : "";
  };
  const { span } = facts;
  const length = span.end - span.start;
  const words = textOf(page, span);
  return {
    kind: "block",
    tag,
    id: only(tellingId),
    label: only(tellingName),
    media: only(showing),
    place: hashOf(facts.place),
    around: aroundOf(page, span),
    near: aroundOf(page, span, NEAR),
    shape: shapeOf(words),
    page: page.shape,
    beside: besides(span, all),
    alone: facts.alone,
    once: all.every(
      (one) => sameSpan(one.span, span) || one.span.end - one.span.start !== length || textOf(page, one.span) !== words,
    ),
    text: length > 0 ? textAnchor(page, span) : null,
  };
}

/** Whether the element that had the anchor before still is the block. A framework may have given it other content. */
export function isStillBlock(page: PageText, anchor: BlockAnchor, facts: BlockFacts): boolean {
  const { span } = facts;
  if (!anchor.text && span.start === span.end) return anchor.media === "" || anchor.media === showing(facts);
  if (anchor.text && span.end - span.start === anchor.text.length && isPieceAt(page.text, anchor.text, span.start)) return true;
  // A number in it changed: a clock, a counter.
  return shapeOf(textOf(page, span)) === anchor.shape && aroundOf(page, span) === anchor.around;
}

/** Which of `all`, the page's elements with the anchor's tag in the page's order, is its block; null when it is gone
 *  or not certain. */
export function findBlock(page: PageText, anchor: BlockAnchor, all: readonly BlockFacts[]): BlockFacts | null {
  const { text } = anchor;
  const isPlace = (one: BlockFacts): boolean => hashOf(one.place) === anchor.place;
  /** The one element that is told by this, if one is. */
  const only = (told: string, tell: (one: BlockFacts) => string): BlockFacts | undefined => {
    const [one, another] = told ? all.filter((facts) => tell(facts) === told) : [];
    return another ? undefined : one;
  };

  const byId = only(anchor.id, tellingId);
  if (byId) return byId;

  if (text) {
    const same = all.filter(({ span }) => span.end - span.start === text.length && isPieceAt(page.text, text, span.start));
    const [first] = same;
    if (first) {
      // Elements of one tag right inside each other hold the same text: the one in its place, else the outer one.
      const among = (span: Span): BlockFacts | undefined => {
        const nested = same.filter((one) => sameSpan(one.span, span));
        return nested.find(isPlace) ?? nested[0];
      };
      if (anchor.once && text.length >= SHORT_TEXT && same.every(({ span }) => sameSpan(span, first.span)))
        return among(first.span) ?? null;
      const span = findText(page, text);
      const found = span && among(span);
      if (found) return found;
    }
  }

  const byName = only(anchor.label, tellingName) ?? only(anchor.media, showing);
  if (byName) return byName;

  // Where only numbers changed, a clock may run right by it, and no block came or went.
  const around = all.filter(({ span }) => aroundOf(page, span) === anchor.around);
  const isNumbers = around.length === 0 && page.shape === anchor.page;
  const between = isNumbers ? all.filter(({ span }) => aroundOf(page, span, NEAR) === anchor.near) : around;
  const inPlace = between.find(isPlace);
  // In a long list of the same cards, many stand between the same words.
  if (!inPlace || between.length !== anchor.beside || between.some(({ span }) => !sameSpan(span, inPlace.span))) return null;
  if (isNumbers) return inPlace;
  if (GRAPHICS.has(anchor.tag) || (!text && inPlace.span.start === inPlace.span.end)) return inPlace;
  return text && anchor.alone && inPlace.alone && isMostly(text, textOf(page, inPlace.span)) ? inPlace : null;
}

/** Whether a text begins and ends as the anchor's does, for at least half of the longer of the two. */
function isMostly({ head, tail, length }: TextAnchor, now: string): boolean {
  const most = Math.min(length, now.length);
  let start = 0;
  while (start < Math.min(head.length, most) && head[start] === now[start]) start++;
  let end = 0;
  while (end < Math.min(tail.length, most - start) && tail[tail.length - 1 - end] === now[now.length - 1 - end]) end++;
  return start + end >= Math.min(Math.max(length, now.length), head.length + tail.length) / 2;
}
