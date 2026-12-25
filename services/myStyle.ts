import { FONT_KINDS, faceFor, facesFor, type FontKind } from './fontKinds.ts';
import { TEXT_EFFECTS, TEXT_INS, normalizeTextItems, type TextItem, type TextWordLook } from './textOverlay.ts';
import { transitionKind, withTransition, type TransitionKind, type VideoInsert } from './videoEdit.ts';
import type { VideoLook } from './videoLooks.ts';

/*
 * My style: how the user makes a film, learned from what they change in one
 * the app drafted (Story). The draft and what was kept are laid side by side;
 * the same change made again and again is a habit, offered to be remembered
 * ("Learned from this video"), and only what the user says yes to is used, in
 * the next draft. A change made once is shown, never learned.
 *
 * Kept on this computer like the other presets, and shared the same way (a
 * .dhvanipreset file). Nothing here uses a model or costs anything.
 */

export type TraitKey = 'place' | 'size' | 'font' | 'color' | 'key' | 'motion' | 'finish' | 'noAi' | 'pace' | 'cut' | 'look';
export const TRAIT_GROUPS: { label: string; keys: TraitKey[] }[] = [
  { label: 'Super text', keys: ['place', 'size', 'font', 'color', 'key', 'motion', 'finish', 'noAi'] },
  { label: 'Cutting', keys: ['pace', 'cut'] },
  { label: 'Colour', keys: ['look'] },
];
const TRAIT_KEYS = new Set<string>(TRAIT_GROUPS.flatMap((g) => g.keys));

export interface Trait {
  id: string;
  /** What a list of presets calls it. */
  name: string;
  key: TraitKey;
  /** What it is about ("Key word"), and what it is ("Yellow, big, on its own line"). */
  label: string;
  show: string;
  value: unknown;
  on: boolean;
  /** The film it was learned from, and when. */
  from: string;
  at: number;
}
/** The traits in use, one for each thing. */
export type Style = Partial<Record<TraitKey, unknown>>;

/* ---------- keeping it ---------- */

export const MY_STYLE_KEY = 'dhvani.myStyle.v1';
export const MY_STYLE_EVENT = 'dhvani:my-style';

export const isTrait = (t: unknown): t is Trait => {
  const x = t as Partial<Trait> | null;
  return Boolean(x && typeof x === 'object' && typeof x.id === 'string' && typeof x.name === 'string' && TRAIT_KEYS.has(String(x.key)) && typeof x.label === 'string' && typeof x.show === 'string' && x.value !== undefined && x.value !== null);
};

/** Of two kept for the same thing (one came in a colleague's file), only the first that is on is used. */
export const oneOfEach = (traits: Trait[]): Trait[] => {
  const seen = new Set<string>();
  return traits.map((t) => {
    if (!t.on) return t;
    if (seen.has(t.key)) return { ...t, on: false };
    seen.add(t.key);
    return t;
  });
};

export const loadMyStyle = (): Trait[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(MY_STYLE_KEY) || '[]');
    return Array.isArray(raw) ? oneOfEach(raw.filter(isTrait).map((t) => ({ ...t, on: t.on !== false, from: String(t.from ?? ''), at: Number(t.at) || 0 }))) : [];
  } catch {
    return [];
  }
};

