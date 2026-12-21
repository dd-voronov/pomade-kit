// The kit's stand-in for upstream `src/core/axi/appToolWords.ts`, which also finds the words mode of the
// running call chain in Node's async storage. Here the caller gives the mode, and the names and commands
// come from the ported registry.

import { appCommandForTool, type BridgedAppToolName } from "../../../ported/core/axi/appToolRegistry.js";

/** How a text names an app tool to its reader: by the tool's name, or by the command that runs it. */
export type AppToolWordsMode = "tools" | "commands";

/** An app tool named in served text: `emit_card`, or `<command> <verb>` in `"commands"` mode. */
export function appTool(tool: BridgedAppToolName, mode: AppToolWordsMode = "tools"): string {
  if (mode === "tools") return tool;
  const entry = appCommandForTool(tool);
  if (!entry) throw new Error(`Unknown bridged app tool: ${tool}`);
  return `${entry.command} ${entry.verb}`;
}

/** A first mate's tool, by its name: the kit serves no first mate whose tools are commands. */
export const seatTool = (tool: string): string => tool;

/** Fixed text for the first mate, as written, for the same reason. */
export const seatWords = (text: string): string => text;
