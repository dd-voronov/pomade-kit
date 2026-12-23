// Notices (HOST-API §4 `notices`, pomade:E-032): what a notice carries, its click action, the
// rules every host checks, and the closed-Pomade queue's file format — shared by Pomade, the fake
// host and `pomade-kit/node`'s `postNotice`.

import { checkAppPage } from "./app-page.js";
import { checkSessionRef, type SessionRef } from "./attach.js";
import { APP_ID_RE } from "./manifest.js";
import { isPomadeFolderPath, normalizeWorkspacePath, pomadeFolderMessage } from "./paths.js";
import { commandTabOf } from "./socket.js";
import type { AppPage } from "./types.js";

/** What clicking a notice does: open a file or a terminal tab, open a terminal tab attached to a
 *  keeper's session (exactly `tabs.openAttached`), open the posting app's own tab at a route (exactly
 *  `tabs.openApp`), open one of its own pages — a keyed tab or a screen — or nothing. `projectId`, a
 *  page's tab's too, defaults to the project the notice was posted in. */
export type NoticeAction =
  | { kind: "openFile"; path: string; projectId?: string }
  | { kind: "openTerminal"; cwd: string; command?: string; title?: string; projectId?: string }
  | { kind: "openAttached"; session: SessionRef; title?: string; projectId?: string }
  | { kind: "openApp"; route?: string; projectId?: string }
  | { kind: "openPage"; page: AppPage };

export const NOTICE_ACTION_KINDS: readonly NoticeAction["kind"][] = ["openFile", "openTerminal", "openAttached", "openApp", "openPage"];

/** `notices.post` — one notice. */
export interface NoticeParams {
  /** One line, shown in bold; trimmed, 1–200 characters. */
  title: string;
  /** Plain text under the title, at most 2000 characters. */
  body?: string;
  /** What a click on the notice does; none = the notice is only read. */
  action?: NoticeAction;
  /** The app's own name for the notice, 1–200 characters. Posting a key again replaces the app's notice
   *  with that key, and `notices.withdraw` takes it back; another app's same key is another notice. */
  key?: string;
}

/** `notices.withdraw` — take back the app's notice with this key. */
export interface WithdrawNoticeParams {
  key: string;
}

export const NOTICE_TITLE_MAX_LENGTH = 200;
export const NOTICE_BODY_MAX_LENGTH = 2000;
export const NOTICE_KEY_MAX_LENGTH = 200;

