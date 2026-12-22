// Which element a person means at a point of the page, what it is called, and the way to it in the html.

import {
  AREA_BLOCKS_MAX,
  BLOCK_LABEL_MAX,
  BLOCK_PATH_MAX,
  type BlockRole,
  type PageBlock,
  type PageBox,
} from "../messages.js";
import { inSight, pageSize } from "./sight.js";

/** Boxes this near on every side are one and the same to the eye. */
const SAME_BOX = 4;
/** A box narrower or lower than this is a line or a gap. */
const SMALL = 8;
/** An inline element or a web component of this size, with parts of its own, is a block. */
const SIZABLE = 24;
/** An area takes a section, a card or a table as a whole when it covers this much of it. */
const COVERED = 0.8;
/** The points an area is looked at in: this far apart at least, and this many a side at most. */
const POINT_STEP = 8;
const POINTS_MAX = 40;
/** How far inside its edges they begin: a block it only touches is not in it. */
const POINT_INSET = 3;
/** A label is cut here, for a person to read. */
const LABEL_SHOWN = 80;

const PICTURES = "img, picture, svg, canvas, video, audio, iframe, object, embed, math";
const PLAIN_CONTROLS = "button, input, select, textarea, summary";
export const CONTROLS = `${PLAIN_CONTROLS}, a[href], [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=option]`;
const HEADINGS = "h1, h2, h3, h4, h5, h6, [role=heading]";
const TEXT_BLOCKS = `p, ${HEADINGS}`;
const PARTS = `${TEXT_BLOCKS}, div, section, article, ul, ol, dl, table, pre, blockquote, figure, form`;
const WHOLES =
  "section, article, header, footer, nav, aside, form, fieldset, table, tr, ul, ol, dl, li, figure, blockquote, pre, dialog, details, [role=region], [role=dialog], [role=row], [role=listitem], [role=navigation], [role=form]";

/** By the element's role attribute, and by its tag. */
const ROLES = new Map<string, BlockRole>(
  Object.entries({
    article: "article",
    block: "details",
    button: "button tab summary",
    code: "pre",
    dialog: "dialog alertdialog",
    field: "input select textarea checkbox radio switch textbox",
    figure: "figure",
    footer: "footer contentinfo",
    form: "form fieldset search",
    frame: "iframe object embed",
    header: "header banner",
    heading: "h1 h2 h3 h4 h5 h6 heading",
    link: "a link menuitem",
    list: "ul ol dl list",
    "list item": "li dt dd listitem option",
    "main part": "main",
    menu: "nav menu navigation",
    paragraph: "p",
    picture: "img picture",
    quote: "blockquote",
    row: "tr row",
    section: "section region",
    sidebar: "aside complementary",
    table: "table grid",
    video: "video audio",
  } satisfies Partial<Record<BlockRole, string>>).flatMap(([role, names]) =>
    names.split(" ").map((name) => [name, role as BlockRole] as const),
  ),
);

const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\ud800-\udbff]$/, "");
const oneLine = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();
const isPage = (element: Element): boolean => element === document.body || element === document.documentElement;

/** The element's parent, up to but not the page's own body. */
function parentIn(element: Element): Element | null {
  const parent = element.parentElement;
  return parent && !isPage(parent) ? parent : null;
}

// ── Which block ──

function isControl(element: Element): boolean {
  if (!element.matches(CONTROLS)) return false;
  if (element.matches(PLAIN_CONTROLS)) return true;
  // A link in a sentence is part of it, one around a card is a card, one around a picture is the picture.
  return (
    getComputedStyle(element).display !== "inline" && !element.querySelector(PARTS) && oneLine(element.textContent) !== ""
  );
}

