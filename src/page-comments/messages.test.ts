import { describe, expect, it } from "vitest";
import { PAGE_EDGE, PageText, textAnchor } from "./anchor.js";
import {
  MARK_ID_MAX,
  PAGE_ADDRESS_MAX,
  PAGE_MARKS_MAX,
  pageCommentsCall,
  pageCommentsPost,
  pageCommentsScript,
  readPageAnchor,
  readPageMessages,
  SELECTION_HEADING_MAX,
  SELECTION_TEXT_MAX,
  type HostMessage,
  type PageMessage,
} from "./index.js";

const anchor = textAnchor(new PageText(`${PAGE_EDGE}Beds3and7arebehind.${PAGE_EDGE}`), { start: 5, end: 10 });
const place = { box: { x: 1, y: -2.5, width: 30, height: 14 }, view: { width: 800, height: 600 } };
const selection = { address: "http://localhost:3000/beds", text: "3 and 7", heading: "Spring", anchor, place };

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
      ),
    ).toEqual([
      { type: "ready" },
      { type: "selection", selection },
      { type: "marks", address: "", marks: [{ id: "1", found: true }] },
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
    expect(readPageAnchor({ ...anchor, twins: { before: 1, after: 0 } })?.twins).toEqual({ before: 1, after: 0 });
  });
  it.each<[string, unknown]>([
    ["nothing", null],
    ["a text", "anchor"],
    ["another kind", { ...anchor, kind: "area" }],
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
  ])("refuses %s", (_name, value) => expect(readPageAnchor(value)).toBeNull());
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