/** A refused notice: the code and a readable message. */
export interface NoticeError {
  code: "invalid-params" | "outside-workspace" | "capability-denied";
  message: string;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

type Checked<T> = { ok: true; value: T } | { ok: false; error: NoticeError };

function invalid(message: string): { ok: false; error: NoticeError } {
  return { ok: false, error: { code: "invalid-params", message } };
}

/** A path field of an action, by the workspace-path rule (HOST-API §4). */
function actionPath(raw: unknown, key: string): Checked<string> {
  if (typeof raw !== "string" || raw.includes("\0")) return invalid(`"action.${key}" must be a workspace path`);
  const n = normalizeWorkspacePath(raw);
  if (!n.ok) return { ok: false, error: { code: "outside-workspace", message: `${JSON.stringify(raw)} is outside the workspace` } };
  if (isPomadeFolderPath(n.path)) return { ok: false, error: { code: "capability-denied", message: pomadeFolderMessage(raw) } };
  return { ok: true, value: n.path };
}

function checkAction(raw: unknown): Checked<NoticeAction> {
  if (!isObj(raw)) return invalid('"action" must be an object');
  if (raw.projectId !== undefined && typeof raw.projectId !== "string") return invalid('"action.projectId" must be a project id');
  const project = raw.projectId !== undefined ? { projectId: raw.projectId } : {};
  switch (raw.kind) {
    case "openFile": {
      const path = actionPath(raw.path, "path");
      if (!path.ok) return path;
      if (path.value === "") return invalid('"action.path" must name a file');
      return { ok: true, value: { kind: "openFile", path: path.value, ...project } };
    }
    case "openTerminal": {
      const cwd = actionPath(raw.cwd ?? "", "cwd");
      if (!cwd.ok) return cwd;
      const out: NoticeAction = { kind: "openTerminal", cwd: cwd.value, ...project };
      if (raw.command !== undefined) {
        if (typeof raw.command !== "string" || raw.command.trim() === "" || /[\r\n]/.test(raw.command)) {
          return invalid('"action.command" must be one non-empty line');
        }
        out.command = raw.command;
      }
      if (raw.title !== undefined) {
        if (typeof raw.title !== "string" || raw.title.trim() === "") return invalid('"action.title" must be a non-empty string');
        out.title = raw.title.trim();
      }
      return { ok: true, value: out };
    }
    case "openAttached": {
      const ref = checkSessionRef(raw.session);
      if (!ref.ok) return invalid(ref.message.replace('"session', '"action.session'));
      const out: NoticeAction = { kind: "openAttached", session: ref.value, ...project };
      if (raw.title !== undefined) {
        if (typeof raw.title !== "string" || raw.title.trim() === "") return invalid('"action.title" must be a non-empty string');
        out.title = raw.title.trim();
      }
      return { ok: true, value: out };
    }
    case "openApp": {
      if (raw.route !== undefined && typeof raw.route !== "string") return invalid('"action.route" must be a string');
      return { ok: true, value: { kind: "openApp", route: (raw.route as string | undefined) ?? "", ...project } };
    }
    case "openPage": {
      const page = checkAppPage(raw.page);
      return page.ok ? { ok: true, value: { kind: "openPage", page: page.value } } : invalid(`"action.page": ${page.message}`);
    }
    default:
      return invalid(`"action.kind" must be one of ${NOTICE_ACTION_KINDS.join(", ")} (got ${JSON.stringify(raw.kind)})`);
  }
}

/** Why `key` cannot name a notice, or null. A key is compared as given: nothing is trimmed. */
function noticeKeyProblem(key: unknown): string | null {
  return typeof key === "string" && key !== "" && key.length <= NOTICE_KEY_MAX_LENGTH
    ? null
    : `"key" must be a string of 1 to ${NOTICE_KEY_MAX_LENGTH} characters`;
}

/** Check `notices.withdraw` params; unknown keys dropped. */
export function checkWithdrawNotice(params: unknown): Checked<WithdrawNoticeParams> {
  if (!isObj(params)) return invalid("params must be an object");
  const problem = noticeKeyProblem(params.key);
  return problem ? invalid(problem) : { ok: true, value: { key: params.key as string } };
}

/** Check and normalize a notice: the title trimmed, action paths normalized; unknown keys dropped. */
export function checkNotice(params: unknown): Checked<NoticeParams> {
  if (!isObj(params)) return invalid("params must be an object");
  const title = typeof params.title === "string" ? params.title.trim() : null;
  if (!title) return invalid('"title" must be a non-empty string');
  if (title.length > NOTICE_TITLE_MAX_LENGTH || /[\r\n]/.test(title)) {
    return invalid(`"title" must be one line of at most ${NOTICE_TITLE_MAX_LENGTH} characters`);
  }
  const notice: NoticeParams = { title };
  if (params.body !== undefined) {
    if (typeof params.body !== "string" || params.body.length > NOTICE_BODY_MAX_LENGTH) {
      return invalid(`"body" must be a string of at most ${NOTICE_BODY_MAX_LENGTH} characters`);
    }
    if (params.body !== "") notice.body = params.body;
  }
  if (params.action !== undefined) {
    const action = checkAction(params.action);
    if (!action.ok) return action;
    notice.action = action.value;
  }
  if (params.key !== undefined) {
    const problem = noticeKeyProblem(params.key);
    if (problem) return invalid(problem);
    notice.key = params.key as string;
  }
  return { ok: true, value: notice };
}

/** Do two notices say the same: title, body and action? Posting a key again with the same words
 *  changes nothing; with others it is news. Both as `checkNotice` gives them. */
export function sameNoticeContent(a: NoticeParams, b: NoticeParams): boolean {
  return a.title === b.title && a.body === b.body && sameFields(a.action, b.action);
}

/** Equal fields, whatever their order; nested objects too (a session reference). */
function sameFields(a: unknown, b: unknown): boolean {
  if (!isObj(a) || !isObj(b)) return a === b;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameFields(a[k], b[k]));
}

