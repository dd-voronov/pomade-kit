// The kit's stand-in for upstream `src/shared/cardParts.ts`, which finds where a drawn body gets its change
// bars. The kit draws none (cardBodyMarkup.ts).

export const cardNavigationParts = (_body: string): readonly { start: number }[] => [];
