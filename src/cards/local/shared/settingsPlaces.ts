// The kit's stand-in for upstream `src/shared/settingsPlaces.ts`, the catalog of Infinitary's settings. The
// kit does not know the app's own, so no place is refused: the app that opens one checks it.

export const settingsPlaceRefusal = (_section: string, _item: string | undefined): string | null => null;
