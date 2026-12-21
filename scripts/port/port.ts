// Writes the ported files of `pomade-kit/cards` (src/cards/ported/) from the verbatim upstream copies
// and manifest.ts; render.ts says what it may change. An upstream file the port reads and the kit has
// no copy of yet is copied first, at the pinned commit, from the Infinitary checkout. A ported file is
// never edited by hand: change the manifest and run this again.
//
//   npm run cards:port [-- --repo <Infinitary checkout>]
//
// The checkout comes from --repo, else INFINITARY_REPO, else ../Infinitary beside this repo; it is only
// read, with `git show <pin>:<path>`.

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { atPin, checkout, filesUnder, pin, read, root } from "./files.ts";
import { ENTRIES, STAND_INS, TOKEN_MAPS, UNPORTED, WIDENED } from "./manifest.ts";
import { placeOf, PORTED_ROOT, renderPort, UPSTREAM_ROOT } from "./render.ts";

const write = (path: string, content: string | Uint8Array): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};

const repo = checkout();
const readOrCopy = (path: string): string | undefined => {
  const here = read(path);
  if (here !== undefined) return here;
  const upstream = path.slice(UPSTREAM_ROOT.length + 1);
  const copy = atPin(repo, upstream);
  if (copy === undefined) return undefined;
  write(path, copy);
  console.log(`copied ${upstream} at ${pin.slice(0, 9)}`);
  return read(path);
};
for (const copy of UNPORTED) readOrCopy(`${UPSTREAM_ROOT}/${copy}`);
const { files, problems } = renderPort(readOrCopy, ENTRIES, STAND_INS, WIDENED, TOKEN_MAPS);
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
rmSync(join(root, PORTED_ROOT), { recursive: true, force: true });
for (const copy of filesUnder(UPSTREAM_ROOT)) {
  if (copy === "PIN" || copy === "LICENSE" || files.has(copy) || UNPORTED.includes(copy)) continue;
  rmSync(join(root, UPSTREAM_ROOT, copy));
  console.log(`removed ${UPSTREAM_ROOT}/${copy}: nothing ported reads it`);
}
for (const [path, text] of files) write(placeOf(PORTED_ROOT, path), text);
copyFileSync(join(root, UPSTREAM_ROOT, "LICENSE"), join(root, PORTED_ROOT, "LICENSE"));
console.log(`wrote ${files.size} ported files`);
