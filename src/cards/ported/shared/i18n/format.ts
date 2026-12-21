/**
 * The locale of text served to a model, which stays English whatever the
 * captain's language (docs/i18n.md, "What stays English"): a count in a
 * tool's answer reads `1,234`.
 */
export const SERVED_LOCALE = "en-US";

export function servedNumber(value: number): string {
  return value.toLocaleString(SERVED_LOCALE);
}
