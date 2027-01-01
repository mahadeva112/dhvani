import { createAppIcon } from './createAppIcon';

/*
 * The big marks of Video edit's left rail and Motion's (docs/rail-icons-mocks.html, Mock A), drawn on the
 * 20 px grid they are shown at. Each says what its page holds, in one colour.
 */
const DIAMONDS = 'M5 12l3 3-3 3-3-3zM15 2l3 3-3 3-3-3z';

/** Talking with the editor: what is said, in a speech bubble. */
export const ChatIcon = createAppIcon({
  name: 'rail-chat',
  size: 20,
  node: [
    ['path', { d: 'M4.75 3.75h10.5a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2h-5l-4 3v-3h-1.5a2 2 0 0 1-2-2v-6.5a2 2 0 0 1 2-2z' }],
    ['path', { d: 'M6.25 7.75h7.5M6.25 10.75h4.5' }],
  ],
});

/** Videos and pictures brought in: a pile of clips. */
export const MediaIcon = createAppIcon({
  name: 'rail-media',
  size: 20,
  node: [
    ['rect', { x: 2.75, y: 7.75, width: 14.5, height: 9.5, rx: 2 }],
    ['path', { d: 'M4.75 5.25h10.5M6.75 2.75h6.5' }],
    ['path', { solid: true, d: 'M8.5 10.3v4.4a.4.4 0 0 0 .61.34l3.6-2.2a.4.4 0 0 0 0-.68l-3.6-2.2a.4.4 0 0 0-.61.34z' }],
  ],
});

/** Words on the picture. */
export const TitlesIcon = createAppIcon({ name: 'rail-titles', size: 20, node: [['path', { d: 'M2.75 2.75h14.5v4h-5v10.5h-4.5v-10.5h-5z' }]] });

/** Animations and transitions: a thing on the move, and where it was. */
export const EffectsIcon = createAppIcon({
  name: 'rail-effects',
  size: 20,
  node: [
    ['circle', { cx: 12, cy: 10, r: 5.25 }],
    ['path', { opacity: 0.75, d: 'M5.9 4.5a8 8 0 0 0 0 11' }],
    ['path', { opacity: 0.45, d: 'M2.6 5.6a9.4 9.4 0 0 0 0 8.8' }],
  ],
});

export const CaptionsIcon = createAppIcon({
  name: 'rail-captions',
  size: 20,
  node: [
    ['rect', { x: 2.75, y: 3.75, width: 14.5, height: 12.5, rx: 2 }],
    ['path', { d: 'M5.75 10.25h2.5M11.25 10.25h3M5.75 13.25h5M13.75 13.25h.5' }],
  ],
});

/** Red, green and blue where they meet. */
export const ColorIcon = createAppIcon({
  name: 'rail-color',
  size: 20,
  layered: true,
  node: [
    ['circle', { cx: 10, cy: 6.75, r: 4.5 }],
    ['circle', { cx: 6.75, cy: 12.25, r: 4.5 }],
    ['circle', { cx: 13.25, cy: 12.25, r: 4.5 }],
  ],
});

export const AudioIcon = createAppIcon({
  name: 'rail-audio',
  size: 20,
  node: [
    ['path', { d: 'M2.75 8.75v2.5M9.75 2.75v14.5M16.75 8.75v2.5' }],
    ['path', { opacity: 0.5, d: 'M6.25 5.75v8.5M13.25 5.75v8.5' }],
  ],
});

/** A chip. Never a sparkle. */
export const AiToolsIcon = createAppIcon({
  name: 'rail-ai',
  size: 20,
  node: [
    ['rect', { x: 4.75, y: 4.75, width: 10.5, height: 10.5, rx: 2 }],
    ['path', { d: 'M7.75 2.25v2.5M12.25 2.25v2.5M7.75 15.25v2.5M12.25 15.25v2.5M2.25 7.75h2.5M2.25 12.25h2.5M15.25 7.75h2.5M15.25 12.25h2.5' }],
    ['path', { solid: true, d: 'M9 8h2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z' }],
  ],
});

/** Two keys and the curve between them. */
export const MotionIcon = createAppIcon({
  name: 'rail-motion',
  size: 20,
  node: [
    ['path', { d: DIAMONDS }],
    ['path', { d: 'M8 15h.25C12 15 8 5 11.75 5H12' }],
  ],
});

/*
 * Link in Video edit's timeline bar: the voice over its caption. The chain beside it is a clip and its own
 * sound, as on the clips themselves, so the two never look alike.
 */
const VOICE = 'M10 2.25v8M6.25 4.25v4M13.75 4.25v4M2.75 5.5v1.5M17.25 5.5v1.5';

/** Captions and the dub move together. */
export const CaptionVoiceIcon = createAppIcon({
  name: 'caption-voice',
  size: 20,
  node: [
    ['path', { d: VOICE }],
    ['path', { solid: true, d: 'M3.75 13h12.5a1.5 1.5 0 0 1 1.5 1.5v1.75a1.5 1.5 0 0 1-1.5 1.5h-12.5a1.5 1.5 0 0 1-1.5-1.5v-1.75a1.5 1.5 0 0 1 1.5-1.5z' }],
  ],
});

/** Each moves on its own: the voice fainter, the caption empty. */
export const CaptionVoiceOffIcon = createAppIcon({
  name: 'caption-voice-off',
  size: 20,
  node: [
    ['path', { opacity: 0.5, d: VOICE }],
    ['rect', { x: 2.75, y: 13.25, width: 14.5, height: 4, rx: 1.5 }],
  ],
});

/** The Blade: a razor, its corners notched and the slot along its middle. */
export const BladeIcon = createAppIcon({
  name: 'blade',
  size: 20,
  node: [
    ['path', { d: 'M12.75 1.75l5.5 5.5-1.5 1.5.5 1-7.5 7.5-1-.5-1.5 1.5-5.5-5.5 1.5-1.5-.5-1 7.5-7.5 1 .5z' }],
    ['path', { d: 'M7.75 12.25l4.5-4.5' }],
  ],
});

/**
 * Trim: the two ends that meet at a cut, tall and thin, with a full arrow either side for the way each goes
 * (user's picture, 2027-01-01). On its 20 px every line is one whole pixel, and two are free between the ends.
 */
export const TrimIcon = createAppIcon({
  name: 'trim',
  size: 20,
  weight: 1,
  node: [
    ['path', { d: 'M5.5 .5h1a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-1' }],
    ['path', { d: 'M14.5 .5h-1a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h1' }],
    ['path', { solid: true, d: 'M4 5.5v9l-4-4.5z' }],
    ['path', { solid: true, d: 'M16 5.5v9l4-4.5z' }],
  ],
});
