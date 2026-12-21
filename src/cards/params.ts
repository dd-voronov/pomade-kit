// The parameters of `emit_card`, one schema per seat, as plain JSON Schema any tool server can serve.

import { type Static, Type } from "typebox";

import {
  type crewmateBrowserCardParamsFor,
  type crewmateCardParamsFor,
  firstmateCardParams,
  sharedCardParams,
} from "./ported/core/pi/cardTool.js";

/** The first mate's, joined as upstream's `createEmitCardTool` joins them. */
export const FIRSTMATE_CARD_PARAMS = Type.Object({ ...sharedCardParams, ...firstmateCardParams });

/** What a crewmate passes. */
export type CrewmateCardParams = Static<ReturnType<typeof crewmateCardParamsFor>>;
/** What a crewmate whose task has its own browser passes. */
export type CrewmateBrowserCardParams = Static<ReturnType<typeof crewmateBrowserCardParamsFor>>;
/** What the first mate passes. */
export type FirstmateCardParams = Static<typeof FIRSTMATE_CARD_PARAMS>;
