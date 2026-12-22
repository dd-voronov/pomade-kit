// What an app gets from `pomade-kit/cards/react`: the module is compiled as `npm run build` compiles it, and
// a small use of its declarations is typechecked against the React types of each version it supports.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { root } from "../../../scripts/port/files.ts";

const USE = `
import { StrictMode, type ReactElement, type ReactNode } from "react";
import type { RiskAssessment } from "../dist/cards/index.js";
import { RISK_CHART_GAP, RiskChart, riskBodyInset, riskChartBox } from "../dist/cards/react/index.js";

export function Aside({ risk }: { risk: RiskAssessment }): ReactElement {
  const chart: ReactNode = <RiskChart risk={risk} />;
  const room: number = riskChartBox().width + RISK_CHART_GAP + riskBodyInset().height;
  return <StrictMode><aside style={{ width: room }}>{chart}</aside></StrictMode>;
}
// @ts-expect-error -- the ratings are required, so the declarations are read, not taken as any
export const missing = <RiskChart />;
`;

let folder = "";
let options: ts.CompilerOptions = {};

const messagesOf = (program: ts.Program): string[] =>
  ts.getPreEmitDiagnostics(program).map((found) => `${found.file?.fileName ?? ""}: ${ts.flattenDiagnosticMessageText(found.messageText, "\n")}`);

beforeAll(() => {
  // Inside the repo, so the compiled files find its node_modules.
  folder = mkdtempSync(join(root, "node_modules", ".published-"));
  const config = ts.getParsedCommandLineOfConfigFile(join(root, "tsconfig.build.json"), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (found) => {
      throw new Error(ts.flattenDiagnosticMessageText(found.messageText, "\n"));
    },
  })!;
  options = config.options;
  const program = ts.createProgram(
    [join(root, "src/cards/react/index.ts"), join(root, "src/cards/index.ts")],
    // Emit only: `npm run typecheck` checks these sources; checking them again here would double the hook's work.
    { ...options, outDir: join(folder, "dist"), declarationMap: false, sourceMap: false, noCheck: true },
  );
  program.emit();
  writeFileSync(join(folder, "package.json"), '{ "type": "module" }');
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("pomade-kit/cards/react as published", () => {
  it("draws with the jsx-runtime both versions have, and imports nothing else of React's", () => {
    const js = ts.sys.readFile(join(folder, "dist/cards/ported/renderer/src/design/cards/RiskChart.js"))!;
    const imported = [...js.matchAll(/^import .* from "([^."][^"]*)";$/gm)].map(([, from]) => from);
    expect(imported.sort()).toEqual(["react", "react/jsx-runtime"]);
  });

  it("leaves pomade-kit/cards free of React", () => {
    const seen = new Set<string>();
    const packages = new Set<string>();
    const follow = (path: string): void => {
      if (seen.has(path)) return;
      seen.add(path);
      for (const [, from] of ts.sys.readFile(path)!.matchAll(/(?:from|import) "([^"]+)";/g)) {
        if (from!.startsWith(".")) follow(join(path, "..", from!));
        else packages.add(from!);
      }
    };
    follow(join(folder, "dist/cards/index.js"));
    expect([...packages].filter((name) => name.startsWith("react"))).toEqual([]);
    expect(packages).toContain("zod");
  });

  it.each([
    ["18", "types-react-18"],
    ["19", "@types/react"],
  ])("typechecks in an app with React %s's types", (version, types) => {
    const at = join(root, "node_modules", types);
    expect((JSON.parse(ts.sys.readFile(join(at, "package.json"))!) as { version: string }).version.split(".")[0]).toBe(version);
    const use = join(folder, `use-${version}`, "use.tsx");
    ts.sys.createDirectory!(join(use, ".."));
    writeFileSync(use, USE);
    const program = ts.createProgram([use], {
      ...options,
      noEmit: true,
      declaration: false,
      declarationMap: false,
      sourceMap: false,
      rootDir: folder,
      types: [],
      paths: { react: [join(at, "index.d.ts")], "react/jsx-runtime": [join(at, "jsx-runtime.d.ts")] },
    });
    expect(messagesOf(program)).toEqual([]);
    const reactTypes = program.getSourceFiles().map(({ fileName }) => fileName).filter((name) => /types-react-18|@types\/react\//.test(name));
    expect(reactTypes.length).toBeGreaterThan(0);
    expect(reactTypes.every((name) => name.includes(`/node_modules/${types}/`))).toBe(true);
  });
});
