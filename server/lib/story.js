/**
 * Story (Video edit › AI tools): raw footage made into a short film.
 *
 * Two questions to the model. First it looks at a still of every stretch of
 * the footage and says what is there and whether it can be used
 * (describePrompt). Then, with those notes and what is said in the footage,
 * it plans the film (storyPrompt): parts, each with the words heard, the
 * pictures over them and the words on screen.
 *
 * The model only chooses. Every time is worked out here (readStory) from the
 * footage's own shots and the words' measured times, and words on screen that
 * the model says were spoken are kept only when they were, letter for letter.
 */

export const ROLES = ['Hook', 'Opening', 'Middle', 'Turn', 'Ending'];
export const MAX_LOOKS = 120;
/** Stills on one sheet, and sheets in one question. */
export const SHEET_CELLS = 9;
export const MAX_SHEETS = 6;
const MAX_LINES = 900;
/** The shortest and longest a picture stays. */
const MIN_PICTURE = 0.8;
const MAX_PICTURE = 12;
/** Less than this is a flash, not a picture. */
const SHORTEST = 0.5;
/** A shot put in where the plan had too few stays no longer than this. */
const SPARE_PICTURE = 4;
/** Kept off each end of a stretch: the pass over the footage finds a cut to a tenth of a second. */
const EDGE = 0.12;
/** Room left round the words heard, when nobody speaks there. */
const BEFORE = 0.12;
const AFTER = 0.25;

const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (value, lo, hi, fallback) => (value !== null && value !== '' && Number.isFinite(Number(value)) ? Math.min(hi, Math.max(lo, Number(value))) : fallback);
const ms = (v) => Math.round(v * 1000) / 1000;
const list = (value) => (Array.isArray(value) ? value : []);

/* ---------- looking at the footage ---------- */

/** `sheets`: `{ ids }` in the order they are sent; `looks`: what is known of each stretch already. */
export const describePrompt = (sheets, looks) => `You are an expert film editor going through raw footage. You see ${sheets.length} sheet(s) of stills. Each still stands for a stretch of the footage and has its name printed in its top left corner.

${sheets.map((s, n) => `Sheet ${n + 1}: ${s.ids.join(', ')}`).join('\n')}

What was measured of each stretch: its length in seconds, how light it is (0 black to 100 white), how much the camera shakes (0 steady; over 0.6 clearly shaky), and words said in it, if any:
${looks.map((l) => `${l.id}\t${l.seconds.toFixed(1)} s\tlight ${l.light}\tshake ${l.shake}${l.said ? `\t"${l.said}"` : ''}`).join('\n')}

For EVERY stretch give:
- "id": its name.
- "what": what is seen, in 2 to 6 plain English words, with the shot's size when it matters ("Speaker, close", "River at dawn, wide").
- "x", "y": where the main subject's middle is, 0 to 1 across and down the still.
- "speaker": true when a person who seems to be talking to the camera or an audience is the subject.
- "use": false only when it cannot be used: too dark to see, badly out of focus, the lens covered, the camera shaking badly or being put down, nothing there. Plain or quiet pictures are fine.
- "why": in 2 to 6 plain English words, why it is good for a film ("Calm, golden light"), or, when "use" is false, what is wrong ("too dark", "camera shakes").

Do not name or guess who anyone is.

Respond with ONLY this JSON:
{"looks":[{"id":"A1","what":"...","x":0.5,"y":0.5,"speaker":false,"use":true,"why":"..."}]}`;

/** The model's notes by id; a stretch it said nothing of is usable, unnamed. */
export const readLooks = (answer, ids) => {
  const said = new Map(list(answer?.looks ?? answer).map((l) => [clean(l?.id, 12), l]));
  return ids.map((id) => {
    const l = said.get(id);
    return {
      id,
      what: clean(l?.what, 60) || 'Not described',
      x: num(l?.x, 0, 1, 0.5),
      y: num(l?.y, 0, 1, 0.5),
      speaker: l?.speaker === true,
      use: l?.use !== false,
      why: clean(l?.why, 60),
    };
  });
};

/* ---------- what is said ---------- */

