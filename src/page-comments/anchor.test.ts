import { describe, expect, it } from "vitest";
import { CONTEXT_MAX, findText, PAGE_EDGE, PageText, PIECE_END_MAX, textAnchor, type Span } from "./anchor.js";
import { readPageAnchor } from "./messages.js";

/** A page's text with the piece meant between [[ and ]]; without them, the page has no such piece. */
function read(marked: string): { page: PageText; span: Span | null } {
  const bare = marked.replace(/\s+/g, "");
  const start = bare.indexOf("[[");
  const end = bare.indexOf("]]") - 2;
  const page = new PageText(PAGE_EDGE + bare.replace(/\[\[|\]\]/g, "") + PAGE_EDGE);
  return { page, span: start === -1 ? null : { start: start + 1, end: end + 1 } };
}

function anchorIn(marked: string) {
  const { page, span } = read(marked);
  if (!span) throw new Error("Nothing is marked");
  return textAnchor(page, span);
}

/** What becomes of a piece marked in `was` when the page is `now`: it is where `now` marks it, or not found. */
function expectFound(was: string, now: string): void {
  // By way of a file, as a host keeps it.
  const anchor = readPageAnchor(JSON.parse(JSON.stringify(anchorIn(was))));
  if (anchor?.kind !== "text") throw new Error("The anchor does not read back");
  const { page, span } = read(now);
  expect(findText(page, anchor)).toEqual(span);
}

const FILLER = "The beds were watered in the morning and again before the evening. ";
const row = (name: string, action = "Details"): string => `${name} 10 kg ${action} `;

describe("one occurrence", () => {
  it.each<[string, string, string]>([
    ["the page is the same", "Beds [[3 and 7]] are behind.", "Beds [[3 and 7]] are behind."],
    ["only white space changed", "Beds [[3 and\n   7]] are behind.", "Beds\n\n[[3 and 7]] are   behind."],
    ["text was added far above", `Intro. ${FILLER}[[Yield]] is down.`, `New part. Intro. ${FILLER}[[Yield]] is down.`],
    ["text was added far below", `[[Yield]] is down. ${FILLER}`, `[[Yield]] is down. ${FILLER} And a new part.`],
    ["the words before it changed", `${FILLER}[[Yield]] is down in all beds.`, `Something else. [[Yield]] is down in all beds.`],
    ["the words after it changed", `${FILLER}[[Yield]] is down.`, `${FILLER}[[Yield]] is up again, all is well.`],
    ["the text moved with its surroundings", `One. ${FILLER}[[Yield]] is down in all beds. Two.`, `Two. ${FILLER}[[Yield]] is down in all beds. One.`],
    ["it stands at the very start", "[[Yield]] is down in all of the beds.", `[[Yield]] is down in all of the beds. ${FILLER}`],
    ["it stands at the very end", `${FILLER}[[Yield]]`, `More. ${FILLER}[[Yield]]`],
    ["it is the whole page", "[[Yield]]", "[[Yield]]"],
    ["a long piece, all around it is new", "A [[sentence that is long enough to be known by its words alone]] b", "x [[sentence that is long enough to be known by its words alone]] y"],
    ["it was changed", `${FILLER}[[Yield]] is down.`, `${FILLER}Harvest is down.`],
    ["it was removed", `${FILLER}[[Yield]] is down.`, `${FILLER}is down.`],
    ["the page is empty", `${FILLER}[[Yield]] is down.`, ""],
    ["its words are in other surroundings only", `${FILLER}[[Yield]] is down in all beds.`, "We talk about Yield some other day."],
    ["a letter's case changed", `${FILLER}[[Yield]] is down.`, `${FILLER}yield is down.`],
  ])("%s", (_name, was, now) => expectFound(was, now));
});

