import { describe, expect, it } from "vitest";
import { PAGE_EDGE, PageText } from "./anchor.js";
import { blockAnchor, findBlock, isStillBlock, type BlockAnchor, type BlockFacts } from "./block-anchor.js";
import { readPageAnchor } from "./messages.js";

/** A piece of a made-up page: loose text, or an element. `is` names an element for the test alone. */
type Part = string | { is?: string; tag?: string; text?: string; id?: string; name?: string; media?: string; place?: string; alone?: boolean };
type Facts = BlockFacts & { is: string };

const TAG = "section";

/** The page's text, and the facts of its elements of one tag. Places count the elements of each tag, as siblings. */
function read(parts: Part[], tag = TAG): { page: PageText; all: Facts[] } {
  let text = PAGE_EDGE;
  const all: (Facts & { tag: string })[] = [];
  const count = new Map<string, number>();
  for (const part of parts) {
    const { is = "", tag: own = TAG, text: words = "", id = "", name = "", media = "", place, alone } = typeof part === "string" ? { text: part } : part;
    const start = text.length;
    text += words.replace(/\s+/g, "");
    if (typeof part === "string") continue;
    const number = (count.get(own) ?? 0) + 1;
    count.set(own, number);
    all.push({ is, tag: own, span: { start, end: text.length }, id, name, media, place: place ?? `${own}:${number}`, alone: alone ?? false });
  }
  for (const one of all) one.alone ||= count.get(one.tag) === 1;
  return { page: new PageText(text + PAGE_EDGE), all: all.filter((one) => one.tag === tag) };
}

function anchorIn(parts: Part[], tag = TAG): BlockAnchor {
  const { page, all } = read(parts, tag);
  const picked = all.find(({ is }) => is === "it");
  if (!picked) throw new Error("Nothing is picked");
  const anchor = readPageAnchor(JSON.parse(JSON.stringify(blockAnchor(page, tag, picked, all))));
  if (anchor?.kind !== "block") throw new Error("The anchor does not read back");
  return anchor;
}

/** What is found on the page `now` for the element that `it` is in `was`. */
function find(was: Part[], now: Part[], tag = TAG): string | null {
  const { page, all } = read(now, tag);
  const found = findBlock(page, anchorIn(was, tag), all);
  return found && (all.find((one) => one === found)?.is ?? null);
}

const ABOVE = "The beds were watered in the morning and again in the evening.";
const BELOW = "Nothing else happened in the greenhouse this week.";
const card = (is: string, text: string, more: Partial<Exclude<Part, string>> = {}): Part => ({ is, text, ...more });

describe("the block is found", () => {
  it.each<[string, Part[], Part[]]>([
    ["on the same page", [ABOVE, card("it", "Check the lines"), BELOW], [ABOVE, card("it", "Check the lines"), BELOW]],
    ["moved elsewhere with its text", [ABOVE, card("it", "Check the lines"), card("", "Seeds"), BELOW], [card("", "Seeds"), BELOW, card("it", "Check the lines"), "New"]],
    ["with other markup in it", [card("it", "Check the lines")], [card("it", "Check\n  the lines")]],
    ["by its id, its content all new", [ABOVE, card("it", "Check the lines", { id: "todo" }), card("", "x")], [card("", "y"), "New", card("it", "Replant", { id: "todo" })]],
    ["by its heading, its content all new", [ABOVE, card("it", "Costs 40 euros", { name: "Costs" }), card("", "x")], [card("", "y"), "New", card("it", "Costs nothing", { name: "Costs" })]],
    ["the only one of its tag, with some words changed", [ABOVE, card("it", "Seeds cost 40 euros and two hours"), BELOW], [ABOVE, card("it", "Seeds cost 55 euros and two hours"), BELOW]],
    ["one of the same cards, by what is around it", [card("", "Buy"), "Alpha pear", card("it", "Buy"), "Beta plum", card("", "Buy"), "Gamma fig"], ["New", card("", "Buy"), "Alpha pear", card("it", "Buy"), "Beta plum", card("", "Buy"), "Gamma fig"]],
    ["one of the same cards, by its id", [card("", "Buy now!"), card("it", "Buy now!", { id: "beta" })], [card("it", "Buy now!", { id: "beta" }), card("", "Buy now!"), card("", "Buy now!")]],
  ])("%s", (_name, was, now) => expect(find(was, now)).toBe("it"));

  it("in place, among elements of one tag right inside each other", () => {
    const wrap = (is: string, place: string): Part[] => {
      const outer = card(is === "outer" ? "it" : "outer", "", { place: "a" });
      return [ABOVE, outer, card(is === "inner" ? "it" : "inner", "Check the lines", { place })];
    };
    // Both hold the text: the outer one's span is made the same.
    const nested = (is: string): { page: PageText; all: Facts[] } => {
      const { page, all } = read(wrap(is, "b"));
      return { page, all: all.map((one) => ({ ...one, span: all[1]?.span ?? one.span })) };
    };
    for (const is of ["outer", "inner"]) {
      const { page, all } = nested(is);
      const picked = all.find((one) => one.is === "it");
      if (!picked) throw new Error("Nothing is picked");
      expect(findBlock(page, blockAnchor(page, TAG, picked, all), all)).toBe(picked);
    }
  });
});

