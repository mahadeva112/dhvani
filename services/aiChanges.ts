/*
 * What an AI app changed in a project, one thing at a time (Mock A,
 * 2026-12-25): the project before and after a change is compared, and every
 * line, text, clip, caption or setting that differs becomes a change of its
 * own, with where it is on the timeline, what was done to it in words, and
 * both versions, so that one alone can be put back.
 *
 * Whether a change still stands is never kept: it is read from the project
 * (`changeState`), so Undo, Redo and edits by hand are always told right.
 */
import type { AudioSegment, BatchJob, EditedSubtitle, SubtitleEdit } from '../types.ts';
import { hasEdits, partEnd, partsOf, type SyncBankLine, type SyncEdits, type SyncLineEdit } from './syncEditModel.ts';
import type { SyncUnitReport } from './syncService.ts';

/** A dub line as Auto-fix and Undo keep it: its samples, its report, its edits, the take that plays. */
export interface LineState {
  line: SyncBankLine | null;
  unit: SyncUnitReport | null;
  edit: SyncLineEdit | null;
  active: string | null;
  pending: boolean;
  pendingWords: boolean;
}

/** Lists whose things have an id each. */
const LISTS = ['videoTexts', 'videoInserts', 'videoLooks', 'videoCutFx', 'syncMarkers', 'syncAudioTracks', 'videoMedia'] as const;
type ListField = (typeof LISTS)[number];

/** Settings told and put back whole, as they are named on screen. */
const WHOLE = {
  captionStyle: 'Caption style',
  videoMix: 'Sound levels',
  videoFrame: 'Frame',
  videoTransform: 'V1 picture',
  videoTracks: 'Video tracks',
  syncSpeakerLevels: 'Dub levels',
  cast: 'Voices',
  paceEdits: 'Pause marks',
} as const;
type WholeField = keyof typeof WHOLE;

/** A change to one of these moves everything after it: what changed with it only makes sense together. */
const STRUCTURE = ['videoRuns', 'videoTrim', 'leadIn', 'videoTimelines'] as const;
type StructureField = (typeof STRUCTURE)[number];

interface Item {
  id: string;
}

export type ChangePart =
  | { f: 'line'; key: string; rate: number; before: LineState; after: LineState }
  | { f: 'edit'; key: string; before: SyncLineEdit | null; after: SyncLineEdit | null }
  | { f: 'item'; field: ListField; id: string; index: number; before: Item | null; after: Item | null }
  | { f: 'words'; id: string; before: AudioSegment; after: AudioSegment }
  | { f: 'cues'; lang: string; removed: EditedSubtitle[]; added: EditedSubtitle[] }
  | { f: 'whole'; field: WholeField | StructureField | 'segments' | 'subtitleEdits'; before: unknown; after: unknown };

export type ChangeKind = 'line' | 'text' | 'clip' | 'caption' | 'colour' | 'sound' | 'marker' | 'setting' | 'cut' | 'dub';

export interface AiChange {
  /** What it is about ("line:u4", "videoTexts:t1"): a second change of the same thing joins the first. */
  id: string;
  kind: ChangeKind;
  /** "Line 5", "Text “Inner peace”", "river.mp4". */
  title: string;
  /** "Moved 0.9 s earlier", "Added". */
  what: string;
  /** Where it is on the timeline; null for a setting of the whole video. */
  at: number | null;
  end: number | null;
  /** Where it was, when that is somewhere else. */
  was: { start: number; end: number } | null;
  /** The picture itself looks different (a text, a clip, a colour), not only the timeline. */
  picture: boolean;
  /** The script line to show in Review. */
  cueId?: string;
  parts: ChangePart[];
  /** A whole new dub: undone from the project's history, not here. */
  historyOnly?: boolean;
  /** When the AI app last touched it. */
  time: number;
}

const spell = (_key: string, value: unknown) =>
  typeof Blob !== 'undefined' && value instanceof Blob ? `file:${(value as File).name ?? ''}:${value.size}` : value;
/** The same thing, whether or not it is the same object. */
export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if ((a ?? null) === null || (b ?? null) === null) return (a ?? null) === (b ?? null);
  return JSON.stringify(a, spell) === JSON.stringify(b, spell);
};

