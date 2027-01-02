import type { EditedSubtitle } from '../types.ts';
import { partLine, partsOf, partEnd, partTime, type SyncBank, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import { vlen, wrapBalanced } from './subtitleCues.ts';
import { carryStretch, stretchOf, wordsWithin, type LineVoices, type Stretch, type VoicesOver } from './lineVoice.ts';
import { splitSubtitle } from './subtitleEdits.ts';
import { stripPunctuation, stripSubtitleEllipses } from './subtitleText.ts';
import { rewordTexts } from './reword.ts';

/*
 * Captions that follow the dub: when a line of the dub is moved, trimmed, cut
 * or joined on the timeline, its captions go with it. Each caption is read as
 * a stretch of its line's own audio (seconds into the line, where Sync placed
 * it), and that stretch is found again in the line's new parts:
 *
 *   moved or trimmed   the caption keeps its words and takes the new times
 *   cut (a new part)   the caption is cut there, its words shared by length
 *   moved apart        a caption over two pieces pulled apart is cut at the new gap;
 *                      a bit of it that only grazed the other piece is let go
 *   joined             two captions meeting at the cut that went are one again
 *   removed            a caption whose audio is gone goes too
 *
 * A copy (Alt + drag) has captions only for words its line's own parts no
 * longer say (services/voiceWords.ts). Those go with the copy, and a caption
 * whose audio is gone from the line moves to a copy that still plays it.
 *
 * A line with new audio (a retake, or another Sync's bank) has other line
 * seconds: a caption goes where the new take says its words
 * (services/lineVoice.ts), and it is neither cut nor joined. While the new
 * take's words are not timed yet it goes by its share of the line's speech,
 * marked (`awaits`), and is put on its words once they are (settleCaptions).
 * A take in other words changes the captions' words first (rewordCaptions).
 */

export interface CaptionLimits {
  maxChars: number;
  maxLines: number;
  fill?: boolean;
}

type Line = SyncBank['lines'][number];
/** A caption's stretch of its line's audio, on the timeline. */
type Piece = { id: string; t0: number; t1: number; l0: number; l1: number; fresh: boolean };
/** `heard`: where its audio ends (a caption may stay on screen after it); `was`: the caption it came from. */
type Placed = { cue: EditedSubtitle; key: string | null; l0: number; l1: number; heard?: number; was: EditedSubtitle };

const EPS = 1e-4;
/** Line seconds within which two captions are taken to meet at the same cut. */
const MEET = 0.02;
/** Timeline seconds a gap between two of a caption's pieces must grow by to count as pulled apart. */
const APART = 0.05;
/** A piece of a caption pulled apart this short (seconds, and share of the caption) only grazed that part: it is let go. */
const GRAZE_S = 0.4;
const GRAZE_SHARE = 0.25;

const tokens = (text: string) => text.split(/\s+/).filter(Boolean);
const wrap = (text: string, limits: CaptionLimits) => wrapBalanced(text, limits.maxChars, limits.maxLines, { fill: limits.fill !== false });

/** A line's own parts (no copies), by line key. */
const layoutOf = (bank: SyncBank, edits: SyncEdits | null | undefined) => {
  const out = new Map<string, SyncEditPart[]>();
  for (const line of bank.lines) out.set(line.key, partsOf(edits, line, bank.sampleRate).filter((p) => !p.copy));
  return out;
};

interface Layout {
  parts: Map<string, SyncEditPart[]>;
  lines: Map<string, Line>;
  /** The line each copy is of, by the copy's own key. */
  copyOf: Map<string, string>;
}

/** Every line's own parts, and every copy as a line of its own: it has its own place, and may have its own samples. */
const layoutWithCopies = (bank: SyncBank, edits: SyncEdits | null | undefined): Layout => {
  const parts = layoutOf(bank, edits);
  const lines = new Map<string, Line>(bank.lines.map((line) => [line.key, line]));
  const copyOf = new Map<string, string>();
  for (const line of bank.lines) {
    for (const part of edits?.[line.key]?.parts ?? []) {
      if (!part.copy) continue;
      const key = `${line.key}@${part.id}`;
      const played = partLine(line, part);
      parts.set(key, [part]);
      lines.set(key, { ...played, key, hash: `${played.bankStart}:${played.length}` });
      copyOf.set(key, line.key);
    }
  }
  return { parts, lines, copyOf };
};

/** A copy laid over another line shares its time: the caption is that line's unless the copy has clearly more of it. */
const COPY_WEIGHT = 0.6;

/** The line (or copy) a caption is said on: the one whose parts it covers most. */
const lineUnder = (cue: EditedSubtitle, layout: Layout): string | null => {
  let key: string | null = null;
  let most = 0;
  for (const [k, parts] of layout.parts) {
    const covered = parts.reduce((sum, p) => sum + Math.max(0, Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start)), 0) * (layout.copyOf.has(k) ? COPY_WEIGHT : 1);
    if (covered > most + EPS) {
      most = covered;
      key = k;
    }
  }
  return key;
};

