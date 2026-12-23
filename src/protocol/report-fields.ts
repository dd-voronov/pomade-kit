// How a report's fields are read: a reader returns the checked value or throws a `ReportError` that names
// the field, and `attempt` turns the two into a check's answer. Shared by the checks of what an app
// reports (`agent-provider.ts`, `app-life.ts`). Pure, and no part of the package's exports.

import type { SessionPlace } from "./agent-provider.js";
import { AGENT_TAB_TITLE_MAX } from "./agent-tabs.js";

/** The longest name, label or title in a report, in characters. */
export const LABEL_MAX = AGENT_TAB_TITLE_MAX;

export class ReportError extends Error {}

export function fail(field: string, rule: string): never {
  throw new ReportError(`"${field}" ${rule}`);
}

export type Obj = Record<string, unknown>;

export function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function obj(v: unknown, field: string): Obj {
  return isObj(v) ? v : fail(field, "must be an object");
}

/** No slashes, line breaks or surrounding blanks, at most 128 characters: the ids of agents and sessions everywhere in the kit. */
export const isId = (v: unknown): v is string => typeof v === "string" && /^[^\s/\\][^/\\\r\n]{0,127}$/.test(v) && v === v.trim();

export function id(v: unknown, field: string): string {
  return isId(v) ? v : fail(field, "must be an id: 1 to 128 characters, no slashes, line breaks or surrounding blanks");
}

/** An id another app or Pomade made: kept as given. */
export function foreignId(v: unknown, field: string, what: string): string {
  return typeof v === "string" && v.trim() !== "" ? v : fail(field, `must be ${what}`);
}

/** A name, label or title: trimmed. */
export function line(v: unknown, field: string): string {
  if (typeof v !== "string") return fail(field, "must be a string");
  const text = v.trim();
  if (text === "") fail(field, "must not be empty");
  if (/[\r\n]/.test(text)) fail(field, "must be one line");
  if ([...text].length > LABEL_MAX) fail(field, `must be at most ${LABEL_MAX} characters`);
  return text;
}

export function list(v: unknown, field: string): unknown[] {
  return Array.isArray(v) ? v : fail(field, "must be a list");
}

export function place(v: unknown, field = "place"): SessionPlace {
  const o = obj(v, field);
  if ((o.project === undefined) === (o.group === undefined)) fail(field, 'must have "project" or "group", exactly one');
  return o.project !== undefined
    ? { project: foreignId(o.project, `${field}.project`, "a project id") }
    : { group: foreignId(o.group, `${field}.group`, "a group id") };
}

/** `read()`, or the message of the rule its input breaks. */
export function attempt<T>(read: () => T): { ok: true; value: T } | { ok: false; message: string } {
  try {
    return { ok: true, value: read() };
  } catch (err) {
    if (err instanceof ReportError) return { ok: false, message: err.message };
    throw err;
  }
}