type Project = Pick<
  BatchJob,
  | 'segments' | 'syncBank' | 'syncBaseReport' | 'syncEdits' | 'syncTakes' | 'syncPendingLines' | 'syncPendingWords' | 'syncEpoch' | 'subtitleEdits'
  | ListField | WholeField | StructureField
>;

export const lineStateOf = (job: Project, key: string): LineState => ({
  line: job.syncBank?.lines.find((l) => l.key === key) ?? null,
  unit: job.syncBaseReport?.units.find((u) => u.key === key) ?? null,
  edit: job.syncEdits?.[key] ?? null,
  active: job.syncTakes?.[key]?.active ?? null,
  pending: Boolean(job.syncPendingLines?.includes(key)),
  pendingWords: Boolean(job.syncPendingWords?.includes(key)),
});

/** The report of a line is measured from the rest, so it does not count. */
const sameLine = (a: LineState, b: LineState) => a.active === b.active && same(a.edit, b.edit) && same(a.line, b.line);

/* ------------------------------------------------------------- in words -- */

const secs = (s: number) => `${(Math.round(Math.abs(s) * 10) / 10).toFixed(1)} s`;
const quote = (text: string) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return `“${one.length > 28 ? `${one.slice(0, 27).trimEnd()}…` : one}”`;
};
/** A text by its words; one that is only drawn, by its motion's name. */
const textName = (t: { text?: string; sub?: string; comp?: { name?: string } | null }) => {
  const words = t.text?.trim() || t.sub?.trim();
  if (words || !t.comp) return `Text ${quote(words ?? '')}`;
  return t.comp.name?.trim() ? `Motion ${quote(t.comp.name)}` : 'Motion';
};
const list = (words: string[]) => {
  const said = words.slice(0, 3).join(', ');
  return said ? said[0].toUpperCase() + said.slice(1) : 'Changed';
};

interface Span {
  start: number;
  end: number;
}

/** How a stretch moved and stretched, in words; under 50 ms is nothing anyone sees. */
const moved = (a: Span | null, b: Span | null): string[] => {
  if (!a || !b) return [];
  const out: string[] = [];
  const by = b.start - a.start;
  const longer = b.end - b.start - (a.end - a.start);
  if (Math.abs(by) >= 0.05) out.push(`moved ${secs(by)} ${by > 0 ? 'later' : 'earlier'}`);
  if (Math.abs(longer) >= 0.05) out.push(`${secs(longer)} ${longer > 0 ? 'longer' : 'shorter'}`);
  return out;
};

const lineSpan = (state: LineState, sampleRate: number): Span | null => {
  if (!state.line) return null;
  const parts = partsOf(state.edit ? { [state.line.key]: state.edit } : null, state.line, sampleRate);
  if (!parts.length) return null;
  return { start: Math.min(...parts.map((p) => p.start)), end: Math.max(...parts.map(partEnd)) };
};

const lineWords = (a: LineState, b: LineState, rate: number): string[] => {
  if (b.edit && b.edit.parts.length === 0) return ['taken out'];
  const pa = a.line ? partsOf(a.edit ? { [a.line.key]: a.edit } : null, a.line, rate) : [];
  const pb = b.line ? partsOf(b.edit ? { [b.line.key]: b.edit } : null, b.line, rate) : [];
  const out: string[] = [];
  if (a.active !== b.active || !same(a.line, b.line)) out.push('new take');
  if (pa.length === 0 && pb.length > 0) out.push('put back');
  out.push(...moved(lineSpan(a, rate), lineSpan(b, rate)));
  if (pa.length && pb.length) {
    if (pb.length > pa.length) out.push(`split in ${pb.length}`);
    if (pa.every((p) => !p.muted) && pb.every((p) => p.muted)) out.push('muted');
    if (pa.some((p) => p.muted) && pb.every((p) => !p.muted)) out.push('heard again');
    if (Math.abs(pa[0].gainDb - pb[0].gainDb) >= 0.05) out.push(`${pb[0].gainDb > pa[0].gainDb ? 'louder' : 'quieter'} by ${secs(pb[0].gainDb - pa[0].gainDb).replace(' s', ' dB')}`);
    if (pa[0].fadeIn !== pb[0].fadeIn || pa[pa.length - 1].fadeOut !== pb[pb.length - 1].fadeOut) out.push('fades changed');
  }
  return out;
};

