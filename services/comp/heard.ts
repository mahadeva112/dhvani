/**
 * What is heard over a comp, and the layers that follow it: one that beats
 * with the music, one that comes in on a word. The levels and beats are kept
 * in the comp (Comp.heard), so an MP4 or another computer draws the same with
 * no sound at hand; they are worked out again from the project's own sound
 * whenever the comp, the dub or the music moves (tuneTexts).
 */
import type { Comp, Cue, Heard, Key, Layer, Moves } from './model.ts';
import { audioKeys, beatsOf } from './media.ts';
import { heldTime } from './controls.ts';
import { computePeaks, type WaveAudio } from '../waveform.ts';

/** A word that is said, in seconds of the timeline: its line in the script and its place in the line. */
export interface SaidWordAt {
  line: string;
  word: number;
  text: string;
  start: number;
  end: number;
}
/** A piece of sound lying on the timeline: from `start` it plays `wave` from `offset` for `length` seconds. */
export interface SoundPiece {
  wave: WaveAudio;
  start: number;
  offset: number;
  length: number;
  gain?: number;
  /** How much quicker than its file it plays. */
  rate?: number;
}
/** What a project sounds like, for its comps. */
export interface ProjectSound {
  words: SaidWordAt[];
  music: SoundPiece[];
  voice: SoundPiece[];
}
export const HEARD_FPS = 30;
const LONGEST = 600;

// ---- Reading it at a moment --------------------------------------------------

const beatTimes = (keys: Key<number>[], fps: number) => beatsOf(keys, fps).filter((k) => k.v === 100).map((k) => Math.round(k.t * 1000) / 1000);
const tracks = new WeakMap<number[], number[]>();
/** What a comp hears: its own soundtrack for the music when it has one, else what the project gave it. */
export const heardOf = (comp: Pick<Comp, 'heard'> & Partial<Pick<Comp, 'soundtrack'>>): Heard | undefined => {
  const own = comp.soundtrack;
  if (!own?.levels.length) return comp.heard;
  let beats = tracks.get(own.levels);
  if (!beats) tracks.set(own.levels, (beats = beatTimes(own.levels.map((v, i) => ({ t: i / own.fps, v })), own.fps)));
  // One rate for all: the soundtrack's own, the voice read at its own by `voiceFps`.
  const voice = comp.heard?.voice;
  const step = (comp.heard?.fps ?? own.fps) / own.fps;
  return { fps: own.fps, music: own.levels, beats, ...(voice ? { voice: step === 1 ? voice : own.levels.map((_, i) => voice[Math.min(voice.length - 1, Math.round(i * step))]) } : {}) };
};

/** How strongly it is heard at comp second t, 0-1: a beat is full as it falls and dies away in `settle` seconds. */
export const heardAt = (h: Heard | undefined, what: Moves['to'], t: number, settle = 0.35): number => {
  if (!h) return 0;
  if (what === 'beat') {
    const list = h.beats;
    if (!list?.length || t < list[0] - 0.02) return 0;
    let lo = 0;
    let hi = list.length;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (list[m] <= t + 0.02) lo = m;
      else hi = m;
    }
    return Math.exp((-2.2 * Math.max(0, t - list[lo])) / Math.max(0.05, settle));
  }
  const list = h[what];
  if (!list?.length || t < 0) return 0;
  const x = t * h.fps;
  const i = Math.floor(x);
  if (i >= list.length) return 0;
  return (list[i] + ((list[i + 1] ?? 0) - list[i]) * (x - i)) / 100;
};

// ---- Measuring a stretch of the timeline -------------------------------------

