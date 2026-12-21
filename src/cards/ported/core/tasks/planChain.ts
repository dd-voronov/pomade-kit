import { type PlanPart, planPartsSchema } from "../../shared/planParts.js";
import { zodRefusal } from "../../shared/zodRefusal.js";

export function parsePlanParts(raw: unknown): PlanPart[] | { refused: string } {
  const parsed = planPartsSchema.safeParse(raw);
  // i18n-exempt: served only to the model that declared or files the chain
  return parsed.success
    ? parsed.data
    : { refused: zodRefusal(parsed.error, { input: raw, prefix: "parts" }) };
}
