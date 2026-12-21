import { z } from "zod";

/** The two switches: Can control your first mate, and Can take work. */
export const deviceAbilitySchema = z.enum(["control", "work"]);
