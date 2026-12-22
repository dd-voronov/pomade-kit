// The script's logic: watches the selection, finds and draws the marks, and runs comment mode (./mode.ts). It knows
// its host only as `send` and `receive` (./main.ts connects them).

import { findText, textAnchor, type Span } from "../anchor.js";
import {
  MENU_WORD_MS,
  PAGE_ADDRESS_MAX,
  SELECTION_HEADING_MAX,
  SELECTION_TEXT_MAX,
  type AreaAnchor,
  type HostMessage,
  type PageBox,
  type PageMark,
  type PageMessage,
  type PageSelection,
  type SelectionPlace,
} from "../messages.js";
import type { BlockAnchor } from "../block-anchor.js";
import { CONTROLS, describe, textIn } from "./blocks.js";
import { headingAbove } from "./heading.js";
import { Mode } from "./mode.js";
import { Overlay, type Outline } from "./overlay.js";
import { Painter } from "./paint.js";
import { Places } from "./places.js";
import type { Shield } from "./shield.js";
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
/** Outlines are placed anew with every frame for this long after something has moved. */
const MOVING_MS = 500;
/** What may move a part of the page without changing its text. */
const MOVES = ["scroll", "resize", "load", "transitionrun", "animationstart", "fullscreenchange"];

const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\ud800-\udbff]$/, "");
const elementOf = (node: Node): Element | null => (node instanceof Element ? node : node.parentElement);
const address = (): string => cut(location.href, PAGE_ADDRESS_MAX);

/** A selection's two ends, to tell whether it is still the same one. */
type Ends = [Node | null, number, Node | null, number];

export class Comments {
  private readonly painter = new Painter();
  private readonly overlay = new Overlay();
  private readonly placed = new Places();
  private readonly mode: Mode;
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
  /** The elements that the marks of blocks and areas are at. */
  private blocks = new Map<string, { anchor: BlockAnchor | AreaAnchor; element: Element }>();
  private readonly moves = new MutationObserver(() => this.wake());
  private movingUntil = 0;
  private moving = 0;
  /** Whether the marks and outlines are painted. */
  private isShown = true;
  /** What was picked last, and its place as last told. */
  private picked: { anchor: BlockAnchor | AreaAnchor; element: Element; place: string } | null = null;
  /** What the host was last told of the marks. */
  private told = "";

  /** The selection the host knows of, its range in the page, and its place as last told. */
  private selected: { said: string; range: Range; place: string } | null = null;
  private settling: ReturnType<typeof setTimeout> | undefined;
  private pressed = false;
  /** When and where the last menu was asked for: by a press with the right button or Ctrl, or a `contextmenu`. */
  private menu: { at: number; x: number; y: number } | null = null;
  /** The word macOS selected as that menu opened: nobody's selection. */
  private menuWord: Ends | null = null;
  /** A press came after the menu: the next change of the selection is the person's, even to the menu's word. */
  private pressedAfterMenu = false;
  private frame = 0;

  constructor(
    private readonly send: (message: PageMessage) => void,
    private readonly shield: Shield,
  ) {
    this.mode = new Mode(this.overlay, shield, {
      pickBlock: (block) => this.pickBlock(block),
      pickArea: (box, blocks) => this.pickArea(box, blocks),
      leave: () => this.setMode(false),
      isWriting: () => this.marks.some(({ look }) => look === "draft"),
    });
    this.listen();
    this.checking = setInterval(() => this.check(), CHECK_MS);
    this.greet();
  }

