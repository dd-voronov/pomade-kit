// How a session learns that no keeper holds it any more: its lifeline, a FIFO whose write end only
// the keeper has open. The session's shim (`SHIM` in env.ts) blocks reading it; when the keeper dies,
// however it dies, the kernel closes the write end and the reader wakes at once. An update passes the
// open fd to the next keeper with the PTY master, so the write end never closes while a keeper lives.
//
// Each session has its own: macOS wakes only one of several readers blocked on a FIFO that closes.

import { execFileSync } from "node:child_process";
import { closeSync, constants, fstatSync, openSync, rmSync } from "node:fs";

/** Create the FIFO at `path`, replacing what is there; the fd is the keeper's hold on it. */
export function createLifeline(path: string): number {
  rmSync(path, { force: true });
  execFileSync("/usr/bin/mkfifo", ["-m", "600", path], { stdio: "ignore" });
  // Read and write: a FIFO without a reader refuses to open for writing only.
  return openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
}

/** The lifeline inherited from the previous keeper as `fd`; `null` when that fd is no FIFO. */
export function adoptLifeline(fd: number): number | null {
  try {
    return fstatSync(fd).isFIFO() ? fd : null;
  } catch {
    return null;
  }
}

/** Let go of the keeper's hold: the session's program is hung up, unless another keeper has it open. */
export function releaseLifeline(fd: number): void {
  try {
    closeSync(fd);
  } catch {
    /* already closed */
  }
}
