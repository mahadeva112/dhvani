import type { SyncDrift, SyncReport, SyncUnitReport } from './syncService';
import { driftSummary } from '../server/lib/syncDrift.js';

/**
 * Edit timing: the synced dub's lines moved, trimmed, split, stretched,
 * turned up or down, faded or muted by hand, after Sync has placed them.
 *
 * Sync hands back a bank with the dub: every placed line exactly as the
 * render took it (server/lib/syncDub.js). The edits say what to do with each
 * line, and the server renders the dub again from the bank
 * (server/lib/syncEdit.js). A line with no edits is copied in exactly as Sync
 * placed it, so no edits at all is the synced dub again. Nothing here changes
 * a voice unless the user set it on that line: speed, gain and fades are
 * 100%, 0 dB and none until they are changed.
 */

/** One placed line in the bank. Sample counts are at the bank's own rate. */
import type { VolumeKey } from './volumeLine';
import type { TrackSound } from './videoEdit';

export interface SyncBankLine {
  /** The line's key, as in the sync report. */
  key: string;
  speaker: string;
  /** Where the line's samples are in the bank. */
  bankStart: number;
  length: number;
  /** Where Sync put the line's first sample. */
  startSample: number;
  maxStartShift?: number;
  /** Seconds from the line's first sample to its first word, and of speech. */
  lead: number;
  speech: number;
  /** Loudness-matching gain the sync gave the line; 1 unless matching was on. */
  gain: number;
  /** What a later sync needs to recognise this take and cut it the same way. */
  hash: string;
  cuts: { start: number; end: number; blend?: number }[];
  crossfade: number;
  /** Samples dropped before 0:00 from the line's start. */
  dropped: number;
  /** The sync held this line where an earlier edit locked it. */
  locked: boolean;
  /** Not a bank line: the original, for a clip of it on the dub (see originalLine). */
  original?: boolean;
  /**
   * Chunk sync: the chunks of speech the line was split into and where each
   * plays (samples into the line, and on the timeline). Edit timing shows
   * them as the line's parts; without them the line plays whole.
   */
  chunks?: { from: number; to: number; startSample: number }[];
}

/** A bank: the lines' samples live in a WAV kept with the project (`syncBankBlob`). */
export interface SyncBank {
  bankId: string;
  sampleRate: number;
  /** The format its lines were voiced in, so new takes come back at its rate. Older banks were all `mp3_44100_128`. */
  outputFormat?: string;
  float: boolean;
  lines: SyncBankLine[];
  speakerGains: Record<string, number>;
}

/**
 * One stretch of a line on the timeline. Times are seconds: `start` on the
 * timeline, `from` and `to` inside the line as Sync placed it.
 */
export interface SyncEditPart {
  id: string;
  start: number;
  from: number;
  to: number;
  /** Speed: 1 as voiced, 1.1 ten per cent faster. Pitch is kept. */
  rate: number;
  gainDb: number;
  /** Fades the user drew, in seconds. */
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
  /** Muted because its video clip was turned off (D): heard again when that comes back on. */
  offWith?: boolean;
  /** Muted for the end slide over it (services/endSlide.ts): heard again when the slide goes, or its sound is set back. */
  quietFor?: 'endSlide';
  /** An Alt + drag copy in Edit timing: it plays, but the line is measured where its own parts are. */
  copy?: boolean;
  /** Its volume line (pack 6): points at times of the line (an audio clip's: of its file), on top of `gainDb`; unset plays as it is. */
  vol?: VolumeKey[];
  /**
   * A copy's own samples, once they differ from its line's take: the copy was
   * retaken on its own, or the line was retaken and the copy kept what it
   * played. `from` and `to` are then seconds into these samples.
   */
  audio?: PartAudio;
}

/** Samples in the bank a copy plays in place of its line's take, as a take is kept. */
export interface PartAudio {
  bankStart: number;
  length: number;
  lead: number;
  speech: number;
  gain: number;
}

/** What the user did to one line. `parts` empty: the line was removed. */
export interface SyncLineEdit {
  parts: SyncEditPart[];
  /** A locked line stays where it is when Sync runs again. */
  locked: boolean;
  /** An audio clip (see AUDIO_CLIP_PREFIX): the file its parts are cut from, and the track it is on. */
  audio?: { file: string; track: string };
  /**
   * The box the line was trimmed to on its timeline (where
   * its first and last words go, timeline seconds). The take is stretched into
   * it at once; Regenerate voices the line again and fits the new take to it,
   * then the box is let go (services/lineTrim.ts).
   */
  trim?: { start: number; end: number };
  /**
   * A clip of the original put in place of a line of the dub (Use original):
   * the line it stands in for, which is muted and not drawn while the clip is
   * there, and what Use dub needs to put the line back as it was: the parts
   * it muted, whether the line had edits of its own, and its lock.
   */
  standsFor?: StandIn;
  /** Auto-fix placed the line so (autoMark of its parts). Any change by hand after it makes the edit the user's own: see isAutoEdit. */
  auto?: string;
}

