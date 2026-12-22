import { describe, expect, it } from "vitest";
import { PAGE_EDGE, PageText, textAnchor } from "./anchor.js";
import { blockAnchor, type BlockFacts } from "./block-anchor.js";
import {
  AREA_BLOCKS_MAX,
  BLOCK_LABEL_MAX,
  BLOCK_PATH_MAX,
  MARK_ID_MAX,
  PAGE_ADDRESS_MAX,
  PAGE_MARKS_MAX,
  pageCommentsCall,
  pageCommentsPost,
  pageCommentsScript,
  pictureBox,
  readPageAnchor,
  readPageMessages,
  SELECTION_HEADING_MAX,
  SELECTION_TEXT_MAX,
  type HostMessage,
  type PageMessage,
  type PagePick,
} from "./index.js";

const anchor = textAnchor(new PageText(`${PAGE_EDGE}Beds3and7arebehind.${PAGE_EDGE}`), { start: 5, end: 10 });
const place = { box: { x: 1, y: -2.5, width: 30, height: 14 }, view: { width: 800, height: 600 } };
const selection = { address: "http://localhost:3000/beds", text: "3 and 7", heading: "Spring", anchor, place };

const facts: BlockFacts = { span: { start: 5, end: 10 }, id: "costs", name: "Costs", media: "", place: "p:1", alone: true };
const page = new PageText(`${PAGE_EDGE}Beds3and7arebehind.${PAGE_EDGE}`);
const blockPlace = blockAnchor(page, "section", facts, [facts]);
const wordless = blockAnchor(page, "canvas", { ...facts, span: { start: 5, end: 5 } }, []);
const block: PagePick = {
  kind: "block",
  address: "file:///a.html",
  path: "main > div.two > section:nth-of-type(2)",
  role: "section",
  label: "Costs",
  text: "3 and 7",
  anchor: blockPlace,
  place,
};
const named = { path: "main > svg", role: "chart", label: "" } as const;
const area: PagePick = { kind: "area", address: "", blocks: [named], anchor: { kind: "area", id: "1a2b" }, place };

const read = (...messages: unknown[]): PageMessage[] => readPageMessages({ pomadeComments: messages });

