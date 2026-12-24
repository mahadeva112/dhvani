import type { AudioSegment, WordTimestamp } from '../types.ts';
import { partLine, partsOf, partTime, type SyncBank, type SyncBankLine, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import type { SyncTakes } from './syncTakes.ts';

/*
 * The dub's words on the voice: where every word of every line is said, so
 * captions start on their first word and end on their last, wherever the
 * line's pieces are on the timeline.
 *
 * Each line's own take is lined up with its words once (ElevenLabs forced
 * alignment, POST /api/subtitles/dub-timing), and the times are kept on the
 * line's own clock (seconds into its take). Moving, trimming or cutting the
 * line on the timeline needs no new alignment: a word is found in the part
 * that plays it and put where that part plays. Only a new take (a retake,
 * Sync again) or new words need the line lined up again.
 *
 * A copy (Alt + drag, paste) says its line's words again, so the captions stay
 * with the line's own pieces. Only a word none of those plays any more is
 * taken from a copy that plays it: the copy is then the only place it is said.
 */

/** Word times on each line's take, by `LineCues.key`: per cue of the line, one per whitespace token of its dub text. Line seconds. */
export type VoiceWordStore = Record<string, WordTimestamp[][]>;

/** One line of the bank, the cues it says, and the key its word times are kept under. */
export interface LineCues {
  line: SyncBankLine;
  cues: { id: string; text: string }[];
  key: string;
}

/** A word where it is heard on the timeline, and the part of its line that plays it. */
export interface VoiceWord extends WordTimestamp {
  part: string;
}

interface ReportUnit {
  key: string;
  cueIds: (string | number)[];
}

const dubText = (segment: Pick<AudioSegment, 'textTarget' | 'targetText'>) => String(segment.textTarget || segment.targetText || '').trim();
const tokensOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** A short, stable fingerprint of a text (FNV-1a). */
const hashText = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
};

/** Every line of the bank with the cues it says now, in the bank's order. A line with no dub words is left out. */
export const lineCuesOf = (bank: SyncBank, units: ReportUnit[], segments: AudioSegment[]): LineCues[] => {
  const byId = new Map(segments.map((segment) => [String(segment.id), segment]));
  const unitOf = new Map(units.map((unit) => [unit.key, unit]));
  const out: LineCues[] = [];
  for (const line of bank.lines) {
    if (line.original) continue;
    const unit = unitOf.get(line.key);
    if (!unit) continue;
    const cues = unit.cueIds
      .map((id) => byId.get(String(id)))
      .filter((segment): segment is AudioSegment => Boolean(segment))
      .map((segment) => ({ id: String(segment.id), text: dubText(segment) }))
      .filter((cue) => cue.text);
    if (cues.length === 0) continue;
    // The take (its hash and length) and the words it is lined up with: either changing means lining it up again.
    out.push({ line, cues, key: `${line.hash}:${line.length}:${hashText(JSON.stringify(cues.map((cue) => cue.text)))}` });
  }
  return out;
};

/**
 * Marks a line lined up since a word the dub didn't say as written costs only
 * that word (not its whole cue). A line lined up before that, with a cue that
 * got no words, is lined up once more so its captions can be exact.
 */
const RETIMED = '|2';

/** The copies a line's captions may need: they play, and the line keeps its own pieces apart from them. */
const playingCopies = (edits: SyncEdits | null | undefined, line: SyncBankLine, sampleRate: number): SyncEditPart[] =>
  partsOf(edits, line, sampleRate)
    .filter((part) => part.copy && !part.muted)
    .sort((a, b) => a.start - b.start);

/** `line` as a copy of it plays it, lined up with the line's words under a key of its own; null when it plays the line's own take. */
const copyItem = (item: LineCues, copy: SyncEditPart, takes: SyncTakes | null | undefined): LineCues | null => {
  const { audio } = copy;
  if (!audio || (audio.bankStart === item.line.bankStart && audio.length === item.line.length)) return null;
  const hash = takes?.[item.line.key]?.takes.find((take) => take.bankStart === audio.bankStart && take.length === audio.length)?.hash ?? `copy-${audio.bankStart}`;
  const line = { ...partLine(item.line, copy), hash };
  return { line, cues: item.cues, key: `${hash}:${audio.length}:${hashText(JSON.stringify(item.cues.map((cue) => cue.text)))}` };
};

