/**
 * The frame document (phase 1's template/data split, docs/ui-plugins.md).
 *
 * A TEMPLATE is what a plugin ships for a mount: markup, and optionally one
 * script that runs inside the sandboxed frame. It is instantiated once per
 * mount and stable for the life of the mount. DATA never lives in the
 * document: it is pushed over the bridge after the frame reports ready, so
 * a live surface never rebuilds its document to show a new value (the
 * srcdoc-rebuild constraint the proposal set out to remove).
 *
 * `buildFrameDocument` is the one assembler for every frame the host opens.
 * A card body calls it in the renderer and hands the result to `srcdoc`
 * (no template script, so the inherited app CSP is enough); a template
 * mount is assembled by the host and served at `app-frame://mount/<id>`
 * with the CSP as a response header, because a served document gets its
 * own policy and can therefore pin its template script by hash.
 */

/** The most template markup, script, or stylesheet a mount may carry. */
export const FRAME_TEMPLATE_MAX_BYTES = 524_288;