const ENDS = /[.!?।॥…？！。]["'”’)\]]*$/u;

/** Words as said, in lines an editor would cut at: a sentence, or less at a clear pause. */
export const speechLines = (words, { pause = 0.7, maxWords = 22 } = {}) => {
  const lines = [];
  let now = [];
  const close = () => {
    if (now.length) lines.push({ from: now[0].start, to: now[now.length - 1].end, text: now.map((w) => w.text).join(' '), words: now });
    now = [];
  };
  for (const w of words) {
    const last = now[now.length - 1];
    if (last && (w.start - last.end > pause || now.length >= maxWords)) close();
    now.push(w);
    if (ENDS.test(w.text)) close();
  }
  close();
  return lines;
};

const cleanWords = (raw) =>
  list(raw)
    .map((w) => ({ text: clean(w?.text, 80), start: Number(w?.start), end: Number(w?.end) }))
    .filter((w) => w.text && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start && !/^\(.*\)$|^\[.*\]$/.test(w.text))
    .sort((a, b) => a.start - b.start);

/* ---------- the request ---------- */

/**
 * `{ files: [{ id, duration, looks: [{ id, from, to, what, x, y, speaker, use, why, shake }], words }], seconds, shape, words, about, pace, before }`
 * made safe; null with nothing to make a film of.
 */
export const storyRequest = (body) => {
  let room = MAX_LOOKS;
  const files = list(body?.files)
    .slice(0, 26)
    .map((f) => {
      const duration = num(f?.duration, 0, 1e6, 0);
      const looks = list(f?.looks)
        .map((l) => ({
          id: clean(l?.id, 12),
          from: num(l?.from, 0, duration, 0),
          to: num(l?.to, 0, duration, 0),
          what: clean(l?.what, 60),
          why: clean(l?.why, 60),
          speaker: l?.speaker === true,
          use: l?.use !== false,
        }))
        .filter((l) => l.id && l.to - l.from > 0.3)
        .slice(0, room);
      room -= looks.length;
      return { id: clean(f?.id, 4), duration, looks, words: cleanWords(f?.words) };
    })
    .filter((f) => f.id && f.duration > 0 && f.looks.length);
  if (!files.some((f) => f.looks.some((l) => l.use))) return null;
  return {
    files,
    /** How long the film is wanted, seconds; 0: as long as the footage is worth. */
    seconds: num(body?.seconds, 0, 1800, 0),
    shape: body?.shape === '9:16' ? '9:16' : '16:9',
    /** On-screen words: the speaker's own, those and the AI's where nobody speaks, or none. */
    words: ['own', 'ai', 'none'].includes(body?.words) ? body.words : 'own',
    about: clean(body?.about, 600),
    language: clean(body?.language, 40),
    /** The language of the words on screen; '' for as they are said. */
    textLanguage: clean(body?.textLanguage, 40),
    /** The user's own way (My style): how long a picture stays. */
    pace: num(body?.pace, 0, MAX_PICTURE, 0),
    /** Films made of this footage before: their first words or pictures, so the next one is another film. */
    before: list(body?.before).map((s) => clean(s, 200)).filter(Boolean).slice(-6),
  };
};

/** The lines of every file, named S1, S2… through all of them, each with its words. */
export const storyLines = (files) => {
  const lines = files.flatMap((f) => speechLines(f.words).map((l) => ({ ...l, file: f.id })));
  return lines.slice(0, MAX_LINES).map((l, i) => ({ ...l, id: `S${i + 1}` }));
};

export const storyPrompt = ({ files, seconds, shape, words, about, language, textLanguage, pace, before }, lines) => {
  const looks = files.flatMap((f) => f.looks.filter((l) => l.use).map((l) => ({ ...l, file: f.id })));
  const row = (l) => `${l.id}\t${l.from.toFixed(1)}-${l.to.toFixed(1)}\t${l.what}${l.why ? ` (${l.why})` : ''}${l.speaker ? '\tSPEAKER' : ''}`;
  const target = seconds
    ? `about ${Math.round(seconds)} seconds long in all (never under ${Math.round(seconds * 0.75)}, never over ${Math.round(seconds * 1.25)})`
    : 'as long as the footage is worth, from 15 to 120 seconds';
  const parts = seconds ? Math.max(3, Math.min(14, Math.round(seconds / 5) + 1)) : 8;
  const textRules =
    words === 'none'
      ? '"text" and "key" are always "".'
      : `"text": the few strong words shown big on screen in this part.
  - When something is heard: 2 to 7 words COPIED EXACTLY from what is heard in this part, letter for letter, in the same order, in their own language and script. Never translate, reword or add a word. Leave "" when the picture says enough.${textLanguage ? ` These only mark the moment; people read "shown".` : ''}
  - When nothing is heard: ${words === 'ai' ? `your own 2 to 5 words${textLanguage || language ? ` in ${textLanguage || language}` : lines.length ? ' in the language spoken in the footage' : ''}, plain and true to the picture (no facts, names or numbers you were not given), or "".` : '"".'}
${
          textLanguage
            ? `- "shown": "text" as it is read on screen, in ${textLanguage} and its own script. The same meaning, nothing added, left out or made stronger, but said as a good ${textLanguage} title writer would: 1 to 6 short, natural words, never word for word, whole and right on their own, with names and sacred terms as ${textLanguage} speakers write them. When "text" is already ${textLanguage}, the same as "text". "" when "text" is "".
`
            : ''
        }- "key": the one word, or the few words next to each other, of "${textLanguage ? 'shown' : 'text'}" that carry it, copied from it. It is drawn large on a line of its own, so take it from the start or the end, with what belongs to it ("sacred night", not "sacred"), and never leave one small word alone.`;
  return `You are an expert film editor and storyteller. From raw footage you cut a short film people watch to its end. Plan it.

THE FILM: ${target}, shape ${shape}, about ${parts} parts.${about ? `\nWHAT THE USER WANTS PEOPLE TO FEEL OR LEARN: """${about}"""` : ''}

PICTURES YOU HAVE, one stretch of footage a row (name, from-to in seconds of its own file, what is seen). The letter is the file:
${looks.map(row).join('\n')}

WHAT IS SAID, one line a row (name, file, from-to, words):
${lines.length ? lines.map((l) => `${l.id}\t${l.file}\t${l.from.toFixed(1)}-${l.to.toFixed(1)}\t${l.text}`).join('\n') : '(nobody speaks: tell the story with pictures)'}

THE STORY, in this order:
- "Hook" (one, first, 2 to 5 seconds): the strongest line or picture of all the footage, so people stay.
- "Opening": where we are and who this is about.
- "Middle" (one or more): the thought or the event itself, a step at a time.
- "Turn": what changes, surprises or goes deep.
- "Ending" (one, last): a line or picture that closes it. End on it; no thanks, no goodbye.
A short film may leave out Opening or Turn. Each line of speech is heard once at most. When a line was said more than once, take the better take. Leave out ums, false starts and anything that needs what was cut away to be understood. Never put lines together so that they say something the speaker did not mean.

FOR EACH PART GIVE:
- "role": one of ${ROLES.join(', ')}.
- "why": in one plain English sentence, why this is here (shown to the user).
- "voice": what is heard: {"lines":["S3"],"say":"the exact words to be heard"}. "lines" are rows next to each other from one file; "say" is copied from them, to hear only a piece of them ("" for all). null when only the picture speaks.
- "pictures": what is seen, in order: {"look":"A3","from":12.5,"seconds":2.4} ("from" in its file's own seconds, inside that stretch), or {"speaker":true,"seconds":2} for the speaker saying the part's words. ${pace ? `This user keeps a picture about ${pace} seconds: hold to that.` : 'A picture stays 1.5 to 5 seconds; of a shorter stretch use all.'}${lines.length ? ' With a voice, the pictures together last as long as its words.' : ''}${lines.length && !looks.some((l) => l.speaker) ? ' Nobody is seen speaking in this footage: never use {"speaker":true}, cover all the words with other pictures.' : ''} Over longer speech lay other pictures that show what is said, and come back to the speaker for what matters. Never use a SPEAKER stretch under other words. Do not show the same moment twice. With no voice, the pictures' seconds are the part's length.
- ${textRules}
${before.length ? `\nTHE USER HAS SEEN THESE AND WANTS ANOTHER FILM from the same footage, with another hook and another order:\n${before.map((b) => `- ${b}`).join('\n')}\n` : ''}
Respond with ONLY this JSON:
{"title":"2 to 4 words","parts":[{"role":"Hook","why":"...","voice":{"lines":["S3"],"say":""},"pictures":[{"speaker":true,"seconds":3}],"text":"..."${textLanguage && words !== 'none' ? ',"shown":"..."' : ''},"key":"..."}]}`;
};

/* ---------- the plan made exact ---------- */

/** A word by its letters alone: a comma or a capital is no difference. */
const bare = (w) => String(w ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const bareWords = (text) => String(text ?? '').split(/\s+/).map(bare).filter(Boolean);

/** Where `say` is in `words`, as [first, last]; null when it was not said just so. */
export const findSaid = (words, say) => {
  const want = bareWords(say);
  const have = words.map((w) => bare(w.text));
  if (!want.length) return null;
  // Marks written as words of their own do not count.
  const at = have.map((w, i) => (w ? i : -1)).filter((i) => i >= 0);
  for (let s = 0; s + want.length <= at.length; s++) if (want.every((w, k) => have[at[s + k]] === w)) return [at[s], at[s + want.length - 1]];
  return null;
};

const unquoted = (value) => clean(value, 160).replace(/^[“”"'‘’«»]+|[“”"'‘’«»]+$/g, '').trim();

/** What a part's voice is, to the hundredth: from which file, from where to where, and its words. */
const readVoice = (raw, lines, files) => {
  const ids = list(raw?.lines).map((id) => clean(id, 12));
  const first = lines.findIndex((l) => l.id === ids[0]);
  if (first < 0) return null;
  const chosen = [lines[first]];
  // Rows next to each other in one file; anything else asked for is left out.
  for (let n = 1; n < ids.length && lines[first + n]?.id === ids[n] && lines[first + n].file === chosen[0].file; n++) chosen.push(lines[first + n]);
  let words = chosen.flatMap((l) => l.words);
  const found = clean(raw?.say, 2000) ? findSaid(words, raw.say) : null;
  if (found) words = words.slice(found[0], found[1] + 1);
  const file = files.find((f) => f.id === chosen[0].file);
  const all = file.words;
  const [a, b] = [words[0], words[words.length - 1]];
  const before = all[all.indexOf(a) - 1];
  const after = all[all.indexOf(b) + 1];
  // Some air round it, never into the word before or after.
  const from = Math.max(0, before ? Math.max(a.start - BEFORE, (before.end + a.start) / 2) : a.start - BEFORE);
  const to = Math.min(file.duration, after ? Math.min(b.end + AFTER, (b.end + after.start) / 2) : b.end + AFTER);
  return to - from > 0.3 ? { file: file.id, from: ms(from), to: ms(to), text: words.map((w) => w.text).join(' '), words } : null;
};

/**
 * The pictures of a part, made to fill it exactly. The speaker's own picture
 * runs with the voice, so lips and words stay together wherever it comes in.
 */
const readPictures = (raw, voice, looks, used, named) => {
  const long = voice ? voice.to - voice.from : Infinity;
  const out = [];
  let at = 0;
  const speaker = (seconds) => ({ file: voice.file, look: looks.find((l) => l.file === voice.file && voice.from + at >= l.from - 0.05 && voice.from + at < l.to)?.id ?? null, from: ms(voice.from + at), seconds: ms(seconds), speaker: true });
  const push = (p) => {
    const last = out[out.length - 1];
    // The same take going on is one picture, not two.
    if (last?.speaker && p.speaker) last.seconds = ms(last.seconds + p.seconds);
    else out.push(p);
    at = ms(at + p.seconds);
  };
  for (const p of list(raw).slice(0, 24)) {
    const left = long - at;
    if (left < 0.05) break;
    let seconds = Math.min(left, num(p?.seconds, MIN_PICTURE, MAX_PICTURE, 2.5));
    // A crumb at the end of the voice is no picture of its own.
    if (voice && left - seconds < MIN_PICTURE) seconds = left;
    if (voice && p?.speaker === true) {
      push(speaker(seconds));
      continue;
    }
    const look = looks.find((l) => l.id === clean(p?.look, 12) && l.use);
    if (!look) continue;
    const [lo, hi] = [look.from + EDGE, look.to - EDGE];
    const room = hi - lo;
    if (room < SHORTEST) continue;
    const take = Math.min(seconds, room);
    let from = Math.min(Math.max(num(p?.from, 0, 1e6, lo), lo), hi - take);
    // Shown already: the rest of the stretch, when it has any.
    const again = used.find((u) => u.look === look.id && from < u.to - 0.1 && from + take > u.from + 0.1);
    if (again) {
      if (again.to + take <= hi) from = again.to;
      else if (again.from - take >= lo) from = again.from - take;
      else continue;
    }
    used.push({ look: look.id, from, to: from + take });
    push({ file: look.file, look: look.id, from: ms(from), seconds: ms(take), speaker: false });
  }
  if (!voice) return out;
  // Too few pictures, and nobody is seen saying these words: the best use is a shot the film has not shown.
  const under = () => looks.find((l) => l.file === voice.file && voice.from + at >= l.from - 0.05 && voice.from + at < l.to);
  const fill = (look) => {
    const room = look.to - look.from - 2 * EDGE;
    if (room < SHORTEST) return;
    // Less left than a picture needs: the one before it gives some of its time.
    const last = out[out.length - 1];
    const short = SHORTEST - (long - at);
    if (short > 0) {
      if (!last || last.speaker || last.seconds - short < SHORTEST) return;
      last.seconds = ms(last.seconds - short);
      at = ms(at - short);
    }
    const from = look.from + EDGE;
    const take = Math.min(room, long - at, SPARE_PICTURE);
    used.push({ look: look.id, from, to: from + take });
    push({ file: look.file, look: look.id, from: ms(from), seconds: ms(take), speaker: false });
  };
  const free = (look) => look.use && !look.speaker && !out.some((p) => p.look === look.id);
  for (const look of looks) {
    if (long - at <= EDGE || under()?.speaker) break;
    if (free(look) && !named.has(look.id) && !used.some((u) => u.look === look.id)) fill(look);
  }
  // Nothing new is left, and what ran under the words cannot be used: a good shot seen again, the longest first.
  if (long - at > EDGE && under()?.use === false) for (const look of looks.filter(free).sort((a, b) => b.to - b.from - (a.to - a.from))) if (long - at > EDGE) fill(look);
  // What no picture covers is the speaker; a crumb goes to the picture before it.
  const left = ms(long - at);
  if (left > 0.001) {
    const last = out[out.length - 1];
    const look = last && !last.speaker && looks.find((l) => l.id === last.look);
    if (last && left < MIN_PICTURE && (last.speaker || last.from + last.seconds + left <= look.to)) last.seconds = ms(last.seconds + left);
    else push(speaker(left));
  }
  return out;
};

/**
 * The model's film, made exact and safe:
 * `{ title, parts: [{ role, why, voice: { file, from, to, text, words } | null, pictures: [{ file, look, from, seconds, speaker }], text: { words, key, ai, at } | null }] }`.
 * A part with nothing to see is left out. `text.at`: seconds into the part when its first word is said.
 */
export const readStory = (answer, request, lines) => {
  const { files, words: wanted } = request;
  const looks = files.flatMap((f) => f.looks.map((l) => ({ ...l, file: f.id })));
  const used = [];
  const heard = new Set();
  const parts = [];
  /** Shots the plan has a place for: never taken to fill another part. */
  const named = new Set(list(answer?.parts ?? answer).flatMap((p) => list(p?.pictures).map((x) => clean(x?.look, 12))));
  for (const p of list(answer?.parts ?? answer).slice(0, 40)) {
    let voice = p?.voice ? readVoice(p.voice, lines, files) : null;
    // Heard once: a line the film already has goes on as a picture.
    const key = voice && `${voice.file}:${voice.from}`;
    if (voice && heard.has(key)) voice = null;
    if (voice) heard.add(key);
    const pictures = readPictures(p?.pictures, voice, looks, used, named);
    if (!pictures.length) continue;
    let text = null;
    const given = wanted === 'none' ? '' : unquoted(p?.text);
    if (given && voice) {
      const at = findSaid(voice.words, given);
      // Words the speaker did not say just so are never shown as theirs.
      if (at) text = { words: voice.words.slice(at[0], at[1] + 1).map((w) => w.text).join(' ').replace(/[।.,;:…]+$/u, ''), key: '', ai: false, at: ms(Math.max(0, voice.words[at[0]].start - voice.from)) };
    } else if (given && wanted === 'ai') text = { words: given, key: '', ai: true, at: 0 };
    // In the language asked for: the moment stays the spoken words'. Without it, they are shown as said.
    const inTheirs = request.textLanguage && text ? unquoted(p?.shown).replace(/[।.,;:…]+$/u, '') : '';
    if (inTheirs && !text.ai && bareWords(inTheirs).join(' ') !== bareWords(text.words).join(' ')) text = { ...text, words: inTheirs, said: text.words };
    else if (inTheirs && text.ai) text.words = inTheirs;
    if (text) {
      const strong = clean(p?.key, 120);
      const shown = text.words.split(/\s+/).map((w) => ({ text: w }));
      const at = findSaid(shown, strong);
      if (at && at[1] - at[0] + 1 < shown.length) text.key = shown.slice(at[0], at[1] + 1).map((w) => w.text).join(' ');
    }
    parts.push({ role: ROLES.includes(p?.role) ? p.role : 'Middle', why: clean(p?.why, 200), voice, pictures, text });
  }
  return { title: clean(answer?.title, 60), parts };
};
