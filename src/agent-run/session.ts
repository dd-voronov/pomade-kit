// What an agent run's keeper session runs, and which of the provider's sessions it is.

/** An agent run's program and arguments: the agent's command line in the user's shell (`loginShell`),
 *  interactive — the command may be an alias the rc file defines — and a login shell, for the user's
 *  `PATH`. */
export function agentArgv(shell: string, line: string): string[] {
  return [shell, "-l", "-i", "-c", line];
}

/** How far around the session's start the lookup reaches: the agent's own record of its start and
 *  the keeper's spawn are a moment apart. */
export const SESSION_LOOKUP_SLACK_MS = 10_000;

/** The window to search the Agents app's sessions in (`sessions.find`) for one started at `startedAt`
 *  (ISO 8601). */
export function lookupWindow(startedAt: string, now: Date): { startedFrom: string; startedTo: string } {
  const start = Date.parse(startedAt);
  return { startedFrom: new Date(start - SESSION_LOOKUP_SLACK_MS).toISOString(), startedTo: new Date(Math.max(now.getTime(), start) + SESSION_LOOKUP_SLACK_MS).toISOString() };
}

/** The session a lookup found for a run started at `startedAt`: the one whose start is nearest it;
 *  `null` for none. Two sessions started together in one folder are told apart by that alone. */
export function pickSession<T extends { startedAt: string }>(found: readonly T[], startedAt: string): T | null {
  const start = Date.parse(startedAt);
  let best: T | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const session of found) {
    const off = Math.abs(Date.parse(session.startedAt) - start);
    if (Number.isNaN(off) || off >= distance) continue;
    best = session;
    distance = off;
  }
  return best;
}
