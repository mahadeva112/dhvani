import { integratedLufs, lufsOf } from '../server/lib/soundMix.js';
import type { BusId, SoundTrack, TrackSound, VideoMix } from './videoEdit';

/*
 * What Video edit asks the player to sound like, and the loudness that comes
 * back. Video edit sets it while it is open (null when it closes); the player
 * (components/useTrackMixer.ts) then plays the dub, the original and the
 * music through the MP4's own sums, in services/soundWorklet.ts.
 */

export type Listen = Partial<Record<BusId, boolean>>;

/** A sound track by itself: the bus it joins and what is done to it before. */
export interface MonitorStrip {
  id: string;
  bus?: string;
  sound?: TrackSound;
}

export interface MonitorSound {
  /** The MP4's mix as it is to be heard now. */
  mix: VideoMix;
  /** The stretch the MP4 keeps, for the start-to-end gain. */
  span: { start: number; end: number };
  /** What a mute or solo leaves out while listening; never in the MP4. */
  listen: Listen;
  /** The sound tracks, each with a way of its own into its bus. */
  strips?: MonitorStrip[];
}

/** The sound tracks' ways into the worklet, after the three buses'. */
export const STRIP_INPUTS = 29;
/** `strips` with the input each comes in at. */
export type WorkletIn = Partial<Omit<MonitorSound, 'strips'>> & { strips?: (MonitorStrip & { input: number })[] } & { clock?: { t: number; at: number; rate: number }; /** The AI voice clean-up, compiled (server/lib/voiceClean.js). */ voiceProgram?: WebAssembly.Module };
export interface WorkletOut {
  /** Timeline seconds. */
  t: number;
  /** K-weighted power and the highest sample of the last 100 ms. */
  power: number;
  peak: number;
  playing: boolean;
  buses: Record<SoundTrack, number>;
}
/** The highest sample of the last thirtieth of a second, left and right of what is heard and of each track: for the meters, which move at every frame. */
export interface LevelsOut {
  sides: [number, number];
  /** By bus, and by a sound track's id. */
  tracks: Record<SoundTrack, number> & Record<string, number>;
}

let sound: MonitorSound | null = null;
const listeners = new Set<(sound: MonitorSound | null) => void>();
export const monitorSound = () => sound;
export const setMonitorSound = (next: MonitorSound | null) => {
  sound = next;
  listeners.forEach((l) => l(next));
};
export const onMonitorSound = (listener: (sound: MonitorSound | null) => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Nothing is heard while a voice-over is recorded: the player plays on, silent. */
let hush = false;
const hushListeners = new Set<(on: boolean) => void>();
export const monitorHush = () => hush;
export const setMonitorHush = (on: boolean) => {
  if (on === hush) return;
  hush = on;
  hushListeners.forEach((l) => l(on));
};
export const onMonitorHush = (listener: (on: boolean) => void) => {
  hushListeners.add(listener);
  return () => void hushListeners.delete(listener);
};

let clock: { t: number; rate: number } = { t: 0, rate: 0 };
const clockListeners = new Set<(clock: { t: number; rate: number }) => void>();
/** Where the playhead is and how fast it goes (0 when stopped). */
export const setMonitorClock = (next: { t: number; rate: number }) => {
  clock = next;
  clockListeners.forEach((l) => l(next));
};
export const monitorClock = () => clock;
export const onMonitorClock = (listener: (clock: { t: number; rate: number }) => void) => {
  clockListeners.add(listener);
  return () => void clockListeners.delete(listener);
};

/** The loudness of what has been heard: kept by its place on the timeline, so hearing a part again measures it again. */
export class LoudnessLog {
  private steps: number[] = [];
  private recent: number[] = [];
  private last = { at: -1, playing: false };
  private whole = -Infinity;
  private since = 0;
  peak = 0;
  buses: Record<SoundTrack, number> = { dub: 0, original: 0, music: 0 };
  now = -Infinity;

  add({ t, power, peak, playing, buses }: WorkletOut) {
    this.buses = playing ? buses : { dub: 0, original: 0, music: 0 };
    if (!playing) {
      this.recent = [];
      this.now = -Infinity;
      return;
    }
    this.peak = Math.max(this.peak, peak);
    this.recent = [...this.recent.slice(-29), power];
    this.now = lufsOf(this.recent.reduce((s, p) => s + p, 0) / this.recent.length);
    if (t >= 0) this.steps[Math.round(t * 10)] = power;
    // The whole is worked out twice a second: it goes over every step heard.
    if (++this.since >= 5 || this.whole === -Infinity) {
      this.since = 0;
      this.whole = integratedLufs(this.steps);
    }
  }
  get integrated() {
    return this.whole;
  }
  reset() {
    this.steps = [];
    this.recent = [];
    this.whole = -Infinity;
    this.now = -Infinity;
    this.peak = 0;
  }
}

export const loudnessLog = new LoudnessLog();

const SILENT: LevelsOut = { sides: [0, 0], tracks: { dub: 0, original: 0, music: 0 } };
/** What the meters read: the latest levels, silent again when nothing has come for a while (the player stopped or closed). */
export class LiveLevels {
  private last = SILENT;
  private at = -Infinity;
  add(levels: LevelsOut, now = performance.now()) {
    this.last = levels;
    this.at = now;
  }
  read(now = performance.now()): LevelsOut {
    return now - this.at > 120 ? SILENT : this.last;
  }
}
export const liveLevels = new LiveLevels();

/** The lowest a meter shows, dB. */
export const METER_FLOOR = -60;
export const dbOf = (peak: number) => (peak > 0 ? Math.max(METER_FLOOR, 20 * Math.log10(peak)) : METER_FLOOR);
/** A meter's bar `ms` later: up at once, down 26 dB a second, as a mixing desk's. */
export const meterFall = (shown: number, now: number, ms: number) => Math.max(now, shown - (26 * ms) / 1000, METER_FLOOR);
/** Where a level stands on a meter, 0 at the floor to 1 at 0 dB: the loud end is given more room, as Resolve's. */
export const meterPlace = (db: number) => {
  const marks: [number, number][] = [[METER_FLOOR, 0], [-40, 0.14], [-30, 0.27], [-20, 0.45], [-10, 0.7], [-5, 0.84], [0, 1]];
  if (db <= METER_FLOOR) return 0;
  for (let i = 1; i < marks.length; i++) {
    const [a, x] = marks[i - 1];
    const [b, y] = marks[i];
    if (db <= b) return x + ((db - a) / (b - a)) * (y - x);
  }
  return 1;
};
