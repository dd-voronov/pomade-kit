// The page's text as the anchors see it (../anchor.ts), and the way between it and the document's nodes.

import { PAGE_EDGE, PageText, type Span } from "../anchor.js";

/** Elements whose text is no text of the page. Hidden text counts: a section that is folded or on another tab is
 *  still in the page. */
const NOT_TEXT = new Set(["script", "style", "noscript", "template", "textarea", "select", "title", "iframe"]);

const spaceless = (text: string): string => text.replace(/\s+/g, "");
// Half a character does not survive the way to the host and back.
const whole = (text: string): string => text.replace(/\p{Cs}/gu, "\ufffd");

export class TextMap {
  readonly page: PageText;
  private readonly nodes: Text[] = [];
  /** Where each node's text starts in the page's. */
  private readonly starts: number[] = [];

  constructor(document: Document) {
    const parts = [PAGE_EDGE];
    let length = PAGE_EDGE.length;
    // A document is empty while it is being written anew.
    const root = (document.body as HTMLElement | null) ?? (document.documentElement as HTMLElement | null);
    if (root) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
        node.nodeType === Node.TEXT_NODE
          ? NodeFilter.FILTER_ACCEPT
          : NOT_TEXT.has((node as Element).localName)
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_SKIP,
      );
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const text = spaceless(whole(node.data));
        if (!text) continue;
        this.nodes.push(node);
        this.starts.push(length);
        parts.push(text);
        length += text.length;
      }
    }
    parts.push(PAGE_EDGE);
    this.page = new PageText(parts.join(""));
  }

  /** The text inside a range; null when it holds none. */
  spanOf(range: Range): Span | null {
    const first = this.firstNode((node) => range.comparePoint(node, node.length) >= 0);
    const last = this.firstNode((node) => range.comparePoint(node, 0) > 0) - 1;
    const from = this.nodes[first];
    const to = this.nodes[last];
    if (!from || !to) return null;
    const start = this.offsetOf(first, from === range.startContainer ? range.startOffset : 0);
    const end = this.offsetOf(last, to === range.endContainer ? range.endOffset : to.length);
    return start < end ? { start, end } : null;
  }

  /** The text inside an element; empty, at the place where it would be, when it holds none. */
  spanIn(element: Element): Span {
    const place = (node: Text): number => element.compareDocumentPosition(node);
    const first = this.firstNode((node) => (place(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    const next = this.firstNode(
      (node) =>
        (place(node) & (Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY)) ===
        Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const end = this.page.text.length - PAGE_EDGE.length;
    return { start: this.starts[first] ?? end, end: this.starts[next] ?? end };
  }

  /** The nodes' part of a span: from its first character to its last, white space around it left out. */
  rangeOf({ start, end }: Span): StaticRange {
    const from = this.pointOf(start);
    const to = this.pointOf(end - 1);
    return new StaticRange({
      startContainer: from.node,
      startOffset: from.offset,
      endContainer: to.node,
      endOffset: to.offset + 1,
    });
  }

  /** The lines a span is drawn in, node by node. Only text: no boxes of the elements it covers. */
  *linesOf(span: Span): Generator<{ node: Text; line: DOMRect }> {
    const ends = this.rangeOf(span);
    const last = this.nodeAt(span.end - 1);
    for (let i = this.nodeAt(span.start); i <= last; i++) {
      const node = this.nodes[i];
      if (!node) return;
      const range = document.createRange();
      range.setStart(node, node === ends.startContainer ? ends.startOffset : 0);
      range.setEnd(node, node === ends.endContainer ? ends.endOffset : node.length);
      for (const line of range.getClientRects()) yield { node, line };
    }
  }

  /** The first node, in the document's order, from which on `is` holds. */
  private firstNode(is: (node: Text) => boolean): number {
    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const node = this.nodes[middle];
      if (node && is(node)) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  private offsetOf(index: number, offset: number): number {
    return (this.starts[index] ?? 0) + spaceless(this.nodes[index]?.data.slice(0, offset) ?? "").length;
  }

  private nodeAt(offset: number): number {
    let low = 0;
    let high = this.starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.starts[middle] ?? 0) <= offset) low = middle + 1;
      else high = middle;
    }
    return low - 1;
  }

  /** The node and the place in it of one character of the page's text. */
  private pointOf(at: number): { node: Text; offset: number } {
    const index = this.nodeAt(at);
    const node = this.nodes[index];
    if (!node) throw new RangeError(`No text at ${at}`);
    let left = at - (this.starts[index] ?? 0);
    let offset = 0;
    for (; offset < node.length; offset++) if (!/\s/.test(node.data[offset] ?? "") && left-- === 0) break;
    return { node, offset };
  }
}
