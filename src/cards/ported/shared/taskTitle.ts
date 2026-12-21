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