describe("the same words elsewhere", () => {
  const table = [row("Alpha"), row("Beta"), row("Gamma")];
  const [alpha = "", beta = "", gamma = ""] = table;
  const marked = (text: string): string => text.replace("Details", "[[Details]]");
  const was = `Stock ${alpha}${marked(beta)}${gamma}End of the list.`;

  it.each<[string, string]>([
    ["nothing changed", was],
    ["a part was added above", `New. ${was}`],
    ["the row above was removed", `Stock ${marked(beta)}${gamma}End of the list.`],
    // It could be the row's own word or, had each row begun with it, the next row's.
    ["the text right beside it was removed", `Stock ${alpha}${beta}End of the list.`],
    ["a row came between", `Stock ${alpha}${row("Delta")}${marked(beta)}${gamma}End of the list.`],
    ["the rows changed places", `Stock ${gamma}${marked(beta)}${alpha}End of the list.`.replace("[[Details]]", "Details")],
    ["the row itself was removed", `Stock ${alpha}${gamma}End of the list.`],
    ["the row was removed and another one added", `Stock ${alpha}${gamma}${row("Delta")}End of the list.`],
    ["its word was changed, the others stay", `Stock ${alpha}${row("Beta", "More")}${gamma}End of the list.`],
    ["only another occurrence is left", `Stock ${alpha}End of the list.`],
    ["the part with it was doubled", `Stock ${alpha}${beta}${gamma}${alpha}${beta}${gamma}End of the list.`],
  ])("%s", (_name, now) => expectFound(was, now));

  it("tells each of many like rows from the others", () => {
    const names = Array.from({ length: 40 }, (_, i) => `Bed ${i}`);
    const page = (pick: number): string => names.map((name, i) => (i === pick ? marked(row(name)) : row(name))).join("");
    for (let i = 0; i < names.length; i++) expectFound(page(i), `A new title. ${page(i)}`);
  });

  it("a second occurrence that came later does not take the mark", () => {
    expectFound(`${FILLER}[[Yield]] is down in all beds.`, `Yield! ${FILLER}[[Yield]] is down in all beds.`);
  });

  describe("in surroundings that are the same too", () => {
    const block = `${FILLER.repeat(20)} Details `;
    const twice = `${block}${marked(block)}${block}`;
    it("is found while the page is the same", () => expectFound(twice, twice));
    it("is not guessed once the page is another", () => expectFound(twice, `New. ${block}${block}${block}`));
    it("keeps the kept text within its cap", () => {
      const anchor = anchorIn(twice);
      expect(anchor.before.length).toBeLessThanOrEqual(CONTEXT_MAX + 1);
      expect(anchor.after.length).toBeLessThanOrEqual(CONTEXT_MAX + 1);
    });
  });

  it("one item of a list of equal words is not guessed", () => {
    expectFound("Go Go [[Go]] Go Go", "Go Go [[Go]] Go Go");
    expectFound("Go Go [[Go]] Go Go", "Go Go Go Go");
    expectFound("Go Go [[Go]] Go Go", "Start Go Go Go Go Go");
  });
});

describe("a long piece", () => {
  const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ");
  it("is kept by its ends", () => {
    const anchor = anchorIn(`a [[${long}]] b`);
    expect(anchor.head).toHaveLength(PIECE_END_MAX);
    expect(anchor.tail).toHaveLength(PIECE_END_MAX);
    expect(JSON.stringify(anchor).length).toBeLessThan(1500);
  });
  it("is found, and not once its middle changed", () => {
    expectFound(`a [[${long}]] b`, `new text here [[${long}]] and after`);
    expectFound(`a [[${long}]] b`, `a ${long.replace("word150", "wort150")} b`);
  });
});

describe("characters of two halves", () => {
  it("are never cut", () => {
    const plants = "🌱".repeat(400);
    for (const shift of ["", "x"]) {
      const anchor = anchorIn(`${shift}${plants}[[${shift}${plants}!]]${shift}${plants}`);
      for (const part of [anchor.head, anchor.tail, anchor.before, anchor.after]) expect(part).not.toMatch(/\p{Cs}/u);
      expect(readPageAnchor(anchor)).toEqual(anchor);
    }
  });
  it("a selection of one half takes the whole", () => {
    const page = new PageText(`${PAGE_EDGE}ab🌱cd${PAGE_EDGE}`);
    expect(textAnchor(page, { start: 4, end: 5 }).head).toBe("🌱");
    expect(findText(page, textAnchor(page, { start: 4, end: 5 }))).toEqual({ start: 3, end: 5 });
  });
});

it("a page of nothing but one letter answers fast and does not guess", () => {
  const page = new PageText(PAGE_EDGE + "a".repeat(200_000) + PAGE_EDGE);
  const began = performance.now();
  const anchor = textAnchor(page, { start: 100_000, end: 100_001 });
  expect(findText(page, anchor)).toEqual({ start: 100_000, end: 100_001 });
  expect(findText(new PageText(PAGE_EDGE + "a".repeat(200_001) + PAGE_EDGE), anchor)).toBeNull();
  expect(performance.now() - began).toBeLessThan(5000);
});
