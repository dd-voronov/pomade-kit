// The comparison check: every file of `ported/` is its verbatim upstream copy but for the cuts, imports,
// exports, widened types, word map and token map that scripts/port/render.ts allows, and nothing else is there.

import { describe, expect, it } from "vitest";

import { filesUnder, pin, read } from "../../scripts/port/files.ts";
import { CATALOGS, ENTRIES, PARTS_DATA, STAND_INS, TOKEN_MAPS, UNPORTED, WIDENED } from "../../scripts/port/manifest.ts";
import { LOCAL_ROOT, placeOf, PORTED_ROOT, renderPort, UPSTREAM_ROOT } from "../../scripts/port/render.ts";
import { applyTokenMap } from "../../scripts/port/tokenMap.ts";
import { applyWordMap } from "../../scripts/port/wordMap.ts";
import parts from "./local/shared/appParts.generated.js";
import * as messages from "./local/shared/i18n/messages.generated.js";

const port = renderPort(read, ENTRIES, STAND_INS, WIDENED, TOKEN_MAPS);

describe("the port", () => {
  it("resolves every entry to an upstream statement", () => {
    expect(port.problems).toEqual([]);
    expect(pin).toMatch(/^[0-9a-f]{40}$/);
  });

  it.each([...port.files])("holds %s as upstream wrote it", (path, expected) => {
    expect(read(placeOf(PORTED_ROOT, path))).toBe(expected);
  });

  it("holds no ported file and no upstream copy besides those", () => {
    const paths = [...port.files.keys()];
    expect(filesUnder(PORTED_ROOT)).toEqual(["LICENSE", ...paths.map((path) => path.replace(/^src\//, ""))].sort());
    expect(filesUnder(UPSTREAM_ROOT)).toEqual(["LICENSE", "PIN", ...UNPORTED, ...paths].sort());
  });

  it("carries Infinitary's MIT notice", () => {
    expect(read(`${UPSTREAM_ROOT}/LICENSE`)).toContain("Copyright (c) 2026 Infinitary Labs, Inc.");
    expect(read(`${PORTED_ROOT}/LICENSE`)).toBe(read(`${UPSTREAM_ROOT}/LICENSE`));
  });

  it("reads every stand-in, and no other", () => {
    expect([...port.standIns].sort()).toEqual(Object.keys(STAND_INS).sort());
    expect(filesUnder(LOCAL_ROOT)).toEqual(Object.keys(STAND_INS).map((path) => placeOf(LOCAL_ROOT, path).slice(LOCAL_ROOT.length + 1)).sort());
  });

  it("names the parts of the parts stand-in as upstream does", () => {
    expect(Object.keys(parts)).toEqual(Object.keys(JSON.parse(read(`${UPSTREAM_ROOT}/${PARTS_DATA}`) ?? "{}") as object));
  });

  it("words each message of the messages stand-in as the upstream catalog does", () => {
    const catalog = Object.assign({}, ...CATALOGS.map((path) => JSON.parse(read(`${UPSTREAM_ROOT}/${path}`) ?? "{}") as object)) as Record<
      string,
      unknown
    >;
    // Each blank is filled with its own name in braces, which gives the catalog's own text back.
    const blanks = new Proxy({}, { get: (_target, name) => `{${String(name)}}` });
    const worded = Object.entries(messages).map(([name, word]) => [name, (word as (fills: object) => string)(blanks)]);
    expect(worded).toEqual(Object.keys(messages).map((name) => [name, applyWordMap(String(catalog[name]))]));
  });
});

describe("renderPort", () => {
  const render = (files: Record<string, string>, entries: Record<string, string[]>, standIns = {}, widened = {}) =>
    renderPort((path) => files[path.slice(UPSTREAM_ROOT.length + 1)], entries, standIns, widened);
  const textOf = (files: Record<string, string>, entries: Record<string, string[]>, path: string) => render(files, entries).files.get(path);

  it("keeps what an entry reads, with its comments, and cuts the rest whole", () => {
    const source = [
      "// Room.",
      "const MAX = 3; // letters",
      "/** Unread. */",
      "export const other = 1;",
      "/** The words. */",
      "export const words = `at most ${MAX}`;",
      "",
    ].join("\n");
    expect(textOf({ "src/a.ts": source }, { "src/a.ts": ["words"] }, "src/a.ts")).toBe(
      "// Room.\nconst MAX = 3; // letters\n/** The words. */\nexport const words = `at most ${MAX}`;\n",
    );
  });

  it("follows imports and re-exports, drops the names nothing reads and writes the kit's paths", () => {
    const { files, problems } = render(
      {
        "src/core/a.ts": 'import { one, two } from "@shared/b";\nimport { z } from "zod";\nexport const sum = z.x(one);\n',
        "src/shared/b.ts": 'export { one, two } from "./c.ts";\nexport * from "./d.ts";\n',
        "src/shared/c.ts": "export const one = 1;\nexport const two = 2;\n",
        "src/shared/d.ts": "export const three = 3;\n",
      },
      { "src/core/a.ts": ["sum"] },
    );
    expect(problems).toEqual([]);
    expect(Object.fromEntries(files)).toEqual({
      "src/core/a.ts": 'import { one } from "../shared/b.js";\nimport { z } from "zod";\nexport const sum = z.x(one);\n',
      "src/shared/b.ts": 'export { one } from "./c.js";\n',
      "src/shared/c.ts": "export const one = 1;\n",
    });
  });

  it("follows an `export *` only when a name comes through it", () => {
    const files = {
      "src/a.ts": 'export * from "./b.ts";\nexport * from "./c.ts";\n',
      "src/b.ts": "export type B = 1;\n",
      "src/c.ts": "export type C = 1;\n",
    };
    expect(textOf(files, { "src/a.ts": ["C"] }, "src/a.ts")).toBe('export * from "./c.js";\n');
  });

  it("points an import of a stand-in at the kit's own module and reads no further", () => {
    const { files, standIns, problems } = render(
      { "src/shared/a.ts": 'import * as m from "./m.ts";\nexport const word = m.word();\n' },
      { "src/shared/a.ts": ["word"] },
      { "src/shared/m.ts": "made" },
    );
    expect(problems).toEqual([]);
    expect(files.get("src/shared/a.ts")).toBe('import * as m from "../../local/shared/m.js";\nexport const word = m.word();\n');
    expect([...standIns]).toEqual(["src/shared/m.ts"]);
  });

  it("points an import of a JSON file at the kit's own module, without its attributes", () => {
    const source = 'import parts from "./parts.json" with { type: "json" };\nexport const names = Object.keys(parts);\n';
    const { files, standIns, problems } = render({ "src/shared/a.ts": source }, { "src/shared/a.ts": ["names"] }, { "src/shared/parts.json": "made" });
    expect(problems).toEqual([]);
    expect(files.get("src/shared/a.ts")).toBe('import parts from "../../local/shared/parts.js";\nexport const names = Object.keys(parts);\n');
    expect([...standIns]).toEqual(["src/shared/parts.json"]);
  });

  it("keeps a file's own import of a name it re-exports only when the file reads it", () => {
    const files = {
      "src/a.ts": 'import { one } from "./b.ts";\nexport { one } from "./b.ts";\nexport const two = one;\n',
      "src/b.ts": "export const one = 1;\n",
    };
    expect(textOf(files, { "src/a.ts": ["one"] }, "src/a.ts")).toBe('export { one } from "./b.js";\n');
    expect(textOf(files, { "src/a.ts": ["two"] }, "src/a.ts")).toContain('import { one } from "./b.js";\n');
  });

  it("does not take a key for a name it reads", () => {
    const source = "const label = 1;\nexport const words = { label: 2 }.label;\n";
    expect(textOf({ "src/a.ts": source }, { "src/a.ts": ["words"] }, "src/a.ts")).toBe("export const words = { label: 2 }.label;\n");
    const shorthand = "const label = 1;\nexport const words = { label };\n";
    expect(textOf({ "src/a.ts": shorthand }, { "src/a.ts": ["words"] }, "src/a.ts")).toBe(shorthand);
  });

  it("exports an entry upstream keeps to its file, by one last line", () => {
    const source = "type Fill = string;\nconst words = 1 as unknown as Fill;\n";
    expect(textOf({ "src/a.ts": source }, { "src/a.ts": ["words", "Fill"] }, "src/a.ts")).toBe(`${source}\nexport { type Fill, words };\n`);
  });

  it("rewrites Infinitary's names by the word map, and widens the members it is given", () => {
    const source = "/** Infinitary's. */\nexport type Step = {\n  folder?: string;\n};\n";
    const { files } = render({ "src/a.ts": source }, { "src/a.ts": ["Step"] }, {}, { "src/a.ts": ["folder?: string"] });
    expect(files.get("src/a.ts")).toBe("/** Crew's. */\nexport type Step = {\n  folder?: string | undefined;\n};\n");
    const asWritten = render({ "src/a.ts": source }, { "src/a.ts": ["Step"] }, {}, { "src/a.ts": [["folder?: string", "folder?: any"]] });
    expect(asWritten.files.get("src/a.ts")).toContain("  folder?: any;\n");
  });

  it("ports a .tsx file and follows its imports, and maps the CSS variables of a file with a token map", () => {
    const files = {
      "src/a.tsx": 'import { size } from "./b";\nexport const Dot = () => <i style={{ color: "var(--fg-1)", width: size }} />;\n',
      "src/b.ts": 'export const size = "var(--fg-1)";\n',
    };
    const port = renderPort((path) => files[path.slice(UPSTREAM_ROOT.length + 1) as keyof typeof files], { "src/a.tsx": ["Dot"] }, {}, {}, {
      "src/a.tsx": { names: { "fg-1": "text" } },
    });
    expect(port.problems).toEqual([]);
    expect(port.files.get("src/a.tsx")).toBe(
      'import { size } from "./b.js";\nexport const Dot = () => <i style={{ color: "var(--text)", width: size }} />;\n',
    );
    expect(port.files.get("src/b.ts")).toBe(files["src/b.ts"]);
  });

  it("names what it cannot find", () => {
    expect(render({}, { "src/a.ts": ["words"] }).problems).toEqual(["upstream/infinitary/src/a.ts is missing: run npm run cards:port"]);
    expect(render({ "src/a.ts": "" }, { "src/a.ts": ["words"] }).problems).toEqual(["src/a.ts has no top-level name words"]);
    expect(render({ "src/a.ts": "export const a = 1;\n" }, { "src/a.ts": ["a"] }, {}, { "src/a.ts": ["b?: 1"] }).problems).toEqual([
      "src/a.ts does not hold the type member `b?: 1` once",
    ]);
  });
});

describe("applyTokenMap", () => {
  it("writes each variable by its map, once, and picks the token of a computed name by its value", () => {
    const { text, problems } = applyTokenMap("a: `1px var(--line)`, b: `var(--${tone(level)})`, c: \"var(--text)\"", {
      names: { line: "text", text: "text-muted" },
      computed: { "tone(level)": { ok: "accent", bad: "danger" } },
    });
    expect(problems).toEqual([]);
    expect(text).toBe('a: `1px var(--text)`, b: `var(--${{ ok: "accent", bad: "danger" }[tone(level)]})`, c: "var(--text-muted)"');
  });

  it("names a variable the map leaves out, one the text does not read, and a form it does not know", () => {
    expect(applyTokenMap("var(--line) var(--${tone})", { names: {} }).problems).toEqual([
      "reads var(--line), which its token map does not name",
      "reads var(--${tone}), which its token map does not name",
    ]);
    expect(applyTokenMap("", { names: { line: "border" }, computed: { tone: {} } }).problems).toEqual([
      "does not read line, which its token map names",
      "does not read tone, which its token map names",
    ]);
    expect(applyTokenMap("var(--line, red)", { names: {} }).problems).toEqual(["reads a CSS variable in a form the token map does not know"]);
  });
});
