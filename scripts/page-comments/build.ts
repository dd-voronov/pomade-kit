// Bundles the script that runs in a page (src/page-comments/page/) into the string the kit exports. The result is
// committed, so the package's build needs no bundler; a unit test fails when it is not up to date.
//
//   npm run page-comments:build

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const at = (path: string): string => fileURLToPath(new URL(`../../src/page-comments/${path}`, import.meta.url));

export const GENERATED = at("script.generated.ts");

export async function generated(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: { entry: at("page/main.ts"), formats: ["iife"], name: "start" },
    },
  });
  const output = Array.isArray(result) ? result[0]?.output : "output" in result ? result.output : undefined;
  const code = output?.[0].code;
  if (!code) throw new Error("The page script did not build");
  // Inside a <script> element of a frame's html, these would end or hide it.
  if (/<\/script|<script|<!--/i.test(code)) throw new Error("The page script holds a piece of html");
  return `// Made by \`npm run page-comments:build\` from ./page/. Do not edit.\n\nexport const SCRIPT = ${JSON.stringify(code)};\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(GENERATED, await generated());