/** Seconds into the line at timeline time `t` inside part `p`. */
const lineTime = (p: SyncEditPart, t: number) => p.from + (t - p.start) * p.rate;

/** True when one part plays line time `at` with room on both sides: no cut there. */
const playsThrough = (parts: SyncEditPart[], at: number) => parts.some((p) => p.from + MEET < at && at < p.to - MEET);

/** Two takes this close (seconds) at every word are one reading, timed twice. */
const SAME_READING = 0.15;
/** One take put through the voice changer, say: the same length and speech, no word anywhere else. Every second of one is that second of the other. */
const sameReading = (a: Line, b: Line, was: ReturnType<LineVoices>, now: ReturnType<LineVoices>) =>
  a.length === b.length &&
  a.lead === b.lead &&
  a.speech === b.speech &&
  (!was || !now ? was === now : was.words.length === now.words.length && was.words.every((word, n) => Math.abs(word.start - now.words[n].start) < SAME_READING && Math.abs(word.end - now.words[n].end) < SAME_READING));

/** A caption whose place is the app's guess until its line's words are timed: one moved by hand since is where the user wants it. */
const isWaiting = (cue: EditedSubtitle): cue is EditedSubtitle & { awaits: NonNullable<EditedSubtitle['awaits']> } =>
  Boolean(cue.awaits && Math.abs(cue.awaits.start - cue.start) < EPS && Math.abs(cue.awaits.end - cue.end) < EPS);

/** `pieces` without those after its last word, which play only the pause it was held over. */
const withoutHeld = <P extends { l0: number }>(pieces: P[], heardTo: number | null): P[] => {
  if (heardTo === null) return pieces;
  const said = pieces.filter((piece) => piece.l0 < heardTo - EPS);
  return said.length > 0 ? said : pieces;
};

/** Up to which of a caption's `words` each of its `groups` of pieces says, by where they are said; null when that is not known, or would leave one without words. */
const wordShares = (words: string[], groups: Piece[][], said: ReturnType<LineVoices>, l0: number, l1: number): number[] | null => {
  const span = said && wordsWithin(said.words, l0, l1);
  if (!said || !span || span[1] - span[0] + 1 !== words.length) return null;
  const mids = said.words.slice(span[0], span[1] + 1).map((word) => (word.start + word.end) / 2);
  const upTo = groups.map((group, n) => (n === groups.length - 1 ? words.length : mids.filter((mid) => mid < groups[n + 1][0].l0).length));
  return upTo.every((count, n) => count > (upTo[n - 1] ?? 0)) ? upTo : null;
};

/**
 * The captions moved, cut and joined as the dub went from `before` to
 * `after`; null when nothing about them changed.
 */
