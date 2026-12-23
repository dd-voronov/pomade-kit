// What an app's backend tells Pomade while it has work going (HOST-API §4 `work`, `power`): the agents
// in the middle of a turn, and that the Mac must stay awake. The rules for the calls' params and for the
// events `power.sleep`, `power.wake` and `app.backend`. Pure; Pomade and the fake host both serve the
// calls with these.

import { APP_ID_RE } from "./manifest.js";
import { attempt, isObj, line, list, obj, place, ReportError } from "./report-fields.js";
import type { SessionPlace } from "./agent-provider.js";

/** One agent in the middle of work. Pomade names those a quit would cut off, by place. */
export interface WorkingAgent {
  place: SessionPlace;
  /** One of them: "crewmate". */
  label: string;
  /** Several of them: "crewmates". */
  labelMany: string;
}

/** `work.report` — who is in the middle of work now, one entry per agent. Each call replaces the one
 *  before (`[]` = nobody), and the end of the connection clears it. */
export interface WorkReportParams {
  agents: WorkingAgent[];
}

/** `power.hold` — keep the Mac awake. One hold per app: a second call only gives the reason anew. */
export interface PowerHoldParams {
  /** What goes on, for people: one line. */
  reason: string;
}

/** `power.sleep` — the Mac is about to sleep; `power.wake` — it is awake again. */
export type PowerPayload = Record<string, never>;

/** What an app's backend did. */
export type AppBackendState = "started" | "stopped";

export const APP_BACKEND_STATES: readonly AppBackendState[] = ["started", "stopped"];

/** `app.backend` — an app's backend began, or ended for whatever reason (an update, a crash, a removal). */
export interface AppBackendPayload {
  /** The app's id. */
  app: string;
  state: AppBackendState;
}

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

/** Check `work.report` params: the agents with only `WorkingAgent`'s fields, their labels trimmed, or
 *  why the call is refused (`invalid-params`). A bad agent refuses the whole call. Whether the place
 *  exists is not checked: a project may have gone meanwhile. */
export function checkWorkReport(params: unknown): Checked<WorkReportParams> {
  return attempt(() => {
    if (!isObj(params)) throw new ReportError("params must be an object");
    return {
      agents: list(params.agents, "agents").map((entry, i) => {
        const at = `agents[${i}]`;
        const o = obj(entry, at);
        return { place: place(o.place, `${at}.place`), label: line(o.label, `${at}.label`), labelMany: line(o.labelMany, `${at}.labelMany`) };
      }),
    };
  });
}

/** Check `power.hold` params: the reason, trimmed. */
export function checkPowerHold(params: unknown): Checked<PowerHoldParams> {
  return attempt(() => {
    if (!isObj(params)) throw new ReportError("params must be an object");
    return { reason: line(params.reason, "reason") };
  });
}

/** A well-formed `app.backend` payload. */
export function isAppBackendPayload(v: unknown): v is AppBackendPayload {
  return isObj(v) && typeof v.app === "string" && APP_ID_RE.test(v.app) && (APP_BACKEND_STATES as readonly unknown[]).includes(v.state);
}
