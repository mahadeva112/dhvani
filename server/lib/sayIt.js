/**
 * Say it (Video edit › AI tools): the user says in their own words how a text
 * should come, move and go, in any language; the model turns that into the
 * settings of an ordinary text clip. It never writes words: a text's words
 * come from the user's sentence (services/sayIt.ts checks them again).
 *
 * What the app can draw (effects, ways in and out, movements, the layers an
 * animation of its own is made of) comes with the request, so this file never
 * has a second list to keep right.
 */

/** What the model may set on the text; everything else it gives is left out. */
export const SAY_FIELDS = [
  'text', 'start', 'end', 'x', 'y', 'size', 'fontKind', 'bold', 'color', 'accent', 'effect', 'rotation', 'behind',
  'animIn', 'animSeconds', 'loop', 'loopSpeed', 'animOut', 'outSeconds', 'build', 'words', 'keys',
];
export const MAX_SAY = 1200;
const MAX_LIST = 200;

const line = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback);

/** The request made safe; null when nothing was said. */
export const sayRequest = (body) => {
  const say = typeof body?.say === 'string' ? body.say.trim().slice(0, MAX_SAY) : '';
  if (!say) return null;
  const list = (raw) =>
    (Array.isArray(raw) ? raw : [])
      .slice(0, MAX_LIST)
      .map((o) => ({ id: line(o?.id, 40), label: line(o?.label, 60), hint: line(o?.hint, 160) }))
      .filter((o) => o.id);
  const o = body?.options ?? {};
  return {
    say,
    now: body?.now && typeof body.now === 'object' && !Array.isArray(body.now) ? body.now : null,
    before: (Array.isArray(body?.before) ? body.before : []).map((s) => line(s, 300)).filter(Boolean).slice(-6),
    another: body?.another === true,
    others: (Array.isArray(body?.others) ? body.others : [])
      .map((t) => ({ text: line(t?.text, 60), start: num(t?.start, 0), end: num(t?.end, 0), x: num(t?.x, 0.5), y: num(t?.y, 0.5), size: num(t?.size, 8) }))
      .filter((t) => t.end > t.start)
      .slice(0, 40),
    aspect: Math.min(4, Math.max(0.25, num(body?.aspect, 16 / 9))),
    playhead: Math.max(0, num(body?.playhead, 0)),
    length: Math.max(0.5, num(body?.length, 10)),
    options: {
      effects: list(o.effects),
      animIn: list(o.animIn),
      animOut: list(o.animOut),
      loops: list(o.loops),
      fontKinds: list(o.fontKinds),
      layers: list(o.layers),
      eases: list(o.eases),
    },
  };
};

const named = (list) => list.map((o) => (o.label && o.label.toLowerCase() !== o.id.toLowerCase() ? `${o.id} (${o.label})` : o.id)).join(', ');

