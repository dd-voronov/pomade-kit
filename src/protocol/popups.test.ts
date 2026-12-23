import { describe, expect, it } from "vitest";

import { parseHostMessage } from "./guards.js";
import {
  POPUP_LABEL_MAX,
  POPUP_MEMORY_MAX,
  arrangePopups,
  checkArrangePopups,
  checkClosePopups,
  checkForgetPopups,
  checkOpenPopups,
  closePopups,
  dropPopupItem,
  emptyPopups,
  forgetPopups,
  layoutPopups,
  openBesideAt,
  openPopups,
  parsePopupsState,
  popupRatioAt,
  popupsState,
  type PopupsModel,
} from "./popups.js";
import { FRAME_ONLY_METHODS } from "./socket.js";
import { METHOD_CAPABILITY, type OpenPopupsParams, type PopupItem, type PopupMain } from "./types.js";

const card = (key: string): PopupMain => ({ kind: "card", key });
const term = (tabId: string): PopupItem => ({ kind: "terminal", tabId });
const file = (path: string): PopupItem => ({ kind: "file", path });
const page = (key: string): PopupItem => ({ kind: "browser", key });
const view = (key: string, title = "Session"): PopupItem => ({ kind: "view", key, title });

function open(model: PopupsModel, params: OpenPopupsParams): PopupsModel {
  const r = openPopups(model, params);
  if (!r.ok) throw new Error(r.error.message);
  return r.model;
}

describe("popups params", () => {
  it("open takes a main, a beside, or both, and an area; paths are normalized; unknown keys dropped", () => {
    expect(checkOpenPopups({ main: card("AGNT-31"), x: 1 })).toEqual({ ok: true, value: { main: card("AGNT-31") } });
    expect(checkOpenPopups({ beside: { kind: "file", path: "./Projects/a/../a/notes.md" } })).toEqual({
      ok: true,
      value: { beside: file("Projects/a/notes.md") },
    });
    expect(checkOpenPopups({ main: term("t1"), beside: file("a.md"), area: { top: 1, right: 2, bottom: 3, left: 0 } })).toEqual({
      ok: true,
      value: { main: term("t1"), beside: file("a.md"), area: { top: 1, right: 2, bottom: 3, left: 0 } },
    });
  });

  it("refuses what is not a popup, with the code a path earns", () => {
    const code = (params: unknown): string | undefined => {
      const r = checkOpenPopups(params);
      return r.ok ? undefined : r.error.code;
    };
    expect(code({})).toBe("invalid-params");
    expect(code(undefined)).toBe("invalid-params");
    expect(code("x")).toBe("invalid-params");
    expect(code({ main: { kind: "card", key: "" } })).toBe("invalid-params");
    expect(code({ main: { kind: "card", key: "-x" } })).toBe("invalid-params");
    expect(code({ main: { kind: "page" } })).toBe("invalid-params");
    expect(code({ beside: card("c") })).toBe("invalid-params");
    expect(code({ beside: { kind: "view", key: "-x", title: "A" } })).toBe("invalid-params");
    expect(code({ beside: { kind: "view", key: "x" } })).toBe("invalid-params");
    expect(code({ main: { kind: "view", key: "x", title: " " } })).toBe("invalid-params");
    expect(code({ main: view("x", "A"), beside: view("x", "B") })).toBe("invalid-params");
    expect(code({ beside: { kind: "browser" } })).toBe("invalid-params");
    expect(code({ main: { kind: "browser", key: "-x" } })).toBe("invalid-params");
    expect(code({ main: page("t1"), beside: page("t1") })).toBe("invalid-params");
    expect(code({ beside: { kind: "terminal", tabId: "" } })).toBe("invalid-params");
    expect(code({ beside: { kind: "file", path: 3 } })).toBe("invalid-params");
    expect(code({ beside: file("/etc/hosts") })).toBe("outside-workspace");
    expect(code({ beside: file("../x") })).toBe("outside-workspace");
    expect(code({ beside: file("") })).toBe("io-error");
    expect(code({ beside: file(".pomade/state/x") })).toBe("capability-denied");
    expect(code({ main: term("t"), beside: term("t") })).toBe("invalid-params");
    expect(code({ main: card("c"), area: { top: -1, right: 0, bottom: 0, left: 0 } })).toBe("invalid-params");
    expect(code({ main: card("c"), area: { top: 0, right: 0, bottom: 0 } })).toBe("invalid-params");
    expect(code({ main: card("c"), area: { top: Infinity, right: 0, bottom: 0, left: 0 } })).toBe("invalid-params");
  });

  it("close, arrange and forget", () => {
    expect(checkClosePopups(undefined)).toEqual({ ok: true, value: {} });
    expect(checkClosePopups({ item: file("a.md") })).toEqual({ ok: true, value: { item: file("a.md") } });
    expect(checkClosePopups({ item: 1 }).ok).toBe(false);
    expect(checkArrangePopups({ swapped: true, expanded: null })).toEqual({ ok: true, value: { swapped: true, expanded: null } });
    expect(checkArrangePopups({ swapped: "yes" }).ok).toBe(false);
    expect(checkArrangePopups({ expanded: "left" }).ok).toBe(false);
    expect(checkForgetPopups({ main: card("c") })).toEqual({ ok: true, value: { main: card("c") } });
    expect(checkForgetPopups({}).ok).toBe(false);
  });

  it("every popups method is frame-only; only open needs tabs.open", () => {
    for (const m of ["popups.get", "popups.open", "popups.close", "popups.arrange", "popups.forget"] as const) {
      expect(FRAME_ONLY_METHODS).toContain(m);
      expect(METHOD_CAPABILITY[m]).toBe(m === "popups.open" ? "tabs.open" : null);
    }
  });
});