/** The stretch of the timeline a dub line plays over in `job`. */
export const spanOfLine = (job: Project, key: string): Span | null => lineSpan(lineStateOf(job, key), job.syncBank?.sampleRate ?? 48000);

/** Where a thing of a list is on the timeline. */
const itemSpan = (field: ListField, item: any): Span | null => {
  if (!item) return null;
  if (field === 'videoInserts') {
    const plays = Number(item.length ?? Math.max(0, (item.duration ?? 0) - (item.from ?? 0)));
    return { start: item.start, end: item.start + (Number.isFinite(plays) ? plays : 0) };
  }
  if (field === 'videoTexts' || field === 'videoLooks') return { start: item.start, end: item.end };
  if (field === 'videoCutFx') return { start: item.at - item.seconds / 2, end: item.at + item.seconds / 2 };
  if (field === 'syncMarkers') return { start: item.time, end: item.time };
  return null;
};

const ITEM: Record<ListField, { kind: ChangeKind; name: (item: any) => string }> = {
  videoTexts: { kind: 'text', name: textName },
  videoInserts: { kind: 'clip', name: (c) => c.name || c.file?.name || 'Clip' },
  videoLooks: { kind: 'colour', name: () => 'Colour' },
  videoCutFx: { kind: 'cut', name: () => 'Cut effect' },
  syncMarkers: { kind: 'marker', name: (m) => (m.name ? `Marker ${quote(m.name)}` : 'Marker') },
  syncAudioTracks: { kind: 'sound', name: (t) => t.name || 'Sound track' },
  videoMedia: { kind: 'clip', name: (m) => m.file?.name || 'File' },
};

const itemWords = (field: ListField, a: any, b: any): string[] => {
  if (!a) return [field === 'videoMedia' ? 'added to the Media bin' : 'added'];
  if (!b) return ['removed'];
  const out: string[] = [];
  if (field === 'videoTexts' && (a.text !== b.text || a.sub !== b.sub)) out.push(`now says ${quote(b.text || b.sub || '')}`);
  out.push(...moved(itemSpan(field, a), itemSpan(field, b)));
  if (field === 'videoInserts' && (a.track ?? 2) !== (b.track ?? 2)) out.push(`on V${b.track ?? 2}`);
  if (field === 'syncAudioTracks' && a.gainDb !== b.gainDb) out.push(`${b.gainDb > a.gainDb ? 'louder' : 'quieter'} by ${Math.abs(b.gainDb - a.gainDb).toFixed(1)} dB`);
  // Whatever else is different about it.
  const rest = (item: any) => ({ ...item, text: 0, sub: 0, start: 0, end: 0, length: 0, from: 0, track: 0, at: 0, time: 0, gainDb: 0 });
  if (!same(rest(a), rest(b))) out.push(field === 'videoTexts' ? 'new look' : 'settings changed');
  return out.length ? out : ['changed'];
};

/* ---------------------------------------------------------- comparing it -- */

/** More of one kind than this in one go reads as one change ("24 lines"). */
const ONE_BY_ONE = 12;

const wordsOf = (seg: AudioSegment) => seg.textTarget ?? (seg as { targetText?: string }).targetText ?? '';

const overlap = (a: Span | null, b: Span | null) => (a && b ? Math.min(a.end, b.end) - Math.max(a.start, b.start) : -Infinity);

/**
 * Every change between two states of a project. `label` is the undo step's
 * name, for what is only told as a whole (a cut of V1).
 */
