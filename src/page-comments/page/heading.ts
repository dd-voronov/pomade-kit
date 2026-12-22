// The nearest heading at or above a place in the page: the last one in the text's order that holds or precedes
// it. One in a menu, a sidebar or a footer counts only for text in there.

const HEADINGS = "h1, h2, h3, h4, h5, h6, [role=heading]";
const ASIDE = "nav, aside, footer, dialog";

export function headingAbove(spot: Node): string {
  const all = [...document.querySelectorAll<HTMLElement>(HEADINGS)];
  for (let heading = all.pop(); heading; heading = all.pop()) {
    if (!heading.contains(spot) && !(heading.compareDocumentPosition(spot) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    const aside = heading.closest(ASIDE);
    if (aside && !aside.contains(spot)) continue;
    if (!heading.checkVisibility({ visibilityProperty: true })) continue;
    const words = heading.innerText.trim();
    if (words) return words;
  }
  return "";
}
