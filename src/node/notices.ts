// pomade-kit/node — post a notice to Pomade, and take it back, from a backend or a command (pomade:E-032).
//
// With Pomade running, `postNotice` sends `notices.post` over the Host API socket (pomade:E-028) —
// over the caller's own connection (`host`), or a short one made with its identity from the
// environment. With Pomade closed (or no identity configured) the notice lands in Pomade's
// closed-Pomade queue: one small JSON file in `<userData>/notices/queue/`, written to a dot-file first
// and renamed into place, so Pomade never reads half a notice; Pomade drains the folder when it starts
// and watches it while it runs. The same call works either way. A command run in one of Pomade's
// terminals names its tab either way — in its `hello`, or in the queued file (`tabId`, `projectId`
// from `env`) — so its notice belongs to that tab's project (pomade:T-332).
//
// A post over a connection is delivered when `notices.post` resolves, and refused when Pomade answers
// with an error (`HostError`: the call reaches the caller, nothing is queued). Any other failure — the
// connection closed before the answer (Pomade quitting mid-post), a send that threw — is a lost post:
// the notice is queued instead. Delivery is at least once: a post Pomade took whose answer was lost
// is queued too, and may show again at the next launch — a notice with a key shows once all the same.
//
// `withdrawNotice` takes a notice with a key back the same two ways. In the queue the order of the files
// decides: a post then its withdrawal shows nothing, a withdrawal then a post shows the notice.

import { randomBytes } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import {
  APP_ID_RE,
  checkNotice,
  checkWithdrawNotice,
  NOTICE_QUEUE_DIR,
  queuedNoticeFileName,
  type NoticeParams,
  type QueuedNotice,
  type QueuedWithdrawal,
  type WithdrawNoticeParams,
  POMADE_ENV,
  commandTabFromEnv,
} from "../protocol/index.js";
import { HostError, type HostClient } from "../sdk/client.js";
import { connectSocket, type SocketConnectResult } from "./socket.js";

export interface PomadeTarget {
  /** Target the installed (stable) Pomade (default) or, with `false`, the dev one. Ignored when `POMADE_USER_DATA` (or `userData`) is set. */
  stable?: boolean;
  /** Pomade's user-data folder, explicitly (tests). */
  userData?: string;
  /** Where `POMADE_USER_DATA` (and a command's `POMADE_TAB_ID` / `POMADE_PROJECT_ID`) is read; default `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
}

export interface PostNoticeOptions extends PomadeTarget {
  /** Who posts: the app's id, or a platform command's name (`pomade-git`). Notices are grouped, coalesced and muted by it. */
  source: string;
  /** The posting time; default now. */
  now?: () => Date;
  /** A connected socket client to post with; default: connect with the identity in `env`. */
  host?: HostClient;
  /** How long to wait for Pomade on the socket before queueing. Default 2000 ms. */
  timeoutMs?: number;
}

/** Pomade's user-data folder, as the `pomade` command resolves it: `userData`, else `POMADE_USER_DATA`,
 *  else the installed Pomade's `~/Library/Application Support/Pomade` — or the dev Pomade's `…/pomade-dev`
 *  with `{ stable: false }`, as `pomadeHome` does. A dev Pomade and the installed one never share it. */
export function pomadeUserData(target: PomadeTarget = {}): string {
  if (target.userData) return target.userData;
  const override = (target.env ?? process.env).POMADE_USER_DATA;
  if (override && override.trim()) return override;
  return join(homedir(), "Library", "Application Support", target.stable === false ? "pomade-dev" : "Pomade");
}

function checkSource(source: string): void {
  if (!APP_ID_RE.test(source)) throw new Error(`pomade-kit: "source" must match ${APP_ID_RE.source} (got ${JSON.stringify(source)})`);
}

function checkedNotice(notice: NoticeParams): NoticeParams {
  const checked = checkNotice(notice);
  if (!checked.ok) throw new Error(`pomade-kit: ${checked.error.message}`);
  return checked.value;
}

/** Files this process has queued: two of one millisecond keep their order by name. */
let queuedCount = 0;

