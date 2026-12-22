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

const view = (): Edges => ({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });

/** The part of `box`, a rectangle inside the element, that is in sight. */
export function inSight(box: DOMRect, inside: Element | null): PageBox | null {
  let { left, top, right, bottom } = box;
  const clip = (by: Edges): void => {
    left = Math.max(left, by.left);
    top = Math.max(top, by.top);
    right = Math.min(right, by.right);
    bottom = Math.min(bottom, by.bottom);
  };
  clip(view());
  for (const element of clippers(inside)) clip(element.getBoundingClientRect());
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

/** Scrolls everything around `inside` until the line that `read` measures is in sight: to the middle where it was out
 *  of sight, not at all where it was in it. */
export function scrollToSight(inside: Element, read: () => DOMRect | undefined): void {
  const by = (from: number, to: number, start: number, end: number): number =>
    from >= start && to <= end ? 0 : (from + to) / 2 - (start + end) / 2;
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
