/** When an export asks whether to keep the user's corrections in their style: once, and again only when there are more of them. */
const KEY = 'dhvani_style_asked';
/** A line or two changed since the last "Not now" is no reason to ask again. */
const MORE = 5;
const KEPT = 200;

const read = (): Record<string, number> => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '{}');
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
};
const keyOf = (projectId: string, book: string) => `${projectId} ${book}`;

/** How many sentences there were when the user said "Not now" for this project and style, or null. */
export const askedBefore = (projectId: string, book: string): number | null => {
  const asked = read()[keyOf(projectId, book)];
  return typeof asked === 'number' ? asked : null;
};
export const keepAsked = (projectId: string, book: string, fresh: number) => {
  try {
    const { [keyOf(projectId, book)]: _before, ...rest } = read();
    localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(Object.entries(rest).slice(-(KEPT - 1))), [keyOf(projectId, book)]: fresh }));
  } catch {
    // It is asked again next time.
  }
};
export const worthAsking = ({ fresh }: { fresh: number }, before: number | null) => fresh > 0 && (before === null || fresh >= before + MORE);