/** Write one queue file, atomically; resolves with its path. */
async function writeQueueFile(content: (postedAt: string) => QueuedNotice | QueuedWithdrawal, options: PostNoticeOptions): Promise<{ path: string }> {
  const at = (options.now ?? (() => new Date()))();
  const order = (queuedCount++ % 0x1000000).toString(16).padStart(6, "0");
  const name = queuedNoticeFileName(at, `${order}${randomBytes(3).toString("hex")}`);
  const dir = join(pomadeUserData(options), NOTICE_QUEUE_DIR);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${name}.tmp`);
  const path = join(dir, name);
  try {
    await writeFile(tmp, `${JSON.stringify(content(at.toISOString()))}\n`, "utf8");
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  return { path };
}

/** Write `notice` into Pomade's queue (atomically); resolves with the queued file's path. Throws on an
 *  invalid notice or source — the same rules as `notices.post`. */
export async function queueNotice(notice: NoticeParams, options: PostNoticeOptions): Promise<{ path: string }> {
  checkSource(options.source);
  const checked = checkedNotice(notice);
  return writeQueueFile(
    (postedAt) => ({ ...checked, source: options.source, postedAt, ...commandTabFromEnv(options.env ?? process.env) }),
    options,
  );
}

/** Where a notice went: shown by the running Pomade (`path: null`), or queued at `path`. */
export interface PostNoticeResult {
  delivered: "pomade" | "queue";
  path: string | null;
}

/** Params with their source, for the socket: a platform command names its source; for an app
 *  Pomade takes the app id it authenticated. */
function withSource<P extends object>(params: P, source: string): P & { source: string } {
  return { ...params, source };
}

/** Make `send` over `host`: true when Pomade took it, false when the connection failed (it is not
 *  known to have arrived). A refusal from Pomade (`HostError`) is thrown. */
async function sendOver(host: HostClient, send: (host: HostClient) => Promise<void>): Promise<boolean> {
  try {
    await send(host);
    return true;
  } catch (err) {
    if (err instanceof HostError) throw err;
    return false;
  }
}

/** Make `send` over a short connection made with the identity in `options.env`; false when there is
 *  none or Pomade is not reachable. */
async function sendOnOwnConnection(send: (host: HostClient) => Promise<void>, options: PostNoticeOptions): Promise<boolean> {
  const env = options.env ?? process.env;
  if (!env[POMADE_ENV.appId]) return false;
  let r: SocketConnectResult;
  try {
    r = await connectSocket({ env, timeoutMs: options.timeoutMs ?? 2000 });
  } catch {
    return false; // no readable identity
  }
  if (r.status !== "connected") return false;
  try {
    return await sendOver(r.host, send);
  } finally {
    r.host.close();
  }
}

/** `send` to the running Pomade, else `queue` for the next one. */
async function deliver(
  send: (host: HostClient) => Promise<void>,
  queue: () => Promise<{ path: string }>,
  options: PostNoticeOptions,
): Promise<PostNoticeResult> {
  const sent = options.host ? await sendOver(options.host, send) : await sendOnOwnConnection(send, options);
  if (sent) return { delivered: "pomade", path: null };
  const { path } = await queue();
  return { delivered: "queue", path };
}

/** The last call for each source and key, while it runs. */
const running = new Map<string, Promise<unknown>>();

/** Run the calls for one source and key one after another, in the order they were made: each may take
 *  a connection of its own, and a withdrawal must not overtake the post it takes back. */
async function inTurn<T>(source: string, key: string, run: () => Promise<T>): Promise<T> {
  const id = `${source} ${key}`;
  const turn = (running.get(id) ?? Promise.resolve()).then(run, run);
  running.set(id, turn);
  try {
    return await turn;
  } finally {
    if (running.get(id) === turn) running.delete(id);
  }
}

/** Post a notice to Pomade, open or closed (see the file header). Throws on an invalid notice or source. */
export async function postNotice(notice: NoticeParams, options: PostNoticeOptions): Promise<PostNoticeResult> {
  const { source } = options;
  checkSource(source);
  const checked = checkedNotice(notice);
  const post = (): Promise<PostNoticeResult> =>
    deliver((host) => host.notices.post(withSource(checked, source)), () => queueNotice(checked, options), options);
  return checked.key === undefined ? post() : inTurn(source, checked.key, post);
}

/** Take back the notice `source` posted with `key`, with Pomade open or closed, as `postNotice` posts one:
 *  withdrawn before Pomade opens, it is never shown. An unknown key is no error. Throws on an invalid
 *  key or source. */
export async function withdrawNotice(params: WithdrawNoticeParams, options: PostNoticeOptions): Promise<PostNoticeResult> {
  const { source } = options;
  checkSource(source);
  const checked = checkWithdrawNotice(params);
  if (!checked.ok) throw new Error(`pomade-kit: ${checked.error.message}`);
  const { key } = checked.value;
  return inTurn(source, key, () =>
    deliver(
      (host) => host.notices.withdraw(withSource({ key }, source)),
      () => writeQueueFile((postedAt) => ({ withdraw: key, source, postedAt }), options),
      options,
    ),
  );
}
