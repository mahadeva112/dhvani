/**
 * Regenerate in the dub language: a stretch of video (an animation, a title
 * sequence) is cut into shots on the page; here the model reads each shot
 * from its first and last frame and says what it shows, how it moves, and
 * which words are written in it, with those words in the dub language. The
 * page then makes each shot again with the video model, from its first
 * frame, and puts the translated words over it.
 *
 * Translating is the point of this request (the user asked for the clip in
 * their language), and every word stays editable before anything is made.
 */

export const MAX_SHOTS = 8;
const MAX_TEXTS = 8;

const clean = (value, max) => (typeof value === 'string' ? value.replace(/[ \t]+/g, ' ').trim().slice(0, max) : '');
const hex = (value, fallback) => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : fallback);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Shots made safe: `{ start, end }` in time order, at most MAX_SHOTS. */
export const regenShots = (shots) =>
  (Array.isArray(shots) ? shots : [])
    .map((s) => ({ start: Number(s?.start), end: Number(s?.end) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .slice(0, MAX_SHOTS);

/** The prompt for `count` shots, sent as two pictures each (its first frame, then its last) in shot order. */
export const regenReadPrompt = ({ count, language, aspect = '16:9', note = '' }) => `You are an expert animator and art director. The pictures are ${count} shot(s) of one video clip, two pictures per shot in order: the shot's FIRST frame, then its LAST frame. Shot 1 is pictures 1 and 2, shot 2 is pictures 3 and 4, and so on. Picture shape ${aspect}.

The clip will be made again with a video model, one shot at a time, starting from each shot's first frame, for viewers who speak ${language}.${note ? `\nThe user's wish for the new version: ${note}` : ''}

For each shot give:
- "description": an expert prompt in English for the video model, at most 60 words: what is in the shot, its style (2D, 3D, motion graphics, live action), colours and light, and what happens between the first and the last frame. Never mention words, letters or text in the picture.
- "motion": the camera and the movement in a few words (for example "slow push in", "pan right", "elements slide in from the left").
- "texts": every piece of writing in the shot's pictures (subtitles, titles, labels, signs, numbers with words). For each:
  - "kind": "subtitle" for burned-in subtitles: the spoken words written out, in a plain font, usually centred near the bottom (sometimes the top), often on a dark band or with an outline, changing with the speech. "text" for every other writing that is part of the picture: designed titles, animated words, labels, signs, numbers, logos.
  - "text": exactly as written, "\\n" between stacked lines.
  - "translation": the same words in ${language}, as short and natural as a ${language} title would be. Keep numbers and names. If it is a logo or a brand name, the same text.
  - "box": [ymin, xmin, ymax, xmax] around just the letters in the FIRST frame (or the last, if it only shows there), in thousandths of that picture (0 to 1000).
  - "color": the letters' colour as #rrggbb.
  - "background": the colour right around the letters as #rrggbb.
  A shot with no writing has an empty list.

Respond with ONLY this JSON, one entry per shot in order:
{"shots":[{"description":"...","motion":"...","texts":[{"kind":"text","text":"...","translation":"...","box":[0,0,0,0],"color":"#ffffff","background":"#000000"}]}]}`;

/** The model's reading, one entry per shot asked; anything unreadable is left out, never guessed. */
export const readRegenShots = (answer, count) => {
  const list = Array.isArray(answer?.shots) ? answer.shots : Array.isArray(answer) ? answer : [];
  return Array.from({ length: count }, (_, i) => {
    const s = list[i] ?? {};
    const texts = [];
    for (const t of Array.isArray(s?.texts) ? s.texts : []) {
      const text = clean(typeof t?.text === 'string' ? t.text.replace(/\\n/g, '\n') : '', 300);
      if (!text) continue;
      const box = Array.isArray(t?.box) ? t.box.map(Number) : [];
      if (box.length !== 4 || box.some((v) => !Number.isFinite(v))) continue;
      let [y0, x0, y1, x1] = box.map((v) => clamp01(v / 1000));
      if (y1 < y0) [y0, y1] = [y1, y0];
      if (x1 < x0) [x0, x1] = [x1, x0];
      if (x1 - x0 < 0.004 || y1 - y0 < 0.004) continue;
      texts.push({
        kind: t?.kind === 'subtitle' ? 'subtitle' : 'text',
        text,
        translation: clean(typeof t?.translation === 'string' ? t.translation.replace(/\\n/g, '\n') : '', 300) || text,
        box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
        color: hex(t?.color, '#ffffff'),
        background: hex(t?.background, '#000000'),
      });
      if (texts.length >= MAX_TEXTS) break;
    }
    return { description: clean(s?.description, 600), motion: clean(s?.motion, 120), texts };
  });
};