/** The capability a notice's action needs from the posting app, or `null`: opening a file, a
 *  terminal or an attached terminal is `tabs.open` (as `tabs.openFile` / `tabs.openTerminal` /
 *  `tabs.openAttached`); the app's own tab and pages need none. */
export function noticeActionCapability(action: NoticeAction | undefined): "tabs.open" | null {
  return action && action.kind !== "openApp" && action.kind !== "openPage" ? "tabs.open" : null;
}

// ── The closed-Pomade queue ─────────────────────────────────────────────────

/** The queue folder, relative to Pomade's user data. A poster writes `<name>.json` atomically
 *  (a dot-file first, then a rename); Pomade drains the folder on launch and watches it while running. */
export const NOTICE_QUEUE_DIR = "notices/queue";

/** One queued notice: a notice plus who posted it and when — and, from a command run in one of
 *  Pomade's terminals, its tab (`CommandTab`: `tabId`, `projectId`). */
export interface QueuedNotice extends NoticeParams {
  /** The poster: an app id, or a platform command (`pomade-git`). */
  source: string;
  /** When it was posted (ISO 8601). */
  postedAt: string;
  tabId?: string;
  projectId?: string;
}

/** One queued withdrawal: the notice `source` posted with the key `withdraw` is taken back. */
export interface QueuedWithdrawal {
  withdraw: string;
  source: string;
  /** When it was withdrawn (ISO 8601). */
  postedAt: string;
}

/** Validate a queue file's parsed JSON: a withdrawal when it has `withdraw`, else a notice. */
export function parseQueueFile(
  value: unknown,
): { ok: true; notice: QueuedNotice } | { ok: true; withdrawal: QueuedWithdrawal } | { ok: false; message: string } {
  if (!isObj(value) || value.withdraw === undefined) return parseQueuedNotice(value);
  const poster = queuedBy(value);
  if (!poster.ok) return poster;
  const checked = checkWithdrawNotice({ key: value.withdraw });
  if (!checked.ok) return { ok: false, message: checked.error.message.replace('"key"', '"withdraw"') };
  return { ok: true, withdrawal: { withdraw: checked.value.key, source: poster.source, postedAt: poster.postedAt } };
}

/** Validate a queued notice's parsed JSON. */
export function parseQueuedNotice(value: unknown): { ok: true; notice: QueuedNotice } | { ok: false; message: string } {
  if (!isObj(value)) return { ok: false, message: "a queued notice must be a JSON object" };
  const poster = queuedBy(value);
  if (!poster.ok) return poster;
  const notice = checkNotice(value);
  if (!notice.ok) return { ok: false, message: notice.error.message };
  return { ok: true, notice: { ...notice.value, source: poster.source, postedAt: poster.postedAt, ...commandTabOf(value) } };
}

/** Who queued a file, and when. */
function queuedBy(value: Record<string, unknown>): { ok: true; source: string; postedAt: string } | { ok: false; message: string } {
  if (typeof value.source !== "string" || !APP_ID_RE.test(value.source)) {
    return { ok: false, message: `"source" must be an app or command id matching ${APP_ID_RE.source}` };
  }
  if (typeof value.postedAt !== "string" || Number.isNaN(Date.parse(value.postedAt))) {
    return { ok: false, message: '"postedAt" must be an ISO 8601 date' };
  }
  return { ok: true, source: value.source, postedAt: new Date(value.postedAt).toISOString() };
}

/** A queue file's name for what was posted or withdrawn at `at`: sortable by time, then by `nonce`,
 *  which makes it unique. */
export function queuedNoticeFileName(at: Date, nonce: string): string {
  return `${at.getTime().toString().padStart(15, "0")}-${nonce}.json`;
}
