// The session shim on real PTYs, in every shell macOS may run as `/bin/sh`: the program's signals,
// terminal and exit status, and the hang-up when the keeper lets go of the lifeline.

import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SHIM } from "./env.js";
import { createLifeline, releaseLifeline } from "./lifeline.js";
import { spawnPty } from "./pty.js";
import { TEST_ENV, groupMembers, isAliveForTest, onCleanup, sleep, tmpDir, waitFor } from "./test-helpers.js";

interface Run {
  pid: number;
  output(): string;
  write(data: string): void;
  /** The exit code node-pty reports, once the shim has ended. */
  ended(): Promise<number>;
  /** The keeper dies: nothing holds the lifeline. */
  letGo(): void;
  /** What the shim wrote to the status file. */
  status(): string;
}

function shimRun(shell: string, argv: string[], lifelinePath?: string): Run {
  const dir = tmpDir();
  // Run as `sh`, the way /bin/sh runs the shell it stands for.
  const sh = join(dir, "sh");
  symlinkSync(shell, sh);
  const lifeline = join(dir, "lifeline");
  let held: number | null = createLifeline(lifeline);
  const letGo = (): void => {
    if (held !== null) releaseLifeline(held);
    held = null;
  };
  const statusFile = join(dir, "status");
  const env = Object.fromEntries(Object.entries(TEST_ENV).filter((e): e is [string, string] => e[1] !== undefined));
  const pty = spawnPty(sh, ["-c", SHIM, "pomade-keeper", statusFile, lifelinePath ?? lifeline, ...argv], { cols: 80, rows: 24, cwd: dir, env });
  let output = "";
  let code: number | null = null;
  pty.onData((d) => (output += d));
  pty.onExit((exitCode) => (code = exitCode));
  onCleanup(() => {
    if (code === null) pty.hold.kill("SIGKILL");
    letGo();
  });
  return {
    letGo,
    pid: pty.hold.pid,
    output: () => output,
    write: (d) => pty.hold.write(d),
    ended: async () => {
      await waitFor(() => code !== null, "the shim to end", 5000);
      return code ?? -1;
    },
    status: () => readFileSync(statusFile, "utf8").trim(),
  };
}

const shells = ["/bin/bash", "/bin/dash", "/bin/zsh"].filter((s) => existsSync(s));

describe.each(shells)("the shim in %s", (shell) => {
  it("runs the program in the terminal's foreground with default signals and its input, and passes its status on", async () => {
    const report = [
      'print join(",", map { $SIG{$_} // "DEFAULT" } qw(INT TERM QUIT HUP TSTP)), "\\n";',
      'open(my $t, "<", "/dev/tty"); print "foreground\\n" if POSIX::tcgetpgrp(fileno($t)) == getpgrp();',
      'my $line = <STDIN>; print "got $line"; exit 7;',
    ].join(" ");
    const r = shimRun(shell, ["/usr/bin/perl", "-MPOSIX", "-e", report]);
    r.write("hello\r");
    expect(await r.ended()).toBe(7);
    expect(r.status()).toBe("7");
    expect(r.output()).toContain("DEFAULT,DEFAULT,DEFAULT,DEFAULT,DEFAULT");
    expect(r.output()).toContain("foreground");
    expect(r.output()).toContain("got hello");
    expect(groupMembers(r.pid)).toEqual([]);
  });

  it("Ctrl+C ends the program, not the shim before it; nothing of the shell's lands in the output", async () => {
    const r = shimRun(shell, ["/bin/sh", "-c", "echo up; exec sleep 60"]);
    await waitFor(() => r.output().includes("up"), "the program");
    r.write("\x03");
    expect(await r.ended()).toBe(130);
    expect(r.status()).toBe("130");
    expect(r.output().replace(/\^C|\s/g, "")).toBe("up");
    expect(groupMembers(r.pid)).toEqual([]);
  });

  it("the lifeline let go of: the program gets SIGHUP and the shim ends with it", async () => {
    const r = shimRun(shell, ["/bin/sh", "-c", "echo up; exec sleep 60"]);
    await waitFor(() => r.output().includes("up"), "the program");
    await sleep(300);
    expect(isAliveForTest(r.pid)).toBe(true);
    r.letGo();
    expect(await r.ended()).toBe(129);
    expect(r.status()).toBe("129");
    expect(groupMembers(r.pid)).toEqual([]);
  });

  it("a program that handles SIGHUP gets it once, and the shim lives until it ends", async () => {
    const r = shimRun(shell, ["/usr/bin/perl", "-e", '$| = 1; $SIG{HUP} = sub { print "hup;" }; print "up;"; sleep 1 for 1 .. 3; exit 4']);
    await waitFor(() => r.output().includes("up;"), "the program");
    r.letGo();
    await waitFor(() => r.output().includes("hup;"), "the hang-up", 2000);
    expect(isAliveForTest(r.pid)).toBe(true);
    expect(await r.ended()).toBe(4);
    expect(r.output()).toBe("up;hup;");
  });

  it("without a lifeline it runs the program just the same", async () => {
    for (const path of ["", "/nonexistent/lifeline"]) {
      const r = shimRun(shell, ["/bin/sh", "-c", "sleep 0.3; exit 5"], path);
      expect(await r.ended()).toBe(5);
      expect(r.status()).toBe("5");
    }
  });
});
