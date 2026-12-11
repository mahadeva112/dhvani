/**
 * Screen text: words burned into the video's picture (titles, lower thirds,
 * subtitles), found so Video edit can cover them and put the user's own
 * translation in their place.
 *
 * The page sends a grid of small frames (a contact sheet) in one picture, so
 * an hour of video is a couple of hundred requests, not thousands. The model
 * only reads: where each text is and what it says. Times, the tight box, the
 * colours and how the text comes in are all measured on the page from the
 * video's own pixels.
 */

/** Kinds of text the model may name; only `title` and `caption` are offered for replacing. */
export const SCREEN_TEXT_KINDS = ['title', 'caption', 'logo', 'scene'];

/** The prompt for one contact sheet of `cols` × `rows` frames, `count` of them filled. */
export const screenTextPrompt = (cols, rows, count) => `This picture is a grid of ${count} small video frames, ${cols} across and ${rows} down, read left to right then top to bottom (frame 1 is top left). Black gaps separate them; any cell after frame ${count} is empty.

Find every piece of text that is part of a frame's picture and written in Latin letters (English).

For each one give:
- "frame": its frame number (1 to ${count}).
- "text": exactly what it says, keeping the case; "\\n" between lines that are stacked one above the other. Never translate or correct it.
- "box": [ymin, xmin, ymax, xmax] around just the letters, in thousandths of the WHOLE picture (0 to 1000), not of the frame.
- "kind": "title" for text added in editing (titles, names, lower thirds, labels, numbers, call-outs); "caption" for subtitles of what is said; "logo" for a channel logo, watermark or bug that sits in a corner; "scene" for text that is on something filmed (a sign, a shirt, a screen, a book).

The same text in several frames is listed once per frame it is in. Text too small or blurred to read is left out. No text at all is an empty list.

Respond with ONLY this JSON:
{"items":[{"frame":1,"text":"...","box":[0,0,0,0],"kind":"title"}]}`;

/** The prompt for one spot of one frame that the user drew a box round on the picture. */
export const screenSpotPrompt = () => `This picture is one spot of a video frame: the user drew a box round words on the picture to have them read.

Read every piece of text in it, in any script.

For each one give:
- "frame": 1.
- "text": exactly what it says, keeping the case; "\\n" between lines that are stacked one above the other. Never translate or correct it.
- "box": [ymin, xmin, ymax, xmax] around just the letters, in thousandths of this picture (0 to 1000).
- "kind": "title" for text added in editing (titles, names, lower thirds, labels, numbers); "caption" for subtitles of what is said; "logo" for a logo or watermark; "scene" for text on something filmed (a sign, a shirt, a screen).

Text too blurred to read is left out. No text at all is an empty list.

Respond with ONLY this JSON:
{"items":[{"frame":1,"text":"...","box":[0,0,0,0],"kind":"title"}]}`;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * The model's answer as one list per frame: `{ text, kind, box }` with `box`
 * `{ x, y, w, h }` in shares (0–1) of that frame. A box is placed by where
 * its middle falls on the grid; one that crosses a gap is cut to its frame,
 * and one whose middle is in an empty cell is dropped.
 * Anything unreadable is dropped, never guessed.
 */
export const readScreenText = (answer, { cols, rows, count }) => {
  const frames = Array.from({ length: count }, () => []);
  const items = Array.isArray(answer) ? answer : Array.isArray(answer?.items) ? answer.items : [];
  for (const item of items) {
    const text = typeof item?.text === 'string' ? item.text.replace(/\r/g, '').replace(/\\n/g, '\n').trim() : '';
    if (!text || text.length > 400) continue;
    const box = Array.isArray(item.box) ? item.box.map(Number) : [];
    if (box.length !== 4 || box.some((v) => !Number.isFinite(v))) continue;
    let [y0, x0, y1, x1] = box.map((v) => clamp01(v / 1000));
    if (y1 < y0) [y0, y1] = [y1, y0];
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 - y0 < 0.002 || x1 - x0 < 0.002) continue;
    // The cell its middle is in (the frame number the model gives is often off by one); an empty cell has nothing.
    const col = Math.min(cols - 1, Math.floor(((x0 + x1) / 2) * cols));
    const row = Math.min(rows - 1, Math.floor(((y0 + y1) / 2) * rows));
    const index = row * cols + col;
    if (index >= count) continue;
    const c = index % cols;
    const r = Math.floor(index / cols);
    const fx = (v) => clamp01(v * cols - c);
    const fy = (v) => clamp01(v * rows - r);
    const x = fx(x0);
    const y = fy(y0);
    const w = fx(x1) - x;
    const h = fy(y1) - y;
    if (w <= 0.002 || h <= 0.002) continue;
    const kind = SCREEN_TEXT_KINDS.includes(item.kind) ? item.kind : 'title';
    frames[index].push({ text, kind, box: { x, y, w, h } });
  }
  return frames;
};

/** The prompt that translates short on-screen texts, only when the user presses Translate. */
export const screenTranslatePrompt = (texts, language) => `Translate each on-screen text from a video into ${language}. They are titles, labels and lower thirds: short, so keep each as short as the original and as natural as a ${language} title would be. Keep numbers, names and line breaks ("\\n") where they are. Never add anything.

TEXTS (JSON):
${JSON.stringify(texts)}

Respond with ONLY this JSON, one translation per text, in the same order:
{"texts":["..."]}`;

/** The translations, one per text asked; '' where the model gave none. */
export const readScreenTranslations = (answer, count) => {
  const list = Array.isArray(answer?.texts) ? answer.texts : Array.isArray(answer) ? answer : [];
  return Array.from({ length: count }, (_, i) => (typeof list[i] === 'string' ? list[i].replace(/\\n/g, '\n').trim() : ''));
};
