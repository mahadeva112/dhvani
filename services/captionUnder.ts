import type { CaptionCue, CaptionStyle } from './captionStyle';

/*
 * Subtitles and what lies over them: one line turned off by hand, and what a
 * subtitle does while a copied animation sits where it would be. The words
 * and the .srt are never changed: only what the picture shows.
 */

/** What a subtitle does under a copied animation: stays, moves clear of it, or hides while it shows. */
export type CaptionsUnder = 'stay' | 'up' | 'hide';
export const CAPTIONS_UNDER: [CaptionsUnder, string][] = [
  ['stay', 'Stays'],
  ['up', 'Moves up'],
  ['hide', 'Hides'],
];

/** An animation on the picture: when it shows and where (shares of the picture). */
export interface OverPicture {
  start: number;
  end: number;
  box: { x: number; y: number; w: number; h: number };
}

/** About how tall a subtitle of two lines is, a share of the picture. */
const TALL = 0.15;
/** Shorter pieces than this are not worth showing. */
const LEAST = 0.2;

const blocks = (style: Pick<CaptionStyle, 'place' | 'margin'>, o: OverPicture) => {
  const m = style.margin / 100;
  const [top, bottom] = style.place === 'top' ? [m, m + TALL] : style.place === 'middle' ? [0.5 - TALL / 2, 0.5 + TALL / 2] : [1 - m - TALL, 1 - m];
  return o.box.y < bottom && o.box.y + o.box.h > top && o.box.x < 0.85 && o.box.x + o.box.w > 0.15;
};

/** The subtitles as the picture and the MP4 show them. */
export const shownCaptions = <C extends CaptionCue & { off?: boolean }>(cues: C[], over: OverPicture[], under: CaptionsUnder, style: Pick<CaptionStyle, 'place' | 'margin'>): C[] => {
  const on = cues.some((c) => c.off) ? cues.filter((c) => !c.off) : cues;
  if (under === 'stay' || !over.length) return on;
  let changed = false;
  const out = on.flatMap((c): C[] => {
    const own = { place: c.look?.place ?? style.place, margin: c.look?.margin ?? style.margin };
    const met = over.filter((o) => o.start < c.end - 0.02 && o.end > c.start + 0.02 && blocks(own, o));
    if (!met.length) return [c];
    changed = true;
    if (under === 'hide') {
      // Only the stretches the animation is not up.
      let left = [{ start: c.start, end: c.end }];
      for (const o of met)
        left = left.flatMap((s) => [
          { start: s.start, end: Math.min(s.end, o.start) },
          { start: Math.max(s.start, o.end), end: s.end },
        ]).filter((s) => s.end - s.start >= LEAST);
      return left.map((s) => ({ ...c, ...s }));
    }
    // The whole line, so it never jumps while it is read: above the animation, or at the other end of the picture when there is no room.
    const top = Math.min(...met.map((o) => o.box.y));
    const margin = Math.round((1 - top + 0.02) * 1000) / 10;
    const look = margin <= 40 && top > TALL + 0.05 ? { place: 'bottom' as const, margin } : { place: own.place === 'top' ? ('bottom' as const) : ('top' as const), margin: 7 };
    return [{ ...c, look: { ...c.look, ...look } }];
  });
  return changed ? out : on;
};