export const changesBetween = (was: Project, now: Project, { label = '', time = Date.now() }: { label?: string; time?: number } = {}): AiChange[] => {
  if (was === now) return [];
  const named = label.replace(/^[^:]{1,40}: /, '');
  const title = named ? named[0].toUpperCase() + named.slice(1) : '';
  const blank = { at: null, end: null, was: null, picture: false, time };

  // Another Sync: every line is new, so it is one thing, gone back to from the history.
  if ((was.syncEpoch ?? null) !== (now.syncEpoch ?? null) || Boolean(was.syncBank) !== Boolean(now.syncBank)) {
    return [{ ...blank, id: 'dub', kind: 'dub', title: 'The dub', what: was.syncBank ? 'Voiced again' : 'Voiced', parts: [], historyOnly: true }];
  }

  const rate = now.syncBank?.sampleRate ?? was.syncBank?.sampleRate ?? 48000;
  const units = now.syncBaseReport?.units ?? [];
  const numberOfCue = (id: string) => now.segments.findIndex((s) => String(s.id) === id) + 1;
  const numberOfKey = (key: string) => {
    const unit = units.find((u) => u.key === key);
    return unit ? units.indexOf(unit) + 1 : 0;
  };
  /** As the timeline numbers it; "Dub line" where Review's line of that number is another one. */
  const nameOfKey = (key: string) => {
    const n = numberOfKey(key);
    return n ? `${numberOfCue(String(units[n - 1].cueIds[0])) === n ? 'Line' : 'Dub line'} ${n}` : 'A line';
  };
  const changes: AiChange[] = [];

  /* The dub's lines, and the clips of sound beside them. */
  if (was.syncEdits !== now.syncEdits || was.syncBank !== now.syncBank || was.syncTakes !== now.syncTakes) {
    const keys = new Set([...(was.syncBank?.lines ?? []), ...(now.syncBank?.lines ?? [])].map((l) => l.key));
    for (const key of keys) {
      const before = lineStateOf(was, key);
      const after = lineStateOf(now, key);
      if (sameLine(before, after)) continue;
      const a = lineSpan(before, rate);
      const b = lineSpan(after, rate);
      changes.push({
        ...blank, id: `line:${key}`, kind: 'line', title: nameOfKey(key), what: list(lineWords(before, after, rate)),
        at: (b ?? a)?.start ?? null, end: (b ?? a)?.end ?? null, was: a && !same(a, b) ? a : null,
        cueId: after.unit ? String(after.unit.cueIds[0]) : undefined, parts: [{ f: 'line', key, rate, before, after }],
      });
    }
    for (const key of new Set([...Object.keys(was.syncEdits ?? {}), ...Object.keys(now.syncEdits ?? {})])) {
      if (keys.has(key)) continue;
      const before = was.syncEdits?.[key] ?? null;
      const after = now.syncEdits?.[key] ?? null;
      if (same(before, after)) continue;
      const span = (e: SyncLineEdit | null): Span | null => (e?.parts.length ? { start: Math.min(...e.parts.map((p) => p.start)), end: Math.max(...e.parts.map(partEnd)) } : null);
      const a = span(before);
      const b = span(after);
      const track = (now.syncAudioTracks ?? was.syncAudioTracks ?? []).find((t) => t.id === (after ?? before)?.audio?.track);
      changes.push({
        ...blank, id: `edit:${key}`, kind: 'sound', title: track?.name || 'Sound clip', what: list(!before ? ['added'] : !after ? ['removed'] : moved(a, b).length ? moved(a, b) : ['changed']),
        at: (b ?? a)?.start ?? null, end: (b ?? a)?.end ?? null, was: a && b && !same(a, b) ? a : null, parts: [{ f: 'edit', key, before, after }],
      });
    }
  }

  /* Texts, clips, colours, cut effects, markers, sound tracks, the Media bin. */
  for (const field of LISTS) {
    if (was[field] === now[field]) continue;
    const before = (was[field] ?? []) as Item[];
    const after = (now[field] ?? []) as Item[];
    const ids = new Set([...before, ...after].map((x) => x.id));
    for (const id of ids) {
      const a = before.find((x) => x.id === id) ?? null;
      const b = after.find((x) => x.id === id) ?? null;
      if (same(a, b)) continue;
      const part: ChangePart = { f: 'item', field, id, index: a ? before.indexOf(a) : after.indexOf(b!), before: a, after: b };
      // A track that came for a sound, a file that came for a clip: part of that change.
      const home =
        field === 'syncAudioTracks' ? changes.find((c) => c.parts.some((p) => p.f === 'edit' && (p.after ?? p.before)?.audio?.track === id)) :
        field === 'videoMedia' ? changes.find((c) => c.kind === 'clip') : undefined;
      if (home) {
        home.parts.push(part);
        continue;
      }
      const sa = itemSpan(field, a);
      const sb = itemSpan(field, b);
      changes.push({
        ...blank, id: `${field}:${id}`, kind: ITEM[field].kind, title: ITEM[field].name(b ?? a), what: list(itemWords(field, a, b)),
        at: (sb ?? sa)?.start ?? null, end: (sb ?? sa)?.end ?? null, was: sa && sb && !same(sa, sb) ? sa : null,
        picture: field === 'videoTexts' || field === 'videoInserts' || field === 'videoLooks' || field === 'videoCutFx', parts: [part],
      });
    }
  }

  /* The script's words: with the line that says them when that changed too. */
  if (was.segments !== now.segments) {
    const paired = was.segments.length === now.segments.length && was.segments.every((s, i) => String(s.id) === String(now.segments[i].id));
    if (!paired) {
      changes.push({ ...blank, id: 'segments', kind: 'line', title: title || 'The script', what: `${was.segments.length} → ${now.segments.length} lines`, parts: [{ f: 'whole', field: 'segments', before: was.segments, after: now.segments }] });
    } else {
      now.segments.forEach((after, i) => {
        const before = was.segments[i];
        if (before === after || same(before, after)) return;
        const id = String(after.id);
        const unit = units.find((u) => u.cueIds.some((c) => String(c) === id));
        const part: ChangePart = { f: 'words', id, before, after };
        const reworded = wordsOf(before) !== wordsOf(after) || before.textSource !== after.textSource;
        const home = unit && changes.find((c) => c.id === `line:${unit.key}`);
        if (home) {
          home.parts.push(part);
          if (reworded && !home.what.toLowerCase().includes('words')) home.what += ', new words';
          return;
        }
        // Tags, pause marks and the like of a line come with it, but are not worth a mark of their own.
        const span = unit && now.syncBank ? lineSpan(lineStateOf(now, unit.key), rate) : null;
        const timeMoved = before.startTime !== after.startTime || before.endTime !== after.endTime;
        changes.push({
          ...blank, id: `words:${id}`, kind: 'line', title: `Line ${i + 1}`,
          what: reworded ? 'New words' : timeMoved ? 'New time' : before.speaker !== after.speaker ? `Speaker: ${after.speaker || 'none'}` : 'Marks changed',
          at: span?.start ?? after.startTime, end: span?.end ?? after.endTime, cueId: id, parts: [part],
        });
      });
    }
  }

  /* Captions: with the line they are said by, or on their own. */
  if (was.subtitleEdits !== now.subtitleEdits) {
    for (const lang of new Set([...Object.keys(was.subtitleEdits ?? {}), ...Object.keys(now.subtitleEdits ?? {})])) {
      const a = was.subtitleEdits?.[lang]?.cues;
      const b = now.subtitleEdits?.[lang]?.cues;
      if (same(a, b)) continue;
      if (!a || !b) {
        changes.push({ ...blank, id: 'subtitleEdits', kind: 'caption', title: 'Captions', what: a ? 'Automatic again' : 'Edited', picture: true, parts: [{ f: 'whole', field: 'subtitleEdits', before: was.subtitleEdits ?? null, after: now.subtitleEdits ?? null }] });
        break;
      }
      const spelled = (cues: EditedSubtitle[]) => new Set(cues.map((c) => JSON.stringify(c)));
      const [sa, sb] = [spelled(a), spelled(b)];
      const removed = a.filter((c) => !sb.has(JSON.stringify(c)));
      const added = b.filter((c) => !sa.has(JSON.stringify(c)));
      const lines = changes.filter((c) => c.kind === 'line' && c.at !== null);
      const homes = new Map<AiChange | null, { removed: EditedSubtitle[]; added: EditedSubtitle[] }>();
      const send = (cue: EditedSubtitle, side: 'removed' | 'added') => {
        let best: AiChange | null = null;
        let most = 0;
        for (const c of lines) {
          const over = overlap(cue, side === 'removed' && c.was ? c.was : { start: c.at!, end: c.end! });
          if (over > most) [best, most] = [c, over];
        }
        const bag = homes.get(best) ?? { removed: [], added: [] };
        bag[side].push(cue);
        homes.set(best, bag);
      };
      removed.forEach((c) => send(c, 'removed'));
      added.forEach((c) => send(c, 'added'));
      for (const [home, bag] of homes) {
        const part: ChangePart = { f: 'cues', lang, ...bag };
        if (home) {
          home.parts.push(part);
          continue;
        }
        const all = bag.added.length ? bag.added : bag.removed;
        const n = Math.max(bag.added.length, bag.removed.length);
        const start = Math.min(...all.map((c) => c.start));
        changes.push({
          ...blank, id: `cues:${lang}:${Math.round(start * 100)}`, kind: 'caption', title: n === 1 ? `Caption ${quote(all[0].text)}` : `${n} captions`,
          what: !bag.added.length ? 'Removed' : !bag.removed.length ? 'Added' : bag.removed.map((c) => c.text).join('\n') === bag.added.map((c) => c.text).join('\n') ? 'Moved or restyled' : 'New words',
          at: start, end: Math.max(...all.map((c) => c.end)), picture: true, parts: [part],
        });
      }
    }
  }

  for (const field of Object.keys(WHOLE) as WholeField[]) {
    if (was[field] === now[field] || same(was[field], now[field])) continue;
    changes.push({
      ...blank, id: field, kind: field === 'videoMix' || field === 'syncSpeakerLevels' ? 'sound' : 'setting', title: WHOLE[field], what: 'Changed',
      picture: field === 'captionStyle' || field === 'videoFrame' || field === 'videoTransform' || field === 'videoTracks', parts: [{ f: 'whole', field, before: was[field] ?? null, after: now[field] ?? null }],
    });
  }

  /* A cut of V1 and all that went with it: one thing, back together or not at all. */
  const structure = STRUCTURE.filter((field) => was[field] !== now[field] && !same(was[field], now[field]));
  if (structure.length) {
    const ats = changes.flatMap((c) => (c.at === null ? [] : [c.at]));
    const trim = now.videoTrim as Span | null | undefined;
    return [{
      ...blank, id: `cut:${time}`, kind: 'cut', title: title || (structure[0] === 'leadIn' ? 'Lead-in' : 'V1'),
      what: changes.length ? `With ${changes.length} thing${changes.length === 1 ? '' : 's'} on the timeline` : 'Changed',
      at: ats.length ? Math.min(...ats) : trim?.start ?? 0, end: ats.length ? Math.min(...ats) : trim?.start ?? 0, picture: false,
      parts: [...structure.map((field): ChangePart => ({ f: 'whole', field, before: was[field] ?? null, after: now[field] ?? null })), ...changes.flatMap((c) => c.parts)],
    }];
  }

  return gathered(changes, title);
};