export const followDubEdits = (
  captions: EditedSubtitle[],
  bank: SyncBank,
  before: SyncEdits | null | undefined,
  after: SyncEdits | null | undefined,
  limits: CaptionLimits,
  /** The bank `after` is on, when it is not `bank` (Sync again, a retake). */
  afterBank: SyncBank = bank,
  /** Where captions of a line with new audio are said in it (seconds into the new take), when that is known (rewordCaptions). */
  said?: CaptionTimes | null,
  /** Where the lines say their words, before and after. */
  voices?: VoicesOver | null
): EditedSubtitle[] | null => {
  if (captions.length === 0) return null;
  const wasLayout = layoutWithCopies(bank, before);
  const nowLayout = layoutWithCopies(afterBank, after);
  const was = wasLayout.parts;
  const now = nowLayout.parts;
  const oldLines = wasLayout.lines;
  const linesByKey = nowLayout.lines;
  /** Lines just as they were: their captions stay to the millisecond. */
  const still = new Set<string>();
  for (const [key, parts] of was) {
    const oldLine = oldLines.get(key);
    const newLine = linesByKey.get(key);
    // The same line object (one bank, as in every frame of a drag) needs no JSON to compare.
    if (JSON.stringify(parts) === JSON.stringify(now.get(key)) && (oldLine === newLine || JSON.stringify(oldLine) === JSON.stringify(newLine))) still.add(key);
  }
  if (was.size === now.size && still.size === was.size) return null;
  /** Lines whose audio is not what it was: another bank, or a new take on the line. */
  const remapped = new Set<string>();
  for (const [key, line] of linesByKey) {
    const old = oldLines.get(key);
    if (old && (old.hash !== line.hash || old.length !== line.length || old.bankStart !== line.bankStart)) remapped.add(key);
  }
  /** Old line seconds as new ones: the same share of the speech. */
  const carry = (key: string, l: number) => {
    const old = oldLines.get(key)!;
    const line = linesByKey.get(key)!;
    if (old.hash === line.hash && old.length === line.length) return l;
    const oldSpeech = old.speech > 0 ? old.speech : old.length / bank.sampleRate;
    const newSpeech = line.speech > 0 ? line.speech : line.length / afterBank.sampleRate;
    const oldLead = old.speech > 0 ? old.lead : 0;
    const newLead = line.speech > 0 ? line.lead : 0;
    return Math.max(0, newLead + ((l - oldLead) / oldSpeech) * newSpeech);
  };

  const placed: Placed[] = [];
  const keys = captions.map((cue) => lineUnder(cue, wasLayout));
  for (const [n, cue] of captions.entries()) {
    // The line it is said on.
    let key = keys[n];
    // The copy it was on is gone: so is its audio.
    if (key && wasLayout.copyOf.has(key) && !linesByKey.has(key) && linesByKey.has(wasLayout.copyOf.get(key)!)) continue;
    if (!key || !linesByKey.has(key) || still.has(key)) {
      placed.push({ cue, key: null, l0: 0, l1: 0, was: cue });
      continue;
    }
    const over = (was.get(key) ?? []).filter((p) => Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start) > EPS).sort((a, b) => a.start - b.start);
    const oldIds = new Set(over.map((p) => p.id));
    let l0 = Infinity;
    let l1 = -Infinity;
    for (const p of over) {
      l0 = Math.min(l0, lineTime(p, Math.max(cue.start, p.start)));
      l1 = Math.max(l1, lineTime(p, Math.min(cue.end, partEnd(p))));
    }
    // Time the caption shows before its first part starts or after its last ends goes with it.
    let lead = Math.max(0, over[0].start - cue.start);
    let tail = Math.max(0, cue.end - Math.max(...over.map(partEnd)));
    const remap = remapped.has(key);
    const [heard0, heard1] = [l0, l1];
    /** Where its last word ends in the new take, when its words are known there. */
    let heardTo: number | null = null;
    let awaits: EditedSubtitle['awaits'];
    const wasSaid = remap ? voices?.was(key) ?? null : null;
    const nowSaid = remap ? voices?.now(key) ?? null : null;
    /** Its line is read anew: not the same take at another place in the bank, or through the voice changer. */
    const reread = remap && !(sameReading(oldLines.get(key)!, linesByKey.get(key)!, wasSaid, nowSaid) && !cue.awaits && !said?.has(cue));
    if (reread) {
      const waiting = isWaiting(cue) && cue.awaits.line === key ? cue.awaits : null;
      let at: Stretch | null = said?.get(cue) ?? null;
      // Its place on the last take was only a guess: which words it says is what counts.
      if (!at && nowSaid && waiting?.of === nowSaid.words.length) at = stretchOf(nowSaid.words, ...waiting.words);
      if (!at && nowSaid && wasSaid && !waiting) at = carryStretch(wasSaid, nowSaid, l0, l1);
      if (at) {
        [l0, l1] = [at.from, at.to];
        heardTo = at.heardTo;
        lead = 0;
        tail = 0;
      } else {
        const words = waiting ? waiting.words : wasSaid && wordsWithin(wasSaid.words, l0, l1);
        if (words && voices && !nowSaid) awaits = { line: key, hash: linesByKey.get(key)!.hash, words, of: waiting?.of ?? wasSaid!.words.length, start: 0, end: 0 };
        l0 = carry(key, l0);
        l1 = carry(key, l1);
      }
    }

    // Its stretch of the line in the new parts. A part that plays the same line time again (a duplicate) is skipped.
    const taken: SyncEditPart[] = [];
    const candidates = [...(now.get(key) ?? [])].sort((a, b) => Number(oldIds.has(b.id)) - Number(oldIds.has(a.id)) || a.start - b.start);
    for (const p of candidates) if (!taken.some((q) => p.from < q.to - EPS && q.from < p.to - EPS)) taken.push(p);
    let pieces: Piece[] = taken
      .map((p) => {
        const lo = Math.max(l0, p.from);
        const hi = Math.min(l1, p.to);
        return hi - lo > EPS ? { id: p.id, t0: partTime(p, lo), t1: partTime(p, hi), l0: lo, l1: hi, fresh: !remap && !oldIds.has(p.id) } : null;
      })
      .filter((piece): piece is Piece => piece !== null)
      .sort((a, b) => a.l0 - b.l0);
    // Shown on to the next caption's word: that word's own piece, somewhere else, is not its.
    pieces = withoutHeld(pieces, heardTo);
    if (pieces.length === 0) {
      // Gone from the line itself: a copy that still plays it, with no caption yet, takes it.
      const old = oldLines.get(key)!;
      for (const [copyKey, line] of linesByKey) {
        if (nowLayout.copyOf.get(copyKey) !== key || line.bankStart !== old.bankStart || line.length !== old.length || keys.includes(copyKey)) continue;
        const [p] = now.get(copyKey)!;
        const lo = Math.max(heard0, p.from);
        const hi = Math.min(heard1, p.to);
        if (p.muted || hi - lo <= (heard1 - heard0) / 2) continue;
        pieces = [{ id: p.id, t0: partTime(p, lo), t1: partTime(p, hi), l0: lo, l1: hi, fresh: false }];
        key = copyKey;
        break;
      }
    }
    // Its audio is gone: the line was removed, or trimmed past it.
    if (pieces.length === 0) continue;

    // A part that was not under it before starts a caption of its own: the line was cut there.
    // So does a gap that opened between two of its pieces: one of them was moved away from the other.
    const oldTime = (l: number) => {
      const p = over.find((q) => q.from - EPS <= l && l <= q.to + EPS);
      return p ? partTime(p, l) : null;
    };
    let groups: Piece[][] = [];
    for (const piece of pieces) {
      const prev = groups[groups.length - 1]?.[groups[groups.length - 1].length - 1];
      const wasAt = prev ? [oldTime(prev.l1), oldTime(piece.l0)] : null;
      const pulled = Boolean(!remap && prev && wasAt && wasAt[0] !== null && wasAt[1] !== null && piece.t0 - prev.t1 > wasAt[1] - wasAt[0] + APART);
      if (groups.length === 0 || piece.fresh || pulled) groups.push([piece]);
      else groups[groups.length - 1].push(piece);
    }
    // A bit that only grazed the other piece (a caption starting a moment before a cut) does not keep it: it goes with the rest.
    if (groups.length > 1) {
      const weightOf = (g: Piece[]) => g.reduce((sum, piece) => sum + (piece.l1 - piece.l0), 0);
      const whole = groups.reduce((sum, g) => sum + weightOf(g), 0);
      const kept = groups.filter((g) => !(weightOf(g) < GRAZE_S && weightOf(g) < GRAZE_SHARE * whole));
      if (kept.length > 0 && kept.length < groups.length) {
        // The time it showed before or after its audio belonged to the bit let go.
        if (kept[0] !== groups[0]) lead = 0;
        if (kept[kept.length - 1] !== groups[groups.length - 1]) tail = 0;
        groups = kept;
      }
    }
    const words = tokens(cue.text);
    const cut = groups.length > 1 && words.length >= groups.length;
    // Too few words to share out: it goes whole with its biggest piece, never stretched over a gap.
    const biggest = groups.reduce((best, g) => (g.reduce((s, p) => s + p.l1 - p.l0, 0) > best.reduce((s, p) => s + p.l1 - p.l0, 0) ? g : best), groups[0]);
    if (!cut && groups.length > 1) {
      if (biggest !== groups[0]) lead = 0;
      if (biggest !== groups[groups.length - 1]) tail = 0;
    }
    const parts = cut ? groups : groups.length > 1 ? [biggest] : [groups.flat()];
    const weights = parts.map((g) => g.reduce((sum, piece) => sum + (piece.l1 - piece.l0), 0));
    const shares = cut ? wordShares(words, parts, voices?.now(key) ?? null, l0, l1) : null;
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let used = 0;
    let share = 0;
    parts.forEach((group, n) => {
      const last = n === parts.length - 1;
      let text = cue.text;
      if (cut) {
        share += weights[n];
        // Each piece gets words by its share of the line, at least one, leaving one for every piece after it.
        const upTo = shares ? shares[n] : last ? words.length : Math.min(words.length - (parts.length - 1 - n), Math.max(used + 1, Math.round((share / total) * words.length)));
        text = wrap(words.slice(used, upTo).join(' '), limits);
        used = upTo;
      }
      const start = Math.min(...group.map((piece) => piece.t0)) - (n === 0 ? lead : 0);
      const end = Math.max(...group.map((piece) => piece.t1)) + (last ? tail : 0);
      const { auto: _auto, words: _words, awaits: _awaits, ...kept } = cue;
      // Where it belongs on the voice holds for the line's take and the caption's start: not for new audio or a later piece.
      const placedCue = cut ? { ...kept, start: Math.max(0, start), end, text } : { ...cue, start: Math.max(0, start), end };
      if (placedCue.voice && (remap || (cut && n > 0))) delete placedCue.voice;
      if (remap) delete (placedCue as EditedSubtitle).awaits;
      // A new take says its words at other times: where it was trimmed to was for the old one.
      if (reread && placedCue.placed) {
        delete placedCue.placed;
        delete placedCue.endHeld;
      }
      if (awaits) (placedCue as EditedSubtitle).awaits = awaits;
      placed.push({
        cue: placedCue,
        key,
        l0: Math.min(...group.map((piece) => piece.l0)),
        l1: Math.max(...group.map((piece) => piece.l1)),
        heard: end - (last ? tail : 0),
        was: cue,
      });
    });
  }

  // Two captions of one line meeting where a cut was and is no more: the parts were joined, so the captions are too.
  placed.sort((a, b) => a.cue.start - b.cue.start);
  const out: Placed[] = [];
  for (const item of placed) {
    const prev = out[out.length - 1];
    if (prev && item.key !== null && !remapped.has(item.key) && prev.key === item.key && Math.abs(prev.l1 - item.l0) < MEET) {
      const at = (prev.l1 + item.l0) / 2;
      if (!playsThrough(was.get(item.key) ?? [], at) && playsThrough(now.get(item.key) ?? [], at)) {
        const a = prev.cue;
        const b = item.cue;
        out[out.length - 1] = {
          cue: {
            ...a,
            start: Math.min(a.start, b.start),
            end: Math.max(a.end, b.end),
            // One word cut in two is said by both halves.
            text: a.twin && b.twin && a.text === b.text ? a.text : wrap(`${a.text} ${b.text}`, limits),
            ...(a.estimated || b.estimated ? { estimated: true } : {}),
          },
          key: item.key,
          l0: prev.l0,
          l1: item.l1,
          was: b,
        };
        delete out[out.length - 1].cue.auto;
        delete out[out.length - 1].cue.words;
        continue;
      }
    }
    // Time a caption was held after its audio gives way to the next one, unless they were laid over each other before.
    if (prev && prev.heard !== undefined && prev.heard <= item.cue.start + EPS && prev.cue.end > item.cue.start && prev.was.end <= item.was.start + EPS) prev.cue = { ...prev.cue, end: item.cue.start };
    out.push(item);
  }
  // A guess goes along with its line: it is still where the app put it, not moved by hand.
  const next = out.map(({ cue, was }) => {
    if (!cue.awaits || (cue.awaits === was.awaits && !isWaiting(was))) return cue;
    if (cue.awaits.start === cue.start && cue.awaits.end === cue.end) return cue;
    return { ...cue, awaits: { ...cue.awaits, start: cue.start, end: cue.end } };
  });
  return JSON.stringify(next) === JSON.stringify(captions) ? null : next;
};

