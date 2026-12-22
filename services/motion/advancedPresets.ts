import type { Preset } from './presets.ts';
import { blur, EASE, exit, fadeBoth, fadeOut, letter, move, SOFT_FILL, steps, text, tween } from './presetKit.ts';

// Caption tracks use frame-relative offsets. The player fits them to short
// cues and applies the editor's speed, letter order and timing overrides.
const advanced = (id: string, name: string, desc: string, tracks: Preset['tracks'], stepMs?: number): Preset => ({
  id, name, desc, tracks, family: 'Advanced', status: 'testing',
  ...(stepMs ? { letters: { order: 'ltr', stepMs } as const } : {}),
  ...(tracks.some((track) => track.input === 'SoftnessX1') ? { fixed: [SOFT_FILL] } : {}),
});
const letterFade = () => text.opacity([{ at: 0, v: 1 }, ...fadeOut(220)]);

export const ADVANCED_PRESETS: Preset[] = [
  advanced('bankTurn', 'Bank Turn', 'Sweep along an arc and tilt away on exit.', [
    move.at([...steps([[0, [0.42, 0.46]], [270, [0.49, 0.515]], [570, [0.5, 0.5]]]), ...exit([0.5, 0.5], [0.56, 0.48], 260)]),
    move.angle([...tween(9, 0, 570), ...exit(0, -6, 260)]), fadeBoth(230, 260),
  ]),
  advanced('snapLens', 'Snap Lens', 'Rush through a blurred close-up and rebound into focus.', [
    move.size(steps([[0, 1.85], [270, 0.92], [440, 1.03], [600, 1]], EASE.out)),
    ...blur([...tween(8, 0, 350), ...exit(0, 5, 200)]), fadeBoth(180, 200),
  ]),
  advanced('trackingTunnel', 'Tracking Tunnel', 'Wide, soft letters tighten into a sharp title, then push forward.', [
    text.spacing(tween(1.26, 1, 720)),
    move.size([...tween(0.76, 1, 720), ...exit(1, 1.2, 320)]), ...blur(tween(5, 0, 510)), fadeBoth(390, 320),
  ]),
  advanced('bassHit', 'Bass Hit', 'A double impact with a quick downward exit.', [
    move.size(steps([[0, 0.55], [135, 1.16], [230, 0.96], [350, 1.08], [500, 1]], EASE.out)),
    move.at(exit([0.5, 0.5], [0.5, 0.44], 190)), fadeBoth(100, 190),
  ]),
  advanced('foldChain', 'Fold Chain', 'Letters turn from edge-on and settle in sequence.', [
    letter.sizeX(steps([[0, 0.03], [210, 1.2], [340, 0.94], [460, 1]])),
    letter.offset(tween([0.014, 0], [0, 0], 340)), letter.opacity(tween(0, 1, 140)), letterFade(),
  ], 38),
  advanced('rubberKeys', 'Rubber Keys', 'A falling row of letters squashes and springs back.', [
    letter.offset(steps([[0, [0, 0.045]], [210, [0, -0.004]], [330, [0, 0.007]], [490, [0, 0]]])),
    letter.sizeY(steps([[0, 1.45], [210, 0.63], [330, 1.18], [490, 1]])), letter.opacity(tween(0, 1, 170)), letterFade(),
  ], 32),
  advanced('arcRelay', 'Arc Relay', 'Each letter hops across the baseline from the left.', [
    letter.offset(steps([[0, [-0.045, -0.008]], [200, [-0.02, 0.026]], [420, [0, 0]]])),
    ...letter.size(tween(0.48, 1, 420, EASE.back)), letter.opacity(tween(0, 1, 210)), letterFade(),
  ], 42),
  advanced('focusTrain', 'Focus Train', 'Letters approach from depth as the lens pulls into focus.', [
    ...letter.size(tween(1.92, 1, 480)), letter.opacity(tween(0, 1, 320)),
    ...blur(tween(6, 0, 600)), move.angle(tween(-3, 0, 600)), letterFade(),
  ], 35),
];
