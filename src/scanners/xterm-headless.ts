// @xterm/headless is a CommonJS bundle whose exports Node's ES-module loader cannot name, so it is
// imported whole and its `Terminal` taken from it. It is imported by its file, not by the package
// name: the package's `module` field names a file the package does not ship, so a bundler that
// prefers `module` over `main` (Vite, Rollup) fails on the bare name. The same import resolves in
// Node and in bundlers.

import type { IBufferCell, Terminal as HeadlessTerminal } from "@xterm/headless";
// @ts-expect-error -- the package's typings cover its name only; the file is the same module.
import headless from "@xterm/headless/lib-headless/xterm-headless.js";

export const Terminal = (headless as { Terminal: typeof HeadlessTerminal }).Terminal;
export type Terminal = HeadlessTerminal;
export type { IBufferCell };
