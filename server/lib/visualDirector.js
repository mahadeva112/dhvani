/**
 * Visual Director: reads what is said on the timeline and, like an editor,
 * picks the spots where a picture or a short video would help, with a prompt
 * for each. It only suggests: nothing is made until the user accepts a spot.
 *
 * Reference screens: pictures the user gives the project. Each one has a role
 * (style: take its look; content: show this thing; asis: put this very
 * picture on screen). The model reads them once into a "style bible", a short
 * text that goes into every prompt so the pictures look like one set.
 */

export const VISUAL_KINDS = ['image', 'video'];
export const PLACEMENTS = ['full', 'pip', 'overlay'];
export const REF_ROLES = ['style', 'content', 'asis'];
export const DENSITIES = ['low', 'medium', 'high'];

/** Spots per minute the model aims at, by density. */
const PER_MINUTE = { low: 1.5, medium: 3, high: 5 };
export const MAX_PLAN_LINES = 1500;
const MAX_LINE_CHARS = 400;
const MIN_SPOT = 1.5;
const MAX_SPOT = 12;

const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const round = (n) => Math.round(n * 1000) / 1000;

/** Lines made safe: in time order, with text, times finite. */
export const planLines = (lines) =>
  (Array.isArray(lines) ? lines : [])
    .map((l) => ({ start: Number(l?.start), end: Number(l?.end), text: clean(l?.text, MAX_LINE_CHARS) }))
    .filter((l) => Number.isFinite(l.start) && Number.isFinite(l.end) && l.end > l.start && l.text)
    .sort((a, b) => a.start - b.start)
    .slice(0, MAX_PLAN_LINES);

/** References made safe: `{ id, role, note }`, at most 12. */
export const planRefs = (refs) =>
  (Array.isArray(refs) ? refs : [])
    .map((r) => ({ id: clean(r?.id, 64), role: REF_ROLES.includes(r?.role) ? r.role : 'style', note: clean(r?.note, 400) }))
    .filter((r) => r.id)
    .slice(0, 12);

export const visualPlanPrompt = ({ lines, language, density = 'medium', aspect = '16:9', bible = '', refs = [] }) => {
  const length = lines.length ? lines[lines.length - 1].end - lines[0].start : 0;
  const target = Math.max(1, Math.round((length / 60) * (PER_MINUTE[density] ?? PER_MINUTE.medium)));
  const rows = lines.map((l, n) => `${n + 1}\t${l.start.toFixed(2)}-${l.end.toFixed(2)}\t${l.text}`).join('\n');
  const content = refs.filter((r) => r.role !== 'style');
  const refList = content.length
    ? content.map((r) => `- ${r.id} (${r.role === 'asis' ? 'use this very picture' : 'show this thing, made new'}): ${r.note || 'no note'}`).join('\n')
    : '(none)';
  return `You are an expert video editor and art director. Below is what is said in a video${language ? ` (spoken in ${language})` : ''}, one line per row: number, start-end in seconds, words.

Pick the spots where a picture or a short video on screen would really help the viewer, as a top editor would:
- an abstract idea, a number or a list, a place, a thing or a process being named, a story moment;
- a long stretch of only a talking face (break it up);
- the opening hook.
Never cover an emotional or personal moment, where the speaker's face matters. Never put two spots closer than 2 seconds apart.
Aim for about ${target} spots in all (fewer if the video does not need them; never more than ${target * 2}).

For each spot give:
- "line": the row number it belongs to.
- "start", "end": seconds on the timeline, inside or around that line, ${MIN_SPOT} to ${MAX_SPOT} seconds long.
- "kind": "image" (a still) or "video" (a few seconds of motion: use it for action, a place, a process; at most one spot in four).
- "placement": "full" (covers the picture), "pip" (a small window in a corner, the face stays) or "overlay" (a card over the middle).
- "prompt": an expert prompt in English for an image or video model: subject, setting, shot type and lens, light, mood, camera move for video. Picture shape ${aspect}. No text, letters or logos in the picture. Do not name real people.
- "reason": why this spot, in a few plain English words (shown to the user).
- "ref": the id of a reference below when the spot is about what it shows, else "".

The look every prompt must follow (add the matching words to each prompt):
${bible || '(none given: choose one clean, consistent documentary look for all)'}

References:
${refList}

Rows:
${rows}

Respond with ONLY this JSON:
{"spots":[{"line":1,"start":0,"end":4,"kind":"image","placement":"full","prompt":"...","reason":"...","ref":""}]}`;
};