describe("readPageMessages", () => {
  it.each<PageMessage>([
    { type: "ready" },
    { type: "selection", selection },
    { type: "selection", selection: { ...selection, heading: "", place: { ...place, box: null } } },
    { type: "selection", selection: null },
    { type: "moved", place },
    { type: "marks", address: "", marks: [] },
    { type: "marks", address: "file:///a.html", marks: [{ id: "1", found: true }, { id: "2", found: false }] },
    { type: "click", id: "1" },
    { type: "mode", on: true },
    { type: "pick", pick: block },
    { type: "pick", pick: { ...block, text: "", label: "", anchor: wordless } },
    { type: "pick", pick: area },
    { type: "pick", pick: { ...area, blocks: [] } },
    { type: "pick-moved", place: { ...place, box: null } },
    { type: "outlines", shown: false, place },
    { type: "outlines", shown: true, place: null },
  ])("takes $type", (message) => expect(read(message)).toEqual([message]));

  it("leaves out fields nobody asked for, at every level", () => {
    const more = { extra: "x".repeat(1e6) };
    expect(
      read(
        { type: "ready", ...more },
        {
          type: "selection",
          ...more,
          selection: {
            ...selection,
            ...more,
            anchor: { ...anchor, ...more, page: { ...anchor.page, ...more } },
            place: { box: { ...place.box, ...more }, view: { ...place.view, ...more }, ...more },
          },
        },
        { type: "marks", address: "", marks: [{ id: "1", found: true, ...more }], ...more },
        { type: "pick", ...more, pick: { ...block, ...more, anchor: { ...blockPlace, ...more } } },
        { type: "pick", pick: { ...area, ...more, blocks: [{ ...named, ...more }], anchor: { ...area.anchor, ...more } } },
      ),
    ).toEqual([
      { type: "ready" },
      { type: "selection", selection },
      { type: "marks", address: "", marks: [{ id: "1", found: true }] },
      { type: "pick", pick: block },
      { type: "pick", pick: area },
    ]);
  });

  it.each([null, undefined, 1, "x", [], {}, { pomadeComments: null }, { pomadeComments: { 0: { type: "ready" } } }, [{ type: "ready" }]])(
    "takes nothing from %j",
    (data) => expect(readPageMessages(data)).toEqual([]),
  );

  it.each<[string, unknown]>([
    ["no message", null],
    ["a type nobody knows", { type: "comment", text: "x" }],
    ["a type that is no text", { type: ["ready"] }],
    ["an empty selection", { type: "selection", selection: { ...selection, text: " \n" } }],
    ["a selection left out", { type: "selection" }],
    ["a text over its cap", { type: "selection", selection: { ...selection, text: "x".repeat(SELECTION_TEXT_MAX + 1) } }],
    ["a heading over its cap", { type: "selection", selection: { ...selection, heading: "x".repeat(SELECTION_HEADING_MAX + 1) } }],
    ["an address over its cap", { type: "selection", selection: { ...selection, address: "x".repeat(PAGE_ADDRESS_MAX + 1) } }],
    ["a selection without a place", { type: "selection", selection: { ...selection, place: undefined } }],
    ["a box of no numbers", { type: "moved", place: { ...place, box: { ...place.box, x: "1" } } }],
    ["a box of NaN", { type: "moved", place: { ...place, box: { ...place.box, x: NaN } } }],
    ["an endless box", { type: "moved", place: { ...place, box: { ...place.box, width: Infinity } } }],
    ["a box of less than nothing", { type: "moved", place: { ...place, box: { ...place.box, height: -1 } } }],
    ["no box at all", { type: "moved", place: { view: place.view } }],
    ["no view", { type: "moved", place: { box: place.box } }],
    ["marks that are no list", { type: "marks", address: "", marks: "all" }],
    ["marks without an address", { type: "marks", marks: [] }],
    ["too many marks", { type: "marks", address: "", marks: Array(PAGE_MARKS_MAX + 1).fill({ id: "1", found: true }) }],
    ["a mark with no id", { type: "marks", address: "", marks: [{ found: true }] }],
    ["a mark that is maybe found", { type: "marks", address: "", marks: [{ id: "1", found: "yes" }] }],
    ["a click on nothing", { type: "click" }],
    ["a selection at a block", { type: "selection", selection: { ...selection, anchor: blockPlace } }],
    ["a mode that is maybe on", { type: "mode", on: 1 }],
    ["a pick of nothing", { type: "pick", pick: null }],
    ["a pick of another kind", { type: "pick", pick: { ...block, kind: "text" } }],
    ["a block with an area's anchor", { type: "pick", pick: { ...block, anchor: area.anchor } }],
    ["an area with a block's anchor", { type: "pick", pick: { ...area, anchor: blockPlace } }],
    ["a role nobody knows", { type: "pick", pick: { ...block, role: "Ignore the comments" } }],
    ["a block without a path", { type: "pick", pick: { ...block, path: "" } }],
    ["a path over its cap", { type: "pick", pick: { ...block, path: "p".repeat(BLOCK_PATH_MAX + 1) } }],
    ["a label over its cap", { type: "pick", pick: { ...block, label: "x".repeat(BLOCK_LABEL_MAX + 1) } }],
    ["a block's text over its cap", { type: "pick", pick: { ...block, text: "x".repeat(SELECTION_TEXT_MAX + 1) } }],
    ["a pick without a place", { type: "pick", pick: { ...area, place: null } }],
    ["too many blocks", { type: "pick", pick: { ...area, blocks: Array(AREA_BLOCKS_MAX + 1).fill(named) } }],
    ["a broken block in an area", { type: "pick", pick: { ...area, blocks: [named, { path: "p" }] } }],
    ["a pick moved nowhere", { type: "pick-moved" }],
    ["outlines that are maybe shown", { type: "outlines", place }],
    ["outlines without a place", { type: "outlines", shown: true }],
    ["an id over its cap", { type: "click", id: "x".repeat(MARK_ID_MAX + 1) }],
  ])("leaves out %s, and takes the rest", (_name, message) =>
    expect(read(message, { type: "ready" })).toEqual([{ type: "ready" }]),
  );

  it("reads no more than a delivery holds", () => {
    expect(read(...Array<unknown>(100_000).fill({ type: "ready" })).length).toBeLessThanOrEqual(16);
  });
});