/** What a clip of the original standing in for a dub line remembers of that line. */
export interface StandIn {
  line: string;
  muted: string[];
  hadEdit: boolean;
  locked: boolean;
}

/** What tells a line's parts from any others: Auto-fix leaves it on the lines it places. */
export const autoMark = (parts: SyncEditPart[]) => {
  const text = parts.map((p) => [p.start, p.from, p.to, p.rate, p.gainDb, p.fadeIn, p.fadeOut].map((n) => Math.round((n ?? 0) * 1000)).join(',') + (p.muted ? 'm' : '') + (p.copy ? 'c' : '') + (p.vol?.length ? 'v' + p.vol.map((k) => `${k.t}/${k.db}`).join('/') : '')).join(';');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash.toString(36);
};

/** True while a line's edit is still exactly what Auto-fix made it: not something the user did, so nothing asks before a Sync drops it. */
export const isAutoEdit = (edit: SyncLineEdit | null | undefined) => Boolean(edit?.auto && !edit.locked && !edit.trim && !edit.standsFor && edit.auto === autoMark(edit.parts));

/** Edits by line key. A line not in it is as Sync placed it. */
export type SyncEdits = Record<string, SyncLineEdit>;

/**
 * Clips of the original on the dub: a stretch of the original's own voice
 * the user cut from its lane and put on the dub, to fill a gap. Each is kept
 * in the edits under a key starting with this, its parts' `from` and `to`
 * being seconds of the original; it plays and renders as it is, at the dub's
 * sample rate, with whatever gain, fades or speed the user gives it.
 */
export const ORIGINAL_CLIP_PREFIX = 'original:';
/** The speaker an original clip renders as, so a dub with several voices gives it a stem of its own. */
export const ORIGINAL_SPEAKER = 'Original audio';

export const isOriginalClip = (key: string) => key.startsWith(ORIGINAL_CLIP_PREFIX);

/** The original as a line, for the clip `key`: what its parts are cut from. */
export const originalLine = (key: string, sourceDuration: number, sampleRate: number): SyncBankLine => ({
  key,
  speaker: ORIGINAL_SPEAKER,
  bankStart: 0,
  length: Math.max(1, Math.round(sourceDuration * sampleRate)),
  startSample: 0,
  lead: 0,
  speech: 0,
  gain: 1,
  hash: '',
  cuts: [],
  crossfade: 0,
  dropped: 0,
  locked: false,
  original: true,
});

/** The clips of the original in `edits`, each as its line, in the order they were made. */
export const originalLines = (edits: SyncEdits | null | undefined, sourceDuration: number, sampleRate: number): SyncBankLine[] =>
  Object.keys(edits ?? {})
    .filter(isOriginalClip)
    .map((key) => originalLine(key, sourceDuration, sampleRate));

/**
 * Tracks of audio from outside, under the dub in Edit timing (music, room
 * tone, a line someone recorded): files the user dropped on the timeline.
 * Each placed file is a clip kept in the edits under a key starting with
 * this, its edit naming the file and the track (`audio`), its parts' `from`
 * and `to` being seconds of the file. Sync never moves them, and they are not
 * in the synced dub's own file: they play in Edit timing and go into the WAV
 * saved as "Dub + tracks". Nothing is done to them that the user didn't set:
 * no ducking, no fades, no level matching.
 */
export const AUDIO_CLIP_PREFIX = 'audio:';
export const isAudioClip = (key: string) => key.startsWith(AUDIO_CLIP_PREFIX);
/** A clip rather than a line of the dub: of the original, or of a file from outside. */
export const isClip = (key: string) => isOriginalClip(key) || isAudioClip(key);

/** The dub's own lanes in a project's locked tracks (syncLockedLanes); an added track goes by its lane (trackLane). */
export const DUB_LOCK = 'dub';

/** One track of outside audio, as its lane shows it. */
export interface AudioTrack {
  id: string;
  name: string;
  color: string;
  /** A colour picked for it in its menu: its edge and its clips are drawn in it. Unset, they are as every sound track's. */
  tint?: string;
  /** The track's level, in dB, on top of each clip's own gain. */
  gainDb: number;
  /** Where its lane is in Edit timing: above the Original, above the dub, or (unset) under the dub. */
  place?: 'top' | 'aboveDub';
  /** Mutes a video insert's audio in playback and in the exported mix. */
  muted?: boolean;
  videoInsertId?: string;
  /** Its music's beats are marked on the ruler, and the magnet holds there. */
  beats?: boolean;
  /** Its volume line, at the timeline's own seconds: heard, and in every file its clips go into. */
  line?: VolumeKey[];
  /** The bus it goes to in Video edit's mix: the dub's, or one of the user's own (`bus:…`). Unset: Music. */
  bus?: string;
  /** Its own pan, clean-up, EQ and compressor in Video edit's mix, before its bus. */
  sound?: TrackSound;
}

