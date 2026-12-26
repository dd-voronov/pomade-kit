// An app's quick actions (manifest `quickActions`, HOST-API §1): what Pomade sends the app and how it reads
// the app's answers. Pure; the manifest's own rules are in `manifest.ts`.

import type { JsonValue } from "./types.js";

/** What Pomade calls a `run` action's method with. */
export interface QuickActionRunParams {
  /** The project in front (a `ProjectRef.id`, the Workspace scope included). */
  projectId: string;
  /** The `value` of the choice made in Settings; absent for an action without a `detail`. */
  detail?: string;
}

/** What a `run` action's method may answer. */
export interface QuickActionRunAnswer {
  /** The confirmation's words; absent = the button's name + " — done". Trimmed, non-empty. */
  message?: string;
}

/** One entry of what a `detail.choices` method answers. */
export interface QuickActionChoice {
  /** What the action gets as its detail; kept as given, not blank, unique in the list. */
  value: string;
  /** What the user picks by. Trimmed, non-empty. */
  label: string;
}

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** How a received value reads in a message, cut to a line. */
function got(v: unknown): string {
  if (v === undefined) return "(missing)";
  const text = JSON.stringify(v);
  return `(got ${text.length > 80 ? `${text.slice(0, 80)}…` : text})`;
}

/** Read the answer of a `detail.choices` method: the choices in the app's order, or what is wrong with it.
 *  One malformed entry refuses the whole answer; an empty list is an answer. Unknown keys are dropped. */
export function checkQuickActionChoices(answer: unknown): { ok: true; choices: QuickActionChoice[] } | { ok: false; message: string } {
  const bad = (message: string) => ({ ok: false as const, message });
  if (!Array.isArray(answer)) return bad(`the choices must be an array of { value, label } ${got(answer)}`);
  const choices: QuickActionChoice[] = [];
  const values = new Set<string>();
  for (const [i, item] of (answer as unknown[]).entries()) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return bad(`choice [${i}] must be an object ${got(item)}`);
    const { value, label } = item as Record<string, unknown>;
    if (!isText(value)) return bad(`"[${i}].value" must be a non-empty string ${got(value)}`);
    if (!isText(label)) return bad(`"[${i}].label" must be a non-empty string ${got(label)}`);
    if (values.has(value)) return bad(`"[${i}].value" repeats ${JSON.stringify(value)}`);
    values.add(value);
    choices.push({ value, label: label.trim() });
  }
  return { ok: true, choices };
}

/** Read the answer of a `run` action's method: `{ message? }`, or `null` for nothing to say. Unknown keys are dropped. */
export function checkQuickActionRun(answer: unknown): { ok: true; answer: QuickActionRunAnswer } | { ok: false; message: string } {
  if (answer === null) return { ok: true, answer: {} };
  if (typeof answer !== "object" || Array.isArray(answer)) return { ok: false, message: `the answer must be an object ${got(answer)}` };
  const { message } = answer as Record<string, unknown>;
  if (message === undefined) return { ok: true, answer: {} };
  if (!isText(message)) return { ok: false, message: `"message" must be a non-empty string ${got(message)}` };
  return { ok: true, answer: { message: message.trim() } };
}

/** The params of a `run` action's method. */
export function quickActionRunParams(projectId: string, detail?: string): { [key: string]: JsonValue } & QuickActionRunParams {
  return detail === undefined ? { projectId } : { projectId, detail };
}

/** The route an `overlay` action's frame opens at: the manifest's `route`, with the chosen value as the query
 *  parameter `detail` (in place of one the route has), before a `#`. The rest of the route stays as written. */
export function quickActionRoute(route: string, detail?: string): string {
  if (detail === undefined) return route;
  const hash = route.indexOf("#");
  const [head, tail] = hash === -1 ? [route, ""] : [route.slice(0, hash), route.slice(hash)];
  const mark = head.indexOf("?");
  const path = mark === -1 ? head : head.slice(0, mark);
  const query = mark === -1 ? [] : head.slice(mark + 1).split("&").filter((p) => p !== "" && p !== "detail" && !p.startsWith("detail="));
  return `${path}?${[...query, `detail=${encodeURIComponent(detail)}`].join("&")}${tail}`;
}

/** The chosen value in an overlay's route (`quickActionRoute`); undefined when it has none. */
export function quickActionDetail(route: string): string | undefined {
  const query = /^[^?#]*\?([^#]*)/.exec(route)?.[1];
  return new URLSearchParams(query ?? "").get("detail") ?? undefined;
}