/**
 * The copies with a take of their own, each to be lined up with its line's
 * words. `needed` leaves out those whose words the line's own pieces all say
 * (or whose line is not lined up yet): nothing is asked for them.
 */
export const copyCuesOf = (
  list: LineCues[],
  store: VoiceWordStore | null | undefined,
  edits: SyncEdits | null | undefined,
  sampleRate: number,
  takes: SyncTakes | null | undefined,
  { needed = true }: { needed?: boolean } = {}
): LineCues[] => {
  const out = new Map<string, LineCues>();
  for (const item of list) {
    const copies = playingCopies(edits, item.line, sampleRate).map((copy) => copyItem(item, copy, takes));
    if (!copies.some(Boolean)) continue;
    if (needed) {
      const own = partsOf(edits, item.line, sampleRate).filter((part) => !part.copy);
      if (!store?.[item.key]?.some((words) => words.some((word) => !heardIn(own, word)))) continue;
    }
    for (const copy of copies) if (copy) out.set(copy.key, copy);
  }
  return [...out.values()];
};

/** The lines whose words are not known yet, or were found by the older matching with a cue left without words. */
export const missingLines = (list: LineCues[], store: VoiceWordStore | null | undefined) =>
  list.filter((item) => {
    const known = store?.[item.key];
    if (!known) return true;
    return !store?.[item.key + RETIMED] && known.some((words) => words.length === 0);
  });

/** Only the entries `list` still uses: older takes' words go once nothing points at them. */
export const keptStore = (store: VoiceWordStore, list: LineCues[]): VoiceWordStore => {
  const used = new Set(list.flatMap((item) => [item.key, item.key + RETIMED]));
  return Object.fromEntries(Object.entries(store).filter(([key]) => used.has(key)));
};

const EPS = 1e-3;

/** A word whose middle fell in a pause taken out is still said by the part with this share of it: its timing was a little off. */
const SAID_SHARE = 0.25;

/** `word` where the first of `parts` that plays its middle plays it, else the one that plays a fair share of it; null when none does. */
const heardIn = (parts: SyncEditPart[], word: WordTimestamp): VoiceWord | null => {
  const mid = word.end > word.start ? (word.start + word.end) / 2 : word.start;
  const share = (p: SyncEditPart) => (Math.min(word.end, p.to) - Math.max(word.start, p.from)) / (word.end - word.start);
  const part =
    parts.find((p) => p.from - EPS <= mid && mid < p.to + EPS) ??
    (word.end > word.start ? parts.filter((p) => share(p) >= SAID_SHARE).sort((a, b) => share(b) - share(a))[0] : undefined);
  if (!part || part.muted) return null;
  const from = Math.min(Math.max(word.start, part.from), part.to);
  const to = Math.min(Math.max(word.end, part.from), part.to);
  return { text: word.text, start: partTime(part, from), end: Math.max(partTime(part, from), partTime(part, to)), part: part.id };
};

/**
 * A word that could not be timed has no length, and sits where a pause is.
 * With that pause taken out no part plays it, though the voice says it: it is
 * shown with the word before it, when the words on both sides are heard.
 */
const withUntimed = (words: WordTimestamp[], heard: (VoiceWord | null)[]): (VoiceWord | null)[] =>
  heard.map((word, i) => {
    if (word || words[i].end - words[i].start > EPS) return word;
    const timed = (n: number) => words[n].end - words[n].start > EPS;
    let b = i - 1;
    while (b >= 0 && !timed(b)) b--;
    let a = i + 1;
    while (a < words.length && !timed(a)) a++;
    const before = heard[b];
    const after = heard[a];
    return before && after ? { text: words[i].text, start: before.end, end: before.end, part: before.part } : null;
  });

/** `word` of the line's take on a copy's own samples, before those are lined up: the same share of the speech. */
const onCopy = (word: WordTimestamp, line: SyncBankLine, audio: NonNullable<SyncEditPart['audio']>): WordTimestamp => {
  const carry = (t: number) => audio.lead + (line.speech > 0 ? ((t - line.lead) / line.speech) * audio.speech : 0);
  return { ...word, start: carry(word.start), end: carry(word.end) };
};