/** A file dropped on the timeline, kept with the project as it came. */
export interface AudioFileInfo {
  id: string;
  name: string;
  /** Seconds, as decoded. */
  duration: number;
  sampleRate: number;
  channels: number;
  /** A line of another project's dub pasted here: the project its words and voice are in, where it is retaken. */
  lineOf?: { project: string; name: string };
}
export interface AudioFileRecord extends AudioFileInfo {
  blob: Blob;
}

/** A track's lane name in Edit timing, apart from any speaker's. */
export const trackLane = (trackId: string) => `\u0000track:${trackId}`;
export const isTrackLane = (lane: string) => lane.startsWith('\u0000track:');
export const trackOfLane = (lane: string) => (isTrackLane(lane) ? lane.slice('\u0000track:'.length) : null);

/** The file as a line, for the audio clip `key`: what its parts are cut from. */
export const audioLine = (key: string, file: AudioFileInfo | undefined, trackId: string, sampleRate: number): SyncBankLine => ({
  ...originalLine(key, file?.duration ?? 0, sampleRate),
  speaker: trackLane(trackId),
});

/** The audio clips in `edits` whose file is known, each as its line, in the order they were made. */
export const audioLines = (edits: SyncEdits | null | undefined, files: Record<string, AudioFileInfo>, sampleRate: number): SyncBankLine[] =>
  Object.entries(edits ?? {})
    .filter(([key, edit]) => isAudioClip(key) && edit.audio && files[edit.audio.file])
    .map(([key, edit]) => audioLine(key, files[edit.audio!.file], edit.audio!.track, sampleRate));

/**
 * The parts of the audio clips that play, each with its file and track, in
 * seconds of its file; a clip on a track that is gone, or of a file that is
 * gone, plays nothing.
 */
export const audioParts = (edits: SyncEdits | null | undefined, tracks: AudioTrack[] | null | undefined, files: Record<string, AudioFileInfo>, includeMuted = false) => {
  const trackIds = new Set((tracks ?? []).filter((track) => includeMuted || !track.muted).map((track) => track.id));
  return Object.entries(edits ?? {}).flatMap(([key, edit]) => {
    if (!isAudioClip(key) || !edit.audio || !trackIds.has(edit.audio.track)) return [];
    const file = files[edit.audio.file];
    if (!file) return [];
    const { track } = edit.audio;
    return edit.parts
      .filter((part) => includeMuted || !part.muted)
      .map((part) => {
        const from = clamp(part.from, 0, file.duration);
        return { part: { ...part, from, to: clamp(part.to, from, file.duration) }, file: file.id, track };
      })
      .filter(({ part }) => part.to - part.from > 0);
  });
};

/** The edits without the audio clips: what the synced dub's own file is rendered from. */
export const withoutAudioClips = (edits: SyncEdits | null | undefined): SyncEdits =>
  Object.fromEntries(Object.entries(edits ?? {}).filter(([key]) => !isAudioClip(key)));

/** Only the audio clips of `edits`. */
export const audioClipsOf = (edits: SyncEdits | null | undefined): SyncEdits =>
  Object.fromEntries(Object.entries(edits ?? {}).filter(([key]) => isAudioClip(key)));

/** Speeds a part may be stretched to in Edit timing. */
export const MIN_EDIT_RATE = 0.7;
export const MAX_EDIT_RATE = 1.3;

/** The shortest a part may be trimmed to, in seconds. */
export const MIN_PART_SECONDS = 0.05;

/** The line as Sync placed it: one part, the whole line, nothing changed. */
export const basePart = (line: SyncBankLine, sampleRate: number): SyncEditPart => ({
  id: `${line.key}#0`,
  start: line.startSample / sampleRate,
  from: 0,
  to: line.length / sampleRate,
  rate: 1,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
  muted: false,
});

/** The line as Sync placed it: its chunks, each a part where Chunk sync put it, or the whole line. */
export const syncedParts = (line: SyncBankLine, sampleRate: number): SyncEditPart[] =>
  line.chunks?.length
    ? line.chunks.map((chunk, n) => ({
        id: `${line.key}#c${n}`,
        start: chunk.startSample / sampleRate,
        from: chunk.from / sampleRate,
        to: chunk.to / sampleRate,
        rate: 1,
        gainDb: 0,
        fadeIn: 0,
        fadeOut: 0,
        muted: false,
      }))
    : [basePart(line, sampleRate)];

/** The parts a line plays: its edits, or the line as placed. */
export const partsOf = (edits: SyncEdits | null | undefined, line: SyncBankLine, sampleRate: number): SyncEditPart[] =>
  edits?.[line.key]?.parts ?? syncedParts(line, sampleRate);