export const storeMyStyle = (traits: Trait[]) => {
  try {
    localStorage.setItem(MY_STYLE_KEY, JSON.stringify(traits));
  } catch {
    // Kept for this window only.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MY_STYLE_EVENT));
};

export const styleOf = (traits: Trait[]): Style => Object.fromEntries(oneOfEach(traits).filter((t) => t.on).map((t) => [t.key, t.value]));

/** Turned on or off; on, another kept for the same thing goes off. */
export const withTrait = (traits: Trait[], id: string, on: boolean): Trait[] => {
  const it = traits.find((t) => t.id === id);
  return it ? traits.map((t) => (t.id === id ? { ...t, on } : on && t.key === it.key ? { ...t, on: false } : t)) : traits;
};

/* ---------- a text's place, on any picture ---------- */

/** A text's box, in shares of the picture. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Place {
  h: 'left' | 'center' | 'right';
  v: 'top' | 'middle' | 'bottom';
  /** From that side of the picture to the text (from its middle to the picture's for center and middle), in shares of it. */
  mx: number;
  my: number;
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Where a text is: by the side of the picture it keeps to, so a longer one lands there too. */
export const placeOf = (box: Box): Place => {
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const [left, right] = [box.x, 1 - box.x - box.w];
  const h = Math.abs(cx - 0.5) < 0.05 ? 'center' : left < right ? 'left' : 'right';
  const v = Math.abs(cy - 0.5) < 0.12 ? 'middle' : cy < 0.5 ? 'top' : 'bottom';
  return { h, v, mx: r2(h === 'left' ? left : h === 'right' ? right : cx - 0.5), my: r2(v === 'top' ? box.y : v === 'bottom' ? 1 - box.y - box.h : cy - 0.5) };
};

/** A text put at a place: its lines set to that side too. `box`: its size now. */
export const putAt = (item: TextItem, place: Place, box: Pick<Box, 'w' | 'h'>): TextItem => {
  const inside = (c: number, size: number) => Math.min(Math.max(c, Math.min(0.5, size / 2 + 0.01)), Math.max(0.5, 1 - size / 2 - 0.01));
  const x = place.h === 'left' ? place.mx + box.w / 2 : place.h === 'right' ? 1 - place.mx - box.w / 2 : 0.5 + place.mx;
  const y = place.v === 'top' ? place.my + box.h / 2 : place.v === 'bottom' ? 1 - place.my - box.h / 2 : 0.5 + place.my;
  return { ...item, x: inside(x, box.w), y: inside(y, box.h), shade: { ...item.shade, align: place.h } };
};
/** A text changed in size or lines, held to the side of the picture it was at. */
export const heldAt = (was: TextItem, now: TextItem, measure: (item: TextItem) => Pick<Box, 'w' | 'h'>): TextItem => {
  const { w, h } = measure(was);
  const place = placeOf({ x: was.x - w / 2, y: was.y - h / 2, w, h });
  const align = now.shade?.align;
  const next = putAt(now, place, measure(now));
  return align || place.h !== 'center' ? next : { ...next, shade: now.shade };
};
export const placeName = (p: Place) => {
  const v = p.v === 'top' ? 'Upper' : p.v === 'bottom' ? 'Lower' : 'Middle';
  if (p.h === 'center') return p.v === 'middle' ? 'Middle' : p.v === 'top' ? 'Top' : 'Bottom';
  return `${v} ${p.h}`;
};

/* ---------- the key word ---------- */

/** How the word that carries a text stands out from the rest of it. */
export interface KeyLook {
  look: TextWordLook;
  /** On a line of its own. */
  own: boolean;
}

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);
/** Where `key`'s words are among a text's words, as [first, last]. */
export const keySpan = (text: string, key: string): [number, number] | null => {
  const [words, want] = [wordsOf(text), wordsOf(key)];
  if (!want.length || want.length >= words.length) return null;
  for (let i = 0; i + want.length <= words.length; i++) if (want.every((w, k) => words[i + k] === w)) return [i, i + want.length - 1];
  return null;
};

/** Words in lines of about `perLine` letters, as even as they come. */
const balanced = (words: string[], perLine: number): string[] => {
  const length = words.join(' ').length;
  const lines = Math.max(1, Math.ceil(length / Math.max(6, perLine)));
  const each = length / lines;
  const out: string[] = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last !== undefined && (last.length + w.length / 2 < each || out.length === lines)) out[out.length - 1] = `${last} ${w}`;
    else out.push(w);
  }
  return out;
};