describe("a block without words is found", () => {
  const chart = (is: string, more: Partial<Exclude<Part, string>> = {}): Part => ({ is, tag: "canvas", ...more });
  const picture = (is: string, media: string, name = ""): Part => ({ is, tag: "img", media, name });

  it.each<[string, Part[], Part[], string | null]>([
    ["between the same words", [ABOVE, chart("it"), BELOW], [ABOVE, chart("it"), BELOW], "it"],
    ["the page changed far from it", ["Old", ABOVE, chart("it"), BELOW], ["New", ABOVE, chart("it"), BELOW, "End"], "it"],
    ["never when one of two went", [ABOVE, chart("it"), chart(""), BELOW], [ABOVE, chart("other"), BELOW], null],
    ["never when one came beside it", [ABOVE, chart("it"), BELOW], [ABOVE, chart("new"), chart("it"), BELOW], null],
    ["never when the words before it changed", [ABOVE, chart("it"), BELOW], ["Other", chart("other"), BELOW], null],
    ["never at another place", [ABOVE, chart("it"), BELOW], [ABOVE, chart("other", { place: "div:1" }), BELOW], null],
  ])("%s", (_name, was, now, found) => expect(find(was, now, "canvas")).toBe(found));

  it.each<[string, Part[], Part[], string | null]>([
    ["by its file", [ABOVE, picture("it", "a.png"), picture("", "b.png")], [picture("", "b.png"), "New", picture("it", "a.png")], "it"],
    ["by its name", [picture("it", "a.png", "Bed 7"), picture("", "b.png")], [picture("", "c.png"), picture("it", "d.png", "Bed 7")], "it"],
    ["with another file, between the same words", [ABOVE, picture("it", "a.png"), BELOW], [ABOVE, picture("it", "b.png"), BELOW], "it"],
    ["never by a file that is there twice", [ABOVE, picture("it", "a.png"), BELOW], ["New", picture("", "a.png"), picture("", "a.png")], null],
  ])("a picture: %s", (_name, was, now, found) => expect(find(was, now, "img")).toBe(found));

  it("on a page where numbers run, but not when the numbers right beside it changed", () => {
    const tick = (n: number, is = "it"): Part[] => [`Tick ${n}`, "Alpha Beta", chart(is), "Gamma"];
    expect(find(tick(9), tick(10), "canvas")).toBe("it");
    expect(find([...tick(9), chart("")], [...tick(10), chart("")], "canvas")).toBe("it");
    const beds = (...numbers: number[]): Part[] => numbers.flatMap((n) => [`Bed ${n}`, chart(n === 1 ? "it" : "other")]);
    expect(find(beds(1, 2, 3), beds(3, 2, 1), "canvas")).toBeNull();
    expect(find(beds(1, 2, 3), beds(2, 3), "canvas")).toBeNull();
  });

  it("never in a long list of the same, where one of them went", () => {
    const list = (count: number, it = -1): Part[] =>
      Array.from({ length: count }, (_, i) => [chart(i === it ? "it" : "other"), "10 kg"]).flat();
    expect(find(list(40, 20), list(39), "canvas")).toBeNull();
    const numbers = (count: number, it = -1): Part[] =>
      Array.from({ length: count }, (_, i) => ({ is: i === it ? "it" : "other", tag: "svg", text: "0 10" }));
    expect(find(numbers(40, 20), numbers(39), "svg")).toBeNull();
  });

  it("a chart keeps its place while its numbers change", () => {
    const svg = (is: string, text: string): Part => ({ is, tag: "svg", text });
    expect(find([ABOVE, svg("it", "0 10 20"), BELOW], [ABOVE, svg("it", "0 500 1000"), BELOW], "svg")).toBe("it");
    expect(find([ABOVE, svg("it", "0 10"), svg("", "5 6"), BELOW], [ABOVE, svg("other", "5 6"), BELOW], "svg")).toBeNull();
  });
});