/** Many of one kind in one go become one change, so a new script is not a hundred marks. */
const gathered = (changes: AiChange[], title: string): AiChange[] => {
  const kinds = new Map<ChangeKind, AiChange[]>();
  for (const c of changes) kinds.set(c.kind, [...(kinds.get(c.kind) ?? []), c]);
  return [...kinds].flatMap(([kind, some]) => {
    if (some.length <= ONE_BY_ONE) return some;
    const ats = some.flatMap((c) => (c.at === null ? [] : [{ start: c.at, end: c.end ?? c.at }]));
    const what = new Set(some.map((c) => c.what));
    const names: Partial<Record<ChangeKind, string>> = { line: 'lines', text: 'texts', clip: 'clips', caption: 'captions', marker: 'markers', colour: 'colours' };
    return [{
      ...some[0], id: `many:${kind}:${some.map((c) => c.id).join(',')}`, title: `${some.length} ${names[kind] ?? 'things'}`, what: what.size === 1 ? some[0].what : title || 'Changed',
      at: ats.length ? Math.min(...ats.map((s) => s.start)) : null, end: ats.length ? Math.max(...ats.map((s) => s.end)) : null, was: null, picture: some.some((c) => c.picture), parts: some.flatMap((c) => c.parts),
    }];
  });
};