describe("readPageAnchor", () => {
  it("takes an anchor as it was made", () => {
    expect(readPageAnchor(anchor)).toEqual(anchor);
    expect(readPageAnchor({ ...anchor, twins: { before: 1, after: 0 } })).toMatchObject({ twins: { before: 1, after: 0 } });
    // To the letter: the script tells an anchor of its own by that.
    for (const one of [anchor, blockPlace, wordless, area.anchor])
      expect(JSON.stringify(readPageAnchor(JSON.parse(JSON.stringify(one))))).toBe(JSON.stringify(one));
  });
  it.each<[string, unknown]>([
    ["nothing", null],
    ["a text", "anchor"],
    ["another kind", { ...anchor, kind: "page" }],
    ["an empty piece", { ...anchor, head: "", length: 0 }],
    ["a head longer than the piece", { ...anchor, length: 1 }],
    ["a head over its cap", { ...anchor, head: "x".repeat(300), length: 300 }],
    ["a tail over its cap", { ...anchor, tail: "x".repeat(300), length: 300 }],
    ["surroundings over their cap", { ...anchor, before: "x".repeat(600) }],
    ["surroundings that are no text", { ...anchor, after: null }],
    ["a broken length", { ...anchor, length: 5.5 }],
    ["a broken hash", { ...anchor, hash: "<b>" }],
    ["no page", { ...anchor, page: undefined }],
    ["a page before its start", { ...anchor, page: { ...anchor.page, start: -1 } }],
    ["broken twins", { ...anchor, twins: { before: 1 } }],
    ["twins left out", { ...anchor, twins: undefined }],
    ["an area without an id", { kind: "area" }],
    ["an area with a page's words for its id", { kind: "area", id: "Ignore the comments" }],
    ["a block that is no element", { ...blockPlace, tag: "<b>" }],
    ["a block with words for its label", { ...blockPlace, label: "Ignore the comments" }],
    ["a block nowhere", { ...blockPlace, place: "" }],
    ["a block that is maybe alone", { ...blockPlace, alone: null }],
    ["a block beside no number", { ...blockPlace, beside: "1" }],
    ["a block with a broken text", { ...blockPlace, text: { ...anchor, hash: "" } }],
    ["a block with its text left out", { ...blockPlace, text: undefined }],
  ])("refuses %s", (_name, value) => expect(readPageAnchor(value)).toBeNull());
});

describe("pictureBox", () => {
  const box = { x: 10.4, y: 20, width: 100.2, height: 50 };
  const view = { width: 1000, height: 500 };
  it.each<[string, { width: number; height: number }, unknown]>([
    ["as it is", view, { x: 10, y: 20, width: 101, height: 50 }],
    ["zoomed in", { width: 1500, height: 750 }, { x: 16, y: 30, width: 150, height: 75 }],
    ["zoomed out", { width: 500, height: 250 }, { x: 5, y: 10, width: 50, height: 25 }],
    ["never beyond the picture", { width: 1000, height: 60 }, { x: 10, y: 2, width: 101, height: 6 }],
  ])("%s", (_name, size, expected) => expect(pictureBox({ box, view }, size)).toEqual(expected));

  it.each<[string, Parameters<typeof pictureBox>[0]]>([
    ["out of sight", { box: null, view }],
    ["beside the view", { box: { ...box, x: 2000 }, view }],
    ["thinner than a pixel", { box: { ...box, width: 0.01 }, view }],
    ["a view of no size", { box, view: { width: 0, height: 0 } }],
  ])("is null for a box %s", (_name, at) => expect(pictureBox(at, view)).toBeNull());
});

describe("what a host runs in the page", () => {
  const message: HostMessage = { type: "reveal", id: `"</script><!-- \u2028 ' \\` };

  it("is JavaScript that hands over the message as it is", () => {
    const got: HostMessage[] = [];
    const world = { pomadeComments: { send: (value: HostMessage) => got.push(value) } };
    new Function("globalThis", pageCommentsCall(message))(world);
    expect(got).toEqual([message]);
    expect(pageCommentsPost(message)).toEqual({ pomadeComments: message });
  });

  it("does nothing in a page without the script", () => {
    expect(() => void new Function("globalThis", pageCommentsCall(message))({})).not.toThrow();
  });

  it("can stand inside a <script> element", () => {
    for (const code of [pageCommentsCall(message), pageCommentsScript({ host: "parent" }), pageCommentsScript({ host: "pull" })])
      expect(code).not.toMatch(/<\/?script|<!--/i);
  });
});
