// The pin check: every file of upstream/infinitary/, PIN aside, equals the same path of the Infinitary
// checkout at the pinned commit, byte for byte. Not part of the gate: it needs the checkout, which it
// only reads.
//
//   npm run cards:pin [-- --repo <Infinitary checkout>]
//
// Exit 0: every copy matches. Exit 1: a copy differs, or the pin or the checkout is not there.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { atPin, checkout, filesUnder, pin, root } from "./files.ts";
import { UPSTREAM_ROOT } from "./render.ts";

const repo = checkout();
const copies = filesUnder(UPSTREAM_ROOT).filter((path) => path !== "PIN");
const differing = copies.filter((path) => {
  const upstream = atPin(repo, path);
  return upstream === undefined || !readFileSync(join(root, UPSTREAM_ROOT, path)).equals(upstream);
});
for (const path of differing) console.error(`${UPSTREAM_ROOT}/${path} differs from ${path} at ${pin} in ${repo}`);
if (differing.length > 0) process.exit(1);
console.log(`${copies.length} upstream copies equal Infinitary at ${pin}`);
