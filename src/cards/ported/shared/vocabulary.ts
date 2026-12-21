import * as m from "../../local/shared/i18n/messages.generated.js";

/**
 * The host's merge button on a completion card, and the way out that
 * merges, by how the change goes in: its pull request merged where the
 * project lives, its branch merged here, or its version put in line for
 * the next batch, which merges it (INF-4196). While checks have not passed
 * the button reads Merge when checks pass (captain INF-1555 F12): the click
 * keeps the captain's approval and the app merges when the checks pass.
 * Once they failed it reads Merge after fixing errors (the captain's words
 * on INF-23): the click keeps the approval for a fix, which brings a new
 * version with fresh checks. Each is worded in the process's language when
 * it is read (docs/i18n.md, "The catalog"); served text asks for the English.
 */
export const MERGE_WORDS = {
  get "merge-pr"() {
    return m.mergeButtonPullRequest();
  },
  get land() {
    return m.mergeButtonBranch();
  },
  get batch() {
    return m.mergeButtonBatch();
  },
  get whenChecksPass() {
    return m.mergeButtonWhenChecksPass();
  },
  get afterFixing() {
    return m.mergeButtonAfterFixing();
  },
  /** A review the host requires still holds the pull request; the click waits for it. */
  get onceApproved() {
    return m.mergeButtonOnceApproved();
  },
  /** The crew's draft for a project whose merges need a review: the click marks it ready for review. */
  get sendForReview() {
    return m.mergeButtonSendForReview();
  },
};

/** The button the app puts beside a merge that keeps the task, in place of Discard (INF-2744). */
export const MERGE_NOT_NOW_WORDS = "Not now";

/** The host's button on a card that asks to send a write (FI3-1571 piece 4), naming where it goes. */
export function sendWriteWords(place: string): string {
  return `Send it to ${place}`;
}
