/*
 * How to make an animation in Dhvani, for the AI app that makes it: the order
 * of the work, what looks right, and what goes wrong. dhvani_app_comp_presets
 * {guide: true} gives it to every AI app, and /dhvani-animate starts with it.
 * mcp/compTools.test.js holds it to what the engine really does.
 */

/** Things nearly every animation is made of; each draws as it stands. */
export const RECIPES = {
  wordsRise: {
    what: 'Words come up out of a blur, one after another. offset from -100 to 100 with shape rampUp is the wave: the longer it takes, the slower it reads.',
    layer: {
      id: 'title', type: 'text', motionBlur: true, transform: { position: [960, 560] },
      text: {
        text: 'আপনার কথা এখানে', font: 'Hind Siliguri', weight: 700, size: 150, fill: '#ffffff', justify: 'center', anchorGrouping: 'words',
        animators: [{
          props: { position: [0, 110], opacity: 0, blur: [22, 22] },
          selectors: [{ type: 'range', basedOn: 'words', shape: 'rampUp', start: 0, end: 100, offset: { k: [{ t: 0.1, v: -100, e: 'easeInOut' }, { t: 1.4, v: 100 }] } }],
        }],
      },
    },
  },
  numberCounts: {
    what: 'A number counts up: the text itself is an expression.',
    layer: {
      id: 'number', type: 'text', transform: { position: [960, 600] },
      text: { text: { x: 'Math.round(ease(time, 0.3, 1.8, 0, 96)) + "%"', v: '96%' }, font: 'Hind', weight: 700, size: 220, fill: '#ffcf6b', justify: 'center' },
    },
  },
  lineDraws: {
    what: 'A line draws itself out from its middle (trim).',
    layer: {
      id: 'line', type: 'shape', transform: { position: [960, 640] },
      shapes: [
        { ty: 'path', path: { v: [[-420, 0], [420, 0]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], c: false } },
        { ty: 'stroke', color: '#ff8a3d', width: 6, cap: 'round' },
        { ty: 'trim', start: { k: [{ t: 0.6, v: 50, e: 'outExpo' }, { t: 1.4, v: 0 }] }, end: { k: [{ t: 0.6, v: 50, e: 'outExpo' }, { t: 1.4, v: 100 }] } },
      ],
    },
  },
  popsIn: {
    what: 'A thing springs in and settles. The key to the next one says spring: 3 swings, strength 55; give it a second or so.',
    layer: {
      id: 'badge', type: 'shape', transform: { position: [960, 540], scale: { k: [{ t: 0.3, v: [0, 0], e: { spring: 3, strength: 55 } }, { t: 1.5, v: [100, 100] }] } },
      shapes: [{ ty: 'path', path: { shape: 'star', size: 420 } }, { ty: 'fill', color: '#ffcf6b' }],
    },
  },
};

export const STEPS = [
  'Understand it: what it says, to whom, how long, which shape (16:9, 9:16, 1:1, 4:5), and whether it goes over a video or stands alone. Ask only what you cannot decide. Never invent facts, figures, quotes or names: use the user\'s words, letter for letter.',
  'Start: over a video, dhvani_app_import and dhvani_app_edit_only (or the project that is open). From nothing, dhvani_app_new_project with the shape and seconds.',
  'Plan the scenes in a line each (what is seen, what moves, from when to when) before any JSON. One idea a scene. Tell the user the plan when it is longer than one title.',
  'Look at what is ready: dhvani_app_my_animations lists the ones the user kept (use theirs when it fits), dhvani_app_comp_presets the presets, effects, eases and parts. Start from a preset when one is close; write your own comp when none is.',
  'Make it with dhvani_app_add_comp: one comp for a scene, or one for all of them with in and out on each layer. w and h as the picture has them.',
  'Look with dhvani_app_frames: the start, 3-4 moments 0.1-0.2 s apart while things move, the rest, and the end. Fix with dhvani_app_edit_comp and look again until nothing is wrong. Read ignored in every answer: what is named there is not drawn.',
  'To the voice or the music: dhvani_app_comp_sound gives every word\'s second and the beats. A layer with cue comes in on its word and stays on it when the dub moves; one with moves beats with the music (dhvani_app_comp_presets {part: "sound"}).',
  'Music or a sound: dhvani_app_add_clip with an audio file the user gives, and length so that it ends with the picture: what runs on past the end makes the MP4 longer.',
  'Give it settings, so the user changes its words and colours in the Inspector without you: dhvani_app_edit_comp ops [{op: "settings", list: "auto"}], then setting to name them plainly. When it will be used again (a name plate, an opening, a series), keep it with dhvani_app_my_animations.',
  'When the user is happy: dhvani_app_export_video, then dhvani_app_wait. Give the path.',
];