/*
 * Link off: the dub and its captions move on their own. A caption moved away
 * from its voice (or left where it was when its line moved) keeps where it
 * belongs: its line and the second of the line's take it starts on. How far
 * it is from there now is shown on it, and it can be put back.
 */

export type VoiceAnchor = NonNullable<EditedSubtitle['voice']>;

/** Where on the dub `cue` belongs as it sits now: the line it covers most, and the second of its take under its start. */
export const voiceAnchor = (cue: EditedSubtitle, bank: SyncBank, edits: SyncEdits | null | undefined): VoiceAnchor | null => {
  const layout = layoutOf(bank, edits);
  let key: string | null = null;
  let most = 0;
  for (const [k, parts] of layout) {
    const covered = parts.reduce((sum, p) => sum + Math.max(0, Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start)), 0);
    if (covered > most + EPS) {
      most = covered;
      key = k;
    }
  }
  const line = key ? bank.lines.find((l) => l.key === key) : null;
  if (!key || !line) return null;
  const parts = (layout.get(key) ?? []).filter((p) => !p.muted);
  if (parts.length === 0) return null;
  // The part under its start, or the nearest one when it starts in a gap.
  const distance = (p: SyncEditPart) => (cue.start < p.start ? p.start - cue.start : cue.start > partEnd(p) ? cue.start - partEnd(p) : 0);
  const part = parts.reduce((best, p) => (distance(p) < distance(best) ? p : best), parts[0]);
  const at = lineTime(part, Math.min(Math.max(cue.start, part.start), partEnd(part)));
  return { line: key, at: Math.round(at * 1000) / 1000, hash: line.hash };
};

