// The script's logic: watches the selection, finds and draws the marks. It knows its host only as `send` and
// `receive` (./main.ts connects them).

import { findText, textAnchor, type Span } from "../anchor.js";
import {
  PAGE_ADDRESS_MAX,
  SELECTION_HEADING_MAX,
  SELECTION_TEXT_MAX,
  type HostMessage,
  type PageMark,
  type PageMessage,
  type PageSelection,
  type SelectionPlace,
} from "../messages.js";
import { headingAbove } from "./heading.js";
import { Painter } from "./paint.js";
import { inSight, scrollToSight } from "./sight.js";
import { TextMap } from "./text-map.js";

/** How long a selection made without the mouse rests before it counts as made. */
const SETTLE_MS = 150;
/** The wait between two readings of a page that changes, in times the last one took: a page that never rests spends
 *  a tenth of its time on them at most. */
const REREAD_COSTS = 10;
/** A page out of sight draws no frame to read it before; it is read after this long. */
const NO_FRAME_MS = 250;
/** How often the script checks that the page has not dropped its listeners or marks: `document.write` does. */
const CHECK_MS = 1000;
/** macOS selects the word under the pointer as a menu opens, this long after the press at most. */
const MENU_WORD_MS = 500;

const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\ud800-\udbff]$/, "");
const elementOf = (node: Node): Element | null => (node instanceof Element ? node : node.parentElement);
const address = (): string => cut(location.href, PAGE_ADDRESS_MAX);

/** A selection's two ends, to tell whether it is still the same one. */
type Ends = [Node | null, number, Node | null, number];

export class Comments {
  private readonly painter = new Painter();
  private readonly observer = new MutationObserver(() => this.changed());
  private readonly checking: ReturnType<typeof setInterval>;
  /** The page's text; null once the page has changed. */
  private map: TextMap | null = null;
  private root: Element | null = null;
  private rereading: ReturnType<typeof setTimeout> | undefined;
  private rereadingFrame = 0;
  private restUntil = 0;

  private marks: PageMark[] = [];
  private places = new Map<string, Span>();
  /** What the host was last told of the marks. */
  private told = "";

  /** The selection the host knows of, its range in the page, and its place as last told. */
  private selected: { said: string; range: Range; place: string } | null = null;
  private settling: ReturnType<typeof setTimeout> | undefined;
  private pressed = false;
  private menuAt = -Infinity;
  private menuWord: Ends | null = null;
  private frame = 0;

  constructor(private readonly send: (message: PageMessage) => void) {
    this.listen();
    this.checking = setInterval(() => this.check(), CHECK_MS);
    this.greet();
  }

  /** Says that the script runs, and what is selected: to a host that has just come. */
  greet(): void {
    this.send({ type: "ready" });
    this.selected = null;
    this.readSelection();
  }

  receive(message: HostMessage): void {
    switch (message.type) {
      case "marks":
        this.marks = message.marks;
        this.told = "";
        this.readMarks();
        break;
      case "reveal":
        this.reveal(message.id);
        break;
      case "stop":
        this.stop();
        break;
    }
  }

  private listen(): void {
    // Adding a listener that is there already changes nothing.
    addEventListener("pointerdown", this.onPointer, true);
    addEventListener("pointermove", this.onPointer, true);
    addEventListener("pointerup", this.onPointer, true);
    addEventListener("pointercancel", this.onPointer, true);
    addEventListener("click", this.onClick, true);
    addEventListener("contextmenu", this.onMenu, true);
    document.addEventListener("selectionchange", this.onSelection, true);
    this.observer.observe(document, { childList: true, characterData: true, subtree: true });
    this.root = document.documentElement;
  }

  private stop(): void {
    removeEventListener("pointerdown", this.onPointer, true);
    removeEventListener("pointermove", this.onPointer, true);
    removeEventListener("pointerup", this.onPointer, true);
    removeEventListener("pointercancel", this.onPointer, true);
    removeEventListener("click", this.onClick, true);
    removeEventListener("contextmenu", this.onMenu, true);
    document.removeEventListener("selectionchange", this.onSelection, true);
    this.observer.disconnect();
    clearInterval(this.checking);
    clearTimeout(this.rereading);
    cancelAnimationFrame(this.rereadingFrame);
    clearTimeout(this.settling);
    cancelAnimationFrame(this.frame);
    this.painter.draw([]);
  }

  private check(): void {
    if (this.root !== document.documentElement) this.changed();
    this.listen();
    if (!this.painter.intact) this.draw();
  }

  // ── The page's text ──

  private read(): TextMap {
    return (this.map ??= new TextMap(document));
  }

  private changed(): void {
    this.map = null;
    if (this.rereading !== undefined || (this.marks.length === 0 && !this.selected)) return;
    // Not put off by the next change: a page that never rests is read too.
    const rest = this.restUntil - performance.now();
    if (rest > 0) {
      this.rereading = setTimeout(this.reread, rest);
      return;
    }
    // Before the change is painted, so that a mark does not blink when its text is drawn again.
    this.rereading = setTimeout(this.reread, NO_FRAME_MS);
    this.rereadingFrame = requestAnimationFrame(this.reread);
  }

  private readonly reread = (): void => {
    clearTimeout(this.rereading);
    cancelAnimationFrame(this.rereadingFrame);
    this.rereading = undefined;
    const began = performance.now();
    if (this.marks.length > 0) this.readMarks();
    if (this.selected) this.readSelection();
    const ended = performance.now();
    this.restUntil = ended + (ended - began) * REREAD_COSTS;
  };

  // ── The marks ──

