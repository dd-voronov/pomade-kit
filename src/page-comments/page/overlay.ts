// What the script draws over a page, and what catches the pointer and the keys in comment mode. It is one element at
// the end of <html> with a closed shadow root: the page finds the element and nothing in it. Its parts are in the
// browser's top layer, so they lie over every z-index, dialog and fullscreen element. There is none of it while
// nothing is drawn and the mode is off.

import type { MarkLook, PageBox } from "../messages.js";

/** How often ours goes back on top of what the page put over it, at most. */
const RAISE_MS = 250;

const ORANGE = "217, 138, 31";
const BLUE = "79, 184, 216";
const CSS_TEXT = `
  * { box-sizing: border-box; forced-color-adjust: none }
  .marks { position: absolute; inset: 0 auto auto 0; width: 0; height: 0; margin: 0; border: 0; padding: 0;
    overflow: visible; background: none; pointer-events: none }
  dialog { display: contents }
  dialog[open], .shield { display: block; position: fixed; inset: 0; width: 100%; height: 100%; max-width: none;
    max-height: none; margin: 0; border: 0; padding: 0; overflow: hidden; overscroll-behavior: contain;
    background: none; outline: none; cursor: crosshair; touch-action: none; user-select: none }
  dialog::backdrop { display: none }
  iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; color-scheme: light }
  .box { position: absolute; border: 2px solid rgb(${ORANGE}); border-radius: 3px; background: rgba(${ORANGE}, .1);
    pointer-events: none }
  .active { background: rgba(${ORANGE}, .25) }
  .draft, .hover { border-color: rgb(${BLUE}); background: rgba(${BLUE}, .12) }
  .area { border-style: dashed }
  .name { position: absolute; max-width: min(360px, 100%); padding: 0 6px; overflow: hidden; border-radius: 3px;
    background: #2f92b2; color: #fff; font: 600 11px/17px -apple-system, "SF Pro Text", system-ui, sans-serif;
    text-overflow: ellipsis; white-space: nowrap; pointer-events: none }
  .bare .box, .bare .name { visibility: hidden }
  @media print { .marks, .shield { display: none } }
`;

/** An outline at a place of the page's view. */
export interface Outline {
  look: MarkLook;
  isArea: boolean;
  box: PageBox;
}

export class Overlay {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private marks: HTMLElement | null = null;
  /** The shield, in a dialog that is opened only where the page shuts the shield off. */
  private dialog: HTMLDialogElement | null = null;
  private shield: HTMLElement | null = null;
  private frame: HTMLIFrameElement | null = null;
  private hovering: HTMLElement[] = [];
  private drawn = "";
  private hovered = "";
  private isBare = false;
  private raisedAt = -Infinity;

  /** The element the page sees; null when there is none. */
  get element(): Element | null {
    return this.host;
  }

  /** Whether the page left the element where it was put. */
  get isIntact(): boolean {
    return !this.host || (this.host.isConnected && this.host.parentElement === document.documentElement);
  }

  private mount(): ShadowRoot {
    if (this.shadow && this.isIntact) return this.shadow;
    this.remove();
    const host = document.createElement("pomade-comments");
    // The page's rules for all elements do not reach it: these are stronger.
    const zoom = 1 / document.documentElement.currentCSSZoom;
    host.style.cssText = `all: initial !important; position: absolute !important; direction: ltr !important; zoom: ${zoom} !important`;
    const shadow = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    shadow.adoptedStyleSheets = [sheet];
    this.marks = document.createElement("div");
    this.marks.className = "marks";
    this.marks.popover = "manual";
    shadow.append(this.marks);
    document.documentElement.append(host);
    this.marks.showPopover();
    this.host = host;
    this.shadow = shadow;
    this.dress();
    return shadow;
  }

  remove(): void {
    this.lowerShield();
    this.host?.remove();
    this.host = this.shadow = this.marks = null;
    this.drawn = "";
  }

  /** Paints the outlines, or keeps them out of a picture. The shield stays. */
  show(shown: boolean): void {
    this.isBare = !shown;
    this.dress();
  }

  private dress(): void {
    for (const part of [this.marks, this.shield]) part?.classList.toggle("bare", this.isBare);
  }

  // ── The marks ──

  /** Draws these outlines and no others. They are placed on the page, not on its view, so they scroll with it. */
  draw(outlines: readonly Outline[]): void {
    if (outlines.length === 0 && !this.shield) {
      this.remove();
      return;
    }
    this.mount();
    const boxes = outlines.map(({ look, isArea, box }) => ({
      look: `box ${look}${isArea ? " area" : ""}`,
      box: { ...box, x: box.x + scrollX, y: box.y + scrollY },
    }));
    const drawn = JSON.stringify(boxes);
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    this.marks?.replaceChildren(...boxes.map(({ look, box }) => boxElement(look, box)));
  }

