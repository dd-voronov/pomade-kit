// Pomade's theme for an app's keeper: the app's backend hears it over the Host API and tells the keeper
// (`KeeperClient.setTheme`), so that the programs in the app's sessions hear it from their terminal.

import type { TerminalTheme } from "../protocol/index.js";
import type { HostClient } from "../sdk/client.js";
import { terminalThemeOf } from "../terminal-theme/index.js";

/**
 * Call `tell` with Pomade's theme now and on every change, for as long as the connection lasts: on each
 * `onConnect` of `stayConnected`. The app declares `theme.changed` in its manifest's `events.subscribe`.
 * A Pomade that says only light or dark is not told on: the colours are missing.
 */
export async function followTerminalTheme(host: Pick<HostClient, "theme" | "events">, tell: (theme: TerminalTheme) => void): Promise<void> {
  const say = (): void => {
    const info = host.theme.info();
    const theme = info && terminalThemeOf(info);
    if (theme) tell(theme);
  };
  host.theme.onChange(say);
  say();
  await host.events.subscribe("theme.changed", () => undefined);
}