/** Whether the element is only a piece of what is around it: words in a line, a cell of a row, a thin line. */
function isPiece(element: Element): boolean {
  const { width, height } = element.getBoundingClientRect();
  if (width < SMALL || height < SMALL) return true;
  if (element.matches("td, th")) return !element.querySelector(PARTS) && element.parentElement?.localName === "tr";
  const { display } = getComputedStyle(element);
  if (!/^(inline|ruby|contents)/.test(display)) return false;
  if (display === "contents" || element.parentElement?.closest(TEXT_BLOCKS)) return true;
  const isOwn = element.localName.includes("-") || element.querySelector(`${PARTS}, ${PICTURES}`) !== null;
  return !isOwn || width < SIZABLE || height < SIZABLE;
}

function isSameBox(a: Element, b: Element): boolean {
  const [one, two] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
  return (["left", "top", "right", "bottom"] as const).every((side) => Math.abs(one[side] - two[side]) <= SAME_BOX);
}

/** How much an element says of what it is, among those with the same box. */
function rankOf(element: Element): number {
  if (element.matches(PICTURES) || isControl(element)) return 2;
  return element.matches(`${WHOLES}, ${TEXT_BLOCKS}`) ? 1 : 0;
}

/** Whether it is only the wrapper of the page. */
function isWholePage(element: Element): boolean {
  if (rankOf(element) > 0) return false;
  const { width, height } = element.getBoundingClientRect();
  const { clientWidth, clientHeight, scrollHeight } = pageSize();
  return width >= clientWidth * 0.9 && height >= Math.max(scrollHeight, clientHeight) * 0.9;
}

/** The block a person means who points at `hit`; null for the page itself. */
export function blockOf(hit: Element): Element | null {
  if (isPage(hit)) return null;
  let block = hit;
  for (let up: Element | null = hit; up; up = parentIn(up)) if (up.localName === "svg") block = up;
  for (let up: Element | null = block; up; up = parentIn(up)) {
    if (!isControl(up)) continue;
    block = up;
    break;
  }
  while (!block.matches(PICTURES) && !isControl(block) && isPiece(block)) {
    const parent = parentIn(block);
    if (!parent) return null;
    block = parent;
  }
  for (let up = parentIn(block); up && isSameBox(up, block); up = parentIn(up)) if (rankOf(up) >= rankOf(block)) block = up;
  return isWholePage(block) ? null : block;
}

type At = (x: number, y: number) => Element | null;

/** Tells what the page has at a point of the view, under `own`. */
export function under(own: Element | null): At {
  return (x, y) => {
    const hit = document.elementsFromPoint(x, y).find((element) => element !== own) ?? null;
    if (!hit || isPage(hit)) return hit;
    // A picture that lets the pointer through is still what is seen there.
    for (const picture of hit.querySelectorAll(PICTURES)) {
      const { left, top, right, bottom } = picture.getBoundingClientRect();
      if (x < left || x > right || y < top || y > bottom) continue;
      if (getComputedStyle(picture).pointerEvents === "none") return picture;
    }
    return hit;
  };
}

/** The same for a page that a modal of ours closes off, which answers no question about points: the boxes in `root`
 *  are compared, and the last one in the html's order is upmost. */
export function underModal(root: Element): At {
  const boxes = [root, ...root.querySelectorAll("*")].flatMap((element) => {
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return [];
    const box = boxInSight(element);
    return box ? [{ element, box }] : [];
  });
  boxes.reverse();
  return (x, y) =>
    boxes.find(({ box }) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)?.element ??
    null;
}

/** The part of an element's box that is in sight. */
export const boxInSight = (element: Element): PageBox | null =>
  inSight(element.getBoundingClientRect(), element.parentElement);

/** How much of `box` lies in `area`. */
function shareIn(box: PageBox, area: PageBox): number {
  const width = Math.min(box.x + box.width, area.x + area.width) - Math.max(box.x, area.x);
  const height = Math.min(box.y + box.height, area.y + area.height) - Math.max(box.y, area.y);
  return width > 0 && height > 0 ? (width * height) / (box.width * box.height) : 0;
}

