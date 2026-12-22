import type { Pose, TextMotionDef } from './textOverlay.ts';

// The same path runs backwards on exit, including its stagger. Time is always
// supplied by the video clock so scrubbing and out-of-order renders agree.
const paths = [
  ['prism', 'Prism focus', 'Prism split'],
  ['shutter', 'Shutter open', 'Shutter close'],
  ['bank', 'Camera bank', 'Camera dive'],
  ['lightSpeed', 'Light speed', 'Warp away'],
  ['vortex', 'Vortex', 'Spiral away', 'letters'],
  ['scatter', 'Particle gather', 'Particle burst', 'letters'],
  ['hinge', 'Letter hinges', 'Fold away', 'letters'],
  ['zipper', 'Zip together', 'Unzip', 'letters'],
  ['magnet', 'Magnetic pull', 'Repel', 'letters'],
  ['helix', 'Double helix', 'Unwind helix', 'letters'],
  ['domino', 'Domino rise', 'Domino fall', 'letters'],
  ['lens', 'Focus sweep', 'Focus dissolve', 'letters'],
  ['rubber', 'Rubber drop', 'Rubber lift', 'letters'],
  ['fan', 'Fan open', 'Fan close', 'letters'],
  ['vault', 'Word vault', 'Word tumble', 'words'],
  ['shuffle', 'Card shuffle', 'Deal away', 'words'],
  ['pendulum', 'Swing down', 'Swing up', 'words'],
  ['depth', 'Depth rush', 'Push past lens', 'words'],
  ['rebound', 'Word rebound', 'Spring away', 'words'],
  ['blinds', 'Word blinds', 'Close blinds', 'words'],
] as const;

export type AdvancedIn = typeof paths[number][0];
export type AdvancedOut = `${AdvancedIn}Out`;
export const advancedIns: TextMotionDef<AdvancedIn>[] = paths.map(([id, label, , by]) => ({ id, label, by, family: 'Advanced' }));
export const advancedOuts: TextMotionDef<AdvancedOut>[] = paths.map(([id, , label, by]) => ({ id: `${id}Out`, label, by, family: 'Advanced' }));
const entrances = new Set<string>(advancedIns.map((m) => m.id));
const exits = new Map<string, AdvancedIn>(paths.map(([id]) => [`${id}Out`, id]));
export const isAdvancedIn = (id: string): id is AdvancedIn => entrances.has(id);
export const entryForExit = (id: string) => exits.get(id);

const tau = 2 * Math.PI;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const random = (k: number) => {
  const x = Math.sin(71.31 * k + 12.1) * 43758.5453;
  return x - Math.floor(x);
};

export function advancedPose(id: AdvancedIn, progress: number, k = 0, n = 1, step = 1): Partial<Pose> {
  if (progress <= 0) return { alpha: 0 };
  if (progress >= 1) return {};
  const side = k % 2 ? -1 : 1;
  const position = n <= 1 ? 0 : 2 * k / (n - 1) - 1;
  // Odd and even lines both start with their central letter(s) for radial paths.
  const center = Math.floor(Math.abs(2 * k - n + 1) / 2) / Math.max(1, Math.floor((n - 1) / 2));
  const rank = n <= 1 ? 0 : id === 'scatter' ? random(k) : id === 'magnet' || id === 'fan' || id === 'vortex' ? center : k / (n - 1);
  const spread = n <= 1 ? 0 : Math.min(0.85, 0.48 * step);
  const t = clamp((progress - rank * spread) / (1 - spread));
  if (t <= 0) return { alpha: 0 };
  if (t >= 1) return {};
  const r = (1 - t) ** 2;
  const alpha = clamp(t * 3);
  const spring = r * Math.cos(t * tau * 1.25);
  const arc = Math.sin(Math.PI * t);
  switch (id) {
    case 'prism': return { alpha, scale: 1 + 0.48 * r, rgb: 0.28 * r, blur: 0.16 * r, spacing: 0.24 * r };
    case 'shutter': return { alpha, sy: 1 - 0.98 * r, sx: 1 + 0.32 * r, glow: 0.9 * arc, blur: 0.08 * r };
    case 'bank': return { alpha, dx: -1.8 * r, dy: 0.9 * r - 0.24 * arc, rot: -0.36 * r, scale: 1 - 0.44 * r, blur: 0.12 * r };
    case 'lightSpeed': return { alpha, dx: -3 * r, sx: 1 + 1.4 * r, sy: 1 - 0.65 * r, smear: -0.55 * r, rgb: 0.09 * r };
    case 'vortex': {
      const angle = k * 2.4 + tau * r;
      return { alpha, dx: 2 * r * Math.cos(angle), dy: 2 * r * Math.sin(angle), rot: -4 * r, scale: 1 - 0.9 * r };
    }
    case 'scatter': {
      const angle = tau * random(k + 31);
      const radius = (1.6 + 1.8 * random(k + 87)) * r;
      return { alpha, dx: radius * Math.cos(angle), dy: radius * Math.sin(angle), rot: side * 3 * r, scale: 1 - 0.85 * r };
    }
    case 'hinge': return { alpha, sx: 1 - 0.98 * spring, dx: 0.34 * spring, rot: -0.13 * r };
    case 'zipper': return { alpha, dy: side * 1.6 * r, rot: side * 0.34 * r, squash: 1 + 0.6 * r };
    case 'magnet': return { alpha, dx: (position * 2.5 + side * 0.4) * spring, scale: 1 - 0.65 * r };
    case 'helix': return { alpha, dx: -1.6 * r, dy: side * Math.sin(tau * t) * (1 - t), scale: 1 + side * 0.6 * r, rot: -side * r };
    case 'domino': return { alpha, rot: -1.5 * spring, dx: -0.55 * spring, dy: 0.46 * r };
    case 'lens': return { alpha: t, scale: 1 + 0.62 * r, blur: 0.33 * r, dy: 0.2 * r };
    case 'rubber': return { alpha, dy: -1.45 * spring, squash: 1 + 0.82 * spring, scale: 1 - 0.35 * spring };
    case 'fan': return { alpha, rot: position * 1.45 * r, dx: -position * 2 * r, dy: (1 - position ** 2) * r, scale: 1 - 0.7 * r };
    case 'vault': return { byWord: true, alpha, dx: -1.8 * r, dy: 0.75 * r - 0.78 * arc, rot: -0.55 * r };
    case 'shuffle': return { byWord: true, alpha, dx: side * 2.6 * r, dy: -0.52 * arc, rot: side * 0.3 * spring, scale: 1 - 0.26 * r };
    case 'pendulum': return { byWord: true, alpha, dx: 1.2 * spring, dy: -0.9 * spring ** 2, rot: -0.68 * spring };
    case 'depth': return { byWord: true, alpha, scale: 1 + 1.85 * r, blur: 0.22 * r, dy: side * 0.38 * r };
    case 'rebound': return { byWord: true, alpha, dy: 1.1 * spring, scale: 1 - 0.72 * spring, rot: side * 0.16 * spring };
    case 'blinds': return { byWord: true, alpha, sy: 1 - 0.98 * spring, dy: side * 0.48 * r, blur: 0.08 * r };
  }
}