/** Where `voice` is heard on the timeline now; null when that take is gone or no part plays that second any more. */
export const voiceStart = (voice: VoiceAnchor, bank: SyncBank, edits: SyncEdits | null | undefined): number | null => {
  const line = bank.lines.find((l) => l.key === voice.line);
  if (!line || line.hash !== voice.hash) return null;
  const part = partsOf(edits, line, bank.sampleRate).find((p) => !p.copy && p.from - MEET <= voice.at && voice.at <= p.to + MEET);
  return part ? partTime(part, Math.min(Math.max(voice.at, part.from), part.to)) : null;
};

/** Seconds a caption is off its voice (later +, earlier −), or null when it is on it or that is not known. */
export const voiceOffset = (cue: EditedSubtitle, bank: SyncBank | null | undefined, edits: SyncEdits | null | undefined): number | null => {
  if (!cue.voice || !bank) return null;
  const at = voiceStart(cue.voice, bank, edits);
  if (at === null) return null;
  const off = cue.start - at;
  return Math.abs(off) < 0.005 ? null : off;
};

/** The captions at `indices` with where they belong kept, as they sit on `edits` now (one already kept stays). */
export const anchorCaptions = (cues: EditedSubtitle[], indices: Iterable<number>, bank: SyncBank, edits: SyncEdits | null | undefined): EditedSubtitle[] => {
  const out = [...cues];
  for (const n of indices) {
    const cue = out[n];
    if (!cue || cue.voice) continue;
    const voice = voiceAnchor(cue, bank, edits);
    if (voice) out[n] = { ...cue, voice };
  }
  return out;
};