/** The same words laid in lines, the key word on its own line when it is to be, and looking as it should. */
export const withKey = (item: TextItem, key: string, look: KeyLook | null, perLine: number): TextItem => {
  const words = wordsOf(item.text);
  const at = keySpan(item.text, key);
  const lines = at && look?.own ? [words.slice(0, at[0]), words.slice(at[0], at[1] + 1), words.slice(at[1] + 1)].filter((l) => l.length).flatMap((l) => balanced(l, perLine)) : balanced(words, perLine);
  const styled = at && look && Object.keys(look.look).length > 0 ? Object.fromEntries(words.flatMap((_, i) => (i >= at[0] && i <= at[1] ? [[String(i), { ...look.look }]] : []))) : undefined;
  return { ...item, text: lines.join('\n'), words: styled };
};

/** What of a word's look is its own way of standing out (not when it comes in). */
const lookOnly = ({ at: _at, in: _in, inSeconds: _s, keys: _k, ...look }: TextWordLook): TextWordLook => look;
export const keyLookOf = (item: TextItem): KeyLook => {
  const looks = Object.entries(item.words ?? {});
  const counted = new Map<string, number>();
  for (const [, l] of looks) {
    const s = JSON.stringify(lookOnly(l));
    if (s !== '{}') counted.set(s, (counted.get(s) ?? 0) + 1);
  }
  const top = [...counted].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!top) return { look: {}, own: false };
  const lit = new Set(looks.filter(([, l]) => JSON.stringify(lookOnly(l)) === top).map(([i]) => Number(i)));
  let n = 0;
  const own = item.text.split('\n').some((line) => {
    const ids = wordsOf(line).map(() => n++);
    return ids.length > 0 && ids.every((i) => lit.has(i));
  });
  return { look: JSON.parse(top) as TextWordLook, own: own && lit.size < wordsOf(item.text).length };
};

/* ---------- reading and putting on each trait ---------- */

const COLOURS: [string, string][] = [['#ffffff', 'White'], ['#000000', 'Black'], ['#ff3b30', 'Red'], ['#ff8a4c', 'Orange'], ['#ffd24a', 'Yellow'], ['#5fe39a', 'Green'], ['#7fd4ff', 'Sky blue'], ['#2f6bff', 'Blue'], ['#8b5cf6', 'Purple'], ['#f472b6', 'Pink'], ['#9ca3af', 'Grey'], ['#8a5a2b', 'Brown'], ['#d4af37', 'Gold']];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** A colour's plain name, by the nearest that has one. */
export const colourName = (hex: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const [r, g, b] = rgb(hex);
  return COLOURS.map(([h, name]) => ({ name, d: rgb(h).reduce((sum, v, i) => sum + (v - [r, g, b][i]) ** 2, 0) })).sort((x, y) => x.d - y.d)[0].name;
};

interface Font {
  kind: FontKind | null;
  font: string;
  bold: boolean;
  weight?: number;
}
const MOTION = ['animIn', 'animOut', 'loop', 'animSeconds', 'outSeconds', 'loopSpeed', 'preset', 'tune', 'build', 'amounts'] as const;
const motionOf = (t: TextItem) => JSON.parse(JSON.stringify(Object.fromEntries(MOTION.map((k) => [k, t[k]])))) as Partial<TextItem>;
/** The part of the fine look that is not the text's place, lines or weight. */
const finishOf = (t: TextItem) => {
  const { align: _a, lines: _l, maxWidth: _m, weight: _w, ...shade } = t.shade ?? {};
  return JSON.parse(JSON.stringify({ effect: t.effect, accent: t.effect === 'plain' ? undefined : t.accent, shade: Object.keys(shade).length ? shade : undefined, title: t.title === 'none' ? undefined : t.title, titleTune: t.titleTune, shapeSize: t.shapeSize })) as Partial<TextItem>;
};

/** A size says how big a text reads, not its share of the height: the same on a wide picture and a tall one. */
export const sizeFor = (size: number, aspect: number) => Math.round(size * (aspect / (16 / 9)) ** 0.3 * 2) / 2;
const plainSize = (size: number, aspect: number) => size / (aspect / (16 / 9)) ** 0.3;

/** About how many letters of a text `size` high go across a picture. */
export const lettersAcross = (size: number, aspect: number, share = 0.86) => Math.max(6, Math.floor((aspect * 100 * share) / (size * 0.52)));