/** The samples a line plays now, as a copy keeps them. */
export const audioOfLine = (line: Pick<SyncBankLine, 'bankStart' | 'length' | 'lead' | 'speech' | 'gain'>): PartAudio => ({
  bankStart: line.bankStart,
  length: line.length,
  lead: line.lead,
  speech: line.speech,
  gain: line.gain,
});

/** The line as `part` plays it: its take, or a copy's own samples. */
export const partLine = (line: SyncBankLine, part: Pick<SyncEditPart, 'audio'>): SyncBankLine => (part.audio ? { ...line, ...part.audio } : line);

/** The copies among a line's parts, each keeping what it plays now: those still playing the line's take get `line`'s samples. */
export const keptCopies = (parts: SyncEditPart[] | null | undefined, line: SyncBankLine): SyncEditPart[] =>
  (parts ?? []).filter((part) => part.copy).map((part) => (part.audio ? part : { ...part, audio: audioOfLine(line) }));

/**
 * The edits with every copy's own samples moved: `move` gives a bankStart's
 * new place (or the samples now there), or null when its samples are gone
 * (the copy then goes too).
 */
export const moveCopyAudio = (
  edits: SyncEdits | null | undefined,
  move: (bankStart: number) => number | Partial<PartAudio> | null
): SyncEdits | null => {
  if (!edits) return edits ?? null;
  let changed = false;
  const out: SyncEdits = {};
  for (const [key, edit] of Object.entries(edits)) {
    if (!Array.isArray(edit?.parts) || !edit.parts.some((part) => part.audio)) {
      out[key] = edit;
      continue;
    }
    const parts = edit.parts.flatMap((part) => {
      if (!part.audio) return [part];
      const to = move(part.audio.bankStart);
      if (to === part.audio.bankStart) return [part];
      changed = true;
      return to === null ? [] : [{ ...part, audio: { ...part.audio, ...(typeof to === 'number' ? { bankStart: to } : to) } }];
    });
    out[key] = { ...edit, parts };
  }
  return changed ? out : edits;
};

/** Seconds a part takes on the timeline. */
export const partLength = (part: SyncEditPart) => (part.to - part.from) / part.rate;
export const partEnd = (part: SyncEditPart) => part.start + partLength(part);

/** Mute and solo change the mix, never the placement of the next append. */
export const audioTimelineEnd = (edits: SyncEdits | null | undefined, tracks: AudioTrack[] | null | undefined, files: Record<string, AudioFileInfo>) =>
  audioParts(edits, tracks, files, true).reduce((end, { part }) => Math.max(end, partEnd(part)), 0);

export function newAudioPlacement(file: AudioFileInfo, start: number, id: string, from = 0, length = file.duration) {
  const to = Math.min(file.duration, from + length);
  if (!(from >= 0 && to > from && start >= 0 && Number.isFinite(start))) throw new Error('Choose a valid audio range.');
  const key = AUDIO_CLIP_PREFIX + id;
  const track: AudioTrack = { id, name: file.name.replace(/\.[^.]+$/, '').trim() || 'Track', color: '#34d399', gainDb: 0 };
  const part: SyncEditPart = { id: key + ':1', start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false };
  const edit: SyncLineEdit = { audio: { file: file.id, track: id }, parts: [part], locked: true };
  return { key, track, part, edit };
}

/** Timeline seconds of a moment `t` inside the line, as this part plays it. */
export const partTime = (part: SyncEditPart, t: number) => part.start + (t - part.from) / part.rate;

export const hasEdits = (edits: SyncEdits | null | undefined) => Boolean(edits && Object.keys(edits).length > 0);

/** True when the line has been changed from what Sync placed. */
export const isEdited = (edits: SyncEdits | null | undefined, key: string) => Boolean(edits && edits[key]);

/**
 * The parts of a line that say some of its words, each by its place in
 * `parts`, and from where to where in its samples it says them. Copies
 * (Alt + drag) play again somewhere else: the line is where its own parts
 * speak, unless only copies speak it.
 */
export const spokenParts = (line: SyncBankLine, parts: SyncEditPart[]): { index: number; from: number; to: number }[] => {
  const said: { index: number; from: number; to: number }[] = [];
  parts.forEach((part, index) => {
    // A copy with samples of its own has its words where those have them.
    const own = part.audio ?? line;
    const first = own.lead;
    const last = own.lead + own.speech;
    if (part.muted || part.to <= first || part.from >= last) return;
    said.push({ index, from: Math.max(part.from, first), to: Math.min(part.to, last) });
  });
  const own = said.filter(({ index }) => !parts[index].copy);
  return own.length > 0 ? own : said;
};

/**
 * Where a line's words land with its edits: from its first word to its last,
 * over the parts that still play some of them. Null when none does.
 */
