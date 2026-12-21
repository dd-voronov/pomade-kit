import { z } from "zod";

/** The longest command text Settings takes. */
export const ALLOWANCE_READER_COMMAND_MAX = 4096;

/** A command as Settings sends it: trimmed, one string, no NUL. */
export const allowanceReaderCommandSchema = z
  .string()
  .trim()
  .min(1)
  .max(ALLOWANCE_READER_COMMAND_MAX)
  .refine((command) => !command.includes("\0"));

/**
 * The Intelligence item that opens an account's reader sheet, as the first
 * mate's show-settings and a card's open effect name it: `reader:<account id>`.
 */
export const READER_ITEM_PREFIX = "reader:";

export function readerSheetItem(accountId: string): string {
  return `${READER_ITEM_PREFIX}${accountId}`;
}