describe("the popups model", () => {
  it("beside needs a main popup", () => {
    const r = openPopups(emptyPopups(), { beside: term("t") });
    expect(r.ok).toBe(false);
    expect(r.ok ? null : r.error.code).toBe("invalid-params");
  });

  it("the stack holds the terminal first, then files in the order they came; the one opened is open", () => {
    let m = open(emptyPopups(), { main: card("c"), beside: file("a.md") });
    m = open(m, { beside: file("b.md") });
    m = open(m, { beside: term("t1") });
    expect(m.beside).toEqual([term("t1"), file("a.md"), file("b.md")]);
    expect(m.open).toBe(0);
    m = open(m, { beside: file("a.md") });
    expect(m.open).toBe(1);
    // A second terminal replaces the first, still first.
    m = open(m, { beside: term("t2") });
    expect(m.beside).toEqual([term("t2"), file("a.md"), file("b.md")]);
    expect(m.open).toBe(0);
    expect(openBesideAt(m, 2).open).toBe(2);
    expect(openBesideAt(m, 9)).toBe(m);
  });

  it("a browser page is named by its key alone, stands among views and files, and is wide alone", () => {
    expect(checkOpenPopups({ main: { kind: "browser", key: "t1", title: "x" } })).toEqual({ ok: true, value: { main: page("t1") } });
    let m = open(emptyPopups(), { main: card("t1"), beside: view("t1") });
    m = open(m, { beside: page("t1") });
    m = open(m, { beside: term("t") });
    expect(m.beside).toEqual([term("t"), view("t1"), page("t1")]);
    // A card, a view and a page of one key are three popups, and Pomade draws the page: the app gets no place for it.
    const state = popupsState(open(m, { beside: page("t1") }), 1280, 800);
    expect(state.open).toBe(2);
    expect(state.views).toEqual([]);
    expect(parsePopupsState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(dropPopupItem(m, page("t1")).beside).toEqual([term("t"), view("t1")]);
    expect(layoutPopups(open(emptyPopups(), { main: page("t1") }), 1280, 800).main?.width).toBe(820);
  });

  it("beside the main popup itself is refused", () => {
    const m = open(emptyPopups(), { main: term("t") });
    const r = openPopups(m, { beside: term("t") });
    expect(r.ok).toBe(false);
  });

  it("closing one beside opens its neighbour; the last one leaves the main alone, unswapped", () => {
    let m = open(emptyPopups(), { main: card("c"), beside: term("t") });
    m = open(m, { beside: file("a.md") });
    m = open(m, { beside: file("b.md") });
    const swapped = arrangePopups(m, { swapped: true });
    if (!swapped.ok) throw new Error(swapped.error.message);
    m = swapped.model;
    m = closePopups(m, { item: file("b.md") });
    expect(m.beside).toEqual([term("t"), file("a.md")]);
    expect(m.open).toBe(1);
    m = closePopups(m, { item: term("t") });
    expect(m.open).toBe(0);
    expect(closePopups(m, { item: file("zzz.md") })).toBe(m);
    m = closePopups(m, { item: file("a.md") });
    expect(m.beside).toEqual([]);
    expect(m.open).toBe(-1);
    expect(m.swapped).toBe(false);
    expect(m.main).toEqual(card("c"));
  });

  it("each main popup keeps its stack, divider and side; going back brings them; forget drops them", () => {
    let m = open(emptyPopups(), { main: card("one"), beside: term("t") });
    m = { ...m, ratio: 0.62 };
    const swapped = arrangePopups(m, { swapped: true });
    if (!swapped.ok) throw new Error();
    m = open(swapped.model, { main: card("two") });
    expect(m.beside).toEqual([]);
    expect(m.swapped).toBe(false);
    expect(m.ratio).toBe(0.5);
    m = open(m, { main: card("one") });
    expect(m.beside).toEqual([term("t")]);
    expect(m.ratio).toBe(0.62);
    expect(m.swapped).toBe(true);
    // Closing all keeps it too.
    m = closePopups(m, {});
    expect(m.main).toBeNull();
    m = open(m, { main: card("one") });
    expect(m.beside).toEqual([term("t")]);
    m = closePopups(m, { item: card("one") });
    m = forgetPopups(m, { main: card("one") });
    m = open(m, { main: card("one") });
    expect(m.beside).toEqual([]);
  });

  it("keeps at most POPUP_MEMORY_MAX main popups, the oldest left going first", () => {
    let m = emptyPopups();
    for (let i = 0; i <= POPUP_MEMORY_MAX + 1; i++) m = open(m, { main: card(`c${i}`), beside: file(`f${i}.md`) });
    expect(m.kept.size).toBe(POPUP_MEMORY_MAX);
    expect(m.kept.has("card:c0")).toBe(false);
    expect(m.kept.has("card:c1")).toBe(true);
  });

  it("a tab that is gone leaves the popups and what was kept", () => {
    let m = open(emptyPopups(), { main: card("one"), beside: term("t") });
    m = open(m, { beside: file("a.md") });
    m = open(m, { main: card("two"), beside: term("t") });
    m = dropPopupItem(m, term("t"));
    expect(m.beside).toEqual([]);
    expect(m.kept.get("card:one")?.beside).toEqual([file("a.md")]);
    m = open(m, { main: term("x") });
    m = dropPopupItem(m, term("x"));
    expect(m.main).toBeNull();
    expect(m.kept.has("terminal:x")).toBe(false);
  });

  it("arrange refuses to swap or expand what is not open", () => {
    const m = open(emptyPopups(), { main: card("c") });
    expect(arrangePopups(m, { swapped: true }).ok).toBe(false);
    expect(arrangePopups(m, { expanded: "beside" }).ok).toBe(false);
    expect(arrangePopups(emptyPopups(), { expanded: "main" }).ok).toBe(false);
    expect(arrangePopups(m, { expanded: "main" }).ok).toBe(true);
    expect(arrangePopups(m, { swapped: false }).ok).toBe(true);
  });
});

describe("the layout", () => {
  const area = { top: 30, right: 24, bottom: 50, left: 24 };
  it("one alone is centred: a card 560 wide, a terminal or file 820, narrower in a narrow area", () => {
    let m = open(emptyPopups(), { main: card("c"), area });
    expect(layoutPopups(m, 1248, 880).main).toEqual({ left: 24 + (1200 - 560) / 2, top: 30, width: 560, height: 800 });
    m = open(emptyPopups(), { main: term("t"), area });
    expect(layoutPopups(m, 1248, 880).main).toEqual({ left: 24 + 190, top: 30, width: 820, height: 800 });
    expect(layoutPopups(m, 548, 880).main).toEqual({ left: 24, top: 30, width: 500, height: 800 });
    expect(layoutPopups(emptyPopups(), 1000, 800)).toEqual({ main: null, beside: null, divider: null });
  });

  it("two share the width by the ratio with the divider between; swapped puts the main on the right", () => {
    let m = open(emptyPopups(), { main: card("c"), beside: term("t"), area });
    const l = layoutPopups(m, 1248, 880);
    expect(l.main).toEqual({ left: 24, top: 30, width: 593, height: 800 });
    expect(l.divider).toEqual({ left: 617, top: 30, width: 14, height: 800 });
    expect(l.beside).toEqual({ left: 631, top: 30, width: 593, height: 800 });
    const s = arrangePopups(m, { swapped: true });
    if (!s.ok) throw new Error();
    m = { ...s.model, ratio: 0.7 };
    const r = layoutPopups(m, 1248, 880);
    expect(r.beside?.left).toBe(24);
    expect(r.main?.width).toBe(Math.round(1186 * 0.7));
    expect(r.main!.left + r.main!.width).toBe(1224);
  });

  it("each side keeps 320 px while there is room; an expanded one fills the area alone", () => {
    const m = { ...open(emptyPopups(), { main: card("c"), beside: term("t") }), ratio: 0.3 };
    expect(layoutPopups(m, 900, 600).main?.width).toBe(320);
    const e = arrangePopups(m, { expanded: "beside" });
    if (!e.ok) throw new Error();
    expect(layoutPopups(e.model, 900, 600)).toEqual({ main: null, beside: { left: 0, top: 0, width: 900, height: 600 }, divider: null });
    expect(popupsState(e.model, 900, 600).card).toBeNull();
  });

  it("the divider dragged gives a ratio between 0.3 and 0.7, mirrored when swapped", () => {
    const m = open(emptyPopups(), { main: card("c"), beside: term("t"), area });
    expect(popupRatioAt(m, 1248, 24 + 7 + 593)).toBeCloseTo(0.5, 2);
    expect(popupRatioAt(m, 1248, 0)).toBe(0.3);
    expect(popupRatioAt(m, 1248, 5000)).toBe(0.7);
    expect(popupRatioAt({ ...m, swapped: true }, 1248, 24 + 7 + 356)).toBeCloseTo(0.7, 2);
  });

  it("the state names the card's box only while the main popup is a card", () => {
    const m = open(emptyPopups(), { main: card("c"), beside: file("a.md") });
    const s = popupsState(m, 1000, 700);
    expect(s).toEqual({ main: card("c"), beside: [file("a.md")], open: 0, swapped: false, expanded: null, card: { left: 0, top: 0, width: 493, height: 700 }, views: [] });
    expect(popupsState(open(emptyPopups(), { main: term("t") }), 1000, 700).card).toBeNull();
  });
});

describe("views", () => {
  const rects = (m: PopupsModel) => popupsState(m, 1014, 700).views;

  it("a view is a main popup or beside one, its title trimmed; another title for the same key retitles it", () => {
    expect(checkOpenPopups({ beside: { kind: "view", key: "s1", title: " Session ", x: 1 } })).toStrictEqual({ ok: true, value: { beside: view("s1") } });
    let m = open(emptyPopups(), { main: card("c"), beside: view("s1") });
    m = open(m, { beside: view("s1", "Renamed") });
    expect(m.beside).toEqual([view("s1", "Renamed")]);
    m = open(open(emptyPopups(), { main: view("s1"), beside: file("a.md") }), { main: view("s1", "Renamed") });
    expect([m.main, m.beside]).toEqual([view("s1", "Renamed"), [file("a.md")]]);
  });

  it("the key alone names it, apart from a card's; closing with an older title closes it", () => {
    const m = open(emptyPopups(), { main: card("s1"), beside: view("s1") });
    expect(m.beside).toHaveLength(1);
    expect(closePopups(m, { item: view("s1", "Older") as PopupMain }).beside).toEqual([]);
  });

  it("a label and a page are optional, checked and normalized", () => {
    const check = (extra: object) => checkOpenPopups({ beside: { kind: "view", key: "s1", title: "Session", ...extra } });
    expect(check({ label: " Session ", page: { tab: { key: "s1", title: " A ", background: true, x: 1 } } })).toStrictEqual({
      ok: true,
      value: { beside: { kind: "view", key: "s1", title: "Session", label: "Session", page: { tab: { route: "", key: "s1", title: "A" } } } },
    });
    expect(check({ label: undefined, page: undefined })).toStrictEqual({ ok: true, value: { beside: view("s1") } });
    expect(check({ label: "x".repeat(POPUP_LABEL_MAX) }).ok).toBe(true);
    expect(check({ page: { screen: { screen: "wall" } } }).ok).toBe(true);
    for (const label of ["", "  ", 7, null, "x".repeat(POPUP_LABEL_MAX + 1)]) {
      expect(check({ label })).toMatchObject({ ok: false, error: { code: "invalid-params", message: expect.stringContaining('"beside.label"') } });
    }
    for (const page of [null, "x", {}, { tab: {}, screen: {} }, { tab: { key: "/" } }]) {
      expect(check({ page })).toMatchObject({ ok: false, error: { code: "invalid-params", message: expect.stringContaining('"beside.page"') } });
    }
  });

  it("opened again it is the same view: its texts and page are replaced as a whole, its place and size stay", () => {
    const named: PopupItem = { kind: "view", key: "s1", title: "A", label: "Session", page: { tab: { route: "", key: "s1" } } };
    let m = open(emptyPopups(), { main: card("c"), beside: file("a.md") });
    m = open(m, { beside: named });
    const wide = arrangePopups(m, { expanded: "beside" });
    if (!wide.ok) throw new Error(wide.error.message);
    m = open(wide.model, { beside: view("s1", "B") });
    expect(m).toMatchObject({ beside: [file("a.md"), view("s1", "B")], open: 1, expanded: "beside" });
    expect(m.beside[1]).not.toHaveProperty("label");
    // Another one of the stack, or the view while the main popup hides it, comes back beside.
    expect(open(m, { beside: file("a.md") }).expanded).toBeNull();
    expect(open({ ...m, expanded: "main" }, { beside: named }).expanded).toBeNull();
    // Rolled up, it is opened.
    expect(open(open(m, { beside: file("a.md") }), { beside: named }).open).toBe(1);
  });

  it("new texts reach the view beside a main popup that is closed", () => {
    let m = open(emptyPopups(), { main: card("c"), beside: view("s1", "A") });
    m = open(m, { main: view("s1", "B") });
    expect(open(m, { main: card("c") }).beside).toEqual([view("s1", "B")]);
    m = open(open(m, { main: card("d") }), { beside: view("s1", "C") });
    expect(open(m, { main: card("c") }).beside).toEqual([view("s1", "C")]);
  });

  it("the stack: the terminal, then views and files in the order opened", () => {
    let m = open(emptyPopups(), { main: card("c"), beside: file("a.md") });
    for (const beside of [view("s1"), file("b.md"), term("t1"), view("s2")]) m = open(m, { beside });
    expect(m.beside).toEqual([term("t1"), file("a.md"), view("s1"), file("b.md"), view("s2")]);
    expect(m.open).toBe(4);
  });

  it("alone it is 820 px wide, and the app draws under the header, inside the edge", () => {
    const m = open(emptyPopups(), { main: view("s1") });
    expect(layoutPopups(m, 1014, 700).main).toEqual({ left: 97, top: 0, width: 820, height: 700 });
    expect(rects(m)).toEqual([{ key: "s1", rect: { left: 98, top: 41, width: 818, height: 658 } }]);
  });

  it("beside: under the lines rolled up above it, over those below; a rolled-up view has no rect", () => {
    let m = open(emptyPopups(), { main: card("c"), beside: view("s1") });
    expect(rects(m)).toEqual([{ key: "s1", rect: { left: 515, top: 41, width: 498, height: 658 } }]);
    m = open(open(open(m, { beside: file("a.md") }), { beside: term("t1") }), { beside: view("s1") });
    expect(m.beside).toEqual([term("t1"), view("s1"), file("a.md")]);
    expect(rects(m)).toEqual([{ key: "s1", rect: { left: 515, top: 81, width: 498, height: 578 } }]);
    expect(rects(openBesideAt(m, 0))).toEqual([]);
  });

  it("a view in the main popup and one beside both have a rect; expanding one leaves only its own", () => {
    const m = open(emptyPopups(), { main: view("s1"), beside: view("s2") });
    expect(rects(m).map((v) => v.key)).toEqual(["s1", "s2"]);
    const expand = (expanded: "main" | "beside") => {
      const r = arrangePopups(m, { expanded });
      return r.ok ? rects(r.model) : null;
    };
    expect(expand("main")).toEqual([{ key: "s1", rect: { left: 1, top: 41, width: 1012, height: 658 } }]);
    expect(expand("beside")).toEqual([{ key: "s2", rect: { left: 1, top: 41, width: 1012, height: 658 } }]);
    expect(rects(closePopups(m, {}))).toEqual([]);
  });

  it("a frame too small leaves an empty rect, never a negative one", () => {
    const m = open(emptyPopups(), { main: view("s1") });
    expect(popupsState(m, 1, 20).views).toEqual([{ key: "s1", rect: { left: 1, top: 41, width: 0, height: 0 } }]);
  });

  it("cross the wire; a Pomade without views names none; malformed ones are no state", () => {
    const named: PopupItem = { kind: "view", key: "s1", title: "A", label: "Session", page: { tab: { route: "", key: "s1" } } };
    const state = popupsState(open(emptyPopups(), { main: named }), 1014, 700);
    expect(parsePopupsState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const { views: _views, ...older } = state;
    expect(parsePopupsState(older)).toEqual({ ...state, views: [] });
    for (const views of [null, [null], [{ key: "s1" }], [{ rect: state.views[0]?.rect }], [{ key: "s1", rect: { left: 1 } }]]) {
      expect(parsePopupsState({ ...state, views })).toBeNull();
    }
  });
});

describe("popups.changed", () => {
  it("parses a state, and nothing that is not one", () => {
    const state = popupsState(open(emptyPopups(), { main: card("c"), beside: term("t") }), 1000, 700);
    expect(parsePopupsState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseHostMessage({ channel: "pomade", type: "event", name: "popups.changed", payload: state })).toEqual({
      channel: "pomade",
      type: "event",
      name: "popups.changed",
      payload: state,
    });
    expect(parsePopupsState({ ...state, open: 3 })).toBeNull();
    expect(parsePopupsState({ ...state, beside: [card("x")] })).toBeNull();
    expect(parsePopupsState({ ...state, card: { left: 1 } })).toBeNull();
    expect(parsePopupsState({ ...state, expanded: "left" })).toBeNull();
    expect(parseHostMessage({ channel: "pomade", type: "event", name: "popups.changed", payload: {} })).toBeNull();
  });
});