export const sayPrompt = ({ say, now, before, another, others = [], aspect, playhead, length, options }) => `You are an expert motion designer setting ONE text on a video. The user says, in any language or mix (Bangla, Hindi, English, or these typed in Latin letters), what the text should do. Turn it into settings.

THE PICTURE: width ÷ height is ${aspect.toFixed(3)}. The video is ${length.toFixed(2)} s long; the playhead is at ${playhead.toFixed(2)} s.

${now ? `THE TEXT AS IT IS NOW (change only what is asked, leave out every setting that stays):
${JSON.stringify(now)}` : 'THERE IS NO TEXT YET: make a new one. It starts at the playhead unless a time is said.'}
${others.length ? `\nOTHER TEXTS on the video (never lay this one over one shown at the same time, unless the user names that place):\n${others.map((t) => JSON.stringify(t)).join('\n')}\n` : ''}Subtitles usually sit at the bottom (y about 0.85 and lower): keep clear of them unless the user says so.
${before.length ? `\nWHAT THE USER ASKED FOR BEFORE, oldest first (already done):\n${before.map((s) => `- ${s}`).join('\n')}\n` : ''}
WHAT THE USER SAYS NOW:
"""${say}"""
${another ? '\nTHE USER WANTS ANOTHER WAY of doing the same thing: the same words, colours, place and time, but a clearly different movement (another way in, other timing or order). Still do what the sentence asks for.\n' : ''}
THE WORDS. "text" is only the words to SHOW, copied letter for letter from the user's sentence (usually in quotes). Never write, translate, correct or add a word. A line break (\\n) between words is allowed. ${now ? 'Leave "text" out unless the user gives new words.' : 'If the sentence holds no words to show, leave "text" out and say so in "ask".'}

SETTINGS (all optional; use only these):
- start, end: seconds on the video.${now ? '' : ' A short title shows 3 to 5 s: give the animation time to finish, be read, and go.'}
- x, y: the text's middle, 0 to 1 across and down the picture. Keep it inside. ${now ? '' : 'Without a place said, choose a good one (often x 0.5, y 0.3 to 0.5).'}
- size: letter height in % of the picture's height, 2 to 30 (a title 9 to 15; long words smaller, and smaller on a tall picture).
- fontKind: ${named(options.fontKinds) || 'sans'}. bold: true or false.
- color, accent: "#rrggbb". accent is the effect's second colour (the glow of neon, the box of box).
- effect: ${named(options.effects)}. "plain" when no look is asked for.
- rotation: degrees. behind: true puts it behind the person.
- animIn (ready ways in): ${named(options.animIn)}. animSeconds: 0.1 to 1.5.
- loop (movement while it shows): ${named(options.loops)}. loopSpeed: 0.25 to 3.
- animOut (ready ways out): ${named(options.animOut)}. outSeconds: 0.1 to 1.5.
- build: an animation of your own, when no ready one does what is asked: {"in": A, "loop": A, "out": A}, only the parts you need; null takes a part off. A part given here takes the place of animIn, loop or animOut.
  A = {"by":"letters"|"words"|"lines"|"whole","gap":ms between one and the next starting,"order":"start"|"end"|"center"|"edges"|"random","layers":[L,…]}; a loop may have "rest": ms between turns and "times".
  L = {"prop":P,"from":number,"to":number,"ms":length,"delay":ms after its turn,"ease":E}. A value may be [low, high] for a different one on each letter by chance.
  P is one of:
${options.layers.map((l) => `    ${l.id}: ${l.hint}`).join('\n')}
  A way in must END at rest (every prop's rest value); a way out must START at rest; a loop starts and ends at rest.
  Letters waiting for their turn already stand at "from": give a way in a quick opacity layer 0 to 1 too, so they are not seen waiting.
  Two layers on the same prop follow each other with "delay".
  E = a kind and an end: ${options.eases.map((e) => e.id).join(', ')} followed by .in, .out or .inOut ("bounce.out" lands and bounces, "elastic.out" springs, "back.out" overshoots, "cubic.out" settles).
- words: looks for single words, by word number from 0 over the whole text: {"1":{"color":"#ffcc00","scale":1.2,"effect":"glow","at":seconds after the start,"in":a ready way in}}.
- keys: movement across the picture over time: {"x":[{"t":seconds after start,"v":0.2,"e":"inOut"},…],"y":…,"scale":…,"rotation":…,"opacity":…,"blur":…,"glow":…}; x and y as above, scale 1 is as set. "e" is linear, in, out, inOut or hold. null takes them off.

HOW TO CHOOSE. Do exactly what is said, all of it, in the order said ("drops in, THEN glows": the way in first, the glow after it lands). A ready one is best when it does just that; build one when it does not. "Slower" and "faster" change animSeconds, outSeconds, loopSpeed, or the ms, gap and delay of build. What is not said stays calm and tasteful: no extra effects. The whole way in should end within half the time the text shows.

ANSWER with ONLY this JSON:
{"change":{…settings…},"note":"what the text will do, one short plain sentence","ask":""}
"note" and "ask" are in the language and script the user wrote in. Fill "ask" (and leave "change" empty) only when you cannot tell what to do.`;

/** The model's answer made safe: the fields the app knows, a note and a question. */
export const readSay = (answer) => {
  const raw = Array.isArray(answer) ? answer[0] : answer;
  const given = raw?.change && typeof raw.change === 'object' && !Array.isArray(raw.change) ? raw.change : {};
  const change = {};
  for (const k of SAY_FIELDS) if (Object.hasOwn(given, k) && given[k] !== undefined) change[k] = given[k];
  return { change, note: line(raw?.note, 300), ask: line(raw?.ask, 300) };
};
