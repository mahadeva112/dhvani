/*
 * Where a video's own end slide is: the picture a reel or a YouTube video
 * closes on ("Register now", "Watch the full video"). The same rule for the
 * app, which reads the frames in the window, and for Dub many, which reads
 * them with ffmpeg; each gives `look`, a small grey picture at a time.
 *
 * It goes back from the last frame. An end slide stands still, and before it
 * is another picture. Its words may come in one by one, so the slide is the
 * stretch that is mostly its last picture already. Two slides after each
 * other (the app's, then the copyright) are one ending. What moves to the end
 * (a logo that turns) or is talked over is told as that, and never taken for
 * a slide.
 */

/** How far back an ending is looked for, seconds: YouTube's end screen is 20 at most, and some run on a little. */
export const LOOK_BACK = 40;
/** The small pictures' size. */
export const LOOK_WIDTH = 48;
export const LOOK_HEIGHT = 48;
/** Shorter than this it is a flash, not a slide. */
export const SHORTEST_SLIDE = 1.2;
/** A slide stands still at least this long. */
const STANDS = 0.8;
/** More said over it than this, seconds, and it may be the last shot of the talk; a caption may run on a little. */
const MOST_SAID = 1;
/** Half a second changes a slide by 0.004 of 255 on average (151 videos, 2027-01-02); one that moves this much is a film that stands, or someone sitting still. */
const SWAYS = 0.6;
const FINE = 0.04;

const ms = (t) => Math.round(t * 1000) / 1000;
/** Two points this near, of 255, are the same. */
const NEAR = 16;
/** How much of picture `a` is as in `b`, 0 to 1. */
export const sameShare = (a, b) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) < NEAR) n++;
  return n / a.length;
};
/**
 * `look` without what never changes in the stretch: the bars of a wide video
 * in a square one would make any two pictures half the same. Null when next to
 * nothing changes: one picture all along has no ending of its own.
 */
const lookAtChanging = async (from, to, look) => {
  let low = null;
  let high = null;
  for (let k = 0; k < 9; k++) {
    const px = await look(from + ((to - from) * k) / 8);
    low = low ? low.map((v, i) => Math.min(v, px[i])) : Float32Array.from(px);
    high = high ? high.map((v, i) => Math.max(v, px[i])) : Float32Array.from(px);
  }
  const live = [];
  for (let i = 0; i < low.length; i++) if (high[i] - low[i] >= NEAR) live.push(i);
  if (live.length < low.length * 0.04) return null;
  // Going to a frame takes a moment in the window: one seen is kept.
  const seen = new Map();
  return async (t) => {
    const at = Math.round(t * 1000);
    let out = seen.get(at);
    if (out) return out;
    const px = await look(t);
    out = new Uint8Array(live.length);
    for (let i = 0; i < live.length; i++) out[i] = px[live[i]];
    seen.set(at, out);
    return out;
  };
};
/** How far apart two pictures are, a point on average, of 255. */
const apart = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
};
const meanOf = (px) => {
  let sum = 0;
  for (let i = 0; i < px.length; i++) sum += px[i];
  return sum / px.length;
};
/** Nothing on it: words on black are not black. */
export const isBlack = (px) => {
  let lit = 0;
  for (let i = 0; i < px.length; i++) if (px[i] > 36) lit++;
  return lit <= px.length * 0.0015;
};

/**
 * The end slide of a video `duration` long. `speech` is what is said in it,
 * `[start, end]` each, in order; empty when that is not known.
 *
 * Replies `{ kind, start, end, fade, black, out }`:
 * - 'slide': it is sure, from `start` to `end`; `fade` is how long it takes to come up, 0 for a cut, out of `black` or of the picture before; `out`, how long the picture before took to go to that black.
 * - 'moving': after the last word comes a picture that moves, or the slide is talked over (`said`): ask.
 * - 'none': the video ends as it goes.
 */