export const LOOKS_RIGHT = [
  'Time to read: a title stays still at least 1 s and about 0.3 s more for each word. Coming in takes 0.4-0.9 s, going 0.2-0.4 s.',
  'Ease everything: out eases (outCubic, outExpo) for coming in, in eases (inCubic) for going, easeInOut for a move on screen. Linear only for what turns or drifts without end.',
  'Not all at once: 0.08-0.15 s between one thing and the next (dhvani_app_edit_comp {op: "stagger"} spaces out layers that are there). One thing moves big, the rest small.',
  'Things that fly go round a bend, not straight (part "path"); things that pop spring (e: "spring") rather than stop dead. One of either in a scene is enough.',
  'Two typefaces and three colours at most, one of them the accent. On 1920×1080, titles from 110 px, nothing under 36 px.',
  'Keep words inside the middle 90 % of the picture; on 9:16 also off the top 12 % and the bottom 20 %, where the apps put their buttons.',
  'Between scenes, carry something over (a colour, a shape, the background), so it is one film.',
];

export const GOES_WRONG = [
  'Layers are top first: the background is the last one.',
  'A text\'s position is the baseline of its first line, not its middle: put it about a third of its size lower than the middle you want.',
  'Keys (t) count from the layer\'s start (0 when it has none), not from in.',
  'Solids, pictures and precomps turn and grow about their middle; shapes about their own 0, 0, so draw a bar up from 0 to make it grow from its foot.',
  'Indian scripts: no tracking (it breaks the line over the letters) and no caps; move words rather than letters when it is read fast. Fonts that come with Dhvani: Hind Siliguri, Noto Serif Bengali (Bangla); Hind, Khand, Teko, Mukta, Eczar, Tiro Devanagari Hindi (Hindi); Mukta Vaani (Gujarati), Mukta Mahee (Punjabi), Mukta Malar (Tamil), Hind Guntur (Telugu), Anek Kannada, Anek Malayalam, Anek Odia. Look at the letters in dhvani_app_frames size large.',
  'A picture or logo is a layer {type: "image", image: {file: absolute path, w?, h?}}, w and h the most room it takes. A smaller file keeps its own size (w and h in the answer): to fill the picture, raise its scale. PNG keeps what is clear. An .svg logo whose parts should move goes in with dhvani_app_add_comp {svgPath} or {op: "svg"}, not as a picture. Longer videos go under the comp with dhvani_app_add_clip.',
  'This engine draws motion graphics: type, shapes, charts, logos, particles, 3D letters, simple figures made of shapes. People, places and footage that look real come from the user, or from dhvani_app_generate_clip, which may cost: ask first.',
];

export const animationGuide = () => ({ steps: STEPS, looksRight: LOOKS_RIGHT, goesWrong: GOES_WRONG, recipes: RECIPES });

const list = (items) => items.map((s, i) => `${i + 1}. ${s}`).join('\n');
/** The same as one message, for the /dhvani-animate command. */
export const animatePrompt = ({ what, shape, seconds, projectId }) =>
  [
    `Make this animation in Dhvani: ${what}`,
    `${projectId ? `On project ${projectId}.` : 'On a new empty project, unless I named a video.'}${shape ? ` Shape ${shape}.` : ''}${seconds ? ` About ${seconds} seconds.` : ''}`,
    `\nHow to work:\n${list(STEPS)}`,
    `\nWhat looks right:\n${list(LOOKS_RIGHT)}`,
    `\nWhat goes wrong:\n${list(GOES_WRONG)}`,
    '\ndhvani_app_comp_presets {guide: true} has recipes to start from.',
  ].join('\n');