export const spokenSpan = (line: SyncBankLine, parts: SyncEditPart[]): { start: number; end: number } | null => {
  let start = Infinity;
  let end = -Infinity;
  for (const { index, from, to } of spokenParts(line, parts)) {
    start = Math.min(start, partTime(parts[index], from));
    end = Math.max(end, partTime(parts[index], to));
  }
  return Number.isFinite(start) ? { start, end } : null;
};

const percentile = (sorted: number[], p: number) => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]);

/** Where a stretch of the line's own samples is heard: from its first moment still played to its last. Null when none of it is. */
const heardAt = (line: SyncBankLine, parts: SyncEditPart[], from: number, to: number): { start: number; end: number } | null => {
  let first: { at: number; t: number } | null = null;
  let last: { at: number; t: number } | null = null;
  for (const said of spokenParts(line, parts)) {
    const part = parts[said.index];
    // A copy's own samples say nothing of where the line's words are.
    if (part.audio) continue;
    const start = Math.max(from, said.from);
    const end = Math.min(to, said.to);
    if (end <= start) continue;
    if (!first || start < first.at) first = { at: start, t: partTime(part, start) };
    if (!last || end > last.at) last = { at: end, t: partTime(part, end) };
  }
  return first && last ? { start: first.t, end: last.t } : null;
};

const ms = (seconds: number) => Math.round(seconds * 1000) / 1000;

/**
 * Each cue's distance from the original with the line's edits: moved by as
 * much as its own words were, whichever part they are in now. A cue no longer
 * said is left out, so it is counted as not measured. Dubs that don't say
 * where in the line a cue is go by how far the line was moved (`moved`).
 */
const movedCues = (unit: SyncUnitReport, line: SyncBankLine, parts: SyncEditPart[], sampleRate: number, moved: number) => {
  const synced = syncedParts(line, sampleRate);
  // The line itself against its original, where that was moved on its own since it was measured (a piece of V1 with Link off).
  const from = spokenSpan(line, synced);
  const apart = from && unit.offset !== null ? from.start - unit.srcStart - unit.offset : 0;
  const by = Math.abs(apart) > 0.005 ? apart : 0;
  return (unit.cueOffsets ?? []).flatMap((cue) => {
    if (cue.from === undefined || cue.to === undefined) return [{ ...cue, start: ms(cue.start + moved), end: ms(cue.end + moved) }];
    const was = heardAt(line, synced, cue.from, cue.to);
    const now = heardAt(line, parts, cue.from, cue.to);
    return was && now ? [{ ...cue, start: ms(cue.start + by + now.start - was.start), end: ms(cue.end + by + now.end - was.end) }] : [];
  });
};

/** Unit `n` of Sync's report as its line's words now land. */
const measureUnit = (base: SyncReport, n: number, line: SyncBankLine, edits: SyncEdits | null | undefined, sampleRate: number): SyncUnitReport => {
  const unit = base.units[n];
  // Taken off with its piece of V1: not said, on purpose.
  if (unit.cutAway) return { ...unit, timingConflict: null, placedStart: null, placedEnd: null, offset: null, overrun: null, joinAfter: null, tightJoin: false, inSync: true, silent: false, late: false };
  const parts = partsOf(edits, line, sampleRate);
  const span = spokenSpan(line, parts);
  const wordTiming = unit.wordTiming ? { status: 'unavailable' as const, reason: 'Timing was edited or a take changed after verification. Sync again with word verification enabled.' } : undefined;
  if (!span) return { ...unit, ...(unit.cueOffsets && { cueOffsets: [] }), wordTiming, timingConflict: null, placedStart: null, placedEnd: null, offset: null, overrun: null, inSync: false, silent: true, late: false };
  const nextStart = base.units[n + 1]?.srcStart ?? null;
  const offset = span.start - unit.srcStart;
  const overrun = nextStart === null ? 0 : Math.max(0, span.end - nextStart);
  return {
    ...unit,
    ...(unit.cueOffsets && { cueOffsets: movedCues(unit, line, parts, sampleRate, unit.offset === null ? 0 : offset - unit.offset) }),
    wordTiming,
    // Sync's timing conflict was about where it put the line; the user has placed it since.
    timingConflict: null,
    placedStart: span.start,
    placedEnd: span.end,
    offset,
    overrun,
    inSync: Math.abs(offset) <= base.tolerance && overrun <= base.tolerance,
    silent: false,
    late: offset > base.join.maxLateStart,
  };
};

/** The unit with its join to the next line that speaks. A join nobody changed keeps Sync's verdict (which allows overlaps kept from the original). */
const withJoin = (unit: SyncUnitReport, join: number | null, base: SyncReport): SyncUnitReport =>
  join === unit.joinAfter || (join !== null && unit.joinAfter !== null && Math.abs(join - unit.joinAfter) < 1e-6)
    ? unit
    : { ...unit, joinAfter: join, tightJoin: join !== null && join < base.join.flagJoin };

