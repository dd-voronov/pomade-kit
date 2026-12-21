import { z } from "zod";

/**
 * What Settings -> Devices makes on arrival from a card's button
 * (docs/devices.md, "Asking the first mate"): a link, the command for another
 * Mac, or the command for another user on this Mac.
 */
export const deviceMakeSchema = z.enum(["link", "command", "user-command"]);