/** The caption put back on its voice, its length kept; null when where that is is not known. */
export const backOnVoice = (cue: EditedSubtitle, bank: SyncBank, edits: SyncEdits | null | undefined): EditedSubtitle | null => {
  if (!cue.voice) return null;
  const at = voiceStart(cue.voice, bank, edits);
  if (at === null) return null;
  const { voice: _voice, placed: _placed, ...rest } = cue;
  const round = (t: number) => Math.round(t * 1000) / 1000;
  return { ...rest, start: round(at), end: round(at + (cue.end - cue.start)) };
};

/** Indices of the captions over lines whose parts are not where they were: what a change of the dub would carry with Link on. */
export const captionsOverChangedLines = (cues: EditedSubtitle[], bank: SyncBank, before: SyncEdits | null | undefined, after: SyncEdits | null | undefined): number[] => {
  const was = layoutWithCopies(bank, before).parts;
  const now = layoutWithCopies(bank, after).parts;
  const changed = [...was.keys()].filter((key) => JSON.stringify(was.get(key)) !== JSON.stringify(now.get(key)));
  const out: number[] = [];
  cues.forEach((cue, n) => {
    if (changed.some((key) => (was.get(key) ?? []).some((p) => Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start) > EPS))) out.push(n);
  });
  return out;
};