type TextTrait = 'place' | 'size' | 'font' | 'color' | 'key' | 'motion' | 'finish';
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
interface TraitDef {
  label: string;
  read: (t: TextItem, box: Box, aspect: number) => unknown;
  same: (a: never, b: never) => boolean;
  show: (v: never) => string;
}
const LABEL = {
  place: 'Place', size: 'Text size', font: 'Font', color: 'Text colour', key: 'Key word', motion: 'Comes in', finish: 'Look', noAi: 'Where nobody speaks', pace: 'A picture stays', cut: 'Between pictures', look: 'Colour look',
} as const;
const TEXT_TRAITS: Record<TextTrait, TraitDef> = {
  place: {
    label: LABEL.place,
    read: (_t, box) => placeOf(box),
    same: (a: Place, b: Place) => a.h === b.h && a.v === b.v && Math.abs(a.mx - b.mx) <= 0.04 && Math.abs(a.my - b.my) <= 0.05,
    show: placeName,
  } as TraitDef,
  size: {
    label: LABEL.size,
    read: (t, _box, aspect) => Math.round(plainSize(t.size, aspect) * 2) / 2,
    same: (a: number, b: number) => Math.abs(a - b) <= 0.5,
    show: (v: number) => `${v} %`,
  } as TraitDef,
  font: {
    label: LABEL.font,
    read: (t): Font => ({ kind: facesFor(t.text).find((f) => f.font === t.font)?.kind ?? null, font: t.font, bold: t.bold, ...(t.shade?.weight && { weight: t.shade.weight }) }),
    same,
    show: (v: Font) => `${v.font}${v.bold ? ', bold' : ''}`,
  } as TraitDef,
  color: { label: LABEL.color, read: (t) => t.color.toLowerCase(), same, show: colourName } as TraitDef,
  key: {
    label: LABEL.key,
    read: keyLookOf,
    same,
    show: (v: KeyLook) => {
      const said = [v.look.color && colourName(v.look.color), v.look.scale && v.look.scale > 1.05 && 'big', v.look.scale && v.look.scale < 0.95 && 'small', v.look.effect && TEXT_EFFECTS.find((e) => e.id === v.look.effect)?.label.toLowerCase(), v.look.box && 'in a box', v.look.italic && 'slanted', v.own && 'on its own line'].filter(Boolean).join(', ');
      return said ? said[0].toUpperCase() + said.slice(1) : 'As the rest';
    },
  } as TraitDef,
  motion: {
    label: LABEL.motion,
    read: motionOf,
    same,
    show: (v: Partial<TextItem>) => (v.build?.in ? 'Your own animation' : v.preset ? 'A ready animation' : (TEXT_INS.find((m) => m.id === v.animIn)?.label ?? 'As set')),
  } as TraitDef,
  finish: {
    label: LABEL.finish,
    read: finishOf,
    same,
    show: (v: Partial<TextItem>) => [v.title ? 'Ready title' : (TEXT_EFFECTS.find((e) => e.id === v.effect)?.label ?? 'Plain'), v.shade && 'with its own finish'].filter(Boolean).join(', '),
  } as TraitDef,
};

/** The parts of the style that belong to a text put on one. Its place last: it needs the size the rest gives it. */
export const styleText = (item: TextItem, key: string, style: Style, aspect: number, measure: (item: TextItem) => Pick<Box, 'w' | 'h'>): TextItem => {
  let t: TextItem = { ...item };
  if (typeof style.size === 'number') t.size = sizeFor(style.size, aspect);
  const font = style.font as Font | undefined;
  if (font?.font) {
    // Another script than it was learned on: the same kind of face, in letters this text has.
    const own = facesFor(t.text).some((f) => f.font === font.font);
    t = { ...t, font: own || !font.kind || !FONT_KINDS.some((k) => k.id === font.kind) ? font.font : faceFor(font.kind, t.text).font, bold: font.bold !== false, ...(font.weight && { shade: { ...t.shade, weight: font.weight } }) };
  }
  if (typeof style.color === 'string') t.color = style.color;
  if (style.finish) t = { ...t, ...(style.finish as Partial<TextItem>), shade: { ...((style.finish as Partial<TextItem>).shade ?? {}), ...(t.shade?.weight && { weight: t.shade.weight }) } };
  if (style.motion) t = { ...t, preset: undefined, tune: undefined, build: undefined, amounts: undefined, ...(style.motion as Partial<TextItem>) };
  t = withKey(t, key, (style.key as KeyLook | undefined) ?? null, lettersAcross(t.size, aspect));
  // Out of a file or an old version: checked as a saved project's text is.
  t = normalizeTextItems([t])[0] ?? item;
  return style.place ? putAt(t, style.place as Place, measure(t)) : t;
};