  /** Says that the script runs, and what is selected: to a host that has just come. */
  greet(): void {
    this.send({ type: "ready" });
    if (this.mode.isOn) this.send({ type: "mode", on: true });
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
      case "mode":
        this.setMode(message.on);
        break;
      case "outlines":
        this.showOutlines(message.shown);
        break;
      case "stop":
        this.stop();
        break;
    }
  }

  private listen(): void {
    // Adding a listener that is there already changes nothing.
    this.shield.listen();
    for (const type of MOVES) addEventListener(type, this.onMove, { capture: true, passive: true });
    addEventListener("toggle", this.onToggle, true);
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
    this.mode.leave();
    this.shield.stop();
    for (const type of MOVES) removeEventListener(type, this.onMove, true);
    removeEventListener("toggle", this.onToggle, true);
    this.moves.disconnect();
    cancelAnimationFrame(this.moving);
    this.blocks.clear();
    this.overlay.remove();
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
    if (this.blocks.size > 0) this.outline();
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
    this.blocks.clear();
    if (this.marks.length > 0) {
      const map = this.read();
      for (const { id, anchor } of this.marks) {
        if (anchor.kind === "text") {
          const place = findText(map.page, anchor);
          if (place) this.places.set(id, place);
        } else {
          const element = this.placed.find(map, anchor);
          if (element) this.blocks.set(id, { anchor, element });
        }
      }
    }
    this.draw();
    this.outline();
    this.wake();
    const isFound = (id: string): boolean => this.places.has(id) || this.blocks.has(id);
    const report = { address: address(), marks: this.marks.map(({ id }) => ({ id, found: isFound(id) })) };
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
      (this.isShown ? this.marks : []).flatMap(({ id, look }) => {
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

  // ── The outlines of blocks and areas ──

  private readonly onMove = (event: Event): void => {
    if (event.type === "fullscreenchange") this.onToggle(event);
    else this.wake();
  };

  /** A dialog, a popover or a fullscreen element opened over ours, or closed. */
  private readonly onToggle = (event: Event): void => {
    const { target } = event;
    const isOnTop = event.type !== "toggle" || (target instanceof Element && target.matches("dialog, [popover]"));
    if (!isOnTop || !this.overlay.element) return;
    this.overlay.raise();
    this.wake();
  };

  /** Follows what moves, frame by frame, until it rests. */
  private wake(): void {
    if (this.blocks.size > 0) this.moves.observe(document, { attributes: true, subtree: true });
    else this.moves.disconnect();
    if (this.blocks.size === 0 && !this.mode.isOn) return;
    this.movingUntil = performance.now() + MOVING_MS;
    this.moving ||= requestAnimationFrame(this.onFrame);
  }

  private readonly onFrame = (): void => {
    this.moving = 0;
    if (this.mode.isOn) {
      this.mode.tick();
      this.followPick();
    }
    this.outline();
    if (this.mode.isOn || performance.now() < this.movingUntil) this.moving = requestAnimationFrame(this.onFrame);
  };

  private outline(): void {
    // Drawn again by the page a moment ago: the reading that is due finds them, and until then they stay.
    if ([...this.blocks.values()].some(({ element }) => !element.isConnected)) return;
    const shown: Outline[] = [];
    if (this.blocks.size > 0) {
      // What is open over the page hides what is under it.
      const over = [...document.querySelectorAll("dialog:modal")];
      if (document.fullscreenElement) over.push(document.fullscreenElement);
      for (const { id, look } of this.marks) {
        const block = this.blocks.get(id);
        if (!block || (over.length > 0 && !over.some((one) => one.contains(block.element)))) continue;
        const box = this.placed.outlineOf(block.anchor, block.element);
        if (box) shown.push({ look, isArea: block.anchor.kind === "area", box });
      }
    }
    this.overlay.draw(shown);
  }

  /** The outline at a point of the view, the smallest where several overlap. */
  private outlineAt(x: number, y: number, target: Element): string | null {
    const control = target.closest(CONTROLS);
    let best: { id: string; size: number } | null = null;
    for (const [id, { anchor, element }] of this.blocks) {
      const box = this.placed.outlineOf(anchor, element);
      if (!box || x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) continue;
      // Something else may lie over the block, and a button in it is there to be used.
      if (anchor.kind === "block" ? !element.contains(target) || (control && !control.contains(element)) : control) continue;
      const size = box.width * box.height;
      if (!best || size < best.size) best = { id, size };
    }
    return best?.id ?? null;
  }

  // ── Comment mode ──

  private setMode(on: boolean): void {
    if (on && !this.mode.isOn) this.mode.enter();
    else if (!on && this.mode.isOn) this.mode.leave();
    this.outline();
    this.wake();
    this.send({ type: "mode", on });
  }

  private pickBlock(block: Element): void {
    const anchor = this.placed.anchorOf(this.read(), block);
    const place = this.pick(anchor, block);
    const text = cut(textIn(block), SELECTION_TEXT_MAX);
    this.send({ type: "pick", pick: { kind: "block", address: address(), ...describe(block), text, anchor, place } });
  }

  private pickArea(box: PageBox, blocks: Element[]): void {
    const map = this.read();
    const anchor = this.placed.areaOf(map, box, blocks);
    const place = this.pick(anchor, this.placed.find(map, anchor) ?? document.documentElement);
    this.send({
      type: "pick",
      pick: { kind: "area", address: address(), blocks: blocks.map(describe), anchor, place },
    });
  }

  private pick(anchor: BlockAnchor | AreaAnchor, element: Element): SelectionPlace {
    this.picked = { anchor, element, place: "" };
    const place = this.pickPlace();
    this.picked.place = JSON.stringify(place);
    return place;
  }

  private pickPlace(): SelectionPlace {
    const { picked } = this;
    if (!picked) return placeIn(null);
    if (!picked.element.isConnected) picked.element = this.placed.find(this.read(), picked.anchor) ?? picked.element;
    const box = picked.element.isConnected ? this.placed.boxOf(picked.anchor, picked.element) : null;
    // An area was drawn over what is in sight: only the view cuts it off.
    return placeIn(box && inSight(box, picked.anchor.kind === "area" ? null : picked.element.parentElement));
  }

  private followPick(): void {
    if (!this.picked) return;
    const place = this.pickPlace();
    const said = JSON.stringify(place);
    if (said === this.picked.place) return;
    this.picked.place = said;
    this.send({ type: "pick-moved", place });
  }

  /** Answers once the page is painted so: the second frame begins when the first is done. */
  private showOutlines(shown: boolean): void {
    this.isShown = shown;
    this.overlay.show(shown);
    if (!this.map && this.marks.length > 0) this.readMarks();
    this.draw();
    let isAnswered = false;
    const answer = (): void => {
      if (isAnswered) return;
      isAnswered = true;
      const place = this.pickPlace();
      this.send({ type: "outlines", shown, place: this.picked && place.box ? place : null });
    };
    requestAnimationFrame(() => requestAnimationFrame(answer));
    setTimeout(answer, NO_FRAME_MS);
  }

  /** The mark at a point of the view, the shortest where several overlap. */
  private markAt(x: number, y: number, target: EventTarget | undefined): string | null {
    if (!(target instanceof Node) || this.places.size + this.blocks.size === 0) return null;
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
    const element = elementOf(target);
    return best?.id ?? (element && this.outlineAt(x, y, element));
  }

  private reveal(id: string): void {
    if (!this.map) this.readMarks();
    const block = this.blocks.get(id);
    if (block) {
      const { anchor, element } = block;
      scrollToSight(element.parentElement ?? element, () => this.placed.boxOf(anchor, element) ?? undefined);
      return;
    }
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
      if (event.button === 2 || event.ctrlKey) this.onMenu(event);
      else {
        this.pressed = true;
        this.menu = null;
        this.pressedAfterMenu = this.menuWord !== null;
      }
      return;
    }
    // A move with no button down: the release was outside, or the page kept it.
    if (!this.pressed || (event.type === "pointermove" && event.buttons !== 0)) return;
    this.pressed = false;
    this.settle(0);
  };

  private readonly onMenu = (event: MouseEvent): void => {
    if (event.isTrusted) this.menu = { at: event.timeStamp, x: event.clientX, y: event.clientY };
  };

  private readonly onSelection = (event: Event): void => {
    if (this.pressedAfterMenu) this.menuWord = null;
    this.pressedAfterMenu = false;
    if (this.menu && event.timeStamp - this.menu.at < MENU_WORD_MS && isUnder(this.menu)) this.menuWord = ends();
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

/** Whether the selection lies under a point of the view. */
function isUnder({ x, y }: { x: number; y: number }): boolean {
  const selection = getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return false;
  const rects = selection.getRangeAt(0).getClientRects();
  return [...rects].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
}

const placeOf = (range: Range): SelectionPlace =>
  placeIn(inSight(range.getBoundingClientRect(), elementOf(range.commonAncestorContainer)));

function placeIn(box: PageBox | null): SelectionPlace {
  return { box, view: { width: innerWidth, height: innerHeight } };
}