/**
 * The captions put on their words, now that their lines' words are timed:
 * those a new take left where they were guessed to be (`awaits`). One moved
 * by hand since stays where it was put. Null when nothing changed.
 */
export const settleCaptions = (cues: EditedSubtitle[], bank: SyncBank, edits: SyncEdits | null | undefined, now: LineVoices): EditedSubtitle[] | null => {
  if (!cues.some((cue) => cue.awaits)) return null;
  let changed = false;
  const out = cues.map((cue) => {
    if (!cue.awaits) return cue;
    const { awaits, ...rest } = cue;
    const line = bank.lines.find((l) => l.key === awaits.line);
    const said = isWaiting(cue) && line?.hash === awaits.hash ? now(awaits.line) : undefined;
    if (said === null) return cue;
    changed = true;
    if (!said || !line || said.words.length !== awaits.of) return rest;
    const at = stretchOf(said.words, ...awaits.words);
    const pieces = withoutHeld(
      partsOf(edits, line, bank.sampleRate)
        .filter((p) => !p.copy)
        .map((p) => ({ p, l0: Math.max(at.from, p.from), l1: Math.min(at.to, p.to) }))
        .filter(({ l0, l1 }) => l1 - l0 > EPS),
      at.heardTo
    );
    if (pieces.length === 0) return rest;
    return { ...rest, start: Math.max(0, Math.min(...pieces.map(({ p, l0 }) => partTime(p, l0)))), end: Math.max(...pieces.map(({ p, l1 }) => partTime(p, l1))) };
  });
  return changed ? out.sort((a, b) => a.start - b.start) : null;
};

/** Where captions are said in a line's new take, by the caption itself. */
export type CaptionTimes = Map<EditedSubtitle, Stretch>;

/**
 * The captions of line `key` once it is said in other words (a retake, or a
 * copy retaken): `from` is what it said, `to` what it says now. Only the words
 * that changed change (services/reword.ts); words, line breaks and looks done
 * by hand elsewhere stay. A caption left without words goes, its time to the
 * one beside it; one that no longer fits its lines is cut in two. `said`, the
 * new take's words in seconds into it, tells where each caption is said now
 * (`times`, for followDubEdits). Null when no caption's words change.
 */
