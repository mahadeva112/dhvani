import type { AudioSegment, BatchJob } from '../types';
import { lineWords, swaps } from '../server/lib/wordSwaps.js';
import { colourName, keyLookOf, placeName, placeOf, sizeFor, type Box, type KeyLook, type TraitKey } from './myStyle.ts';
import { isGenericName, itemFits, narrow, type Memory, type MemoryAbout, type MemoryArea, type MemoryItem, type MemorySet, type SeenEvent, type SrtPart, type SyncPresetId } from './memory.ts';
import type { Ticks } from './exportTicks.ts';
import type { TextItem } from './textOverlay.ts';

/*
 * What the memory learns by seeing the work. A word changed to the same other
 * word in three lines of a script is asked about at once. Everything else is
 * noted when a dub is made or a file exported, once a project, and asked about
 * when the last three projects all had it. Nothing is kept without a yes, a no
 * is never asked again, and what the app does by itself anyway is no habit.
 */

/** So many times alike is a habit. */
export const TIMES = 3;

export interface Asked {
  /** Said no to under this. */
  key: string;
  area: MemoryArea;
  /** The item as it will be kept. */
  text: string;
  seen: string;
  set: MemorySet;
  /** What is asked, in the corner. */
  title: string;
}

/* ---------- words ---------- */

type Script = Pick<BatchJob, 'targetSource' | 'reviewHistory'>;
const lineOf = (s: Partial<AudioSegment>) => s.textTarget || s.targetText || '';

/** Words of the dub changed to the same other word in at least three lines, and left standing in no line that was corrected. */
export const wordHabits = (segments: AudioSegment[], { targetSource, reviewHistory }: Script): { word: string; say: string; times: number }[] => {
  // The user's own pasted script was theirs from the first line.
  if (targetSource === 'custom' || !reviewHistory || reviewHistory.steps.length < 2) return [];
  const first = new Map(reviewHistory.steps[0].cues.map((i) => reviewHistory.pool[i]).filter(Boolean).map((s) => [String(s.id), lineOf(s as Partial<AudioSegment>)]));
  const counts = new Map<string, Map<string, number>>();
  const used = new Set<string>();
  for (const s of segments) {
    const [was, now] = [first.get(String(s.id)), lineOf(s)];
    if (!was || !now || was === now) continue;
    for (const w of lineWords(now) as string[]) used.add(w);
    const seen = new Set<string>();
    for (const { word, say } of swaps(was, now) as { word: string; say: string }[]) {
      if (seen.has(word) || !/\p{L}/u.test(word)) continue;
      seen.add(word);
      const says = counts.get(word) ?? new Map<string, number>();
      says.set(say, (says.get(say) ?? 0) + 1);
      counts.set(word, says);
    }
  }
  return [...counts]
    .filter(([word]) => !used.has(word))
    .map(([word, says]) => {
      const [say, times] = [...says].sort((a, b) => b[1] - a[1])[0];
      return { word, say, times };
    })
    .filter((w) => w.times >= TIMES)
    .sort((a, b) => b.times - a.times);
};

export const askWord = (memory: Memory, language: string, { word, say, times }: { word: string; say: string; times: number }, settledWords: ReadonlySet<string>, about: MemoryAbout): Asked | null => {
  const key = `word:${language}:${word}:${say}`;
  const set: MemorySet = { kind: 'word', language, word, say };
  // Turned off is said too: not asked about again. The same word said another way now is a change of mind.
  const told = memory.items.filter((it) => sameThing(it.set, set));
  const old = told.filter((it) => itemFits(it, about)).sort((a, b) => narrow(b.scope) - narrow(a.scope))[0];
  if (told.some((it) => short(it.set) === short(set)) || settledWords.has(word) || memory.refused.includes(key)) return null;
  const now = old?.set?.kind === 'word' ? ` Memory says ${old.set.say}.` : '';
  return { key, area: 'tr', text: `Say ${say}, not ${word}`, seen: `Changed in ${times} lines`, set, title: `You changed ${word} to ${say} in ${times} lines.${now}` };
};