  // ── The shield ──

  /** Puts the shield over the page. Returns the window that hears the pointer and the keys: the page's own when
   *  there is no other. */
  raiseShield(): Window {
    const shadow = this.mount();
    const dialog = document.createElement("dialog");
    const shield = document.createElement("div");
    shield.className = "shield";
    shield.popover = "manual";
    shield.tabIndex = -1;
    // A frame's events are its own: not even a listener that was on the page's window first hears of them.
    const frame = document.createElement("iframe");
    shield.append(frame);
    dialog.append(shield);
    shadow.prepend(dialog);
    shield.showPopover();
    this.dialog = dialog;
    this.shield = shield;
    this.dress();
    this.raisedAt = -Infinity;
    this.raise();
    const inner = frame.contentDocument;
    if (!inner || !frame.contentWindow) {
      // A sandboxed page has no way into its frames: the shield itself is hit, and the page's window hears of it.
      frame.remove();
      return window;
    }
    this.frame = frame;
    inner.documentElement.tabIndex = -1;
    inner.documentElement.style.cssText = "height: 100%; outline: none; cursor: crosshair; touch-action: none; user-select: none";
    return frame.contentWindow;
  }

  lowerShield(): void {
    this.dialog?.remove();
    this.dialog = this.shield = this.frame = null;
    this.hovering = [];
    this.hovered = "";
  }

  /** Whether the shield is a modal dialog, which closes the page off: it takes no focus and answers nothing about
   *  points. */
  get isModal(): boolean {
    return this.dialog?.open === true;
  }

  /** Whether something of the page lies over the shield, or a modal dialog of the page shuts it off. */
  get isCovered(): boolean {
    const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return this.shield !== null && top !== null && top !== this.host;
  }

  get hasFocus(): boolean {
    return this.host !== null && document.activeElement === this.host;
  }

  /** Whether the keys come to it: the element has the focus and so does its frame, which the page's document can have
   *  while the element is still its focused one. */
  get hasKeys(): boolean {
    return this.hasFocus && (this.frame?.contentDocument?.hasFocus() ?? true);
  }

  /** Whether it got the focus: a page may hold on to it. */
  takeFocus(): boolean {
    (this.frame?.contentDocument?.documentElement ?? this.shield)?.focus({ preventScroll: true });
    return this.hasFocus;
  }

  /** Puts ours on top again. */
  raise(): void {
    if (performance.now() - this.raisedAt < RAISE_MS) return;
    this.raisedAt = performance.now();
    const { hasFocus } = this;
    if (this.shield && !this.isModal) {
      this.shield.hidePopover();
      this.shield.showPopover();
    }
    if (this.isCovered) this.closePage();
    else this.raiseMarks();
    if (hasFocus) this.takeFocus();
  }

  /** Makes the shield a modal dialog, on top of the page's own. */
  closePage(): void {
    if (this.isModal) this.dialog?.close();
    else this.shield?.hidePopover();
    this.dialog?.showModal();
    this.raiseMarks();
  }

  private raiseMarks(): void {
    this.marks?.hidePopover();
    this.marks?.showPopover();
  }

  /** Gives the page back what a modal dialog of ours closed off. */
  openPage(): void {
    this.dialog?.close();
  }

  // ── What is under the pointer ──

  /** The outline of what a click would pick, or of the area being drawn; null for none. */
  hover(outline: { box: PageBox; name: string; isArea: boolean } | null): void {
    const hovered = JSON.stringify(outline);
    if (!this.shield || hovered === this.hovered) return;
    this.hovered = hovered;
    for (const part of this.hovering) part.remove();
    this.hovering = [];
    if (!outline) return;
    const { box, isArea } = outline;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = outline.name;
    this.hovering = [boxElement(`box hover${isArea ? " area" : ""}`, box), name];
    this.shield.append(...this.hovering);
    const above = box.y - name.offsetHeight - 1;
    name.style.left = `${Math.max(0, Math.min(box.x, this.shield.clientWidth - name.offsetWidth))}px`;
    name.style.top = `${above >= 0 ? above : Math.max(0, box.y)}px`;
  }
}

function boxElement(look: string, { x, y, width, height }: PageBox): HTMLElement {
  const box = document.createElement("div");
  box.className = look;
  Object.assign(box.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
  return box;
}
