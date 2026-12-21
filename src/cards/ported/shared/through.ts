import { z } from "zod";

export const THROUGH_THE_COMMAND = "command" as const;

/**
 * A choice, a press or a thread line a call's voice made on the card in
 * front for the captain (docs/live-voice.md, "Answering the card in
 * front"): the voice did what the captain's hand would, with no first mate
 * turn between. A message is never marked so; one said on a call is
 * `spoken` instead.
 */
export const THROUGH_THE_VOICE = "voice" as const;

/** What a choice, a thread line or a timeline entry may be marked with: the command or a call's voice. */
export const markedThroughSchema = z.enum([THROUGH_THE_COMMAND, THROUGH_THE_VOICE]);
