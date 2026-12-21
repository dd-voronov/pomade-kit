import * as m from "../../../local/shared/i18n/messages.generated.js";

/**
 * A merge card's four headings in the language the app speaks, from the
 * catalog, in the order `COMPLETION_CARD_HEADINGS` names them in English.
 * Every message is a function, so a heading is worded when it is read and
 * follows the process's language.
 */
export function languageCompletionHeadings(): readonly string[] {
  return [
    m.cardHeadingWhy(),
    m.cardHeadingWhatChanged(),
    m.cardHeadingBefore(),
    m.cardHeadingAfter(),
  ];
}
