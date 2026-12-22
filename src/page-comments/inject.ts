// What a host runs in the page: the script, and for a host that calls into the page the two calls.

import type { HostMessage } from "./messages.js";
import { SCRIPT } from "./script.generated.js";

/** JavaScript source for a value, also inside a <script> element. */
const source = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");

/**
 * The script's source. `host` is how the page's host talks to it:
 * - `pull`: a host outside the page that can only run code in it (Electron's
 *   `executeJavaScriptInIsolatedWorld`), with `pageCommentsCall` and `PAGE_COMMENTS_NEXT`;
 * - `parent`: the page around a frame, by `postMessage`, with `pageCommentsPost`.
 */
export function pageCommentsScript({ host }: { host: "pull" | "parent" }): string {
  return `(() => {\n${SCRIPT}\nstart(${source(host)});\n})();`;
}

/** `pull`: source that hands the script a message. Without the script in the page it does nothing. */
export function pageCommentsCall(message: HostMessage): string {
  return `globalThis.pomadeComments?.send(${source(message)});`;
}

/** `pull`: source whose promise resolves once the script has something to say (`readPageMessages`), and to null when it
 *  does not run (any more). */
export const PAGE_COMMENTS_NEXT = "globalThis.pomadeComments ? globalThis.pomadeComments.next() : null";

/** `parent`: what to `postMessage` to the frame to hand the script a message. */
export function pageCommentsPost(message: HostMessage): { pomadeComments: HostMessage } {
  return { pomadeComments: message };
}