  private readMarks(): void {
    this.places.clear();
    if (this.marks.length > 0) {
      const { page } = this.read();
      for (const { id, anchor } of this.marks) {
        const place = findText(page, anchor);
        if (place) this.places.set(id, place);
      }
    }
    this.draw();
    const report = { address: address(), marks: this.marks.map(({ id }) => ({ id, found: this.places.has(id) })) };
    const said = JSON.stringify(report);
    if (said === this.told) return;
    this.told = said;
    this.send({ type: "marks", ...report });
  }

  private draw(): void {
    const map = this.map;
    // The page has just changed: the reading that is due draws them.
    if (!map && this.places.size > 0) return;
    this.painter.draw(
      this.marks.flatMap(({ id, look }) => {
        const place = this.places.get(id);
        return map && place ? [{ look, range: map.rangeOf(place) }] : [];
      }),
    );
  }

  private readonly onClick = (event: MouseEvent): void => {
    // The page's own clicks are nobody's, and the end of a selection is no click on a mark.
    if (!event.isTrusted || event.button !== 0 || getSelection()?.isCollapsed === false) return;
    const id = this.markAt(event.clientX, event.clientY, event.composedPath()[0]);
    if (id !== null) this.send({ type: "click", id });
  };

  /** The mark at a point of the view, the shortest where several overlap. */
  private markAt(x: number, y: number, target: EventTarget | undefined): string | null {
    if (this.places.size === 0 || !(target instanceof Node)) return null;
    // The press itself may have changed the page.
    if (!this.map) this.readMarks();
    const map = this.read();
    let best: { id: string; length: number } | null = null;
    for (const [id, place] of this.places) {
      const length = place.end - place.start;
      if (best && best.length <= length) continue;
      for (const { node, line } of map.linesOf(place)) {
        if (x < line.left || x > line.right || y < line.top || y > line.bottom) continue;
        // Something else may lie over the text.
        if (!target.contains(node)) continue;
        best = { id, length };
        break;
      }
    }
    return best?.id ?? null;
  }

  private reveal(id: string): void {
    if (!this.map) this.readMarks();
    const place = this.places.get(id);
    if (!place) return;
    const map = this.read();
    const around = map.rangeOf(place).startContainer.parentElement;
    if (!around) return;
    scrollToSight(around, () => {
      for (const { line } of map.linesOf(place)) return line;
      return undefined;
    });
  }

  // ── The selection ──

  private readonly onPointer = (event: PointerEvent): void => {
    if (!event.isTrusted) return;
    if (event.type === "pointerdown") {
      if (event.button === 2 || event.ctrlKey) this.menuAt = event.timeStamp;
      else this.pressed = true;
      return;
    }
    // A move with no button down: the release was outside, or the page kept it.
    if (!this.pressed || (event.type === "pointermove" && event.buttons !== 0)) return;
    this.pressed = false;
    this.settle(0);
  };

  private readonly onMenu = (event: MouseEvent): void => {
    if (event.isTrusted) this.menuAt = event.timeStamp;
  };

  private readonly onSelection = (event: Event): void => {
    if (event.timeStamp - this.menuAt < MENU_WORD_MS) this.menuWord = ends();
    if (getSelection()?.isCollapsed !== false) this.settle(0);
    else if (!this.pressed) this.settle(SETTLE_MS);
  };

  private settle(wait: number): void {
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.readSelection(), wait);
  }

  private readSelection(): void {
    const now = this.pageSelection();
    if (!now) {
      if (this.selected) this.send({ type: "selection", selection: null });
      this.selected = null;
      return;
    }
    const { selection, range } = now;
    // The rest of the page and the selection's place may change while it is the same selection.
    const said = JSON.stringify({ ...selection, place: null, anchor: { ...selection.anchor, page: null } });
    if (this.selected?.said === said) {
      this.selected.range = range;
      return;
    }
    this.selected = { said, range, place: JSON.stringify(selection.place) };
    this.send({ type: "selection", selection });
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.follow);
  }

  private pageSelection(): { selection: PageSelection; range: Range } | null {
    const selection = getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const word = this.menuWord;
    if (word && ends().every((end, i) => end === word[i])) return null;
    const map = this.read();
    const span = map.spanOf(selection.getRangeAt(0));
    if (!span) return null;
    // The words only: a triple click selects up to the next paragraph.
    const text = cut(selection.toString().trimEnd().replace(/^[\r\n]+/, ""), SELECTION_TEXT_MAX);
    if (!text) return null;
    const words = map.rangeOf(span);
    const range = document.createRange();
    range.setStart(words.startContainer, words.startOffset);
    range.setEnd(words.endContainer, words.endOffset);
    return {
      range,
      selection: {
        address: address(),
        text,
        heading: cut(headingAbove(words.startContainer), SELECTION_HEADING_MAX),
        anchor: textAnchor(map.page, span),
        place: placeOf(range),
      },
    };
  }

  /** Runs with every frame the page draws while text is selected: scrolling, a new size and a page that moves its
   *  parts all end here. */
  private readonly follow = (): void => {
    if (!this.selected) return;
    const place = placeOf(this.selected.range);
    const said = JSON.stringify(place);
    if (said !== this.selected.place) {
      this.selected.place = said;
      this.send({ type: "moved", place });
    }
    this.frame = requestAnimationFrame(this.follow);
  };
}

function ends(): Ends {
  const selection = getSelection();
  return [
    selection?.anchorNode ?? null,
    selection?.anchorOffset ?? 0,
    selection?.focusNode ?? null,
    selection?.focusOffset ?? 0,
  ];
}

function placeOf(range: Range): SelectionPlace {
  return {
    box: inSight(range.getBoundingClientRect(), elementOf(range.commonAncestorContainer)),
    view: { width: innerWidth, height: innerHeight },
  };
}