function looksLikeCard(element: Element): boolean {
  const { backgroundColor, borderTopWidth, borderTopStyle, boxShadow } = getComputedStyle(element);
  return (
    !/^(transparent|rgba\(.*, 0\))$/.test(backgroundColor) ||
    (borderTopStyle !== "none" && parseFloat(borderTopWidth) > 0) ||
    boxShadow !== "none"
  );
}

/** The blocks an area of the view shows, in the page's order. */
export function blocksIn(area: PageBox, at: At): Element[] {
  const points = (from: number, size: number): number[] => {
    const inset = Math.min(POINT_INSET, size / 2);
    const count = Math.min(POINTS_MAX, Math.max(1, Math.ceil((size - 2 * inset) / POINT_STEP)));
    return Array.from({ length: count + 1 }, (_, i) => from + inset + ((size - 2 * inset) * i) / count);
  };
  const hits = new Set<Element>();
  for (const y of points(area.y, area.height))
    for (const x of points(area.x, area.width)) {
      const hit = at(x, y);
      if (hit) hits.add(hit);
    }
  const blocks = new Set<Element>();
  for (const hit of hits) {
    const block = blockOf(hit);
    if (block) blocks.add(block);
  }
  const wholes = new Set<Element>();
  for (const block of blocks) {
    let whole = block;
    for (let up = parentIn(block); up; up = parentIn(up)) {
      if (!up.matches(WHOLES) && !looksLikeCard(up)) continue;
      const box = boxInSight(up);
      if (box && shareIn(box, area) >= COVERED) whole = blockOf(up) ?? whole;
    }
    wholes.add(whole);
  }
  // The gaps between blocks are hits on what holds them: the blocks say more.
  const all = [...wholes];
  return all
    .filter((one) => !all.some((other) => other !== one && one.contains(other)))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .slice(0, AREA_BLOCKS_MAX);
}

/** Which of the blocks takes most of the area. */
export function mainBlock(area: PageBox, blocks: Element[]): Element | null {
  const size = (block: Element): number => {
    const box = boxInSight(block);
    return box ? shareIn(area, box) : 0;
  };
  return blocks.reduce<Element | null>((most, block) => (most && size(most) >= size(block) ? most : block), null);
}

// ── What it is called ──

function roleOf(element: Element): BlockRole {
  const { localName } = element;
  if (localName === "svg" || localName === "canvas") {
    const { width, height } = element.getBoundingClientRect();
    if (Math.max(width, height) < 48) return "icon";
    // Bars, lines, dots or words; an illustration is mostly paths.
    const isDrawnData = element.querySelectorAll("text, rect, line, polyline, circle").length >= 3;
    return localName === "canvas" || isDrawnData ? "chart" : "picture";
  }
  const own = ROLES.get(element.getAttribute("role")?.trim().split(/\s+/)[0]?.toLowerCase() ?? "");
  if (own) return own;
  if (element.matches("input[type=button], input[type=submit], input[type=reset], input[type=image]")) return "button";
  return ROLES.get(localName) ?? (element.querySelector(`${PARTS}, ${PICTURES}, ${PLAIN_CONTROLS}`) ? "block" : "text");
}

/** What names an element apart from its own text; "" for nothing. Hidden words count, so it needs no layout. */
export function nameOf(element: Element): string {
  const words = (one: Element | null | undefined): string => oneLine(one?.textContent);
  const labelled = oneLine(element.getAttribute("aria-label"));
  if (labelled) return labelled;
  const ids = element.getAttribute("aria-labelledby")?.trim().split(/\s+/) ?? [];
  const by = oneLine(ids.map((id) => words(document.getElementById(id))).join(" "));
  if (by) return by;
  switch (element.localName) {
    case "img":
      return oneLine(element.getAttribute("alt")) || oneLine(element.getAttribute("title"));
    case "svg":
      return words(element.querySelector(":scope > title"));
    case "input":
    case "select":
    case "textarea": {
      const [label] = (element as HTMLInputElement).labels ?? [];
      return words(label) || oneLine(element.getAttribute("placeholder")) || oneLine(element.getAttribute("name"));
    }
    case "table":
      return words(element.querySelector(":scope > caption"));
    case "tr":
      return words(element.firstElementChild);
    case "figure":
      return words(element.querySelector("figcaption")) || oneLine(element.querySelector("img")?.getAttribute("alt"));
    default:
      if (element.matches(TEXT_BLOCKS)) return "";
      return words(element.querySelector(`${HEADINGS}, legend, summary`)) || oneLine(element.getAttribute("title"));
  }
}

