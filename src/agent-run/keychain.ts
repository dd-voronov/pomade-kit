// The keeper's reach to the macOS login keychain. A keeper can lose it while it runs: every process
// it starts then fails `security list-keychains`, and an agent started there finds no login. Before an
// agent run starts, the app runs that check as a short session in the keeper and reads it by its exit
// status; it names no provider and no credential.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";

import type { KeeperClient } from "../node/keeper.js";
import type { SessionExit } from "../protocol/attach.js";

/** What the check runs: `security list-keychains`, or `command` by `/bin/sh -c` — for the tests of an
 *  app, which cannot bring a lost keychain about. */
export function keychainCheckArgv(command?: string): string[] {
  return command === undefined || command === "" ? ["/usr/bin/security", "list-keychains"] : ["/bin/sh", "-c", command];
}

/** What the check found: the keychain is reachable · it is not (the check ended with another
 *  status) · the check could not run (the keeper refused it, or it did not end in time). */
export type KeychainCheck = { status: "reachable" } | { status: "unreachable"; detail: string } | { status: "unknown"; detail: string };

/** The check's verdict from its session's end: exit status 0 is reachable; any other end is not. */
export function keychainVerdict(exit: SessionExit): KeychainCheck {
  if (exit.reason === "exited" && exit.code === 0) return { status: "reachable" };
  const detail = exit.code !== null ? `exit ${exit.code}` : exit.signal !== null ? `ended by ${exit.signal}` : `ended: ${exit.reason}`;
  return { status: "unreachable", detail };
}

export interface KeychainCheckOptions {
  /** A command line to run in place of `security list-keychains` (tests). */
  command?: string;
  /** How long the check may take before it counts as one that could not run. Default 5000 ms. */
  timeoutMs?: number;
}

const POLL_MS = 50;
/** How long the check's session has to end once it is stopped. */
const END_WAIT_MS = 6_000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

type CheckKeeper = Pick<KeeperClient, "spawn" | "list" | "stop" | "forget">;

/** Drop the check's session once it ended. */
async function forgetCheck(keeper: CheckKeeper, id: string): Promise<void> {
  const deadline = performance.now() + END_WAIT_MS;
  try {
    while ((await keeper.list()).some((info) => info.id === id && info.exit === null)) {
      if (performance.now() > deadline) return;
      await sleep(POLL_MS);
    }
    await keeper.forget(id);
  } catch {
    // The keeper went away, or no longer holds the session.
  }
}

/** Run the keychain check in the keeper, over the app's owner connection: a short session
 *  `check:keychain-<hex>`, read by its exit status and then forgotten. Never throws. */
export async function checkKeychain(keeper: CheckKeeper, options: KeychainCheckOptions = {}): Promise<KeychainCheck> {
  const { command, timeoutMs = 5_000 } = options;
  const id = `check:keychain-${randomBytes(3).toString("hex")}`;
  try {
    await keeper.spawn({ id, title: "Keychain check", argv: keychainCheckArgv(command), cwd: "/", background: false });
  } catch (err) {
    return { status: "unknown", detail: `the keeper did not start it: ${errorText(err)}` };
  }
  try {
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      const exit = (await keeper.list()).find((info) => info.id === id)?.exit;
      if (exit === undefined) return { status: "unknown", detail: "its session is gone" };
      if (exit !== null) return keychainVerdict(exit);
      if (performance.now() > deadline) {
        await keeper.stop(id, { reason: "stopped", graceMs: 0 });
        return { status: "unknown", detail: `it did not end within ${timeoutMs / 1000} s` };
      }
      await sleep(POLL_MS);
    }
  } catch (err) {
    return { status: "unknown", detail: errorText(err) };
  } finally {
    await forgetCheck(keeper, id);
  }
}

/** `ps`'s elapsed time (`[[dd-]hh:]mm:ss`) in ms; `null` when it is not one. */
export function elapsedMs(etime: string): number | null {
  const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(etime.trim());
  if (match === null) return null;
  const [, days, hours, minutes, seconds] = match;
  return (((Number(days ?? 0) * 24 + Number(hours ?? 0)) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
}

const run = promisify(execFile);

/** When process `pid` started, ISO 8601 to the second on this Mac's clock; `unknown` when `ps`
 *  cannot tell. For the log line of a keeper that failed the check. */
export async function processStartedAt(pid: number): Promise<string> {
  try {
    const { stdout } = await run("/bin/ps", ["-o", "etime=", "-p", String(pid)]);
    const ms = elapsedMs(stdout);
    return ms === null ? "unknown" : new Date(Math.floor((Date.now() - ms) / 1000) * 1000).toISOString();
  } catch {
    return "unknown";
  }
}
