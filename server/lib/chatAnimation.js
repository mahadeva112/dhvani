/**
 * Chat's animations (Video edit): a model draws a motion comp for what the
 * user said, the window draws it with the app's own engine
 * (services/chatAnimation.ts) and sends its frames back, and the model looks
 * at them and puts right what is wrong. What comes back is only checked here
 * for being a comp; the engine reads it as untrusted (services/comp/model.ts).
 */
import { COMP_LAYERS, COMP_PARTS, COMP_VALUES, RECIPES } from './compGuide.js';

export const MAX_SAID = 2000;
/** The longest comp taken to be changed, in letters: what one answer can hold. */
export const MAX_COMP = 60_000;

const line = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (value, lo, hi, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.min(hi, Math.max(lo, Number(value))) : fallback);
const lines = (value, most, max) => (Array.isArray(value) ? value : []).slice(0, most).map((s) => line(s, max)).filter(Boolean);
const isComp = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.layers);

/** The request made safe; null when there is nothing to draw. */
export const animationRequest = (body) => {
  const say = typeof body?.say === 'string' ? body.say.trim().slice(0, MAX_SAID) : '';
  const brief = typeof body?.brief === 'string' ? body.brief.trim().slice(0, 4000) : '';
  if (!say && !brief) return null;
  const comp = isComp(body?.comp) ? JSON.stringify(body.comp) : '';
  const o = body?.options ?? {};
  return {
    say,
    brief,
    w: Math.round(num(body?.w, 16, 8192, 1920)),
    h: Math.round(num(body?.h, 16, 8192, 1080)),
    seconds: num(body?.seconds, 0.5, 600, 6),
    /** What is spoken while it shows. */
    spoken: lines(body?.spoken, 12, 400),
    marked: line(body?.marked, 200),
    overVideo: body?.overVideo === true,
    comp: comp.length <= MAX_COMP ? comp : '',
    /** The user's own animation, or the draft, that is to be changed. */
    change: body?.change === true,
    /** Set when its frames are being looked at: the moments shown, left to right and down. */
    moments: (Array.isArray(body?.moments) ? body.moments : []).slice(0, 12).map((t) => num(t, 0, 600, 0)),
    faults: lines(body?.faults, 20, 400),
    options: {
      effects: o.effects && typeof o.effects === 'object' && !Array.isArray(o.effects) ? JSON.stringify(o.effects).slice(0, 5000) : '',
      eases: lines(o.eases, 60, 30),
      shapes: lines(o.shapes, 40, 30),
      fonts: lines(o.fonts, 80, 60),
    },
  };
};

const secs = (n) => String(Math.round(n * 100) / 100);

/** The parts worth telling every time; a model or a picture needs a file, and sound and code are for the AI apps. */
const PARTS = ['solid3D', 'particles', 'path', 'morph', 'camera'];
const parts = PARTS.map((k) => {
  const { what, settings, example } = COMP_PARTS[k];
  return `- ${what}\n  Settings: ${Object.entries(settings).map(([name, s]) => `${name}: ${s}`).join('; ')}.\n  Its layers, for example: ${JSON.stringify(example.layers)}`;
}).join('\n');
const recipes = Object.values(RECIPES).map((r) => `- ${r.what}\n  ${JSON.stringify(r.layer)}`).join('\n');

const brief = (r) => `THE PICTURE: ${r.w} × ${r.h} px. THE ANIMATION LASTS ${secs(r.seconds)} s.
${r.overVideo ? 'It lies OVER A VIDEO: leave it clear (no bg, no layer that fills the picture) unless a background or a whole scene is asked for, and make words readable on any picture (a shadow, an outline or a plate).' : 'There is nothing under it but black: give it a background of its own (a full solid or shape as the LAST layer) unless it is asked to be see-through.'}
${r.marked ? `THE USER MARKED A PLACE on the picture: ${r.marked}. It goes there.` : ''}
${r.spoken.length ? `SPOKEN WHILE IT SHOWS:\n${r.spoken.map((s) => `- ${s}`).join('\n')}` : ''}

WHAT THE USER SAID (any language, or one typed in Latin letters):
"""
${r.say}
"""
${r.brief ? `WHAT THIS ANIMATION IS TO SHOW: ${r.brief}` : ''}`;

const WORDS =
  "WORDS: only words the user gave (usually in quotes) or that are spoken while it shows, letter for letter, in their own script. Never translate, correct or add a word, a number, a name or a date. Without words given, draw it with shapes alone. Only when the user plainly asks you to think of the words may you write them, in the user's language.";

