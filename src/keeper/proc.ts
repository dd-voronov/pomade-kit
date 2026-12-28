// What `ps` says of processes. Who a pid is now: its process group and when it started. The keeper proves
// with them that a pid it recorded still names the same process before it signals that process's
// group — a pid is reused once its process is gone. And which program of a session is in front.

import { execFile, execFileSync } from "node:child_process";
import { basename } from "node:path";

export interface ProcessStamp {
  /** Its process group. */
  pgid: number;
  /** When it started, epoch seconds (`ps` reports whole seconds). */
  startSec: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** `lstart` in the C locale and UTC: `Thu Nov 19 00:51:00 2026`. */
const LINE = /^\s*(\d+)\s+(\d+)\s+\w{3} (\w{3})\s+(\d{1,2}) (\d\d):(\d\d):(\d\d) (\d{4})\s*$/;

/** The live processes among `pids`, with their group and start time. A pid that is gone, or that
 *  `ps` cannot report, is absent from the answer. */
export function processStamps(pids: number[]): Map<number, ProcessStamp> {
  const stamps = new Map<number, ProcessStamp>();
  const wanted = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (wanted.length === 0) return stamps;
  let out: string;
  try {
    out = execFileSync("/bin/ps", ["-o", "pid=,pgid=,lstart=", "-p", wanted.join(",")], {
      env: { LC_ALL: "C", TZ: "UTC0" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    });
  } catch (err) {
    // `ps` exits 1 when none of the pids exists.
    out = String((err as { stdout?: unknown }).stdout ?? "");
  }
  for (const line of out.split("\n")) {
    const m = LINE.exec(line);
    if (!m) continue;
    const month = MONTHS.indexOf(m[3] ?? "");
    if (month < 0) continue;
    const startMs = Date.UTC(Number(m[8]), month, Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7]));
    stamps.set(Number(m[1]), { pgid: Number(m[2]), startSec: startMs / 1000 });
  }
  return stamps;
}

/** One field `ps` tells of `pid`; `""` when it tells nothing. */
function psField(field: string, pid: number): Promise<string> {
  return new Promise((resolve) => {
    execFile("/bin/ps", ["-o", `${field}=`, "-p", String(pid)], { timeout: 5000 }, (err, out) => resolve(err ? "" : out.trim()));
  });
}

const SHELLS: readonly string[] = ["sh", "bash", "zsh", "fish", "dash", "ksh", "tcsh", "csh"];

/** Whether a command line is a shell that reads its commands from the terminal: `-zsh`, `bash -l`,
 *  `zsh --rcfile x -i`; not `bash script.sh`, not `zsh -ic "claude"`. */
export function isPromptingShell(args: string): boolean {
  const [program = "", ...rest] = args.trim().split(/\s+/);
  if (!SHELLS.includes(basename(program).replace(/^-/, ""))) return false;
  const short = rest.filter((a) => /^-[^-]/.test(a));
  if (short.some((a) => a.includes("c"))) return false;
  return short.some((a) => a.includes("i")) || rest.every((a) => a.startsWith("-"));
}

/** The process group in front on the terminal of the session `pid` leads; `null` when that is a shell at its
 *  prompt, or not known. */
export async function programInFront(pid: number): Promise<number | null> {
  const group = Number(await psField("tpgid", pid));
  if (!Number.isInteger(group) || group <= 0) return null;
  // The session's own group is the program the owner started.
  if (group === pid) return group;
  return isPromptingShell(await psField("args", group)) ? null : group;
}

/** Whether any process of the group is left. One that may not be signalled (`sudo`) is there. */
export function groupRuns(group: number): boolean {
  try {
    process.kill(-group, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}
