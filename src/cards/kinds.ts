// The kinds of card. A card never says its kind: it is read from what the card holds, so a kind can
// join later without a change to a card already saved. A new kind takes three steps: its data as an
// optional field of the card, its name in CARD_KINDS, and its test in `cardKind`.

import { isMergeDecision } from "./ported/shared/cardEffects.js";
import { cardWord, type Card } from "./ported/shared/cards.js";

/** A note tells, a decision asks, a merge card asks to merge a change. */
export const CARD_KINDS = ["note", "decision", "merge"] as const;
export type CardKind = (typeof CARD_KINDS)[number];

export function cardKind(card: Pick<Card, "actions">): CardKind {
  return isMergeDecision(card.actions) ? "merge" : cardWord(card);
}
