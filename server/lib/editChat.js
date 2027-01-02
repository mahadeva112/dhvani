/**
 * Chat (Video edit): the user says in their own words what should be on the
 * video; the model turns one sentence into a list of steps the app can do.
 * It makes nothing itself: pictures are made and changed by the picture model
 * (routes/editChat.js), texts are ordinary text clips (services/sayIt.ts
 * checks their words again), an animation is drawn by a request of its own
 * (chatAnimation.js), and all of it stays a draft until it is kept.
 * A format (services/formats.ts) goes on the whole video, to be kept or taken
 * off the same way; one that was not named is picked by what it is for, and
 * asked about when that does not settle it.
 *
 * What was not understood, or cannot be done here, always comes back in "not":
 * a part of the sentence is never dropped in silence.
 */
import { SAY_FIELDS } from './sayIt.js';

export const MAX_CHAT = 2000;
/** The most one sentence may do at once. */
export const MAX_STEPS = 8;
/** Each is drawn, looked at and put right: several requests. */
export const MAX_ANIMATIONS = 3;
/** As many as the user can keep (server/lib/formats.js), and those that come with the app. */
const MAX_FORMATS = 220;
const ZOOMS = ['in', 'out', 'left', 'right', 'none'];
/** A text gets the ready animations; one of its own is an "animate" step. */
const TEXT_FIELDS = SAY_FIELDS.filter((k) => !['build', 'words', 'keys', 'start', 'end'].includes(k));

const line = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isNum = (value) => value !== null && value !== '' && typeof value !== 'boolean' && Number.isFinite(Number(value));
const num = (value, fallback) => (isNum(value) ? Number(value) : fallback);
const list = (raw, max) => (Array.isArray(raw) ? raw : []).slice(0, max);

/** The request made safe; null when nothing was said. */
export const chatRequest = (body) => {
  const say = typeof body?.say === 'string' ? body.say.trim().slice(0, MAX_CHAT) : '';
  if (!say) return null;
  const spoken = (raw) => {
    const text = line(raw?.text, 400);
    return text && num(raw?.end, 0) > num(raw?.start, 0) ? { n: Math.max(1, Math.round(num(raw.n, 1))), start: num(raw.start, 0), end: num(raw.end, 0), text } : null;
  };
  const options = (raw) =>
    list(raw, 200)
      .map((o) => ({ id: line(o?.id, 40), label: line(o?.label, 60) }))
      .filter((o) => o.id);
  const o = body?.options ?? {};
  return {
    say,
    before: list(body?.before, 200).slice(-8).map((t) => ({ said: line(t?.said, 400), did: line(t?.did, 400) })).filter((t) => t.said),
    line: spoken(body?.line),
    lines: list(body?.lines, 12).map(spoken).filter(Boolean),
    things: list(body?.things, 40)
      .map((t) => ({
        id: line(t?.id, 60),
        kind: t?.kind === 'text' || t?.kind === 'animation' ? t.kind : 'picture',
        name: line(t?.name, 120),
        start: num(t?.start, 0),
        end: num(t?.end, 0),
        ...(t?.draft === true ? { draft: true } : {}),
        ...(t?.picked === true ? { picked: true } : {}),
        ...(ZOOMS.includes(t?.zoom) ? { zoom: t.zoom } : {}),
        ...(t?.now && typeof t.now === 'object' && !Array.isArray(t.now) ? { now: t.now } : {}),
      }))
      .filter((t) => t.id),
    frame: body?.frame === true,
    canFrame: body?.canFrame !== false,
    marked: line(body?.marked, 200),
    reference: body?.reference === true,
    aspect: Math.min(4, Math.max(0.25, num(body?.aspect, 16 / 9))),
    playhead: Math.max(0, num(body?.playhead, 0)),
    length: Math.max(0.5, num(body?.length, 10)),
    formats: list(body?.formats, MAX_FORMATS)
      .map((f) => ({ id: line(f?.id, 80), name: line(f?.name, 60), uses: line(f?.uses, 300), about: line(f?.about, 200), ...(f?.ready === true ? { ready: true } : {}) }))
      .filter((f) => f.id && f.name),
    formatOn: line(body?.formatOn?.id, 80) ? { id: line(body.formatOn.id, 80), name: line(body.formatOn.name, 60), noTitle: body.formatOn.noTitle === true } : null,
    options: { effects: options(o.effects), animIn: options(o.animIn), animOut: options(o.animOut), loops: options(o.loops), fontKinds: options(o.fontKinds) },
  };
};