/* ---------- seeing what the user changed ---------- */

/** A film as it was drafted or as it was kept. */
export interface FilmState {
  texts: { item: TextItem; box: Box }[];
  clips: Pick<VideoInsert, 'id' | 'length' | 'dissolve' | 'dip' | 'wipe'>[];
  looks: VideoLook[];
  seconds: number;
}
export interface Habit {
  key: TraitKey;
  label: string;
  show: string;
  was: string;
  value: unknown;
  /** "4 of 4 texts". */
  seen: string;
}
export interface Learned {
  habits: Habit[];
  /** Changed too few times to be a habit. */
  once: Pick<Habit, 'label' | 'show' | 'was' | 'seen'>[];
}

/** So many of `n` have to have changed alike: most of them, and never just one. */
const enough = (n: number) => Math.max(2, Math.ceil(n * 0.6));
const plural = (n: number, of: number, what: string) => `${n} of ${of} ${what}${of === 1 ? '' : 's'}`;

const TRANSITION_NAMES: Partial<Record<TransitionKind, string>> = { dissolve: 'Cross dissolve', black: 'Dip to black', white: 'Dip to white', whipLeft: 'Whip left', whipRight: 'Whip right', zoomBlur: 'Zoom blur', lightLeak: 'Light leak' };
const transitionName = (k: TransitionKind) => TRANSITION_NAMES[k] ?? `${k[0].toUpperCase()}${k.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()}`;