/** How often a sound's kept peaks are looked at a second: enough for a beat, and an hour of it is read at once. */
const RATE = 600;
/** How loud it is between two seconds of the timeline, from the peaks every sound is kept with. */
const mixDown = (pieces: SoundPiece[], from: number, to: number): Float32Array | null => {
  const out = new Float32Array(Math.max(1, Math.ceil((to - from) * RATE)));
  let any = false;
  for (const p of pieces) {
    const a = Math.max(from, p.start);
    const b = Math.min(to, p.start + p.length);
    if (b <= a) continue;
    any = true;
    const { rate, levels } = computePeaks(p.wave);
    const { size, max, min } = levels[0];
    const last = Math.min(out.length, Math.round((b - from) * RATE));
    for (let i = Math.round((a - from) * RATE); i < last; i++) {
      const at = p.offset + (from + i / RATE - p.start) * (p.rate ?? 1);
      const first = Math.max(0, Math.floor((at * rate) / size));
      const end = Math.min(max.length, Math.max(first + 1, Math.floor(((at + 1 / RATE) * rate) / size)));
      let top = 0;
      for (let k = first; k < end; k++) top = Math.max(top, max[k], -min[k]);
      out[i] += (top / 32767) * (p.gain ?? 1);
    }
  }
  return any ? out : null;
};
const measured = new WeakMap<ProjectSound, Map<string, { levels: number[]; beats: number[] } | null>>();
/** Whether anything plays between two seconds of the timeline. */
export const soundUnder = (sound: ProjectSound, from: number, to: number) => [...sound.music, ...sound.voice].some((p) => p.start < to && p.start + p.length > from);
/** Loudness (0-100, thirty times a second) and beats between two seconds of the timeline; null when nothing sounds there. */
export const measure = (sound: ProjectSound, what: 'music' | 'voice', from: number, to: number): { levels: number[]; beats: number[] } | null => {
  const key = `${what} ${from.toFixed(3)} ${to.toFixed(3)}`;
  const had = measured.get(sound) ?? new Map();
  measured.set(sound, had);
  if (!had.has(key)) {
    const mono = mixDown(sound[what], from, to);
    const keys = mono && mono.some((x) => x > 0.002) ? audioKeys([mono], RATE, HEARD_FPS, to - from) : null;
    had.set(key, keys && { levels: keys.map((k) => k.v), beats: what === 'music' ? beatTimes(keys, HEARD_FPS) : [] });
  }
  return had.get(key)!;
};

// ---- Following it --------------------------------------------------------------

const bare = (s: string) => s.replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '').toLocaleLowerCase();
/** A word as a title shows it: without the comma or the full stop after it. */
export const shownWord = (s: string) => s.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '') || s.trim();
/**
 * The word a cue means. The very one it names, while the script still says it
 * there; else the same word nearest to it in its line; else, for a cue with no
 * line of its own, the first time it is said from `from` on (or at all).
 */
export const wordOf = (words: SaidWordAt[], cue: Cue, from = 0): SaidWordAt | null => {
  const text = bare(cue.text);
  if (!text) return null;
  if (cue.line !== undefined) {
    const line = words.filter((w) => w.line === cue.line);
    const there = line.find((w) => w.word === cue.word);
    if (there && bare(there.text) === text) return there;
    const same = line.filter((w) => bare(w.text) === text).sort((a, b) => Math.abs(a.word - (cue.word ?? 0)) - Math.abs(b.word - (cue.word ?? 0)))[0];
    // The line was reworded: the word standing in its place now.
    if (same || there) return same ?? there!;
    return null;
  }
  const all = words.filter((w) => bare(w.text) === text);
  const after = all.filter((w) => w.start >= from - 0.05);
  const pool = after.length ? after : all;
  return pool[Math.min(pool.length - 1, cue.word ?? 0)] ?? null;
};

const SAYS = /\b(beat|music|voice|audioLevel)\b/;
/** Which sounds a comp's layers listen to, in their settings and their expressions. */
const listens = (comp: Comp) => {
  const out = { music: false, voice: false };
  const read = (o: unknown): void => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'src' || k === 'frames') continue;
      if ((k === 'x' || k === 'amount') && typeof v === 'string' && SAYS.test(v)) {
        if (/\bvoice\b/.test(v)) out.voice = true;
        if (/\b(beat|music|audioLevel)\b/.test(v)) out.music = true;
      } else read(v);
    }
  };
  for (const c of [comp, ...Object.values(comp.assets ?? {})]) for (const l of c.layers) {
    if (l.moves) out[l.moves.to === 'voice' ? 'voice' : 'music'] = true;
    read(l);
  }
  return out;
};
const linked = new WeakMap<Comp, boolean>();
/** Whether anything in the comp follows a sound or a word. */
export const followsSound = (comp: Comp): boolean => {
  let v = linked.get(comp);
  if (v === undefined) {
    const { music, voice } = listens(comp);
    linked.set(comp, (v = music || voice || comp.layers.some((l) => l.cue)));
  }
  return v;
};

