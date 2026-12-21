/**
 * Why the host refused a merge card: its checks had not passed, its review
 * has not passed, its shape failed the card lint, or anything else the emit
 * refused (its size, id or pictures) - `why` carries the host's own words
 * for each. `ci-cap` is the retired CI round cap's: no build since gives
 * it, but a refusal an older build saved may carry it, and the published
 * contract lists it until its next major (`cardRefusalReasonSchema`).
 */
export type CardRefusalReason = "checks" | "ci-cap" | "review" | "shape" | "other";
