import { describe, expect, it } from "vitest";
import { checkShowPictures, isPicturePath, PICTURES_MAX } from "./pictures.js";
import { FRAME_ONLY_METHODS } from "./socket.js";

describe("isPicturePath", () => {
  it.each(["a.png", "x/y/B.JPG", "c.jpeg", "d.gif", "e.webp", "f.svg", "g.avif", "h.bmp", "i.ico", "two words.v2.png"])("%s is one", (p) => {
    expect(isPicturePath(p)).toBe(true);
  });
  it.each(["", "png", ".png", "x/.png", "a.png/notes", "a.heic", "a.md", "a.png.txt", "a."])("%j is not", (p) => {
    expect(isPicturePath(p)).toBe(false);
  });
});

describe("pictures.show params", () => {
  it("normalizes the paths, keeps their order and repeats, fills start in, drops unknown keys", () => {
    expect(checkShowPictures({ paths: ["Apps/crew/./cards/nora/7/a.png", "x/../b.svg", "b.svg"], extra: 1 })).toEqual({
      ok: true,
      value: { paths: ["Apps/crew/cards/nora/7/a.png", "b.svg", "b.svg"], start: 0 },
    });
    expect(checkShowPictures({ paths: ["a.png", "b.png"], start: 1 })).toMatchObject({ ok: true, value: { start: 1 } });
    expect(checkShowPictures({ paths: Array.from({ length: PICTURES_MAX }, () => "a.png") }).ok).toBe(true);
  });

  it.each([
    [undefined, "invalid-params"],
    [["a.png"], "invalid-params"],
    [{}, "invalid-params"],
    [{ paths: "a.png" }, "invalid-params"],
    [{ paths: [] }, "invalid-params"],
    [{ paths: ["a.png", 7] }, "invalid-params"],
    [{ paths: Array.from({ length: PICTURES_MAX + 1 }, () => "a.png") }, "invalid-params"],
    [{ paths: ["a.png"], start: 1 }, "invalid-params"],
    [{ paths: ["a.png"], start: -1 }, "invalid-params"],
    [{ paths: ["a.png", "b.png"], start: 0.5 }, "invalid-params"],
    [{ paths: ["a.png"], start: "0" }, "invalid-params"],
    [{ paths: ["a.png"], start: null }, "invalid-params"],
    [{ paths: ["a\0.png"] }, "invalid-params"],
    [{ paths: ["a.png", "notes.md"] }, "invalid-params"],
    [{ paths: [""] }, "invalid-params"],
    [{ paths: ["a.png", "../b.png"] }, "outside-workspace"],
    [{ paths: ["/tmp/b.png"] }, "outside-workspace"],
    [{ paths: [".pomade/x.png"] }, "capability-denied"],
    [{ paths: ["a/../.Pomade/x.png"] }, "capability-denied"],
  ])("refuses %j: %s", (params, code) => {
    expect(checkShowPictures(params)).toMatchObject({ ok: false, error: { code } });
  });

  it("needs an app frame", () => {
    expect(FRAME_ONLY_METHODS).toContain("pictures.show");
  });
});