/**
 * The sync report for the edited dub, worked out from Sync's own report:
 * where every edited line's words now land, how far from its original line,
 * and the joins either side, measured as Sync measures them
 * (server/lib/syncPlace.js). A line nobody edited keeps its numbers exactly,
 * unless it is in `remeasure`.
 */
export const measureEdits = (base: SyncReport, bank: SyncBank, edits: SyncEdits | null | undefined, remeasure: string[] = []): SyncReport => {
  if (!hasEdits(edits) && remeasure.length === 0) return base;
  const lineByKey = new Map(bank.lines.map((line) => [line.key, line]));
  // Lines measured again although nobody edited them: a new take put in their place (syncTakesService.ts).
  const again = new Set(remeasure);
  const units: SyncUnitReport[] = base.units.map((unit, n) => {
    const line = lineByKey.get(unit.key);
    if (!line || (!edits?.[unit.key] && !again.has(unit.key))) return unit;
    return measureUnit(base, n, line, edits, bank.sampleRate);
  });

  // Joins between the words of each line and the next one that still speaks.
  const spoken = units.filter((unit) => unit.placedStart !== null && unit.placedEnd !== null);
  const joinAfter = new Map<string, number>();
  spoken.forEach((unit, n) => {
    const next = spoken[n + 1];
    if (next) joinAfter.set(unit.key, (next.placedStart as number) - (unit.placedEnd as number));
  });
  const withJoins = units.map((unit) => {
    const join = joinAfter.has(unit.key) ? (joinAfter.get(unit.key) as number) : null;
    return withJoin(unit, join, base);
  });

  // Parts of different lines playing over each other.
  const placed = bank.lines
    .flatMap((line) => partsOf(edits, line, bank.sampleRate).filter((part) => !part.muted))
    .sort((a, b) => a.start - b.start);
  let overlaps = 0;
  for (let i = 1; i < placed.length; i++) if (placed[i].start < partEnd(placed[i - 1]) - 1e-6) overlaps++;

  const errors = withJoins
    .filter((unit) => unit.offset !== null)
    .map((unit) => Math.abs(unit.offset as number))
    .sort((a, b) => a - b);
  return {
    ...base,
    units: withJoins,
    summary: {
      ...base.summary,
      inSync: withJoins.filter((unit) => unit.inSync).length,
      medianError: percentile(errors, 0.5),
      p90Error: percentile(errors, 0.9),
      maxError: errors.length ? errors[errors.length - 1] : 0,
      overlaps,
      late: withJoins.filter((unit) => unit.late).length,
      tightJoins: withJoins.filter((unit) => unit.tightJoin).length,
      silent: withJoins.filter((unit) => unit.silent).length,
      // Every cue where it is now, not where Sync left it; lines taken off with their piece of V1 are not said on purpose.
      ...(base.summary.drift && { drift: driftSummary(withJoins.filter((unit) => !unit.cutAway), base.tolerance) as SyncDrift }),
      ...(base.summary.timingConflicts !== undefined && { timingConflicts: withJoins.filter((unit) => unit.timingConflict).length }),
      ...(base.summary.wordTimingMeasured !== undefined && {
        wordTimingMeasured: withJoins.filter((unit) => unit.wordTiming?.status === 'measured').length,
        wordTimingUnavailable: withJoins.filter((unit) => unit.wordTiming?.status === 'unavailable').length,
        boundaryMismatches: withJoins.filter((unit) => unit.wordTiming?.boundaryMismatch).length,
        endMismatches: withJoins.filter((unit) => unit.wordTiming?.endMismatch).length,
      }),
    },
  };
};

/** A part that plays, where it starts and ends, and its place in the bank (what a tie in the sort goes by). */
interface PlacedPart {
  start: number;
  end: number;
  line: number;
  part: number;
}

/**
 * The dub measured for something that tries many small changes one after the
 * other (Auto-fix): remeasureDub measures only the lines a change touched,
 * where measureEdits goes over every line. `report` has every line as
 * measureEdits gives it; of its summary only `inSync` and `overlaps` are kept
 * up, so what is put in the project is still measured by measureEdits.
 */
export interface DubMeasure {
  report: SyncReport;
  base: SyncReport;
  bank: SyncBank;
  /** The units before their joins. */
  raw: SyncUnitReport[];
  units: SyncUnitReport[];
  /** Every part that plays, in the order they start. */
  placed: PlacedPart[];
  inSync: number;
  unitAt: Map<string, number>;
  lineAt: Map<string, number>;
}

const byStart = (a: PlacedPart, b: PlacedPart) => a.start - b.start || a.line - b.line || a.part - b.part;

const speaks = (unit: SyncUnitReport) => unit.placedStart !== null && unit.placedEnd !== null;

