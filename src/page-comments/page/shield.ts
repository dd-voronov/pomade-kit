// Keeps the pointer and the keys from the page while comment mode is on, and tells the mode what they do. The
// overlay's shield takes the pointer and the focus; the listeners here take what still comes to the page's window,
// before every listener the page adds after the script.

import type { Overlay } from "./overlay.js";
import { scrollerOf } from "./sight.js";

/** Events of the pointer that end a hover: the page may close what it opened. */
const LEAVING = ["pointerout", "pointerleave", "mouseout", "mouseleave"];
const CAUGHT = [
  ...LEAVING,
  ...["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerover", "pointerenter"],
  ...["gotpointercapture", "lostpointercapture", "mousedown", "mousemove", "mouseup", "mouseover", "mouseenter"],
  ...["click", "dblclick", "auxclick", "contextmenu", "wheel", "touchstart", "touchmove", "touchend", "touchcancel"],
  ...["keydown", "keypress", "keyup", "beforeinput", "compositionstart", "compositionupdate", "compositionend"],
  ...["dragstart", "drag", "dragend", "dragenter", "dragover", "dragleave", "drop", "copy", "cut", "paste"],
];
/** Wheel events nearer than this are one scroll, and stay with what it began on. */
const SCROLL_MS = 200;
/** How far a line of a wheel that counts in lines goes. */
const LINE = 16;

export interface Gestures {
  /** The pointer is at a point of the view with no button down; null when it left the view. */
  move: (at: { x: number; y: number } | null) => void;
  press: (x: number, y: number) => void;
  drag: (x: number, y: number) => void;
  release: (x: number, y: number) => void;
  /** The press ended without a release. */
  cancel: () => void;
  escape: () => void;
  /** What the page has at a point. */
  at: (x: number, y: number) => Element | null;
}

export class Shield {
  private gestures: Gestures | null = null;
  /** The overlay's element, and the window that hears of the pointer over it. */
  private own: Element | null = null;
  private heard: Window | null = null;
  private overlay: Overlay | null = null;
  private isPressed = false;
  private isEscaping = false;
  private scroll: { element: Element | null; at: number } = { element: null, at: -Infinity };
  /** What had the focus in the page. */
  private focused: HTMLElement | null = null;
  private hadFocus = false;

  /** Without an overlay yet: made first of all, so that it is before the page's own listeners where the script is. */
  constructor() {
    this.listen();
  }

  /** Adding a listener that is there already changes nothing. */
  listen(): void {
    for (const type of CAUGHT) addEventListener(type, this.onEvent, true);
    addEventListener("focus", this.onFocus, true);
  }

  stop(): void {
    for (const type of CAUGHT) removeEventListener(type, this.onEvent, true);
    removeEventListener("focus", this.onFocus, true);
  }

  get isUp(): boolean {
    return this.gestures !== null;
  }

  up(overlay: Overlay, gestures: Gestures): void {
    this.gestures = gestures;
    this.isPressed = this.isEscaping = this.hadFocus = false;
    this.heard = overlay.raiseShield();
    this.own = overlay.element;
    this.overlay = overlay;
    if (this.heard === window) return;
    for (const type of CAUGHT) this.heard.addEventListener(type, this.onEvent, { capture: true, passive: false });
  }

  down(overlay: Overlay): void {
    const focused = this.focused?.isConnected ? this.focused : null;
    const isOurs = overlay.hasFocus;
    this.gestures = this.heard = this.own = this.overlay = this.focused = null;
    overlay.openPage();
    if (isOurs) {
      // Before the shield goes, and the focus with it. The host may have the focus now: from a page of its own this
      // takes nothing, from a frame it would.
      if (document.hasFocus() || window === top) focused?.focus({ preventScroll: true });
      if (document.hasFocus() && document.activeElement === overlay.element) window.focus();
    }
    overlay.lowerShield();
  }

  /** Puts the shield up anew, over a page that threw it out. */
  renew(overlay: Overlay): void {
    const { gestures, hadFocus } = this;
    if (!gestures) return;
    this.down(overlay);
    this.up(overlay, gestures);
    if (hadFocus) this.takeFocus(overlay);
  }

  /** Runs with every frame, and once the page's window has got the focus: takes the focus once the page has it, never
   *  from the host. */
  hold(overlay: Overlay): void {
    if (overlay.isCovered) overlay.raise();
    if (document.hasFocus() && !overlay.hasKeys) this.takeFocus(overlay);
  }