const cycles = [
  ['orbit', 'Camera orbit', 3.2],
  ['prismPulse', 'Prism pulse', 2.4],
  ['tide', 'Rolling tide', 2.2, 'letters'],
  ['ripple', 'Lens ripple', 1.8, 'letters'],
  ['twist', 'Ribbon twist', 2.5, 'letters'],
  ['driftField', 'Weightless', 3.6, 'letters'],
  ['ticker', 'Flip wave', 2.4, 'letters'],
  ['bounceBeat', 'Word beat', 1.4, 'words'],
  ['swingBeat', 'Word swing', 2.8, 'words'],
  ['spotlight', 'Word spotlight', 3, 'words'],
] as const;
export type AdvancedLoop = typeof cycles[number][0];
export const advancedLoops: TextMotionDef<AdvancedLoop>[] = cycles.map(([id, label, , by]) => ({ id, label, by, family: 'Advanced' }));
export const advancedPeriods = Object.fromEntries(cycles.map(([id, , seconds]) => [id, seconds])) as Record<AdvancedLoop, number>;

export function cyclePose(id: string, phase: number, k = 0, step = 1): Partial<Pose> {
  const angle = tau * (phase - k * 0.11 * step);
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  const beat = Math.max(0, c) ** 4;
  switch (id) {
    case 'orbit': return { dx: 0.21 * c, dy: 0.12 * s, rot: 0.035 * c, scale: 1 + 0.06 * s };
    case 'prismPulse': return { rgb: 0.07 * beat, glow: 0.65 * beat, scale: 1 + 0.025 * beat };
    case 'tide': return { dy: 0.18 * s, rot: -0.14 * c, scale: 1 + 0.07 * c };
    case 'ripple': return { scale: 1 + 0.26 * beat, dy: -0.09 * beat };
    case 'twist': return { sy: 0.8 + 0.2 * s, rot: 0.23 * c, dy: 0.12 * c };
    case 'driftField': {
      const a = tau * (phase + random(k) * step);
      return { dx: 0.045 * Math.cos(a), dy: 0.13 * Math.sin(a), rot: 0.11 * Math.sin(2 * a) };
    }
    case 'ticker': return { sx: 1 - 0.93 * beat, dy: -0.09 * beat, alpha: 1 - 0.5 * beat };
    case 'bounceBeat': return { byWord: true, dy: -0.25 * beat, scale: 1 + 0.12 * beat };
    case 'swingBeat': return { byWord: true, dy: 0.13 * c, rot: 0.08 * s };
    case 'spotlight': return { byWord: true, alpha: 0.55 + 0.45 * beat, scale: 1 + 0.1 * beat, mark: beat };
    default: return {};
  }
}