/** What the user did to a draft, sorted into habits and one-time changes. `ai`: the AI's own words offered, and how many of them were used. */
export const learnFrom = (draft: FilmState, kept: FilmState, aspect: number, ai: { offered: number; used: number } = { offered: 0, used: 0 }): Learned => {
  const habits: Habit[] = [];
  const once: Learned['once'] = [];
  const was = new Map(draft.texts.map((t) => [t.item.id, t]));
  const pairs = kept.texts.flatMap((now) => (was.has(now.item.id) ? [{ now, before: was.get(now.item.id)! }] : []));
  for (const [key, def] of Object.entries(TEXT_TRAITS) as [TextTrait, TraitDef][]) {
    const read = (t: FilmState['texts'][number]) => def.read(t.item, t.box, aspect) as never;
    const changed = pairs.map((p) => ({ to: read(p.now), from: read(p.before) })).filter((c) => !def.same(c.to, c.from));
    if (!changed.length) continue;
    // The change most of them share.
    const groups: (typeof changed)[] = [];
    for (const c of changed) {
      const g = groups.find((x) => def.same(x[0].to, c.to));
      if (g) g.push(c);
      else groups.push([c]);
    }
    const top = groups.sort((a, b) => b.length - a.length)[0];
    const row = { key, label: def.label, show: def.show(top[0].to), was: def.show(top[0].from), value: top[0].to as unknown, seen: plural(top.length, pairs.length, 'text') };
    // Moved because it is another size or has other lines, not by hand.
    if (row.show === row.was && key === 'place') continue;
    if (top.length >= enough(pairs.length)) habits.push(row);
    else once.push(row);
  }
  if (ai.offered > 0 && ai.used === 0) {
    const row = { key: 'noAi' as const, label: LABEL.noAi, show: 'No text', was: 'The AI offers one', value: true, seen: plural(ai.offered, ai.offered, 'text') };
    if (ai.offered > 1) habits.push(row);
    else once.push({ ...row, seen: '1 time' });
  }
  const average = (clips: FilmState['clips']) => (clips.length ? clips.reduce((n, c) => n + (c.length ?? 0), 0) / clips.length : 0);
  const [a, b] = [average(draft.clips), average(kept.clips)];
  const lengths = new Map(draft.clips.map((c) => [c.id, c.length ?? 0]));
  const recut = kept.clips.filter((c) => Math.abs((c.length ?? 0) - (lengths.get(c.id) ?? -9)) > 0.1).length;
  if (recut > 0 && Math.abs(b - a) > a * 0.1) {
    const value = Math.round(b * 10) / 10;
    const row = { key: 'pace' as const, label: LABEL.pace, show: `About ${value} s`, was: `${Math.round(a * 10) / 10} s`, value, seen: plural(recut, kept.clips.length, 'picture') };
    if (recut >= enough(kept.clips.length)) habits.push(row);
    else once.push(row);
  }
  const joins = kept.clips.slice(1);
  const counted = new Map<TransitionKind, VideoInsert[]>();
  for (const c of joins) {
    const kind = transitionKind(c);
    const before = draft.clips.find((d) => d.id === c.id);
    if (kind && (!before || transitionKind(before) !== kind)) counted.set(kind, [...(counted.get(kind) ?? []), c as VideoInsert]);
  }
  const cut = [...counted].sort((x, y) => y[1].length - x[1].length)[0];
  if (cut) {
    const seconds = Math.round((cut[1].reduce((n, c) => n + (c.dissolve ?? 0), 0) / cut[1].length) * 100) / 100;
    const row = { key: 'cut' as const, label: LABEL.cut, show: `${transitionName(cut[0])}, ${seconds} s`, was: 'Straight cut', value: { kind: cut[0], seconds }, seen: plural(cut[1].length, joins.length, 'cut') };
    if (cut[1].length >= enough(joins.length)) habits.push(row);
    else once.push(row);
  }
  const over = kept.looks.find((l) => l.end - l.start > kept.seconds * 0.8);
  if (over && !draft.looks.some((l) => l.look === over.look && same(l.grade, over.grade))) {
    const { id: _id, start: _s, end: _e, versions: _v, version: _n, showOnly: _o, window: _w, ...look } = over;
    habits.push({ key: 'look', label: LABEL.look, show: over.look === 'grade' ? 'Your own grade' : `${over.look[0].toUpperCase()}${over.look.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()}`, was: 'None', value: JSON.parse(JSON.stringify(look)), seen: 'The whole film' });
  }
  return { habits, once };
};

/** The habits remembered: each takes the place of what was kept for the same thing. */
export const remember = (traits: Trait[], habits: Habit[], from: string, newId: () => string, now = Date.now()): Trait[] => {
  const fresh = habits.map((h): Trait => ({ id: newId(), name: `${h.label}: ${h.show}`, key: h.key, label: h.label, show: h.show, value: h.value, on: true, from, at: now }));
  const taken = new Set(fresh.map((t) => t.key));
  return [...traits.filter((t) => !taken.has(t.key)), ...fresh];
};

/* ---------- the rest of the style, on a film's clips ---------- */

export const styleClips = (clips: VideoInsert[], style: Style): VideoInsert[] => {
  const cut = style.cut as { kind?: TransitionKind; seconds?: number } | undefined;
  if (!cut?.kind) return clips;
  return clips.map((c, i) => {
    if (i === 0) return c;
    // Never longer than half of the shorter picture beside it.
    const room = Math.min(c.length ?? 0, clips[i - 1].length ?? 0) / 2;
    const seconds = Math.min(Number(cut.seconds) || 0.5, room);
    return seconds < 0.1 ? c : withTransition({ ...c, dissolve: undefined }, cut.kind!, seconds);
  });
};
export const styleLooks = (style: Style, seconds: number, id: string): VideoLook[] => (style.look && typeof style.look === 'object' ? [{ ...(style.look as VideoLook), id, start: 0, end: seconds }] : []);