/** Unit `n` with its join, from the units before their joins. */
const joined = (raw: SyncUnitReport[], n: number, base: SyncReport) => {
  let join: number | null = null;
  if (speaks(raw[n])) {
    let next = n + 1;
    while (next < raw.length && !speaks(raw[next])) next++;
    if (next < raw.length) join = (raw[next].placedStart as number) - (raw[n].placedEnd as number);
  }
  return withJoin(raw[n], join, base);
};

const placedParts = (bank: SyncBank, line: number, edits: SyncEdits | null | undefined): PlacedPart[] =>
  partsOf(edits, bank.lines[line], bank.sampleRate).flatMap((part, n) => (part.muted ? [] : [{ start: part.start, end: partEnd(part), line, part: n }]));

/** The measure's report. With no edits it is Sync's own, as in measureEdits. */
const measureOf = (measure: Omit<DubMeasure, 'report'>, edits: SyncEdits | null | undefined): DubMeasure => {
  const { base, units, placed, inSync } = measure;
  if (!hasEdits(edits)) return { ...measure, report: base };
  let overlaps = 0;
  for (let i = 1; i < placed.length; i++) if (placed[i].start < placed[i - 1].end - 1e-6) overlaps++;
  return { ...measure, report: { ...base, units, summary: { ...base.summary, inSync, overlaps } } };
};

/** The whole dub measured, to be measured on from by remeasureDub. */
export const measureDub = (base: SyncReport, bank: SyncBank, edits: SyncEdits | null | undefined): DubMeasure => {
  const lineAt = new Map(bank.lines.map((line, i) => [line.key, i]));
  const raw = base.units.map((unit, n) => {
    const line = lineAt.get(unit.key);
    return line === undefined || !edits?.[unit.key] ? unit : measureUnit(base, n, bank.lines[line], edits, bank.sampleRate);
  });
  return measureOf(
    {
      base,
      bank,
      raw,
      units: raw.map((_, n) => joined(raw, n, base)),
      placed: bank.lines.flatMap((_, i) => placedParts(bank, i, edits)).sort(byStart),
      inSync: raw.filter((unit) => unit.inSync).length,
      unitAt: new Map(base.units.map((unit, n) => [unit.key, n])),
      lineAt,
    },
    edits
  );
};

/** The dub measured again with `edits`, which differ from the edits of `from` in the lines `keys` and nowhere else. */
export const remeasureDub = (from: DubMeasure, edits: SyncEdits | null | undefined, keys: string[]): DubMeasure => {
  const { base, bank, unitAt, lineAt } = from;
  // Two lines under one key: which of them a key means is measureDub's to say.
  if (unitAt.size !== base.units.length || lineAt.size !== bank.lines.length) return measureDub(base, bank, edits);
  const raw = [...from.raw];
  const units = [...from.units];
  let { inSync } = from;
  const changed: number[] = [];
  const lines = new Set<number>();
  for (const key of keys) {
    const line = lineAt.get(key);
    if (line === undefined || lines.has(line)) continue;
    lines.add(line);
    const n = unitAt.get(key);
    if (n === undefined) continue;
    raw[n] = edits?.[key] ? measureUnit(base, n, bank.lines[line], edits, bank.sampleRate) : base.units[n];
    inSync += Number(raw[n].inSync) - Number(from.raw[n].inSync);
    changed.push(n);
  }
  for (const n of changed) {
    units[n] = joined(raw, n, base);
    // The line before it that speaks joins on to it.
    let prev = n - 1;
    while (prev >= 0 && !speaks(raw[prev])) prev--;
    if (prev >= 0) units[prev] = joined(raw, prev, base);
  }
  const fresh = [...lines].flatMap((line) => placedParts(bank, line, edits)).sort(byStart);
  const placed: PlacedPart[] = [];
  let f = 0;
  for (const part of from.placed) {
    if (lines.has(part.line)) continue;
    while (f < fresh.length && byStart(fresh[f], part) < 0) placed.push(fresh[f++]);
    placed.push(part);
  }
  while (f < fresh.length) placed.push(fresh[f++]);
  return measureOf({ base, bank, raw, units, placed, inSync, unitAt, lineAt }, edits);
};

/**
 * The locked lines, as Sync is told about them when it runs again: the take
 * each was edited on and the stretch of the timeline its parts take, so the
 * sync holds it there and places every other line around it. A removed line
 * has no stretch to hold and isn't sent; it stays removed if it comes back as
 * the same take (see rebaseEdits).
 */
export const lockedLines = (bank: SyncBank | null | undefined, edits: SyncEdits | null | undefined) => {
  const out: Record<string, { hash: string; cuts: { start: number; end: number; blend?: number }[]; crossfade: number; start: number; end: number }> = {};
  if (!bank || !edits) return out;
  for (const line of bank.lines) {
    const edit = edits[line.key];
    if (!edit?.locked || edit.parts.length === 0) continue;
    out[line.key] = {
      hash: line.hash,
      cuts: line.cuts,
      crossfade: line.crossfade,
      start: Math.min(...edit.parts.map((part) => part.start)),
      end: Math.max(...edit.parts.map(partEnd)),
    };
  }
  return out;
};

