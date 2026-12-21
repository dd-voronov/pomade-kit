import { z } from "zod";

/**
 * The reasoning a crewmate's session opened at (FI3-439), as its backend
 * served it: the level after the model's offered levels capped it and Quick
 * care stepped it down, `off` for a model that does not reason, and
 * `default` where the app sets none and the model keeps its own (the Claude
 * client offers no effort on Haiku). `lower` says why it sits below the
 * level the routing table asked for (`docs/routing.md`, "Reasoning effort").
 */
export const reasoningSchema = z.object({
  level: z.enum(["off", "minimal", "low", "medium", "high", "xhigh", "max", "default"]),
  lower: z.enum(["quick", "capped"]).optional(),
});
export type Reasoning = z.infer<typeof reasoningSchema>;