const FORMAT_STEP = `7. One of the FORMATS put on the whole video, at most one: {"do":"format","of":ID,"title":"…","sub":"…"}
   Which one:
   - The user names it, in any script or spelling: that one.
   - They do not name it but say what kind of video this is, or ask for the design that suits it: the one whose "for" says that kind. An empty "for" says nothing: then its name may. What is said in the lines may show the kind when the user does not say it. A "ready" one only when it is named, or when the user has none of their own.
   - Only when exactly one fits. Say in "reply" which one it is and, when it was not named, why. When none fits, or more than one could, give no such step: ask which in "ask", with the names of those it could be.
   title and sub: ONLY words the user gave for the video's title (sub: its second line), letter for letter. Never write, translate or correct them; leave them out when none were given.
`;
const named = (items) => items.map((o) => (o.label && o.label.toLowerCase() !== o.id.toLowerCase() ? `${o.id} (${o.label})` : o.id)).join(', ');
const secs = (n) => n.toFixed(2);

export const chatPrompt = (r) => `You are an expert video editor's assistant. The user talks to you in any language or mix (Bangla, Hindi, English, or these typed in Latin letters). Turn what they say into steps for the video.

THE VIDEO: width ÷ height is ${r.aspect.toFixed(3)}, ${secs(r.length)} s long; the playhead is at ${secs(r.playhead)} s.
${r.line ? `THE LINE AT THE PLAYHEAD ("this line", "here"): line ${r.line.n}, ${secs(r.line.start)} to ${secs(r.line.end)} s: """${r.line.text}"""` : 'No line is spoken at the playhead: "here" is from the playhead on.'}
${r.lines.length ? `LINES NEAR IT:\n${r.lines.map((l) => `- line ${l.n}, ${secs(l.start)} to ${secs(l.end)} s: ${l.text}`).join('\n')}` : ''}
${r.things.length ? `WHAT IS THERE AND CAN BE CHANGED ("draft": made in this chat, not kept yet; "picked": the user has it picked, "it" and "this" usually mean it):\n${r.things.map((t) => JSON.stringify(t)).join('\n')}` : 'NOTHING IS THERE YET THAT CAN BE CHANGED.'}
${r.frame ? 'THE USER GAVE THE VIDEO’S OWN FRAME AT THE PLAYHEAD to change: a change of the picture is about it ("of":"frame").' : ''}
${r.marked ? `THE USER MARKED A PLACE on the picture: ${r.marked}. "this", "here" and "it" in a picture change mean what is in that place.` : ''}
${r.reference ? 'THE USER ADDED A PICTURE OF THEIR OWN: the picture model sees it too ("like this picture", "these colours").' : ''}
${r.formats.length ? `FORMATS, each a whole design saved under a name ("for": which videos the user keeps it for; "about": how it looks; "ready": comes with the app, not the user's own):\n${r.formats.map(({ uses, ...f }) => JSON.stringify({ ...f, ...(uses ? { for: uses } : {}) })).join('\n')}` : ''}
${r.formatOn ? `THE FORMAT ON THIS VIDEO NOW, not kept yet: "${r.formatOn.name}" (id ${r.formatOn.id}).${r.formatOn.noTitle ? ' It still waits for the words of its title: when the user gives them, put the same format on again with "title".' : ''}` : ''}
${r.before.length ? `\nBEFORE, oldest first (all done already, never again):\n${r.before.map((t) => `- user: ${t.said}\n  done: ${t.did || 'nothing'}`).join('\n')}` : ''}

WHAT THE USER SAYS NOW:
"""
${r.say}
"""

STEPS you can give, in the order they should happen (at most ${MAX_STEPS}):
1. A new picture over the video:
   {"do":"picture","name":"1 to 3 words in the user's language","prompt":"what is in the picture, in English","zoom":Z,"start":seconds,"end":seconds}
   The prompt is for a picture model: the subject, the place, the light, the mood, photographic unless another style is said. No text in the picture unless asked for.
2. A picture changed (day to night, take something away, put something in, other colours):
   {"do":"edit","of":ID${r.canFrame ? ' or "frame"' : ''},"name":"1 to 3 words: what it becomes","prompt":"in English: exactly what to change, and nothing else"}
   "of" is the id of a picture above${r.canFrame ? ', or "frame" for the video’s own picture at the playhead' : ''}.
3. A picture moved, held longer or shorter, or its slow zoom changed: {"do":"move","of":ID,"zoom":Z,"start":seconds,"end":seconds} (only what changes).
4. A text: {"do":"text","of":ID of a text above, or null for a new one,"start":seconds,"end":seconds,"change":{…}}
   change holds only what is asked for:
   - text: ONLY words the user gave for it, letter for letter (usually in quotes). Never write, translate, correct or add a word. Without words given, leave it out: a new text then shows the line's own words.
   - x, y: its middle, 0 to 1 across and down. size: letter height in % of the picture's height, 2 to 30 (a title 9 to 15).
   - color, accent: "#rrggbb" (accent is the look's second colour). effect: ${named(r.options.effects) || 'plain'}.
   - fontKind: ${named(r.options.fontKinds) || 'sans'}. bold: true or false. rotation: degrees. behind: true puts it behind the person.
   - animIn: ${named(r.options.animIn) || 'fade'}. animSeconds: 0.1 to 1.5. animOut: ${named(r.options.animOut) || 'fade'}. outSeconds: 0.1 to 1.5. loop: ${named(r.options.loops) || 'none'}. loopSpeed: 0.25 to 3.
5. A draft above taken away: {"do":"remove","of":ID}. Only what has "draft":true; anything else goes in "not" (the user picks it and presses Delete).
6. An animation (motion graphics, drawn by a motion designer after you): {"do":"animate","of":ID of an animation above, or null for a new one,"name":"1 to 3 words in the user's language","brief":"…","start":seconds,"end":seconds}
   For anything drawn that moves (a lamp that lights, a sun that rises, sparks, confetti, a logo or title scene, a chart, a number that counts, arrows, 3D letters), or words that move in a way the ready animIn, loop and animOut cannot.
   brief, in English: what is seen, in which order it comes, the colours and the mood, all the user asked for and no more. Put the user's words that are to show in it letter for letter, in quotes, in their own script; never words of your own.
   One moment is ONE animation, with all its words and things in it: never a picture or text beside it for the same wish. At most ${MAX_ANIMATIONS}.
   end: as long as it is said to last; left out, it lasts as the line does, or 6 seconds. To change one that is there give its id and what changes; only to move it or show it longer, leave brief out.
   It cannot draw people, places or things that look real: those are a "picture".
${r.formats.length ? FORMAT_STEP : ''}${r.formatOn ? 'The format on this video taken off again: {"do":"formatOff"}\n' : ''}Z is "in" (slowly closer), "out" (slowly away), "left" or "right" (gliding across) or "none". Leave zoom out when it is not spoken of.
Leave start and end out for the line at the playhead (or 4 seconds from the playhead when there is none); give them when another line or time is named.

RULES
- One sentence may hold several wishes: do every one of them. "Put a river here, zoom in slowly, yellow words on top" is a picture with "zoom":"in" and a text.
- A new picture replaces nothing: to change the one that is there, use "edit" with its id, never a new "picture".
- Several changes of the same picture in one sentence are ONE "edit"; what a new picture should be like all goes in its one prompt.
- People in a picture: never a change of anyone's face, body, age, clothes or pose, and never a picture of a real, named person. Put such a wish in "not" and say why. What is around them may change.
- Cutting the video, its sound, its captions, the dub and exporting are not done here: put them in "not".${r.formats.length ? ` How the captions look changes here only with a format. Saving or changing a format is done on the Format page beside this chat ("Save as a format"): say so in "not".` : ' Formats (a whole design saved under a name) cannot be put on here now: put that in "not".'}
- A plain text that only fades, drops or glows in is a "text", not an animation.
- Every part of the sentence you did not turn into a step goes in "not", in the user's own words with a short reason. Nothing is left out in silence.
- Fill "ask" (and give no steps) only when you cannot tell what is wanted.

ANSWER with ONLY this JSON:
{"reply":"what you did, one or two short plain sentences","steps":[…],"not":["…"],"ask":""}
"reply", "not" and "ask" are in the language and script the user wrote in.`;

/** A step's words, line by line: what is shown is checked against what the user said (services/editChatStore.ts). */
const words = (value) => (typeof value === 'string' ? value.trim().slice(0, 200) : '');
const spanOf = (raw) => ({ ...(isNum(raw.start) ? { start: Math.max(0, Number(raw.start)) } : {}), ...(isNum(raw.end) ? { end: Math.max(0, Number(raw.end)) } : {}) });

/** The model's answer made safe: only steps the app has, on things that are there. */
export const readChat = (answer, request) => {
  const raw = Array.isArray(answer) ? answer[0] : answer;
  const kindOf = new Map((request?.things ?? []).map((t) => [t.id, t.kind]));
  const drafts = new Set((request?.things ?? []).filter((t) => t.draft).map((t) => t.id));
  const not = list(raw?.not, 8).map((s) => line(s, 300)).filter(Boolean);
  const formats = request?.formats ?? [];
  /** By its id, or by its name where the model gave that. */
  const formatOf = (of) => formats.find((f) => f.id === of) ?? formats.find((f) => f.name.toLowerCase() === of.toLowerCase());
  const ask = line(raw?.ask, 300);
  const steps = [];
  let lost = 0;
  let animations = 0;
  for (const s of list(raw?.steps, 40)) {
    const of = typeof s?.of === 'string' ? s.of.trim() : '';
    const prompt = typeof s?.prompt === 'string' ? s.prompt.trim().slice(0, 4000) : '';
    const name = line(s?.name, 60);
    const zoom = ZOOMS.includes(s?.zoom) ? { zoom: s.zoom } : {};
    let step = null;
    if (s?.do === 'picture' && prompt) step = { do: 'picture', name, prompt, ...zoom, ...spanOf(s) };
    else if (s?.do === 'edit' && prompt && (of === 'frame' ? request?.canFrame !== false : kindOf.get(of) === 'picture')) step = { do: 'edit', of, name, prompt };
    else if (s?.do === 'move' && kindOf.get(of) === 'picture') {
      const change = { ...zoom, ...spanOf(s) };
      if (Object.keys(change).length) step = { do: 'move', of, ...change };
    } else if (s?.do === 'text' && (!of || kindOf.get(of) === 'text')) {
      const given = s.change && typeof s.change === 'object' && !Array.isArray(s.change) ? s.change : {};
      const change = Object.fromEntries(TEXT_FIELDS.filter((k) => Object.hasOwn(given, k) && given[k] !== undefined && given[k] !== null).map((k) => [k, given[k]]));
      if (!of || Object.keys(change).length || isNum(s.start) || isNum(s.end)) step = { do: 'text', of: of || null, change, ...spanOf(s) };
    } else if (s?.do === 'animate' && (!of || kindOf.get(of) === 'animation')) {
      const brief = typeof s.brief === 'string' ? s.brief.trim().slice(0, 4000) : '';
      if (brief ? animations < MAX_ANIMATIONS : of && Object.keys(spanOf(s)).length) step = { do: 'animate', of: of || null, name, brief, ...spanOf(s) };
      if (step && brief) animations++;
    } else if (s?.do === 'remove' && drafts.has(of)) step = { do: 'remove', of };
    else if (s?.do === 'format' && of && formatOf(of)) {
      // Still asking which one is meant: none goes on before the answer.
      if (ask) continue;
      // One video has one format.
      if (!steps.some((x) => x.do === 'format')) step = { do: 'format', of: formatOf(of).id, ...(words(s.title) && { title: words(s.title) }), ...(words(s.sub) && { sub: words(s.sub) }) };
    } else if (s?.do === 'formatOff' && request?.formatOn) step = { do: 'formatOff' };
    if (step && steps.length < MAX_STEPS) steps.push(step);
    else lost++;
  }
  // `lost`: steps the app could not take; the chat says so (services/editChat.ts).
  return { reply: line(raw?.reply, 600), steps, not, ask, lost };
};

/** What the picture model is told: the change, and everything that must stay. */
export const picturePrompt = ({ prompt, marked, reference }) =>
  [
    'Change the first picture exactly as asked, and give back the whole picture in the same size, shape and framing.',
    marked ? `The change is only in this place of the picture: ${marked}. Everything outside it stays exactly as it is.` : 'Everything that is not named stays exactly as it is: the composition, the things in it, their places.',
    reference ? 'The second picture is only for reference (its colours, light, style, or the thing named); do not copy it in whole.' : '',
    'Never change the face, body, age, clothes or pose of any person in it, and add no words.',
    `THE CHANGE: ${prompt}`,
  ]
    .filter(Boolean)
    .join('\n');

/** A new picture's prompt with the shape it will be shown in: the gateway's request has no size every model takes. */
export const newPicturePrompt = (prompt, aspect) => {
  const shape = aspect > 1.2 ? `wide, landscape (${aspect > 1.6 ? '16:9' : '4:3'})` : aspect < 0.85 ? `tall, portrait (${aspect < 0.65 ? '9:16' : '4:5'})` : 'square (1:1)';
  return `${prompt}\n\nThe picture is ${shape} and fills the whole frame, with no border and no words in it unless asked for above. No real, named person.`;
};