  private takeFocus(overlay: Overlay): void {
    const active = document.activeElement;
    this.focused ??= active instanceof HTMLElement && active !== document.body ? active : null;
    // The page took it back, as a focus trap does, or holds on to it.
    if (this.hadFocus && !overlay.isModal) overlay.closePage();
    if (!overlay.takeFocus() && !overlay.isModal) {
      overlay.closePage();
      overlay.takeFocus();
    }
    this.hadFocus = true;
  }

  /** The page's window got the focus: from the host, or late after the host gave it back. A key that comes before the
   *  next frame would reach the page's own document, so the shield takes the focus right after this event: during it,
   *  Chromium is still moving the focus and takes no other move. */
  private readonly onFocus = (event: FocusEvent): void => {
    const { overlay } = this;
    if (!overlay || !event.isTrusted || event.target !== window) return;
    setTimeout(() => {
      if (this.overlay === overlay) this.hold(overlay);
    });
  };

  private readonly onEvent = (event: Event): void => {
    const { gestures } = this;
    // What the page's scripts make up is the page's own business.
    if (!gestures || !event.isTrusted) return;
    const isLeaving = LEAVING.includes(event.type);
    if (isLeaving && event.currentTarget === window && event.target !== this.own) return;
    event.stopImmediatePropagation();
    // Told by its type: an event of another window is of none of this one's classes.
    switch (event.type) {
      case "pointerdown":
      case "pointermove":
      case "pointerup":
      case "pointercancel":
        this.onPointer(gestures, event as PointerEvent);
        break;
      case "pointerout":
        if (!(event as PointerEvent).relatedTarget && !this.isPressed) gestures.move(null);
        break;
      case "wheel":
        this.onWheel(gestures, event as WheelEvent);
        break;
      case "keydown":
      case "keyup":
        this.onKey(gestures, event as KeyboardEvent);
        break;
      case "mousedown":
      case "contextmenu":
      case "dragover":
      case "drop":
        // No menu, no change of the page's selection, and no file opened in its place.
        event.preventDefault();
        break;
    }
  };

  private onPointer(gestures: Gestures, event: PointerEvent): void {
    const { clientX: x, clientY: y } = event;
    if (event.type === "pointerdown") {
      // Ctrl and a click open the menu on macOS.
      if (event.button !== 0 || event.ctrlKey || !event.isPrimary) return;
      this.isPressed = true;
      // So that a drag goes on outside the view.
      (event.target as Element).setPointerCapture(event.pointerId);
      if (this.overlay && !this.overlay.hasFocus) this.takeFocus(this.overlay);
      gestures.press(x, y);
    } else if (!this.isPressed) {
      if (event.type === "pointermove") gestures.move({ x, y });
    } else if (event.type === "pointermove" && event.buttons & 1) {
      gestures.drag(x, y);
    } else if (event.type !== "pointerup" || event.button === 0) {
      this.isPressed = false;
      if (event.type === "pointerup") gestures.release(x, y);
      // The release was lost, or the system took the pointer.
      else gestures.cancel();
    }
  }

  /** The pointer is over the shield, so what is under it is scrolled from here. */
  private onWheel(gestures: Gestures, event: WheelEvent): void {
    // Zooming is the browser's.
    if (event.ctrlKey) return;
    const { clientX, clientY, deltaX, deltaY, deltaMode, timeStamp } = event;
    // On the page's own window nothing can hold the wheel back, and nothing has to: the shield passes none on.
    if (this.heard !== window) event.preventDefault();
    if (this.isPressed) return;
    if (timeStamp - this.scroll.at > SCROLL_MS)
      this.scroll.element = scrollerOf(gestures.at(clientX, clientY), deltaX, deltaY) ?? document.scrollingElement;
    this.scroll.at = timeStamp;
    const by = [1, LINE, innerHeight][deltaMode] ?? 1;
    this.scroll.element?.scrollBy({ left: deltaX * by, top: deltaY * by, behavior: "instant" });
  }

  private onKey(gestures: Gestures, event: KeyboardEvent): void {
    // The host's own shortcuts work on: they come to it when nobody here has used them.
    const isShortcut = event.metaKey || event.ctrlKey || /^F\d+$/.test(event.key);
    if (!isShortcut || event.key === "a") event.preventDefault();
    if (event.key !== "Escape") return;
    if (event.type === "keydown") {
      this.isEscaping = true;
    } else if (this.isEscaping) {
      // At the release, or the page would hear of that.
      this.isEscaping = false;
      if (this.isPressed) {
        this.isPressed = false;
        gestures.cancel();
      } else gestures.escape();
    }
  }
}
