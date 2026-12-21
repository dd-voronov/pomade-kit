import { z } from "zod";

/**
 * Delivery rigor: how carefully a crewmate ships (captain-approved tiers,
 * 2026-09-19; `docs/delivery-rigor.md` is the one home). Three tiers,
 * derived by the HOST at dispatch - never judged by the Firstmate, the same
 * way the intelligence tier is computed from the work's shape and never
 * judged (routing S2). This module is the shared vocabulary and the pure
 * derivation; the supervisor stamps the answer on the work's shape
 * (`WorkShape.rigor`) and names it in the brief.
 */

export const rigorSchema = z.enum(["quick", "standard", "reviewed"]);
export type Rigor = z.infer<typeof rigorSchema>;
