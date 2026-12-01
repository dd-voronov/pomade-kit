// Builds hello's app folder (`dist/`, or the folder given as the first argument): the UI (Vite)
// with the static files of `public/` (manifest, icon, skills), and the backend's two entries —
// `backend/main.mjs` (the manifest's backend) and `backend/keeper.mjs` (the keeper it starts) —
// each bundled into one file with the kit code it imports. An installed copy
// (`<userData>/apps/hello/`) has no `node_modules` of this repo, so the entries must run from the
// folder alone, on Pomade's runtime. The keeper loads four packages with `require` at run time,
// which a bundle cannot carry: the build ships them in `<out>/node_modules/`, where that `require`
// finds them. Run with `npm run hello:build`.

import { chmod, cp, mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const kit = resolve(here, "../..");
const out = resolve(process.argv[2] ?? join(here, "dist"));

/** The backend's entries: the path in the app folder → the source. */
const ENTRIES = {
  "backend/main.mjs": join(here, "backend/main.mjs"),
  "backend/keeper.mjs": join(here, "backend/keeper.mjs"),
};

/** The kit's Node modules the entries import, from the kit's sources. */
const KIT_ALIASES = {
  "pomade-kit/node": join(kit, "src/node/index.ts"),
  "pomade-kit/keeper": join(kit, "src/keeper/index.ts"),
};

/** What the keeper loads with `require` at run time, and the parts of each package it needs.
 *  node-pty's prebuilt binary is N-API, so it loads in any Pomade runtime without a rebuild. */
const RUNTIME_PACKAGES: Record<string, string[]> = {
  "node-pty": ["package.json", "LICENSE", "lib", "prebuilds/darwin-arm64", "prebuilds/darwin-x64"],
  "@xterm/headless": ["package.json", "lib-headless"],
  "@xterm/addon-serialize": ["package.json", "lib"],
  "@xterm/addon-unicode11": ["package.json", "LICENSE", "lib"],
};

await build({ configFile: join(here, "vite.config.ts"), logLevel: "warn", build: { outDir: out, emptyOutDir: true } });

for (const [file, source] of Object.entries(ENTRIES)) {
  await build({
    configFile: false,
    logLevel: "warn",
    resolve: { alias: KIT_ALIASES },
    // Everything but Node's built-ins goes into the bundle.
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: source,
      outDir: join(out, dirname(file)),
      emptyOutDir: false,
      // The oldest Node an Electron that runs Pomade carries.
      target: "node22",
      minify: false,
      rollupOptions: { output: { format: "es", entryFileNames: file.slice(dirname(file).length + 1), inlineDynamicImports: true } },
    },
  });
}

// Resolved from the kit, so the versions shipped are the ones the keeper is built against.
const requireFromKit = createRequire(join(kit, "package.json"));
for (const [name, parts] of Object.entries(RUNTIME_PACKAGES)) {
  const from = dirname(requireFromKit.resolve(`${name}/package.json`));
  const to = join(out, "node_modules", name);
  await mkdir(to, { recursive: true });
  for (const part of parts) await cp(join(from, part), join(to, part), { recursive: true });
}
// A package manager can unpack node-pty's helper without its executable bit; every spawn runs it.
for (const arch of ["darwin-arm64", "darwin-x64"]) await chmod(join(out, "node_modules/node-pty/prebuilds", arch, "spawn-helper"), 0o755);

const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8")) as { name: string; version: string };
console.log(`Built ${manifest.name} ${manifest.version} into ${out}`);
