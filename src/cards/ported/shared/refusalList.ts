import { servedNumber } from "./i18n/format.js";

/** Maximum valid names printed inline before summarizing the rest. */
export const REFUSAL_LIST_CAP = 10;

/**
 * Formats a non-empty list of valid names for a tool refusal.
 * Short lists print every item; long lists print the count, the first names
 * and the read that lists the rest.
 */
export function formatRefusalList(
  items: readonly string[],
  readRest?: string,
  cap = REFUSAL_LIST_CAP,
): string {
  if (items.length <= cap) return items.join(", ");
  const shown = items.slice(0, cap).join(", ");
  const rest = servedNumber(items.length - cap);
  const total = servedNumber(items.length);
  return readRest
    ? // i18n-exempt: refusal text served to an agent, never shown to a person
      `${total} total, first ${servedNumber(cap)}: ${shown} (${rest} more; ${readRest})`
    : // i18n-exempt: refusal text served to an agent, never shown to a person
      `${total} total, first ${servedNumber(cap)}: ${shown} (${rest} more)`;
}
