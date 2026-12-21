export function isOpenBrowser(effect: { kind: string } | undefined): boolean {
  return effect?.kind === "open" && "target" in effect && effect.target === "browser";
}

export function withoutBrowserActions<T extends { effect?: { kind: string } | undefined }>(
  actions: readonly T[],
): T[] {
  return actions.filter((action) => !isOpenBrowser(action.effect));
}
