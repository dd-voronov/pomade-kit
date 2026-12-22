// Comment mode: the outline of the block under the pointer, a click that picks it, a drag that draws an area.

import type { PageBox } from "../messages.js";
import { blockOf, blocksIn, boxInSight, describe, under, underModal } from "./blocks.js";
import type { Overlay } from "./overlay.js";
import type { Shield } from "./shield.js";
import { pageSize } from "./sight.js";

/** A pointer that went no further than this has clicked. */
const CLICK_MOVES = 6;
/** An area is at least this wide and high. */
const AREA_MIN = 8;

interface Point {
  x: number;
  y: number;
}

export interface ModeHost {
  pickBlock: (block: Element) => void;
  pickArea: (box: PageBox, blocks: Element[]) => void;
  /** Esc in the page. */
  leave: () => void;
  /** Whether a comment is being written: a click still picks, and the pointer outlines nothing meanwhile. */
  isWriting: () => boolean;
}

export class Mode {
  private pointer: Point | null = null;
  private pressed: { at: Point; block: Element | null; area: PageBox | null } | null = null;
  /** The block that is outlined and what it is called, so that it is not read anew with every frame. */
  private named: { block: Element; name: string } | null = null;

  constructor(
    private readonly overlay: Overlay,
    private readonly shield: Shield,
    private readonly host: ModeHost,
  ) {}

  get isOn(): boolean {
    return this.shield.isUp;
  }

  enter(): void {
    this.pointer = this.pressed = this.named = null;
    this.shield.up(this.overlay, {
      move: (at) => (this.pointer = at),
      press: (x, y) => {
        this.pointer = { x, y };
        this.pressed = { at: { x, y }, block: this.blockAt({ x, y }), area: null };
      },
      drag: (x, y) => this.drag({ x, y }),
      release: (x, y) => this.release({ x, y }),
      cancel: () => (this.pressed = null),
      escape: () => this.host.leave(),
      at: (x, y) => this.at()(x, y),
    });
    this.shield.hold(this.overlay);
  }

  leave(): void {
    this.shield.down(this.overlay);
    this.pressed = this.named = null;
  }

  /** Runs with every frame while the mode is on: the page may move under a pointer that rests. */
  tick(): void {
    if (!this.overlay.isIntact) this.shield.renew(this.overlay);
    this.shield.hold(this.overlay);
    this.overlay.hover(this.hovered());
  }

  private hovered(): { box: PageBox; name: string; isArea: boolean } | null {
    const { pressed, pointer } = this;
    if (pressed?.area) return { box: pressed.area, name: "Area", isArea: true };
    if (!pressed && (!pointer || this.host.isWriting())) return null;
    const block = pressed ? pressed.block : pointer && this.blockAt(pointer);
    const box = block?.isConnected ? boxInSight(block) : null;
    if (!block || !box) return null;
    if (this.named?.block !== block) {
      const { role, label } = describe(block);
      this.named = { block, name: label ? `${role} "${label}"` : role };
    }
    return { box, name: this.named.name, isArea: false };
  }

  private at(): (x: number, y: number) => Element | null {
    if (!this.overlay.isModal) return under(this.overlay.element);
    const [dialog] = [...document.querySelectorAll("dialog:modal")].reverse();
    return underModal(document.fullscreenElement ?? dialog ?? document.body);
  }

  private blockAt({ x, y }: Point): Element | null {
    const hit = this.at()(x, y);
    return hit && blockOf(hit);
  }

  private drag(to: Point): void {
    const { pressed } = this;
    if (!pressed) return;
    const { at } = pressed;
    if (!pressed.area && Math.hypot(to.x - at.x, to.y - at.y) <= CLICK_MOVES) return;
    // An area ends at the edge of what is in sight: a picture shows no more.
    const { clientWidth, clientHeight } = pageSize();
    const x = Math.min(clientWidth, Math.max(0, to.x));
    const y = Math.min(clientHeight, Math.max(0, to.y));
    pressed.area = {
      x: Math.min(x, at.x),
      y: Math.min(y, at.y),
      width: Math.abs(x - at.x),
      height: Math.abs(y - at.y),
    };
  }

  private release(at: Point): void {
    this.drag(at);
    const { pressed } = this;
    this.pressed = null;
    this.pointer = at;
    if (!pressed) return;
    const { block, area } = pressed;
    if (!area) {
      if (block?.isConnected) this.host.pickBlock(block);
    } else if (area.width >= AREA_MIN && area.height >= AREA_MIN) {
      this.host.pickArea(area, blocksIn(area, this.at()));
    }
  }
}