const grammar = (r) => `HOW A COMP IS WRITTEN
${COMP_LAYERS}${COMP_VALUES}
Eases by name: ${r.options.eases.join(', ')}.
Shapes by name: ${r.options.shapes.join(', ')}.
Effects with their settings and what each starts at: ${r.options.effects}.
Fonts that are always there: ${r.options.fonts.join(', ')}. Bangla: Hind Siliguri, Noto Serif Bengali. Hindi: Hind, Khand, Teko, Mukta, Tiro Devanagari Hindi. Gujarati: Mukta Vaani. Punjabi: Mukta Mahee. Tamil: Mukta Malar. Telugu: Hind Guntur. Kannada: Anek Kannada. Malayalam: Anek Malayalam. Odia: Anek Odia. English: Montserrat.
No image, model or made effect, no cue, moves or "js:" code: there are no files here.

MORE THAN FLAT WORDS AND SHAPES
${parts}

THINGS NEARLY EVERY ANIMATION IS MADE OF (drawn for 1920 × 1080: fit the places and sizes to this picture)
${recipes}

WHAT LOOKS RIGHT
- One idea. At most 30 layers; draw simple figures (a lamp, a flower, a sun, a bird) from a few paths and ellipses, each part well joined to the next.
- Time to read: words stand still at least 1 s and 0.3 s more for each word. Coming in takes 0.4 to 0.9 s, going 0.2 to 0.4 s.
- Ease everything: out eases to come in, in eases to go, easeInOut for a move on screen. linear only for what turns or drifts without end.
- Not all at once: 0.08 to 0.15 s between one thing and the next. One thing moves big, the rest small.
- Two typefaces and three colours at most, one of them the accent.
- On a picture whose short side is 1080 px: titles from 110 px, nothing under 36 px. Keep words inside the middle 90 % of the picture; on a tall picture also off the top 12 % and the bottom 20 %.

WHAT GOES WRONG
- Layers are top first: the background is the last one.
- A text's position is the baseline of its first line, not its middle: put it about a third of its size lower than the middle you want.
- Keys (t) count from the layer's start (0 when it has none), not from in.
- Solids and precomps turn and grow about their middle; shapes about their own 0, 0: draw a thing round 0, 0 and place it with transform.position.
- A long line at a big size runs off the picture: about 0.55 × size px a letter. Break it over two lines with \\n, or make it smaller.
- An outline (stroke) is drawn over the letters and eats them: give the text strokeOver: false, which puts it behind them.
- Over a video someone's face is most often in the middle or upper middle: words and drawn things go beside or below it, never on it.
- Indian scripts: no tracking, no caps, and animate by words, never by letters.
- Nothing may blink or flash more than three times a second.`;

const ANSWER = '"name": 1 to 3 words in the user\'s language. Give layers plain names in the user\'s language ("Lamp", "Title"): the user changes their words and colours by them.';

/** What the model is told to draw a new one, or to change the one there is. */
export const animationPrompt = (r) => `You are a motion designer. You draw an animation as JSON, a "comp" of layers and keyframes, which an engine plays.

${brief(r)}
${r.change && r.comp ? `\nTHE ANIMATION AS IT IS. Change only what is asked for and give the whole of it back; layers that stay keep their id, words, places and times:\n${r.comp}\n` : ''}${r.faults.length ? `\nYOUR LAST ANSWER COULD NOT BE USED: ${r.faults.join(' ')}\n` : ''}
${WORDS}
PEOPLE: no real, named person; figures are simple shapes.

${grammar(r)}

ANSWER with ONLY this JSON:
{"name":"…","comp":{"w":${r.w},"h":${r.h},"fps":30,"duration":${secs(r.seconds)},"layers":[…]}}
${ANSWER}`;

/** What the model is told when it is shown its own frames. */
export const animationLookPrompt = (r) => `You are a motion designer looking at your own work. You drew an animation as JSON, a "comp", and the picture shows it as it plays, at ${r.moments.map((t) => `${secs(t)} s`).join(', ')}, in reading order, each with its time above it.${r.overVideo ? ' The video under it stands still here.' : ''}

${brief(r)}

${WORDS}

THE COMP THAT WAS DRAWN:
${r.comp}
${r.faults.length ? `\nWHAT THE ENGINE SAYS IS WRONG (put every one right):\n${r.faults.map((f) => `- ${f}`).join('\n')}\n` : ''}
LOOK FOR: a person's face covered by words or things (move them); words cut off, running off the picture, lying on each other or too faint to read; broken letters; things that lie apart when they should be joined, or cover what they should not; an empty moment that should not be empty; something asked for that is not there; anything that is not what the user said. Matters of taste are not faults: leave what works as it is.

${grammar(r)}

ANSWER with ONLY JSON. When nothing is wrong: {"ok":true}
Otherwise the whole comp put right, not only what changed: {"ok":false,"wrong":"what was wrong, in a few words","name":"…","comp":{…}}
${ANSWER}`;

/** The model's answer made safe: a comp or none. Its layers are read by the engine in the window. */
export const readAnimation = (answer) => {
  const raw = Array.isArray(answer) ? answer[0] : answer;
  // Some give the comp itself.
  const comp = isComp(raw?.comp) ? raw.comp : isComp(raw) ? raw : null;
  return { ok: raw?.ok === true, name: line(raw?.name, 60), wrong: line(raw?.wrong, 300), comp };
};
