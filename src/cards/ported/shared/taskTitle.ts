/** The room a task title has, counted as every title check counts it, in UTF-16 code units. */
export const TASK_TITLE_MAX = 64;

// A task's short title: its name where a label holds only a few words, such
// as a crewmate's label in the crew animation. Whoever writes a title writes
// it, in the title's language; past its room it is refused as a title is,
// and nothing is saved cut. A task with none - an older one, or one the host
// titled itself - reads its title's first three whole words instead
// (`taskShortTitle`), so code never chooses the words.

/** The words a short title holds at most, counted between spaces. */
export const SHORT_TITLE_WORDS = 3;
/** The room a short title has, counted in UTF-16 code units as titles are. */
export const SHORT_TITLE_MAX = 24;

function wordsOf(text: string): string[] {
  return text.trim().split(/\s+/u).filter(Boolean);
}

export function shortTitleRefusal(shortTitle: string): string | undefined {
  const trimmed = shortTitle.trim();
  const words = wordsOf(trimmed).length;
  if (words <= SHORT_TITLE_WORDS && trimmed.length <= SHORT_TITLE_MAX) return undefined;
  // i18n-exempt: served to the author's tool, never shown to a person
  return `The short title is ${words} words and ${trimmed.length} characters, and a short title holds at most ${SHORT_TITLE_WORDS} words and ${SHORT_TITLE_MAX} characters: say it shorter and call again.`;
}