/* ------------------------------------------------------------ gone back -- */

const partKey = (p: ChangePart) =>
  p.f === 'line' || p.f === 'edit' ? `${p.f}:${p.key}` : p.f === 'item' ? `${p.field}:${p.id}` : p.f === 'words' ? `words:${p.id}` : p.f === 'cues' ? null : `whole:${p.field}`;

/** `fresh` onto what is there already: a thing changed twice keeps how it was first, and goes when it is back as it was. */
export const withChanges = (have: AiChange[], fresh: AiChange[]): AiChange[] => {
  let out = have;
  for (const change of fresh) {
    const at = out.findIndex((c) => c.id === change.id && !c.historyOnly);
    if (at < 0) {
      out = [...out.filter((c) => c.id !== change.id), change];
      continue;
    }
    const old = out[at];
    const parts = [...old.parts];
    let follows = true;
    for (const part of change.parts) {
      const key = partKey(part);
      const n = key === null ? -1 : parts.findIndex((p) => partKey(p) === key);
      if (n < 0) {
        parts.push(part);
        continue;
      }
      const first = parts[n];
      // Something else changed it in between (the user, or Undo): the newest change stands by itself.
      if (!samePart(first, part)) follows = false;
      parts[n] = { ...first, after: (part as { after: unknown }).after } as ChangePart;
    }
    if (!follows) {
      out = out.map((c, i) => (i === at ? change : c));
      continue;
    }
    const nothing = parts.every((p) => p.f === 'cues' || same((p as { before: unknown }).before, (p as { after: unknown }).after));
    const joined: AiChange = {
      ...change, parts, was: old.was ?? change.was, picture: old.picture || change.picture,
      what: old.what === change.what || old.what === 'Added' ? old.what : rephrased(parts) ?? change.what,
    };
    out = nothing ? out.filter((_, i) => i !== at) : out.map((c, i) => (i === at ? joined : c));
  }
  return out;
};