describe("another block is never taken for it", () => {
  const row = (is: string, text: string, more: Partial<Exclude<Part, string>> = {}): Part => ({ is, text, ...more });
  it.each<[string, Part[], Part[]]>([
    ["it is gone", [ABOVE, card("it", "Check the lines"), BELOW], [ABOVE, BELOW]],
    ["it is gone and the next one took its place", [row("", "Alpha needs water"), row("it", "Beta needs water"), row("", "Gamma needs water")], [row("", "Alpha needs water"), row("", "Gamma needs water")]],
    ["the last of a list became another", [row("", "Alpha needs water"), row("it", "Beta needs water")], [row("", "Alpha needs water"), row("", "Gamma needs water")]],
    ["the same cards, and the text around changed", [card("", "Buy"), "Alpha", card("it", "Buy"), "Beta"], [card("", "Buy"), "Delta", card("", "Buy"), "Epsilon"]],
    ["the same cards, and one of them went", [card("", "Buy now!"), card("it", "Buy now!"), card("", "Buy now!")], [card("", "Buy now!"), card("", "Buy now!")]],
    ["an id that counts", [row("", "Alpha", { id: "row-1" }), row("it", "Beta", { id: "row-2" })], [row("", "Beta two", { id: "row-1" }), row("", "Gamma", { id: "row-2" })]],
    ["a name that is a number", [row("", "1 Alpha", { name: "1" }), row("it", "2 Beta", { name: "2" })], [row("", "1 Gamma", { name: "1" }), row("", "2 Alpha", { name: "2" })]],
    ["a name that several have now", [card("it", "Costs 40", { name: "Costs" }), card("", "x")], [card("", "Costs 1", { name: "Costs" }), card("", "Costs 2", { name: "Costs" })]],
    ["a name that several had", [card("it", "Costs 40", { name: "Costs" }), card("", "Costs 50", { name: "Costs" })], [card("", "Costs 1", { name: "Costs" }), card("", "x")]],
    ["the only one of its tag, all rewritten", [ABOVE, card("it", "Seeds cost 40 euros"), BELOW], [ABOVE, card("", "Who waters the beds in July?"), BELOW]],
    ["a short text that is elsewhere now", ["One", card("it", "OK"), "Two", card("", "x")], ["Three", card("", "x"), "Four", card("", "OK"), "Five"]],
  ])("%s", (_name, was, now) => expect(find(was, now)).toBeNull());

  it("the same words in an element of another tag", () => {
    expect(find([{ is: "it", tag: "p", text: "Check the lines" }], [{ tag: "li", text: "Check the lines" }], "p")).toBeNull();
  });
});

describe("the element that was the block", () => {
  const still = (was: Part[], now: Part[], tag = TAG): boolean => {
    const { page, all } = read(now, tag);
    const known = all.find(({ is }) => is === "it");
    if (!known) throw new Error("No element");
    return isStillBlock(page, anchorIn(was, tag), known);
  };
  it.each<[string, Part[], Part[], boolean]>([
    ["is it with the same text, wherever it is", [card("", "Buy"), card("it", "Buy")], ["New", card("it", "Buy"), card("", "Buy")], true],
    ["is it while a number in it runs", [ABOVE, card("it", "Frame 9"), card("", "x")], [ABOVE, card("it", "Frame 10"), card("", "x")], true],
    ["is not it when it moved up a list", [card("it", "Bed 1"), card("", "Bed 2"), card("", "Bed 3")], [card("it", "Bed 2"), card("", "Bed 3")], false],
    ["is not it with other words", [ABOVE, card("it", "Beta"), BELOW], [ABOVE, card("it", "Gamma"), BELOW], false],
    ["is not it without its words", [ABOVE, card("it", "Beta"), BELOW], [ABOVE, card("it", ""), BELOW], false],
  ])("%s", (_name, was, now, expected) => expect(still(was, now)).toBe(expected));

  it("shows the same picture, or a canvas nobody can tell apart", () => {
    const one = (tag: string, media = ""): Part[] => [ABOVE, { is: "it", tag, media }];
    expect(still(one("img", "a.png"), one("img", "a.png"), "img")).toBe(true);
    expect(still(one("img", "a.png"), one("img", "b.png"), "img")).toBe(false);
    expect(still(one("canvas"), ["New", ...one("canvas")], "canvas")).toBe(true);
  });
});