/** What a picture, a video or a frame shows; "" for others. */
export function mediaOf(element: Element): string {
  if (!element.matches("img, video, audio, iframe, embed, object")) return "";
  const source = element.getAttribute("src") ?? element.getAttribute("srcset") ?? element.getAttribute("data") ?? "";
  // What follows the ? is often only there to get past a cache.
  return source.startsWith("data:") ? source : source.replace(/[?#].*$/, "");
}

/** An element's text as the page shows it. */
export function textIn(element: Element): string {
  if (element instanceof HTMLElement) return element.innerText.trim();
  return [...element.querySelectorAll("text")].map(({ textContent }) => oneLine(textContent)).join("\n").trim();
}

function labelOf(element: Element): string {
  const words = nameOf(element) || (element.matches(PICTURES) ? "" : oneLine(textIn(element)));
  return words.length <= LABEL_SHOWN ? words : `${cut(words, LABEL_SHOWN).trimEnd()}…`;
}

// ── Where it is in the html ──

/** Whether a class or an id looks written by a person: one that a tool made (`css-1x2y3z`) is not in the source. */
const isWritten = (name: string): boolean =>
  /^[a-z][\w-]{0,39}$/i.test(name) &&
  !name.split(/[-_]+/).some((part) => part.length > 4 && /\d/.test(part) && /[a-z]/i.test(part));

const isOnly = (path: string): boolean => document.querySelectorAll(path).length === 1;

/** The way to an element: from an id that only it has, or from three steps up, further where that leads to others too. */
function pathOf(element: Element): string {
  const steps: string[] = [];
  for (let at: Element | null = element; at && at !== document.documentElement; at = at.parentElement) {
    if (at === document.body && steps.length > 0 && isOnly(steps.join(" > "))) break;
    const { localName, id, classList, parentElement } = at;
    const tag = CSS.escape(localName);
    if (isWritten(id) && isOnly(`#${id}`)) {
      steps.unshift(`${tag}#${id}`);
      break;
    }
    const name = [...classList].find(isWritten);
    const like = [...(parentElement?.children ?? [])].filter((one) => one.localName === localName);
    const isOne = like.filter((one) => !name || one.classList.contains(name)).length < 2;
    steps.unshift(`${tag}${name ? `.${name}` : ""}${isOne ? "" : `:nth-of-type(${like.indexOf(at) + 1})`}`);
    if (steps.length >= 3 && isOnly(steps.join(" > "))) break;
  }
  while (steps.length > 1 && steps.join(" > ").length > BLOCK_PATH_MAX) steps.shift();
  return cut(steps.join(" > "), BLOCK_PATH_MAX);
}

/** Its way down from the root by tags and numbers alone, for the anchor. */
export function placeOf(element: Element): string {
  const steps: string[] = [];
  for (let at: Element | null = element; at; at = at.parentElement) {
    let number = 1;
    for (let one = at.previousElementSibling; one; one = one.previousElementSibling)
      if (one.localName === at.localName) number++;
    steps.push(`${at.localName}:${number}`);
  }
  return steps.join("<");
}

export function describe(element: Element): PageBlock {
  return { path: pathOf(element), role: roleOf(element), label: cut(labelOf(element), BLOCK_LABEL_MAX) };
}
