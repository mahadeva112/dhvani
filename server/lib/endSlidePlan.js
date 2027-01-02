/*
 * Which of the user's end slides goes on a video, and where: the same for the
 * app (services/endSlide.ts) and Dub many (server/lib/endSlideVideo.js).
 */

export const SLIDE_SHAPES = ['9:16', '3:4', '1:1', '16:9'];
/** Width / height of a shape. */
export const aspectOfShape = (shape) => {
  const [w, h] = shape.split(':').map(Number);
  return w / h;
};
const apart = (a, b) => Math.abs(Math.log(a / b));
/** The shape a picture of `aspect` (width / height) is nearest to. */
export const shapeOf = (aspect, shapes = SLIDE_SHAPES) => [...shapes].sort((a, b) => apart(aspectOfShape(a), aspect) - apart(aspectOfShape(b), aspect))[0];
/** A slide this near a video's shape fills it, a thin edge lost; another lies whole in the middle. */
export const fillsShape = (slide, aspect) => apart(slide.w / slide.h, aspect) < 0.04;

/** The slide for a dub language and a shape of video: the one picked for the language, else its first; null with none. */
export const slideFor = (slides, language, aspect) => {
  const own = slides.sets.filter((s) => s.language === language);
  const set = own.find((s) => s.id === slides.picked[language]) ?? own[0];
  if (!set) return null;
  const shape = shapeOf(aspect, Object.keys(set.files));
  return { set, shape, file: set.files[shape], fills: fillsShape(set.files[shape], aspect) };
};

/** The two kinds of video a length of the user's own is kept for: wide ones, and reels (tall and square). */
export const slideKind = (aspect) => (aspect > 1.2 ? 'wide' : 'tall');
/** The seconds every slide on a video of this shape has, as the user set them; null for as long as the original's. */
export const lengthForAll = (slides, aspect) => slides.lengths?.[slideKind(aspect)] ?? null;

/** Seconds of a slide after the video's end, where the original has none. */
export const AFTER_SECONDS = 5;
/** A slide never gets shorter than this to wait for the voice; on a wide video YouTube's end screen needs its 5 s. */
export const LEAST_SECONDS = { wide: 5, tall: 3 };
/** The voice may run this far into it before it waits: more, and its last caption flashes on the slide. */
const OVER = 0.05;
/** Between the last word and a slide that waited for it. */
const AFTER_WORD = 0.1;
/** A video slide is sped or slowed this much at most, to last as long as the original's. */
const MOST_PACE = 0.1;

const ms = (t) => Math.round(t * 1000) / 1000;

/**
 * Where the slide goes. `ending` is the original's own (`{ start, end, fade, black, out }`), null when it has
 * none and the slide comes after `length`, the video's end. `spoken`: where the dub's last word before it ends.
 * `own`: the seconds the user gave it. `said`: where the last word of all ends, over the slide too: it stays until
 * then, as the video ends with it and the voice would be cut off.
 *
 * Replies `{ start, length, end, fade, under, pace, held, late }`: `under` is what lies under it while it comes up or
 * waits (`{ start, length, black }`, black or else the last picture of the talk), null with nothing; `pace` a video
 * slide's speed, and `held` how long its last frame stays after it has played.
 */
export const planEndSlide = ({ ending, length, spoken = 0, said = 0, aspect, own = null, file }) => {
  let start;
  let long;
  let fade = 0.4;
  let late = 0;
  if (ending) {
    start = ending.start;
    if (spoken > start + OVER) start = spoken + AFTER_WORD;
    late = start - ending.start;
    const whole = ending.end - ending.start;
    long = Math.max(ending.end - start, Math.min(LEAST_SECONDS[slideKind(aspect)], whole));
    fade = ending.fade;
  } else {
    start = spoken > length + OVER ? spoken + AFTER_WORD : length;
    long = AFTER_SECONDS;
  }
  if (own) long = own;
  if (said > start + long) long = said + AFTER_WORD - start;
  fade = Math.min(fade, 1, long / 3);
  // Waiting, the talk's picture is held from before it went dark.
  const dark = late > 0 ? ending.out ?? 0 : 0;
  const under = ending && (late > 0 || fade > 0) ? { start: ms(ending.start - dark), length: ms(dark + late + fade), black: late > 0 ? false : Boolean(ending.black) } : null;
  let pace = 1;
  let held = 0;
  if (file.kind === 'video') {
    const fits = file.duration / long;
    if (Math.abs(fits - 1) <= MOST_PACE) pace = fits;
    else held = Math.max(0, long - file.duration);
  }
  return { start: ms(start), length: ms(long), end: ms(start + long), fade: ms(fade), under, pace, held: ms(held), late: ms(late) };
};