/**
 * Every cue's words where they are heard now, by cue id: one entry per token
 * of its dub text, null for a word nothing plays any more (trimmed or cut
 * away, or muted). A word only a copy plays is where the first such copy says
 * it. A cue whose words are not known is left out.
 */
export const wordsOnTimeline = (
  list: LineCues[],
  store: VoiceWordStore | null | undefined,
  edits: SyncEdits | null | undefined,
  sampleRate: number,
  takes?: SyncTakes | null
): Map<string, (VoiceWord | null)[]> => {
  const out = new Map<string, (VoiceWord | null)[]>();
  if (!store) return out;
  for (const item of list) {
    const known = store[item.key];
    if (!known) continue;
    // A copy (Alt + drag) plays the words again somewhere else: the captions stay with the line's own parts, as long as those say them.
    const parts = partsOf(edits, item.line, sampleRate).filter((part) => !part.copy);
    const copies = playingCopies(edits, item.line, sampleRate).map((part) => {
      const own = copyItem(item, part, takes);
      return { part, own, words: own ? store[own.key] : known };
    });
    item.cues.forEach((cue, n) => {
      const words = known[n];
      if (!words?.length || words.length !== tokensOf(cue.text).length) return;
      out.set(
        cue.id,
        withUntimed(words, words.map((word, i) => {
          const heard = heardIn(parts, word);
          if (heard) return heard;
          for (const copy of copies) {
            const said = copy.words?.[n];
            const there = said?.length === words.length ? said[i] : copy.own && copy.part.audio ? onCopy(word, item.line, copy.part.audio) : word;
            const inCopy = heardIn([copy.part], there);
            if (inCopy) return inCopy;
          }
          return null;
        }))
      );
    });
  }
  return out;
};

/**
 * The synced cues cut where their words are heard: each run of a cue's words
 * one part plays becomes a segment of its own with those words, so no
 * subtitle runs over a gap between two pieces of a line and every one starts
 * and ends on a measured word. Words no part plays are left out. A cue whose
 * words are not known keeps its estimated place.
 */
export const segmentsOnVoice = (segments: AudioSegment[], words: Map<string, (VoiceWord | null)[]>): AudioSegment[] => {
  const out: AudioSegment[] = [];
  for (const segment of segments) {
    const heard = words.get(String(segment.id));
    const tokens = tokensOf(dubText(segment));
    if (!heard || heard.length !== tokens.length) {
      out.push(segment);
      continue;
    }
    const runs: { tokens: string[]; words: VoiceWord[] }[] = [];
    heard.forEach((word, i) => {
      if (!word) return;
      const last = runs[runs.length - 1];
      if (last && last.words[last.words.length - 1].part === word.part) {
        last.tokens.push(tokens[i]);
        last.words.push(word);
      } else runs.push({ tokens: [tokens[i]], words: [word] });
    });
    const { words: _words, ...rest } = segment;
    runs.forEach((run, n) => {
      const startTime = run.words[0].start;
      const endTime = Math.max(...run.words.map((word) => word.end));
      const text = run.tokens.join(' ');
      out.push({
        ...rest,
        id: n === 0 ? segment.id : `${segment.id}~${n}`,
        textTarget: text,
        targetText: text,
        startTime,
        endTime,
        duration: endTime - startTime,
        timingSource: 'elevenlabs',
        words: run.words.map(({ text: wordText, start, end }) => ({ text: wordText, start, end })),
      });
    });
  }
  // Pieces moved past each other play in their new order.
  return out.sort((a, b) => a.startTime - b.startTime);
};

/* ------------------------------------------------------------------ */
/* Lining the takes up                                                 */
/* ------------------------------------------------------------------ */

interface WavLayout {
  dataStart: number;
  dataBytes: number;
  channels: number;
  bits: number;
  format: number;
  sampleRate: number;
}