/**
 * The edits that carry over to a new sync: locked lines that came back as
 * the same take, moved by however far the sync had to shift them (nothing,
 * unless an earlier locked line was in the way). Every other line is as the
 * new sync placed it. Returns the edits and the keys of lines whose edits
 * were dropped because the line was voiced again.
 */
export const rebaseEdits = (
  edits: SyncEdits | null | undefined,
  oldBank: SyncBank | null | undefined,
  newBank: SyncBank
): { edits: SyncEdits; dropped: string[] } => {
  const out: SyncEdits = {};
  const dropped: string[] = [];
  if (!edits || !oldBank) return { edits: out, dropped };
  const oldLines = new Map(oldBank.lines.map((line) => [line.key, line]));
  const newLines = new Map(newBank.lines.map((line) => [line.key, line]));
  const rate = newBank.sampleRate;
  for (const [key, edit] of Object.entries(edits)) {
    // A clip is cut from the original or from a file from outside, which a new sync doesn't change.
    if (isClip(key)) {
      out[key] = edit;
      continue;
    }
    if (!edit.locked) continue;
    const before = oldLines.get(key);
    const now = newLines.get(key);
    if (!before || !now || before.hash !== now.hash || oldBank.sampleRate !== rate) {
      dropped.push(key);
      continue;
    }
    if (edit.parts.length === 0) {
      out[key] = edit;
      continue;
    }
    if (!now.locked) {
      dropped.push(key);
      continue;
    }
    // The line's samples are the same take, cut the same way; only what was dropped before 0:00 may differ.
    const shiftInside = (before.dropped - now.dropped) / rate;
    const heldAt = Math.min(...edit.parts.map((part) => part.start));
    const shift = now.startSample / rate - heldAt;
    // A copy with samples of its own keeps them as they are (the caller carries them to the new bank).
    const parts = edit.parts.map((part) => ({ ...part, start: part.start + shift, ...(!part.audio && { from: part.from + shiftInside, to: part.to + shiftInside }) }));
    // Held only for this Sync, what Auto-fix placed is still Auto-fix's once it is let go.
    out[key] = { locked: true, parts, ...(edit.auto && edit.auto === autoMark(edit.parts) && { auto: autoMark(parts) }) };
  }
  return { edits: out, dropped };
};

/**
 * What the server renders: the bank's lines, then one line for each stretch
 * of samples a copy plays of its own, and every part that plays, in samples,
 * by line.
 */
export const renderPayload = (bank: SyncBank, edits: SyncEdits | null | undefined) => {
  const rate = bank.sampleRate;
  const lines: { bankStart: number; length: number; maxStartShift?: number; gain: number; speaker: string }[] = bank.lines.map(
    ({ bankStart, length, maxStartShift, gain, speaker }) => ({ bankStart, length, maxStartShift, gain, speaker })
  );
  const own = new Map<string, number>();
  const lineFor = (index: number, part: SyncEditPart) => {
    if (!part.audio) return index;
    const { bankStart, length, gain } = part.audio;
    const id = `${bank.lines[index].speaker}\u0000${bankStart}:${length}:${gain}`;
    if (!own.has(id)) {
      own.set(id, lines.length);
      lines.push({ bankStart, length, gain, speaker: bank.lines[index].speaker });
    }
    return own.get(id) as number;
  };
  const parts = bank.lines.flatMap((base, index) =>
    partsOf(edits, base, rate)
      .filter((part) => !part.muted)
      .map((part) => {
        const line = partLine(base, part);
        const from = Math.max(0, Math.min(line.length - 1, Math.round(part.from * rate)));
        return {
          line: lineFor(index, part),
          from,
          to: Math.max(from + 1, Math.min(line.length, Math.round(part.to * rate))),
          startSample: Math.max(0, Math.round(part.start * rate)),
          rate: part.rate,
          gainDb: part.gainDb,
          fadeIn: part.fadeIn,
          fadeOut: part.fadeOut,
          // Points at times of the line, as `from` and `to` are.
          ...(part.vol?.length && { vol: part.vol }),
        };
      })
  );
  return { lines, parts };
};

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The parts of the clips of the original that play, in seconds of the original. */
export const originalParts = (edits: SyncEdits | null | undefined, sourceDuration: number) =>
  Object.entries(edits ?? {})
    .filter(([key]) => isOriginalClip(key))
    .flatMap(([, edit]) => edit.parts)
    .filter((part) => !part.muted)
    .map((part) => {
      const from = clamp(part.from, 0, sourceDuration);
      return { ...part, from, to: clamp(part.to, from, sourceDuration) };
    })
    .filter((part) => part.to - part.from > 0);