export const rewordCaptions = (
  captions: EditedSubtitle[],
  bank: SyncBank,
  edits: SyncEdits | null | undefined,
  key: string,
  { from, to, said }: { from: string; to: string; said?: { start: number; end: number }[] | null },
  limits: CaptionLimits & { punctuation?: boolean }
): { cues: EditedSubtitle[]; times: CaptionTimes | null } | null => {
  const layout = layoutWithCopies(bank, edits);
  let onCopy = false;
  // In the order the line says them, wherever its pieces are on the timeline.
  const mine = captions
    .flatMap((cue) => {
      const under = lineUnder(cue, layout);
      if (!under || (under !== key && layout.copyOf.get(under) !== key)) return [];
      onCopy ||= under !== key;
      const part = layout.parts.get(under)!.find((p) => cue.start < partEnd(p) && cue.end > p.start)!;
      return [{ cue, at: lineTime(part, Math.max(cue.start, part.start)) }];
    })
    .sort((a, b) => a.at - b.at)
    .map(({ cue }) => cue);
  if (mine.length === 0) return null;
  const mark = (word: string) => (limits.punctuation === false ? stripPunctuation(stripSubtitleEllipses(word)) : stripSubtitleEllipses(word));
  const texts = rewordTexts(mine.map((cue) => cue.text), from, to, mark);
  if (texts.every((text, n) => text === mine[n].text)) return null;
  const autos = rewordTexts(mine.map((cue) => cue.auto ?? ''), from, to, mark);

  const room = limits.maxChars * limits.maxLines + limits.maxLines - 1;
  const fits = (text: string) => vlen(text.replace(/\s+/g, ' ').trim()) <= room;
  const split = (cue: EditedSubtitle): EditedSubtitle[] => {
    const words = tokens(cue.text);
    if (fits(cue.text) || words.length < 2) return [cue];
    const half = vlen(words.join(' ')) / 2;
    let left = 1;
    while (left < words.length - 1 && vlen(words.slice(0, left).join(' ')) < half) left++;
    const cut = splitSubtitle(cue, left, { ...limits, maxCps: 0 }, []);
    if (!cut) return [cue];
    const { motion, look, chunk, off } = cue;
    const own = { ...(off && { off }), ...(motion && { motion }), ...(look && { look }), ...(chunk && { chunk }) };
    return [...split({ ...own, ...cut.first }), ...split({ ...own, ...cut.second })];
  };
  const line: EditedSubtitle[] = [];
  /** Time of a caption that went, for the next one when none before it took it. */
  let freed: number | null = null;
  mine.forEach((cue, n) => {
    if (!texts[n].trim()) {
      const prev = line[line.length - 1];
      if (prev && Math.abs(cue.start - prev.end) <= GRAZE_S) line[line.length - 1] = { ...prev, end: Math.max(prev.end, cue.end) };
      else freed ??= cue.start;
      return;
    }
    const start = freed !== null && cue.start - freed < cue.end - cue.start + GRAZE_S ? Math.min(freed, cue.start) : cue.start;
    freed = null;
    if (texts[n] === cue.text) {
      line.push(start === cue.start ? cue : { ...cue, start });
      return;
    }
    const { words, auto, ...rest } = cue;
    const text = wrap(texts[n], limits);
    const next: EditedSubtitle = {
      ...rest,
      start,
      text,
      ...(words && tokens(text).length === tokens(cue.text).length && { words }),
      ...(auto !== undefined && { auto: auto === cue.text ? text : autos[n] }),
    };
    line.push(...(fits(cue.text) ? split(next) : [next]));
  });

  // Where each is said in the new take: its words, one for one with the take's.
  let times: CaptionTimes | null = null;
  const spoken = line.map((cue) => tokens(cue.text).filter((word) => /[\p{L}\p{N}]/u.test(word)).length);
  if (said && !onCopy && spoken.every((count) => count > 0) && spoken.reduce((a, b) => a + b, 0) === said.length) {
    times = new Map();
    let w = 0;
    for (const [n, cue] of line.entries()) {
      times.set(cue, stretchOf(said, w, w + spoken[n] - 1));
      w += spoken[n];
    }
  }
  const gone = new Set(mine);
  return { cues: [...captions.filter((cue) => !gone.has(cue)), ...line].sort((a, b) => a.start - b.start), times };
};

/** True when the captions differ in more than their times: a cut, a join, or one gone. */
export const captionsReshaped = (a: EditedSubtitle[], b: EditedSubtitle[]) =>
  a.length !== b.length || a.some((cue, n) => cue.text !== b[n].text);

/**
 * The hand-edited synced subtitles moved with a change to the dub: the
 * `subtitleEdits` to save with it, or null when they stay as they are (no
 * hand-edited list, no dub before or after, or nothing about them changed).
 */
export const followCaptionEdits = <E extends { cues: EditedSubtitle[] }>(
  subtitleEdits: Record<string, E> | null | undefined,
  key: string,
  before: { bank: SyncBank | null | undefined; edits: SyncEdits | null | undefined },
  after: { bank: SyncBank | null | undefined; edits: SyncEdits | null | undefined },
  limits: CaptionLimits,
  said?: CaptionTimes | null,
  voices?: VoicesOver | null
) => {
  const edit = subtitleEdits?.[key];
  if (!edit?.cues?.length || !before.bank || !after.bank) return null;
  const cues = followDubEdits(edit.cues, before.bank, before.edits, after.edits, limits, after.bank, said, voices);
  return cues ? ({ ...subtitleEdits, [key]: { ...edit, cues } } as Record<string, E>) : null;
};
