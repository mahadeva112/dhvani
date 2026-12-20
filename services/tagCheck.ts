/**
 * The Tags panel's Check (docs/tags-advanced-panel-mock.html): problems in a
 * line's delivery tags that are worth fixing before Dub, found without AI:
 * two tags that pull opposite ways, the same tag twice, and more tags than a
 * voice reads naturally. Each has a fix that only moves tags; the words never
 * change.
 */

const TAG = /\[([^\]\n]{1,120})\]/g;

/** At most this many delivery tags in one line read naturally; pauses don't count. */
export const MANY_TAGS = 3;

export type TagIssue =
  | { kind: 'clash'; a: string; b: string }
  | { kind: 'repeat'; tag: string }
  | { kind: 'many'; count: number };

const norm = (part: string) => part.trim().toLowerCase().replace(/[_\s]+/g, ' ');
const isPause = (part: string) => /\bpause\b/.test(part);

/** Each part of the line's tags in order ("[explaining, calm]" is two), pauses left out. */
export const tagParts = (text: string): string[] =>
  [...text.matchAll(TAG)].flatMap((match) => match[1].split(',').map(norm)).filter((part) => part && !isPause(part));

/**
 * Tags that pull opposite ways: a voice can do only one, and which one it
 * does can't be told. Each group is one way; a tag of one group with a tag of
 * any other group of the same set clashes.
 */
const OPPOSITES: string[][][] = [
  [['slow', 'decelerating'], ['fast', 'accelerating']],
  [['rising pitch'], ['falling pitch']],
  [['whisper', 'whispers', 'whispering', 'softly', 'quietly'], ['shout', 'shouts', 'shouting', 'loudly', 'yelling']],
  [['calm', 'meditative', 'relaxed'], ['angry', 'excited', 'frantic', 'panicked']],
  [['sad', 'sorrowful', 'crying'], ['happy', 'cheerful', 'laughing', 'laughs']],
];

const sideOf = (part: string) => {
  for (let set = 0; set < OPPOSITES.length; set++) {
    const side = OPPOSITES[set].findIndex((group) => group.includes(part));
    if (side >= 0) return { set, side };
  }
  return null;
};

export const tagIssues = (text: string): TagIssue[] => {
  const parts = tagParts(text);
  const issues: TagIssue[] = [];
  const seen = new Set<string>();
  const clashed = new Set<string>();
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (seen.has(part)) {
      if (!issues.some((issue) => issue.kind === 'repeat' && issue.tag === part)) issues.push({ kind: 'repeat', tag: part });
      continue;
    }
    seen.add(part);
    const mine = sideOf(part);
    if (!mine) continue;
    for (let j = 0; j < i; j++) {
      const other = sideOf(parts[j]);
      const key = `${parts[j]}|${part}`;
      if (other && other.set === mine.set && other.side !== mine.side && !clashed.has(key)) {
        clashed.add(key);
        issues.push({ kind: 'clash', a: parts[j], b: part });
      }
    }
  }
  if (seen.size > MANY_TAGS) issues.push({ kind: 'many', count: seen.size });
  return issues;
};

// As expressionTags' own: spaces only, so the words stay exactly the line's.
const tidy = (text: string) => text.replace(/[^\S\n]+/g, ' ').trim();

/** Rewrites each bracket's parts with `keep(part, n)`, n counting delivery parts across the line from 0; a bracket left empty goes. */
const rewriteParts = (text: string, keep: (part: string, n: number) => boolean) => {
  let n = 0;
  return tidy(
    text.replace(TAG, (whole, inner: string) => {
      const parts = inner.split(',').map((part) => part.trim()).filter(Boolean);
      const kept = parts.filter((part) => isPause(norm(part)) || keep(norm(part), n++));
      return kept.length === parts.length ? whole : kept.length ? `[${kept.join(', ')}]` : ' ';
    })
  );
};

/** The line without any `part` tag (from "[a, part]" only that part goes). */
export const dropTagPart = (text: string, part: string) => rewriteParts(text, (each) => each !== norm(part));

/** The line with each tag only its first time. */
export const dropRepeats = (text: string) => {
  const seen = new Set<string>();
  return rewriteParts(text, (part) => (seen.has(part) ? false : (seen.add(part), true)));
};

/** The line with its first `count` different delivery tags only (repeats go too); pauses stay. */
export const keepFirstTags = (text: string, count = MANY_TAGS) => {
  const seen = new Set<string>();
  return rewriteParts(text, (part) => {
    if (seen.has(part) || seen.size >= count) return false;
    seen.add(part);
    return true;
  });
};

/** What an issue says, short, for the Check list. */
export const issueTitle = (issue: TagIssue) =>
  issue.kind === 'clash'
    ? `[${issue.a}] and [${issue.b}] pull opposite ways`
    : issue.kind === 'repeat'
      ? `[${issue.tag}] twice`
      : `${issue.count} tags in one line`;

/** Why it matters, for under the title. */
export const issueWhy = (issue: TagIssue) =>
  issue.kind === 'clash'
    ? 'The voice can do only one of them, and which one it picks can’t be told.'
    : issue.kind === 'repeat'
      ? 'Said twice, a tag can make the voice push it too hard.'
      : `More than ${MANY_TAGS} tags in one line makes a voice sound put on.`;

/* ---------- Many lines at once (the bar over Review's list while cues are ticked) ---------- */

/** The line with `tag` at its start, unless it has that tag already. */
export const addTagOnce = (text: string, tag: string) => {
  const part = norm(tag);
  if (!part || tagParts(text).includes(part)) return text;
  return tidy(`[${tag.trim()}] ${text}`);
};

/** The line without its delivery tags; pauses stay. */
export const dropAllTags = (text: string) => rewriteParts(text, () => false);

/** The delivery tags across some lines, each with how many lines have it, most first. */
export const tagTally = (texts: string[]): { tag: string; lines: number }[] => {
  const counts = new Map<string, number>();
  for (const text of texts) for (const part of new Set(tagParts(text))) counts.set(part, (counts.get(part) ?? 0) + 1);
  return [...counts].map(([tag, lines]) => ({ tag, lines })).sort((a, b) => b.lines - a.lines || a.tag.localeCompare(b.tag));
};
