// Where the blocks and areas of the marks are in the page now.

import { blockAnchor, findBlock, isStillBlock, type BlockAnchor, type BlockFacts } from "../block-anchor.js";
import type { AreaAnchor, PageBox } from "../messages.js";
import { mainBlock, mediaOf, nameOf, placeOf } from "./blocks.js";
import { inSight } from "./sight.js";
import type { TextMap } from "./text-map.js";

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** An element as the anchors see it, read as far as they ask. */
class ElementFacts implements BlockFacts {
  private readonly read = new Map<string, unknown>();

  constructor(
    readonly element: Element,
    private readonly map: TextMap,
  ) {}

  private once<T>(what: string, read: () => T): T {
    if (!this.read.has(what)) this.read.set(what, read());
    return this.read.get(what) as T;
  }
  get span() {
    return this.once("span", () => this.map.spanIn(this.element));
  }
  get id(): string {
    return this.element.id;
  }
  get name(): string {
    return this.once("name", () => oneLine(nameOf(this.element)));
  }
  get media(): string {
    return this.once("media", () => mediaOf(this.element));
  }
  get place(): string {
    return this.once("place", () => placeOf(this.element));
  }
  get alone(): boolean {
    const { parentElement, localName } = this.element;
    return [...(parentElement?.children ?? [])].every((one) => one === this.element || one.localName !== localName);
  }
}

/** Finds blocks in one reading of the page. */
class Finder {
  private readonly byTag = new Map<string, ElementFacts[]>();

  constructor(readonly map: TextMap) {}

  private all(tag: string): ElementFacts[] {
    let all = this.byTag.get(tag);
    if (!all) {
      all = [...document.getElementsByTagName(tag)].map((element) => new ElementFacts(element, this.map));
      this.byTag.set(tag, all);
    }
    return all;
  }
  anchor(element: Element): BlockAnchor {
    const all = this.all(element.localName);
    const facts = all.find((one) => one.element === element) ?? new ElementFacts(element, this.map);
    return blockAnchor(this.map.page, element.localName, facts, all);
  }
  /** The block's element; `known` is the one it had. */
  find(anchor: BlockAnchor, known: Element | undefined): Element | null {
    if (known?.isConnected && isStillBlock(this.map.page, anchor, new ElementFacts(known, this.map))) return known;
    return (findBlock(this.map.page, anchor, this.all(anchor.tag)) as ElementFacts | null)?.element ?? null;
  }
}

/** An area hangs on the block that takes most of it: where that goes, it goes. */
interface Area {
  id: string;
  /** Null for an area with no block in it: it hangs on the page. */
  anchor: BlockAnchor | null;
  element: Element;
  /** The area's box, from the element's top left. */
  box: PageBox;
}

export class Places {
  private finder: Finder | null = null;
  /** The elements of blocks as last found, by their anchors. */
  private readonly known = new Map<string, Element>();
  private readonly areas = new Map<string, Area>();

  private read(map: TextMap): Finder {
    if (this.finder?.map !== map) this.finder = new Finder(map);
    return this.finder;
  }

  anchorOf(map: TextMap, block: Element): BlockAnchor {
    const anchor = this.read(map).anchor(block);
    this.known.set(JSON.stringify(anchor), block);
    return anchor;
  }

  areaOf(map: TextMap, box: PageBox, blocks: Element[]): AreaAnchor {
    const block = mainBlock(box, blocks);
    const element = block ?? document.documentElement;
    const { left, top } = element.getBoundingClientRect();
    const id = crypto.getRandomValues(new Uint32Array(3)).reduce((id, part) => id + part.toString(36), "");
    const anchor = block && this.read(map).anchor(block);
    this.areas.set(id, { id, anchor, element, box: { ...box, x: box.x - left, y: box.y - top } });
    return { kind: "area", id };
  }

  /** The element a block or an area is at; null when it is not found. */
  find(map: TextMap, anchor: BlockAnchor | AreaAnchor): Element | null {
    if (anchor.kind === "block") {
      const key = JSON.stringify(anchor);
      const element = this.read(map).find(anchor, this.known.get(key));
      if (element) this.known.set(key, element);
      return element;
    }
    const area = this.areas.get(anchor.id);
    if (!area?.anchor) return area ? document.documentElement : null;
    const element = this.read(map).find(area.anchor, area.element);
    if (element) area.element = element;
    return element;
  }

  /** The box of what is at `element`, in the view and beyond; null when it is not to be seen. */
  boxOf(anchor: BlockAnchor | AreaAnchor, element: Element): DOMRect | null {
    if (!element.checkVisibility({ visibilityProperty: true })) return null;
    const box = element.getBoundingClientRect();
    if (anchor.kind === "block") return box;
    const area = this.areas.get(anchor.id);
    if (!area || !inSight(box, element.parentElement, true)) return null;
    return new DOMRect(box.x + area.box.x, box.y + area.box.y, area.box.width, area.box.height);
  }

  /** The same, without what the parts of the page that scroll cut off. */
  outlineOf(anchor: BlockAnchor | AreaAnchor, element: Element): PageBox | null {
    const box = this.boxOf(anchor, element);
    if (!box || anchor.kind === "area") return box && { x: box.x, y: box.y, width: box.width, height: box.height };
    return inSight(box, element.parentElement, true);
  }
}
