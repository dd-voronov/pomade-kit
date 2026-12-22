// Draws the marks as CSS custom highlights: no element, attribute or class of the page changes and nothing moves.
// With no marks there is nothing of it in the document.

import type { MarkLook } from "../messages.js";

const LOOKS: Record<MarkLook, { name: string; priority: number; style: string }> = {
  comment: { name: "pomade-comment", priority: 0, style: "background-color: rgba(217, 138, 31, 0.2)" },
  active: { name: "pomade-comment-active", priority: 1, style: "background-color: rgba(217, 138, 31, 0.42)" },
  draft: { name: "pomade-comment-draft", priority: 2, style: "background-color: rgba(79, 184, 216, 0.3)" },
};

const UNDERLINE = "text-decoration: underline; text-decoration-color: rgb(217, 138, 31)";
const CSS_TEXT = `@media screen {
  ::highlight(${LOOKS.comment.name}) { ${LOOKS.comment.style}; ${UNDERLINE} }
  ::highlight(${LOOKS.active.name}) { ${LOOKS.active.style}; ${UNDERLINE} }
  ::highlight(${LOOKS.draft.name}) { ${LOOKS.draft.style} }
}`;

const sameRange = (a: StaticRange, b: StaticRange | undefined): boolean =>
  a.startContainer === b?.startContainer &&
  a.startOffset === b.startOffset &&
  a.endContainer === b.endContainer &&
  a.endOffset === b.endOffset;

export class Painter {
  private sheet: CSSStyleSheet | null = null;
  private drawn = new Map<MarkLook, { highlight: Highlight; ranges: StaticRange[] }>();

  /** Draws these marks and no others. What is drawn already stays untouched, so a page that renders all the time
   *  is not styled anew each time. The ranges are static: the page can reach a highlight's ranges, and cannot change
   *  these. */
  draw(marks: { look: MarkLook; range: StaticRange }[]): void {
    for (const look of Object.keys(LOOKS) as MarkLook[]) {
      const { name, priority } = LOOKS[look];
      const ranges = marks.filter((mark) => mark.look === look).map((mark) => mark.range);
      const now = this.drawn.get(look);
      if (ranges.length === 0) {
        if (now) CSS.highlights.delete(name);
        this.drawn.delete(look);
        continue;
      }
      if (
        now?.ranges.length === ranges.length &&
        now.ranges.every((range, i) => sameRange(range, ranges[i])) &&
        this.isIntact(look)
      )
        continue;
      const highlight = new Highlight(...ranges);
      highlight.priority = priority;
      CSS.highlights.set(name, highlight);
      this.drawn.set(look, { highlight, ranges });
    }
    this.style(marks.length > 0);
  }

  /** Whether the marks are still as drawn: a page that clears its own highlights or sets its style sheets takes
   *  them along. */
  get intact(): boolean {
    if (this.sheet && !document.adoptedStyleSheets.includes(this.sheet)) return false;
    return [...this.drawn.keys()].every((look) => this.isIntact(look));
  }

  private isIntact(look: MarkLook): boolean {
    const drawn = this.drawn.get(look);
    if (!drawn) return true;
    const { highlight, ranges } = drawn;
    return (
      CSS.highlights.get(LOOKS[look].name) === highlight &&
      highlight.size === ranges.length &&
      ranges.every((range) => highlight.has(range))
    );
  }

  private style(on: boolean): void {
    const sheets = document.adoptedStyleSheets;
    if (!on) {
      if (this.sheet) document.adoptedStyleSheets = sheets.filter((sheet) => sheet !== this.sheet);
      this.sheet = null;
      return;
    }
    if (this.sheet && sheets.includes(this.sheet)) return;
    this.sheet = new CSSStyleSheet();
    this.sheet.replaceSync(CSS_TEXT);
    document.adoptedStyleSheets = [...sheets, this.sheet];
  }
}