/**
 * The model's spots, made safe: kept within the lines' time and `limit`,
 * at least MIN_SPOT long, never overlapping (the later one is dropped), a
 * `ref` only when it is one of `refs`. Anything unreadable is dropped.
 */
export const readVisualPlan = (answer, { lines, refs = [], limit = Infinity }) => {
  const spots = Array.isArray(answer?.spots) ? answer.spots : Array.isArray(answer) ? answer : [];
  const ids = new Set(refs.map((r) => r.id));
  const first = lines[0]?.start ?? 0;
  const last = Math.min(limit, lines[lines.length - 1]?.end ?? 0);
  const out = [];
  for (const s of spots) {
    const prompt = clean(s?.prompt, 2000);
    if (!prompt) continue;
    let start = Number(s?.start);
    let end = Number(s?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      const line = lines[Math.round(Number(s?.line)) - 1];
      if (!line) continue;
      ({ start, end } = line);
    }
    start = Math.max(first, Math.max(0, start));
    end = Math.min(last, end, start + MAX_SPOT);
    if (end - start < MIN_SPOT) end = Math.min(last, start + MIN_SPOT);
    if (end - start < MIN_SPOT - 0.001) continue;
    const ref = typeof s?.ref === 'string' && ids.has(s.ref) ? s.ref : '';
    out.push({
      start: round(start),
      end: round(end),
      kind: VISUAL_KINDS.includes(s?.kind) ? s.kind : 'image',
      placement: PLACEMENTS.includes(s?.placement) ? s.placement : 'full',
      prompt,
      reason: clean(s?.reason, 120),
      ...(ref && { ref }),
    });
  }
  out.sort((a, b) => a.start - b.start);
  const kept = [];
  for (const spot of out) {
    const before = kept[kept.length - 1];
    if (before && spot.start < before.end) continue;
    kept.push(spot);
  }
  return kept;
};

/** The prompt for reading the user's reference pictures, `refs` in the order the pictures are sent. */
export const describeRefsPrompt = (refs) => `You are an art director. The user gave ${refs.length} reference picture(s) for the visuals of one video, in this order:
${refs.map((r, n) => `${n + 1}. id "${r.id}", role: ${r.role === 'style' ? 'take its LOOK (colour, light, mood, texture), not what is in it' : r.role === 'content' ? 'the THING in it should appear in new pictures (a product, a character, a place)' : 'this very picture will be shown as it is (often a software screen)'}`).join('\n')}

For each picture write a short note (at most 25 words) of what matters for its role: for "style" the look; for "content" what the thing looks like, so a model can draw it again; for "asis" what the screen shows and its main buttons or parts.

Then write one "bible": at most 60 words in English that every image prompt of this video will carry so all pictures look like one set. Build it from the style pictures (and the content pictures' recurring things). No text in pictures. With no style picture, describe a clean look that suits the others.

Also give "palette": 3 to 6 main colours of the style pictures as #rrggbb.

Respond with ONLY this JSON:
{"refs":[{"id":"...","note":"..."}],"bible":"...","palette":["#000000"]}`;

/** The model's notes and bible, made safe. */
export const readRefNotes = (answer, refs) => {
  const notes = new Map();
  for (const r of Array.isArray(answer?.refs) ? answer.refs : []) {
    const id = typeof r?.id === 'string' ? r.id : '';
    if (refs.some((x) => x.id === id) && !notes.has(id)) notes.set(id, clean(r?.note, 300));
  }
  return {
    refs: refs.map((r) => ({ id: r.id, note: notes.get(r.id) ?? '' })),
    bible: clean(answer?.bible, 800),
    palette: (Array.isArray(answer?.palette) ? answer.palette : [])
      .filter((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c.trim()))
      .map((c) => c.trim().toLowerCase())
      .slice(0, 6),
  };
};