/* ---------- everything else, noted once a project ---------- */

/** Something the user did in a project: what it is about, what it was, and the item it would make. */
export interface Noted {
  /** What it is a choice of: only the same choice three times running is a habit. */
  family: string;
  /** What was chosen. */
  value: string;
  area: MemoryArea;
  text: string;
  /** "Given in 3 projects": said with the count put in. */
  seen: (n: number) => string;
  set: MemorySet;
}

/** A long choice as a short key. */
const short = (value: unknown) => {
  const s = JSON.stringify(value);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${s.length}`;
};

export interface DubMade {
  cast: { speaker: string; voiceId: string; voice: string; picked: boolean }[];
  expression: 'off' | 'neutral' | 'natural';
  /** The dub length picked by hand; null on Auto. */
  preset: SyncPresetId | null;
}
const EXPRESSIONS = { off: 'Off', neutral: 'Neutral', natural: 'Natural' } as const;
const PRESETS = { short: 'Short dub', natural: 'Natural', long: 'Long dub', vlong: 'Very long dub' } as const;

export const notedInDub = ({ cast, expression, preset }: DubMade): Noted[] => [
  // Only voices the user gave, to people with a name of their own: Auto cast's own picks are not the user's.
  ...cast.filter((c) => c.picked && !isGenericName(c.speaker) && c.voiceId).map((c): Noted => ({ family: `voice:${c.speaker.trim().toLowerCase()}`, value: c.voiceId, area: 'src', text: `${c.speaker.trim()} speaks in the voice “${c.voice || 'as picked'}”`, seen: (n) => `Given in ${n} projects`, set: { kind: 'voice', speaker: c.speaker.trim(), voiceId: c.voiceId, ...(c.voice && { voice: c.voice }) } })),
  { family: 'expression', value: expression, area: 'dub', text: `Expression: ${EXPRESSIONS[expression]}`, seen: (n) => `Picked in the last ${n} dubs`, set: { kind: 'expression', value: expression } },
  ...(preset ? [{ family: 'sync', value: preset, area: 'dub', text: `Dub length: ${PRESETS[preset]}`, seen: (n: number) => `Picked in the last ${n} dubs`, set: { kind: 'sync', preset } } satisfies Noted] : []),
];

export interface Exported {
  /** Null when no subtitles were made or shown. */
  srt: Required<SrtPart> | null;
  captions: { style: Record<string, unknown>; name: string } | null;
  ticks: Ticks;
  /** What the ticked files are called. */
  files: string[];
  /** The user's own texts on the picture, outside Story, with the picture's shape. */
  texts: { item: TextItem; box: Box }[];
  aspect: number;
}

const srtText = (o: Required<SrtPart>) => `${o.maxLinesPerCue === 1 ? 'One line' : `At most ${o.maxLinesPerCue} lines`}, ${o.maxWordsPerLine} words and ${o.maxCharsPerLine} letters a line`;

/** The look most of a film's texts share, one trait at a time. */
const shared = <T,>(values: T[], key: (v: T) => string): T | null => {
  const groups = new Map<string, T[]>();
  for (const v of values) groups.set(key(v), [...(groups.get(key(v)) ?? []), v]);
  const top = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  return top && top.length >= 2 && top.length >= values.length * 0.6 ? top[0] : null;
};

export const notedInExport = ({ srt, captions, ticks, files, texts, aspect }: Exported): Noted[] => {
  const out: Noted[] = [];
  if (srt) out.push({ family: 'srt', value: short(srt), area: 'subs', text: `Subtitles: ${srtText(srt)[0].toLowerCase()}${srtText(srt).slice(1)}`, seen: (n) => `Set in the last ${n} exports`, set: { kind: 'srt', options: srt } });
  if (captions) out.push({ family: 'captions', value: short(captions.style), area: 'subs', text: `Captions look: ${captions.name}`, seen: (n) => `On the last ${n} videos`, set: { kind: 'captions', style: captions.style } });
  if (ticks.on.length) out.push({ family: 'export', value: short(ticks), area: 'exp', text: `Export: ${files.join(', ')}`, seen: (n) => `Ticked in the last ${n} exports`, set: { kind: 'export', ticks } });
  const style = (key: TraitKey, value: unknown, text: string) => out.push({ family: `style:${key}`, value: short(value), area: 'edit', text, seen: (n) => `On the texts of the last ${n} videos`, set: { kind: 'style', key, value } });
  if (texts.length >= 2) {
    const place = shared(texts.map((t) => placeOf(t.box)), (p) => `${p.h}${p.v}`);
    // By its side and its height alone: a hundredth more or less is the same place.
    if (place) style('place', { h: place.h, v: place.v }, `Text on the picture: ${placeName(place).toLowerCase()}`);
    const color = shared(texts.map((t) => t.item.color.toLowerCase()), String);
    if (color && color !== '#ffffff') style('color', color, `Text colour: ${colourName(color).toLowerCase()}`);
    const key = shared(texts.map((t) => keyLookOf(t.item)), (k: KeyLook) => JSON.stringify(k));
    if (key && Object.keys(key.look).length) style('key', key, `Key word: ${key.look.color ? colourName(key.look.color).toLowerCase() : 'its own look'}${(key.look.scale ?? 1) > 1.05 ? ' and big' : ''}`);
    const size = shared(texts.map((t) => Math.round(t.item.size / (sizeFor(10, aspect) / 10))), String);
    if (size) style('size', size, `Text size: about ${size} %`);
  }
  return out;
};

/** The log with what was noted in a project: the last of each kind, once a project. */
export const noted = (log: SeenEvent[], project: string, found: Noted[], at: number): SeenEvent[] => [
  ...log.filter((e) => !(e.project === project && found.some((f) => f.family === e.family))),
  ...found.map((f) => ({ family: f.family, key: f.value, project, at })),
];

/** What the last three projects all had, and the memory does not say already: the first of them to ask about. */
export const askHabit = (memory: Memory, found: Noted[], about: MemoryAbout, usual: (set: MemorySet) => boolean): Asked | null => {
  for (const f of found) {
    const key = `${f.family}:${f.value}`;
    const last = memory.log.filter((e) => e.family === f.family).sort((a, b) => b.at - a.at).slice(0, TIMES);
    if (last.length < TIMES || last.some((e) => e.key !== f.value) || memory.refused.includes(key) || usual(f.set)) continue;
    const alike = memory.items.filter((it) => sameThing(it.set, f.set));
    if (alike.some((it) => itemFits(it, about) && short(it.set) === short(f.set))) continue;
    return { key, area: f.area, text: f.text, seen: f.seen(last.length), set: f.set, title: `${f.text}. ${f.seen(last.length)}.` };
  }
  return null;
};

/**
 * The items a new one takes the place of: of the same thing for the same
 * projects, or for fewer that the open one is among, as those would go on
 * winning over it. One for more projects stays: it still holds in the others.
 */
export const givesWay = (items: MemoryItem[], set: MemorySet, scope: string, about: MemoryAbout): string[] =>
  items
    .filter((it) => sameThing(it.set, set) && (it.scope === scope || (narrow(it.scope) > narrow(scope) && itemFits(it, { ...about, off: [] }))))
    .map((it) => it.id);

/** Whether two settings are of the same thing, so that one takes the place of the other. */
export const sameThing = (a: MemorySet | undefined, b: MemorySet | undefined): boolean => {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'word' && b.kind === 'word') return a.language === b.language && a.word === b.word;
  if (a.kind === 'voice' && b.kind === 'voice') return a.speaker.trim().toLowerCase() === b.speaker.trim().toLowerCase();
  if (a.kind === 'style' && b.kind === 'style') return a.key === b.key;
  if (a.kind === 'srt' && b.kind === 'srt') return Object.keys(a.options).every((k) => k in b.options);
  return true;
};
