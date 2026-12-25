import { faceFor, type FontKind } from './fontKinds.ts';
import { keySpan, type KeyLook, type Place, type Style } from './myStyle.ts';
import type { TextItem, TextWordLook } from './textOverlay.ts';
import type { TextShade } from './textShade.ts';

/*
 * Ready designs for a story's super texts. Each is a Style as My style keeps
 * one (font, size, colour, key word, motion, finish, place), so everything in
 * it is an ordinary setting of the text, and what the user has taught the app
 * goes over it. The faces are named by kind (fontKinds.ts): Hindi, Bangla and
 * Latin words each get one that draws them in the same spirit.
 */

export type SuperLookId = 'plain' | 'cinema' | 'headline' | 'highlight' | 'soft' | 'side';

interface Face {
  kind: FontKind;
  weight: number;
}
interface SuperLook {
  id: SuperLookId;
  label: string;
  hint: string;
  /** Text height, as on a wide picture (myStyle.sizeFor). */
  size: number;
  color: string;
  base: Face;
  key: Face & { own: boolean; look: TextWordLook };
  shade: TextShade;
  motion: Partial<TextItem>;
  place: Place;
}

const LOW: Place = { h: 'center', v: 'bottom', mx: 0, my: 0.08 };
/* The key word on a plate is a `split` of one colour twice: the one finish with no dark shadow, which would smudge the plate. */
/** A soft dark halo: the words read on any picture, and no plate is seen. */
const HALO: TextShade = {
  shadow: { on: true, blur: 0.14, distance: 0.035, angle: 90, opacity: 0.85, color: '#000000' },
  glow: { on: true, size: 1.2, strength: 0.62, color: '#000000' },
};
/** Every design comes in the one quiet way, word after word out of a soft blur, and fades away: a story's text never jumps, flies or shakes by itself. */
const calm = (animSeconds: number): Partial<TextItem> => ({ animIn: 'settle', animSeconds, animOut: 'fade', outSeconds: 0.35, loop: 'none' });

export const SUPER_LOOKS: SuperLook[] = [
  {
    id: 'cinema', label: 'Cinema', hint: 'A bold serif, the key word large in gold',
    size: 6, color: '#fff8ea', base: { kind: 'serif', weight: 700 },
    key: { kind: 'serif', weight: 700, own: true, look: { scale: 1.75, effect: 'gradient', color: '#ffe9a8', accent: '#e09a2b' } },
    shade: { ...HALO, lineHeight: 1.38, wordSpacing: 0.18 }, motion: calm(1.2), place: LOW,
  },
  {
    id: 'headline', label: 'Headline', hint: 'Tall narrow letters, the key word very large in yellow',
    size: 6, color: '#ffffff', base: { kind: 'sans', weight: 600 },
    key: { kind: 'condensed', weight: 700, own: true, look: { scale: 2.5, color: '#ffd21f' } },
    shade: { ...HALO, lineHeight: 1.36, wordSpacing: 0.2 }, motion: calm(1.1), place: LOW,
  },
  {
    id: 'highlight', label: 'Highlight', hint: 'A strong sans, the key word on a yellow plate',
    size: 7, color: '#ffffff', base: { kind: 'sans', weight: 700 },
    key: { kind: 'sans', weight: 700, own: true, look: { scale: 1.25, effect: 'split', color: '#141414', accent: '#141414', box: '#ffd21f' } },
    shade: { lineHeight: 1.65, wordSpacing: 0.1 }, motion: calm(1), place: LOW,
  },
  {
    id: 'soft', label: 'Soft', hint: 'A fine book face with a warm key word, slow and calm',
    size: 7, color: '#ffffff', base: { kind: 'serifItalic', weight: 400 },
    key: { kind: 'serifItalic', weight: 400, own: true, look: { scale: 1.5, color: '#ffd9a0' } },
    shade: { ...HALO, lineHeight: 1.36, wordSpacing: 0.15 }, motion: calm(1.6), place: LOW,
  },
  {
    id: 'side', label: 'Side bar', hint: 'Set to the left beside an orange bar, as in a documentary',
    size: 6, color: '#ffffff', base: { kind: 'sans', weight: 600 },
    key: { kind: 'sans', weight: 700, own: true, look: { scale: 1.6, color: '#ffb23e' } },
    shade: { ...HALO, lineHeight: 1.36, wordSpacing: 0.15, deco: [{ kind: 'bar', color: '#ff8a1f', side: 'left', size: 0.12, gap: 0.45, in: 'grow' }] },
    motion: calm(1.1), place: { h: 'left', v: 'bottom', mx: 0.12, my: 0.12 },
  },
];

export const START_LOOK: SuperLookId = 'cinema';
export const superLookOf = (id: unknown): SuperLook | null => SUPER_LOOKS.find((l) => l.id === id) ?? null;

/** A design as the style of these words. A text of one or two words with no key word of its own is all key word. */
export const lookStyle = (id: SuperLookId | undefined, words: string, key: string): Style => {
  const l = superLookOf(id);
  if (!l) return {};
  const face = (f: Face, text: string) => ({ font: faceFor(f.kind, text).font, weight: f.weight });
  const whole = !keySpan(words, key) && words.split(/\s+/).filter(Boolean).length <= 2;
  const base = face(whole ? l.key : l.base, words);
  const { scale = 1, color, box, effect, accent } = l.key.look;
  const boxed = box && { box: { on: true, color: box, opacity: 1, round: 0.12, padX: 0.3, /* The signs over and under an Indian letter are on the plate too. */ padY: /[\u0900-\u0dff]/.test(words) ? 0.34 : 0.14, cover: 'line' as const, border: 0, borderColor: '#ffffff' } };
  const strong = face(l.key, key || words);
  return {
    place: l.place,
    size: whole ? l.size * scale : l.size,
    font: { kind: (whole ? l.key : l.base).kind, font: base.font, bold: base.weight >= 600, weight: base.weight },
    color: (whole && color) || l.color,
    key: { look: { ...l.key.look, font: strong.font, weight: strong.weight }, own: l.key.own } satisfies KeyLook,
    motion: { ...l.motion },
    finish: { effect: whole && effect ? effect : 'plain', ...(whole && accent && { accent }), shade: { ...l.shade, ...(whole && boxed) } },
  };
};