/** A layer moved to come in at `at`: its keys go with it, and its end when it has one of its own. */
export const comesInAt = (l: Layer, at: number, duration: number): Layer => {
  const by = at - (l.in ?? 0);
  if (Math.abs(by) < 1e-4) return l;
  const out = l.out === undefined || l.out >= duration - 1e-6 ? l.out : Math.min(duration, l.out + by);
  return { ...l, in: round(at), start: round((l.start ?? 0) + by), ...(out === undefined ? {} : { out: round(out) }) };
};
const round = (x: number) => Math.round(x * 10000) / 10000;

/**
 * The comp with its layers where their words are said now and the levels of
 * what it listens to, lying on the timeline from `at` for `length` seconds.
 * The same comp when nothing has changed. A word nobody says any more leaves
 * its layer where it was; `lost` gets those.
 */
export const tuneComp = (comp: Comp, at: number, length: number, sound: ProjectSound, lost?: string[]): Comp => {
  if (!followsSound(comp)) return comp;
  let next = comp;
  const layers = comp.layers.map((l) => {
    if (!l.cue) return l;
    const w = wordOf(sound.words, l.cue, at);
    if (!w) {
      if (sound.words.length) lost?.push(l.cue.text);
      return l;
    }
    const cue: Cue = { ...l.cue, line: w.line, word: w.word, text: w.text };
    const ms = Math.max(0, (w.start - at - (l.cue.lead ?? 0)) * 1000);
    const when = Math.min(comp.duration, Math.round((heldTime(comp, ms, length * 1000) / 1000) * comp.fps) / comp.fps);
    let moved = comesInAt(l, when, comp.duration);
    const says = shownWord(w.text);
    if (cue.show && l.text && l.text.text !== says) moved = { ...moved, text: { ...l.text, text: says } };
    const same = cue.line === l.cue.line && cue.word === l.cue.word && cue.text === l.cue.text;
    return moved === l && same ? l : { ...moved, cue: same ? l.cue : cue };
  });
  if (layers.some((l, n) => l !== comp.layers[n])) next = { ...next, layers };
  const needs = listens(comp);
  if (needs.music || needs.voice) {
    const to = at + Math.min(LONGEST, Math.max(0.1, Math.min(comp.duration, comp.fixedEnds ? comp.duration : length)));
    // A sound not here now (its file still loading, taken off) leaves what was measured before.
    const music = needs.music && !comp.soundtrack && sound.music.length ? measure(sound, 'music', at, to) : undefined;
    const voice = needs.voice && sound.voice.length ? measure(sound, 'voice', at, to) : undefined;
    const old = comp.heard;
    const heard: Heard = {
      fps: HEARD_FPS,
      ...(music === undefined ? { music: old?.music, beats: old?.beats } : music ? { music: music.levels, beats: music.beats } : {}),
      ...(voice === undefined ? { voice: old?.voice } : voice ? { voice: voice.levels } : {}),
    };
    if (!needs.music) delete heard.music, delete heard.beats;
    if (!needs.voice) delete heard.voice;
    for (const k of ['music', 'voice', 'beats'] as const) if (!heard[k]?.length) delete heard[k];
    const same = (a?: number[], b?: number[]) => a === b || (Boolean(a && b) && a!.length === b!.length && a!.every((x, i) => x === b![i]));
    const empty = !heard.music && !heard.voice && !heard.beats;
    if (empty ? Boolean(old) : !(old && old.fps === heard.fps && same(old.music, heard.music) && same(old.voice, heard.voice) && same(old.beats, heard.beats))) next = { ...next, heard: empty ? undefined : heard };
  }
  return next;
};

interface Carries {
  start: number;
  end: number;
  comp?: Comp;
}
/** Every text whose comp follows the sound, tuned to it; the very same list when nothing moved. */
export const tuneTexts = <T extends Carries>(texts: T[], sound: ProjectSound | null): T[] => {
  if (!sound || !texts.some((t) => t.comp && followsSound(t.comp))) return texts;
  let changed = false;
  const out = texts.map((t) => {
    const comp = t.comp ? tuneComp(t.comp, t.start, t.end - t.start, sound) : undefined;
    if (comp === t.comp) return t;
    changed = true;
    return { ...t, comp };
  });
  return changed ? out : texts;
};
