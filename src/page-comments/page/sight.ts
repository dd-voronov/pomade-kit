// What of a page is in sight, and bringing a part of it there.

import type { PageBox } from "../messages.js";

function parentOf(element: Element): Element | null {
  const root = element.getRootNode();
  return element.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
}

/** The elements that cut off or scroll what `inner` holds, from the inside out. The page's own scrolling is not
 *  among them: html and body hand theirs to the view. */
function* clippers(inner: Element | null): Generator<Element> {
  for (let at = inner; at && at !== document.body && at !== document.documentElement; at = parentOf(at)) {
    const { overflowX, overflowY, position } = getComputedStyle(at);
    if (overflowX !== "visible" || overflowY !== "visible") yield at;
    if (position === "fixed") return;
  }
}

interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The size of the page's view without its scroll bars, and of the whole page. A page without a doctype says it of its
 *  body. */
export function pageSize(): { clientWidth: number; clientHeight: number; scrollHeight: number } {
  return document.scrollingElement ?? document.documentElement;
}

const view = (): Edges => ({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });

/** The part of `box`, a rectangle inside the element, that is in sight; with `isAnywhere`, that would be if the page
 *  were scrolled to it. */
export function inSight(box: DOMRect, inside: Element | null, isAnywhere = false): PageBox | null {
  let { left, top, right, bottom } = box;
  const clip = (by: Edges): void => {
    left = Math.max(left, by.left);
    top = Math.max(top, by.top);
    right = Math.min(right, by.right);
    bottom = Math.min(bottom, by.bottom);
  };
  if (!isAnywhere) clip(view());
  for (const element of clippers(inside)) clip(element.getBoundingClientRect());
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

/** What scrolls when the wheel turns over `inside`; null when that is the page itself. */
export function scrollerOf(inside: Element | null, deltaX: number, deltaY: number): Element | null {
  const canScroll = (at: number, size: number, whole: number, by: number): boolean =>
    by !== 0 && (by < 0 ? at > 0 : at + size < whole - 1);
  for (const element of clippers(inside)) {
    const { overflowX, overflowY } = getComputedStyle(element);
    const { scrollLeft, clientWidth, scrollWidth, scrollTop, clientHeight, scrollHeight } = element;
    if (/auto|scroll/.test(overflowY) && canScroll(scrollTop, clientHeight, scrollHeight, deltaY)) return element;
    if (/auto|scroll/.test(overflowX) && canScroll(scrollLeft, clientWidth, scrollWidth, deltaX)) return element;
  }
  return null;
}

/** Scrolls everything around `inside` until the box that `read` measures is in sight: to the middle where it was out
 *  of sight, not at all where it was in it. Of one that does not fit, the beginning. */
export function scrollToSight(inside: Element, read: () => DOMRect | undefined): void {
  const by = (from: number, to: number, start: number, end: number): number => {
    if ((from >= start && to <= end) || (from <= start && to >= end)) return 0;
    return to - from > end - start ? from - start : (from + to) / 2 - (start + end) / 2;
  };
  const scroll = (element: Element, frame: Edges): void => {
    const line = read();
    if (!line) return;
    const left = by(line.left, line.right, frame.left, frame.right);
    const top = by(line.top, line.bottom, frame.top, frame.bottom);
    // At once: the next one out is measured after it.
    if (left || top) element.scrollBy({ left, top, behavior: "instant" });
  };
  for (const element of clippers(inside)) scroll(element, element.getBoundingClientRect());
  scroll(document.scrollingElement ?? document.documentElement, view());
}