/** Where a WAV's samples start and how they are laid out. */
export const readWavLayout = (head: ArrayBuffer): WavLayout | null => {
  const view = new DataView(head);
  const tag = (at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
  if (head.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let at = 12;
  let fmt: Omit<WavLayout, 'dataStart' | 'dataBytes'> | null = null;
  while (at + 8 <= head.byteLength) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ' && at + 24 <= head.byteLength) {
      fmt = {
        format: view.getUint16(at + 8, true),
        channels: view.getUint16(at + 10, true),
        sampleRate: view.getUint32(at + 12, true),
        bits: view.getUint16(at + 22, true),
      };
    } else if (id === 'data') {
      return fmt ? { ...fmt, dataStart: at + 8, dataBytes: size } : null;
    }
    at += 8 + size + (size % 2);
  }
  return null;
};

const wavHeader = (layout: WavLayout, dataBytes: number) => {
  const view = new DataView(new ArrayBuffer(44));
  const put = (at: number, text: string) => [...text].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  const frame = layout.channels * (layout.bits / 8);
  put(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, layout.format === 0xfffe ? (layout.bits === 32 ? 3 : 1) : layout.format, true);
  view.setUint16(22, layout.channels, true);
  view.setUint32(24, layout.sampleRate, true);
  view.setUint32(28, layout.sampleRate * frame, true);
  view.setUint16(32, frame, true);
  view.setUint16(34, layout.bits, true);
  put(36, 'data');
  view.setUint32(40, dataBytes, true);
  return view.buffer;
};

/** Seconds of takes one alignment request carries at most. */
export const BATCH_SECONDS = 240;

/** The lines to line up, in requests of at most BATCH_SECONDS of audio each (a longer line goes alone). */
export const batchesOf = (list: LineCues[], sampleRate: number): LineCues[][] => {
  const out: LineCues[][] = [];
  let seconds = 0;
  for (const item of list) {
    const length = item.line.length / sampleRate;
    if (out.length === 0 || seconds + length > BATCH_SECONDS) {
      out.push([]);
      seconds = 0;
    }
    out[out.length - 1].push(item);
    seconds += length;
  }
  return out;
};

/** A WAV of just these lines' takes, one after another, and where each starts in it (seconds). */
export const takesWav = async (bankBlob: Blob, bank: SyncBank, lines: LineCues[]): Promise<{ wav: Blob; offsets: number[] }> => {
  const layout = readWavLayout(await bankBlob.slice(0, 65536).arrayBuffer());
  if (!layout) throw new Error('The dub’s lines could not be read.');
  const frame = layout.channels * (layout.bits / 8);
  const parts: Blob[] = [];
  const offsets: number[] = [];
  let bytes = 0;
  for (const item of lines) {
    offsets.push(bytes / frame / bank.sampleRate);
    const from = layout.dataStart + item.line.bankStart * frame;
    const to = from + item.line.length * frame;
    parts.push(bankBlob.slice(from, to));
    bytes += to - from;
  }
  return { wav: new Blob([wavHeader(layout, bytes), ...parts], { type: 'audio/wav' }), offsets };
};

/**
 * The alignment's answer (words in the request's audio, per cue id
 * `line:cue`) on each line's own clock, by line key. A cue the dub did not
 * say as written gets no words: its captions keep their estimated times.
 */
export const wordsByLine = (
  lines: LineCues[],
  offsets: number[],
  answer: { id: string; words: WordTimestamp[] }[]
): VoiceWordStore => {
  const got = new Map(answer.map((cue) => [cue.id, cue.words]));
  const round3 = (t: number) => Math.round(t * 1000) / 1000;
  const out: VoiceWordStore = {};
  lines.forEach((item, l) => {
    out[item.key] = item.cues.map((_, c) => {
      const words = got.get(`${l}:${c}`) || [];
      return words.map((word) => ({ text: word.text, start: Math.max(0, round3(word.start - offsets[l])), end: Math.max(0, round3(word.end - offsets[l])) }));
    });
  });
  lines.forEach((item) => {
    out[item.key + RETIMED] = [];
  });
  return out;
};

/** The cues of one request, with ids that say which line and which of its cues. */
export const requestCues = (lines: LineCues[]) => lines.flatMap((item, l) => item.cues.map((cue, c) => ({ id: `${l}:${c}`, text: cue.text })));