const samePart = (first: ChangePart, next: ChangePart) =>
  first.f === 'line' && next.f === 'line' ? sameLine(first.after, next.before) : same((first as { after: unknown }).after, (next as { before: unknown }).before);

/** The first and the last version of one thing, in words. */
const rephrased = (parts: ChangePart[]): string | null => {
  const main = parts[0];
  if (main.f === 'item') return list(itemWords(main.field, main.before, main.after));
  if (main.f === 'line') return list([...lineWords(main.before, main.after, main.rate), ...(parts.some((p) => p.f === 'words') ? ['new words'] : [])]);
  return null;
};

export type ChangeState = 'on' | 'back' | 'touched';

const partIs = (job: Project, p: ChangePart, side: 'before' | 'after'): boolean => {
  switch (p.f) {
    case 'line': return sameLine(lineStateOf(job, p.key), p[side]);
    case 'edit': return same(job.syncEdits?.[p.key] ?? null, p[side]);
    case 'item': return same(((job[p.field] ?? []) as Item[]).find((x) => x.id === p.id) ?? null, p[side]);
    case 'words': return same(job.segments.find((s) => String(s.id) === p.id) ?? null, p[side]);
    case 'cues': {
      const have = new Set((job.subtitleEdits?.[p.lang]?.cues ?? []).map((c) => JSON.stringify(c)));
      return p[side === 'after' ? 'added' : 'removed'].every((c) => have.has(JSON.stringify(c))) && (p[side === 'after' ? 'removed' : 'added'].every((c) => !have.has(JSON.stringify(c))));
    }
    case 'whole': return same((job as any)[p.field] ?? null, p[side] ?? null);
  }
};

/** What of a change decides whether it stands: the captions said with a line follow it, so they do not. */
const telling = (change: AiChange) => {
  const main = change.parts.filter((p) => p.f !== 'cues');
  return main.length ? main : change.parts;
};

/** Whether a change stands as the AI app left it, is back as it was, or was changed again since. */
export const changeState = (job: Project | null | undefined, change: AiChange): ChangeState => {
  if (!job) return 'touched';
  if (change.historyOnly) return 'on';
  const parts = telling(change);
  if (parts.every((p) => partIs(job, p, 'after'))) return 'on';
  if (parts.every((p) => partIs(job, p, 'before'))) return 'back';
  return 'touched';
};

const listed = (items: Item[], id: string, index: number, next: Item | null): Item[] => {
  const at = items.findIndex((x) => x.id === id);
  if (!next) return items.filter((x) => x.id !== id);
  if (at >= 0) return items.map((x, i) => (i === at ? next : x));
  const out = [...items];
  out.splice(Math.min(index, out.length), 0, next);
  return out;
};

/**
 * The project with these changes put back (`to: 'before'`), or done again
 * (`to: 'after'`): only those that stand the other way; one changed since by
 * hand is left as it is and counted in `kept`. `dub`: the dub must be
 * rendered again. The caller measures the report from the new lines.
 */