export const findEndSlide = async ({ duration, speech = [], look: lookAll, why = null }) => {
  const none = { kind: 'none', start: null, end: null, fade: 0, black: false, out: 0 };
  if (!(duration > 4)) return none;
  const end = ms(duration);
  const first = Math.max(0, duration - LOOK_BACK);
  const look = await lookAtChanging(first, duration - 0.5, lookAll);
  if (!look) return none;
  const spoken = speech.filter(([a, b]) => b > a);
  const lastWord = spoken.length ? Math.max(...spoken.map(([, b]) => b)) : null;
  const saidIn = (from, to) => spoken.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);

  // The very end may be on its way to black: tried from a little before it too.
  let found = null;
  for (let back = 0.12; !found && back < 2.2; back += 0.4) found = await standing(duration - back, first, look);
  // Another slide right before it is part of the same ending, unless it is talked over.
  for (let n = 0; found && n < 4; n++) {
    // With nobody talking, one with a small video playing in it is a slide too.
    let before = await standing(found.start - 0.12, first, look);
    if (!(before?.stands >= 2) && lastWord !== null && found.start - lastWord > 3) before = await standing(found.start - 0.12, first, look, true);
    if (!(before?.stands >= 2) || found.start - before.start < SHORTEST_SLIDE || saidIn(before.start, found.start) > 0.5) break;
    found = { ...found, start: before.start, fade: before.fade, black: before.black, out: before.out };
  }
  if (found) {
    const length = end - found.start;
    if (length < SHORTEST_SLIDE || length > duration * 0.6) return none;
    const ending = { start: found.start, end, fade: found.fade, black: found.black, out: found.out };
    why?.({ share: found.stands / found.long });
    // One that changes more than it stands is a title that plays, names coming and going.
    if (saidIn(found.start, end) > MOST_SAID) return { kind: 'moving', ...ending, said: true };
    if (found.stands < found.long * 0.35 || (await swayOf(found.start + length * 0.4, end - 0.7, look)) >= SWAYS) return { kind: 'moving', ...ending };
    // Something else came on between the last word and it: a logo's own opening, which a slide over its second half would break.
    const quiet = lastWord !== null ? found.start - lastWord : 0;
    if (quiet > 0.4 && quiet < 3) {
      const opening = await changeAfter(Math.max(first, lastWord - 0.3), found.start - 0.2, look);
      if (opening !== null && found.start - opening > 0.8) return { kind: 'moving', start: opening, end, fade: 0, black: false, out: 0 };
    }
    return { kind: 'slide', ...ending };
  }
  // Nothing stands still. Another picture after the last word may be a logo that moves.
  if (lastWord === null || end - lastWord < 2) return none;
  const cut = await changeAfter(Math.max(first, lastWord - 0.6), Math.min(end - SHORTEST_SLIDE, lastWord + 4), look);
  // Black to the end is how it ends, not something to cover.
  if (cut !== null && isBlack(await look(cut + 0.3)) && isBlack(await look((cut + end) / 2)) && isBlack(await look(end - 0.2))) return none;
  return cut === null ? none : { kind: 'moving', start: cut, end, fade: 0, black: false, out: 0 };
};

/** The picture that stands still up to `until`: where it begins, how long it takes to come up and how long it stands; null when what is there moves. */
const standing = async (until, first, look, loose = false) => {
  const stood = (a, b) => (loose ? sameShare(a, b) >= 0.8 : apart(a, b) <= 1.2);
  // Its last clear moment: it may go to black, or turn into what follows.
  let at = until;
  let last = null;
  for (let n = 0; n < 14 && at - 0.2 > first; n++, at -= 0.2) {
    const px = await look(at);
    if (isBlack(px) || !stood(px, await look(at - 0.2))) continue;
    last = px;
    break;
  }
  if (!last) return null;
  let inside = at;
  let outside = null;
  let still = at;
  let stands = true;
  for (let t = at - 0.25; t > first; t -= at - t < 2 ? 0.25 : 0.5) {
    const px = await look(t);
    if (stands && stood(px, last)) still = t;
    else stands = false;
    if (sameShare(px, last) >= 0.5 && !isBlack(px)) {
      inside = t;
      outside = null;
    } else if (outside === null) outside = t;
    else break;
    // Moving at once: nothing stands here.
    if (!stands && at - still < STANDS) return null;
  }
  if (outside === null || at - still < STANDS) return null;
  const edge = await startOf(outside, inside, first, look);
  return { ...edge, stands: until - still, long: until - edge.start };
};

