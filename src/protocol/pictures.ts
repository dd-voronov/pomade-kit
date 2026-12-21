// Pictures (HOST-API §4 `pictures`, pomade:T-384): which files Pomade shows as a picture, and the rules of
// `pictures.show`. Pure; Pomade and the fake host both serve the call with these.

import { isPomadeFolderPath, normalizeWorkspacePath, pomadeFolderMessage } from "./paths.js";
import type { ErrorPayload } from "./types.js";

/** The one list of the files Pomade shows as a picture: what Chromium's `<img>` draws. */
export const PICTURE_EXTS: ReadonlySet<string> = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"]);

/** Does the file's name say it is a picture? */
export function isPicturePath(path: string): boolean {
  return PICTURE_EXTS.has(/[^/]\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? "");
}

/** `pictures.show` — show pictures over Pomade's window. */
export interface ShowPicturesParams {
  /** The pictures to step through, workspace-relative, 1–`PICTURES_MAX` of them. */
  paths: string[];
  /** The index in `paths` of the one to show first; default 0. */
  start?: number;
}

/** The most pictures one `pictures.show` takes. */
export const PICTURES_MAX = 1000;

/** Check `pictures.show` params: the paths normalized by the workspace-path rule, `start` filled in,
 *  unknown keys dropped — or the refusal. Whether the files exist is not looked at. */
export function checkShowPictures(params: unknown): { ok: true; value: Required<ShowPicturesParams> } | { ok: false; error: ErrorPayload } {
  const no = (code: ErrorPayload["code"], message: string): { ok: false; error: ErrorPayload } => ({ ok: false, error: { code, message } });
  if (typeof params !== "object" || params === null || Array.isArray(params)) return no("invalid-params", "params must be an object");
  const { paths, start = 0 } = params as Record<string, unknown>;
  if (!Array.isArray(paths) || paths.length === 0 || !paths.every((p) => typeof p === "string")) {
    return no("invalid-params", '"paths" must be a list of at least one path');
  }
  if (paths.length > PICTURES_MAX) return no("invalid-params", `"paths" takes at most ${PICTURES_MAX} paths`);
  if (typeof start !== "number" || !Number.isInteger(start) || start < 0 || start >= paths.length) {
    return no("invalid-params", '"start" must be an index in "paths"');
  }
  const out: string[] = [];
  for (const raw of paths as string[]) {
    if (raw.includes("\0")) return no("invalid-params", '"paths" must not contain NUL');
    const n = normalizeWorkspacePath(raw);
    if (!n.ok) return no("outside-workspace", `${JSON.stringify(raw)} is outside the workspace`);
    if (isPomadeFolderPath(n.path)) return no("capability-denied", pomadeFolderMessage(raw));
    if (!isPicturePath(n.path)) return no("invalid-params", `${JSON.stringify(raw)} is not a picture (${[...PICTURE_EXTS].join(", ")})`);
    out.push(n.path);
  }
  return { ok: true, value: { paths: out, start } };
}