export const putBack = (job: Project, changes: AiChange[], to: 'before' | 'after' = 'before'): { updates: Partial<BatchJob>; dub: boolean; done: AiChange[]; kept: AiChange[] } => {
  const from = to === 'before' ? 'on' : 'back';
  const now: Project = { ...job };
  const updates: Partial<BatchJob> = {};
  const set = <K extends keyof Project>(field: K, value: Project[K]) => {
    now[field] = value;
    (updates as any)[field] = value;
  };
  const done: AiChange[] = [];
  const kept: AiChange[] = [];
  let dub = false;
  let cuesFollow = false;
  // The newest first: a later change may stand on an earlier one.
  for (const change of to === 'before' ? [...changes].reverse() : changes) {
    if (change.historyOnly) {
      kept.push(change);
      continue;
    }
    const state = changeState(now, change);
    if (state !== from) {
      if (state === 'touched') kept.push(change);
      continue;
    }
    done.push(change);
    for (const p of change.parts) {
      switch (p.f) {
        case 'line': {
          const next = p[to];
          dub = true;
          if (now.syncBank && next.line && !same(next.line, now.syncBank.lines.find((l) => l.key === p.key))) set('syncBank', { ...now.syncBank, lines: now.syncBank.lines.map((l) => (l.key === p.key ? next.line! : l)) });
          if (now.syncBaseReport && next.unit) {
            const units = now.syncBaseReport.units.map((u) => (u.key === p.key ? next.unit! : u));
            set('syncBaseReport', { ...now.syncBaseReport, units, summary: { ...now.syncBaseReport.summary, exceeded: units.filter((u) => u.exceeded).length, short: units.filter((u) => u.short).length, cutOff: units.filter((u) => u.cutOff).length } });
          }
          set('syncEdits', withEdit(now.syncEdits, p.key, next.edit));
          const list = now.syncTakes?.[p.key];
          if (list && next.active && list.active !== next.active) set('syncTakes', { ...now.syncTakes, [p.key]: { ...list, active: next.active } });
          for (const [field, on] of [['syncPendingLines', next.pending], ['syncPendingWords', next.pendingWords]] as const) {
            const have = now[field] ?? [];
            if (have.includes(p.key) !== on) set(field, on ? [...have, p.key] : have.filter((k) => k !== p.key));
          }
          break;
        }
        case 'edit':
          dub = true;
          set('syncEdits', withEdit(now.syncEdits, p.key, p[to]));
          break;
        case 'item': {
          const items = listed((now[p.field] ?? []) as Item[], p.id, p.index, p[to]);
          if (p.field === 'syncAudioTracks') dub = true;
          set(p.field, (items.length ? items : null) as never);
          break;
        }
        case 'words':
          set('segments', now.segments.map((s) => (String(s.id) === p.id ? p[to] : s)));
          break;
        case 'cues': {
          // Captions edited since stay as they are; the app takes them along with the line.
          if (!partIs(now, p, to === 'before' ? 'after' : 'before')) {
            cuesFollow = true;
            break;
          }
          const edit = now.subtitleEdits![p.lang] as SubtitleEdit;
          const [off, on] = to === 'before' ? [p.added, p.removed] : [p.removed, p.added];
          const gone = new Set(off.map((c) => JSON.stringify(c)));
          set('subtitleEdits', { ...now.subtitleEdits, [p.lang]: { ...edit, cues: [...edit.cues.filter((c) => !gone.has(JSON.stringify(c))), ...on].sort((a, b) => a.start - b.start) } });
          break;
        }
        case 'whole':
          if (p.field === 'syncSpeakerLevels') dub = true;
          set(p.field as keyof Project, p[to] as never);
          break;
      }
    }
  }
  if (cuesFollow && dub) delete updates.subtitleEdits;
  return { updates, dub, done, kept };
};

const withEdit = (edits: SyncEdits | null | undefined, key: string, edit: SyncLineEdit | null): SyncEdits | null => {
  const next = { ...(edits ?? {}) };
  if (edit) next[key] = edit;
  else delete next[key];
  return hasEdits(next) ? next : null;
};

/** The picture as it was before these changes, to hold and see: only what the viewer draws. */
export const pictureBefore = (job: Project, changes: AiChange[]) => {
  const { updates } = putBack(job, changes.filter((c) => c.picture));
  const { videoTexts, videoInserts, videoLooks, videoCutFx, captionStyle, videoFrame, videoTransform, videoTracks } = updates;
  return Object.fromEntries(Object.entries({ videoTexts, videoInserts, videoLooks, videoCutFx, captionStyle, videoFrame, videoTransform, videoTracks }).filter(([field]) => field in updates)) as Partial<BatchJob>;
};