/** How much the picture changes in half a second, mostly: the middle one of a dozen looks. */
const swayOf = async (from, to, look) => {
  const steps = [];
  const last = Math.max(from, to - 0.5);
  for (let k = 0; k < 12; k++) {
    const t = from + ((last - from) * k) / 11;
    steps.push(apart(await look(t), await look(t + 0.5)));
  }
  return steps.sort((a, b) => a - b)[6];
};

/** A frame early rather than late: a late one would show the original's own slide for a moment. */
const early = (t, first) => ms(Math.max(first, t - FINE));

/** To the frame: where the slide begins between `outside` (not it) and `inside` (mostly it), and how long it takes to come up. */
const startOf = async (outside, inside, first, look) => {
  const frames = [];
  for (let t = Math.max(first, outside - 1); t <= inside + 0.2; t += FINE) frames.push({ t, px: await look(t) });
  const goal = frames[frames.length - 1].px;
  // Its first frame that is mostly the slide.
  let n = frames.length - 1;
  while (n > 0 && sameShare(frames[n - 1].px, goal) >= 0.5) n--;
  const up = frames[n].t;
  const steady = (k) => sameShare(frames[k].px, frames[k - 1].px) >= 0.45;
  // Back along its way up, to the black it comes out of, the jump it comes with, or the last of the picture before.
  let k = n;
  while (k > 0 && !isBlack(frames[k].px) && steady(k) && up - frames[k].t < 1.5) k--;
  const jumped = k > 0 && !steady(k);
  if (isBlack(frames[k].px) || (jumped && isBlack(frames[k - 1].px))) {
    let begin = isBlack(frames[k].px) ? k : k - 1;
    while (begin > 0 && isBlack(frames[begin - 1].px)) begin--;
    let from = frames[begin].t;
    // Black for longer than was looked at.
    while (begin === 0 && from - 0.2 > first && isBlack(await look(from - 0.2))) from -= 0.2;
    // The picture before may have gone dark on its way here.
    let bright = begin;
    while (bright > 0 && begin - bright < 25 && meanOf(frames[bright - 1].px) > meanOf(frames[bright].px) + 0.8) bright--;
    return { start: early(from, first), fade: ms(Math.min(1.2, Math.max(FINE, up - from))), black: true, out: ms(Math.max(0, (begin - bright - 1) * FINE)) };
  }
  if (jumped) return { start: early(frames[k].t, first), fade: ms(k === n ? 0 : up - frames[k].t), black: false, out: 0 };
  // One picture turns into the other: from where it is not the one before any more.
  let turn = n;
  while (turn > 1 && up - frames[turn].t < 1 && apart(frames[turn].px, frames[turn - 1].px) > 1.5) turn--;
  return { start: early(frames[turn].t, first), fade: ms(Math.max(FINE, up - frames[turn].t)), black: false, out: 0 };
};

/** The first clear change of picture in the stretch, or where it goes black; null with none. */
const changeAfter = async (from, to, look) => {
  let before = await look(from);
  for (let t = from + 0.12; t <= to; t += 0.12) {
    const px = await look(t);
    if (!isBlack(before) && (isBlack(px) || sameShare(px, before) < 0.35)) {
      let was = before;
      for (let f = t - 0.12 + FINE; f <= t + 1e-6; f += FINE) {
        const fine = await look(f);
        if (isBlack(fine) || sameShare(fine, was) < 0.45) return early(f, from);
        was = fine;
      }
      return early(t, from);
    }
    before = px;
  }
  return null;
};
