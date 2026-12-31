import voiceCleanUrl from '../server/lib/voiceClean.wasm?url';
import { voiceCleanNeeded } from '../server/lib/soundMix.js';
import workletUrl from '../services/soundWorklet.ts?worker&url';
import { STRIP_INPUTS, liveLevels, loudnessLog, monitorClock, monitorHush, monitorSound, onMonitorClock, onMonitorHush, onMonitorSound, type LevelsOut, type MonitorSound, type WorkletOut } from '../services/soundMonitor';

let voiceClean: Promise<WebAssembly.Module> | null = null;
const given = new WeakSet<AudioWorkletNode>();
/** Hands the AI voice clean-up's program to the player, the first time a sound asks for it; until then that sound plays as it is. */
const giveVoiceClean = async (worklet: AudioWorkletNode) => {
  if (given.has(worklet)) return;
  given.add(worklet);
  try {
    voiceClean ??= fetch(voiceCleanUrl)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((bytes) => WebAssembly.compile(bytes));
    worklet.port.postMessage({ voiceProgram: await voiceClean });
  } catch (err) {
    voiceClean = null;
    given.delete(worklet);
    console.warn('The AI voice clean-up could not be loaded; the sound plays without it:', err);
  }
};

/**
 * Where the player's sound goes: the dub, the original and the music, each
 * its own bus, and each sound track its own way into the music's. While Video
 * edit is open they go through the MP4's own sums
 * (services/soundWorklet.ts); otherwise straight to the speakers, untouched.
 */
export function studioOutput(ctx: BaseAudioContext) {
  const buses = [ctx.createGain(), ctx.createGain(), ctx.createGain()];
  const [voice, input, music] = buses;
  let worklet: AudioWorkletNode | null = null;
  let loading: Promise<void> | null = null;
  let through = false;
  /** Each sound track's own way in, by its id. While Video edit is open it goes in at an input of its own; else with the music. */
  const strips = new Map<string, { gain: GainNode; input: number }>();
  /** Where the tracks go outside Video edit: with the music, through its fader and meter. */
  let home: AudioNode = music;
  const plug = ({ gain, input }: { gain: GainNode; input: number }) => {
    gain.disconnect();
    if (through && input < buses.length + STRIP_INPUTS) gain.connect(worklet!, 0, input);
    else gain.connect(home);
  };
  const tracksInto = (node: AudioNode) => {
    home = node;
    strips.forEach(plug);
  };
  const track = (id?: string): AudioNode => {
    if (!id) return home;
    let strip = strips.get(id);
    if (!strip) {
      const taken = new Set([...strips.values()].map((s) => s.input));
      let input = buses.length;
      while (taken.has(input)) input++;
      strip = { gain: ctx.createGain(), input };
      strips.set(id, strip);
      plug(strip);
      if (through) apply(monitorSound());
    }
    return strip.gain;
  };
  const tellClock = () => worklet?.port.postMessage({ clock: { ...monitorClock(), at: ctx.currentTime } });
  const offClock = onMonitorClock(tellClock);
  const quieten = (on: boolean) => buses.forEach((bus) => bus.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.01));
  if (monitorHush()) quieten(true);
  const offHush = onMonitorHush(quieten);
  const route = (on: boolean) => {
    if (on === through) return;
    through = on;
    buses.forEach((bus, i) => {
      bus.disconnect();
      if (on) bus.connect(worklet!, 0, i);
      else bus.connect(ctx.destination);
    });
    strips.forEach(plug);
  };
  buses.forEach((bus) => bus.connect(ctx.destination));
  const apply = (sound: MonitorSound | null) => {
    if (!sound) {
      route(false);
      return;
    }
    if (worklet) {
      tellClock();
      route(true);
      // A track that has played has its way in already; one that has not gets it now, so its settings wait for it.
      const own = (sound.strips ?? []).map((s) => {
        track(s.id);
        return { ...s, input: strips.get(s.id)!.input };
      });
      for (const [id, strip] of strips) {
        if (own.some((s) => s.id === id)) continue;
        strip.gain.disconnect();
        strips.delete(id);
      }
      if (voiceCleanNeeded(sound.mix, own)) void giveVoiceClean(worklet);
      worklet.port.postMessage({ mix: sound.mix, span: sound.span, listen: sound.listen, strips: own.filter((s) => s.input < buses.length + STRIP_INPUTS) });
      return;
    }
    loading ??= ctx.audioWorklet
      .addModule(workletUrl)
      .then(() => {
        worklet = new AudioWorkletNode(ctx, 'dhvani-sound', { numberOfInputs: buses.length + STRIP_INPUTS, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
        worklet.port.onmessage = ({ data }: MessageEvent<WorkletOut | LevelsOut>) => ('sides' in data ? liveLevels.add(data) : loudnessLog.add(data));
        // A fault in it must never leave the player silent.
        worklet.onprocessorerror = () => {
          console.warn('The sound settings stopped working while playing; the sound plays without them.');
          route(false);
          worklet = null;
        };
        worklet.connect(ctx.destination);
        apply(monitorSound());
      })
      .catch((err) => console.warn('Sound settings cannot be heard while playing here:', err));
  };
  /** The context is given up: its buses hear nothing more. */
  const dispose = () => {
    offClock();
    offHush();
  };
  return { input, voice, music, track, tracksInto, apply, dispose };
}
import { useCallback, useEffect, useRef, useState } from 'react';
import { logToBackend } from '../services/apiClient';
import { createSoundClockWatch } from '../services/soundClock';

/**
 * The player's listening levels: a fader and a mute for the original and for
 * the dub. They change only what is heard in the app, never a file: the dub
 * renders and downloads stay as they are.
 *
 * Solo is not kept here. It is the player's track mode ('source' is the
 * original soloed, 'synth' the dub, 'both' neither), so a line played on the
 * original from elsewhere shows as the original soloed.
 */
export type MixerTrack = 'source' | 'synth';

export interface TrackLevel {
  /** The fader, in dB; MIN_DB and below is silence. */
  db: number;
  muted: boolean;
}

export type MixerLevels = Record<MixerTrack, TrackLevel>;

export const MIN_DB = -40;
export const MAX_DB = 6;

const STORAGE_KEY = 'dhvani_player_mixer';
const UNITY: MixerLevels = { source: { db: 0, muted: false }, synth: { db: 0, muted: false } };

export const gainOf = (level: TrackLevel) => (level.muted || level.db <= MIN_DB ? 0 : 10 ** (level.db / 20));

const readLevels = (): MixerLevels => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    const level = (v: any): TrackLevel => ({
      db: Number.isFinite(v?.db) ? Math.min(MAX_DB, Math.max(MIN_DB, v.db)) : 0,
      muted: v?.muted === true,
    });
    return saved ? { source: level(saved.source), synth: level(saved.synth) } : UNITY;
  } catch {
    return UNITY;
  }
};

/** Contexts given up, kept so that clearing them from memory never closes one. */
const deadContexts: AudioContext[] = [];

interface Route {
  gain: GainNode;
  analyser: AnalyserNode;
}

/**
 * Routes each <audio> element through its own gain and level meter. An element
 * is routed the first time it plays (`prepare`, called from the play itself, so
 * the audio context starts on a click), and stays routed until it is replaced.
 * Off the steps that show the faders (`active` false) every gain is 1.
 */
export const useTrackMixer = (
  elements: Record<MixerTrack, React.RefObject<HTMLAudioElement | null>>,
  active: boolean
) => {
  const [levels, setLevels] = useState<MixerLevels>(readLevels);
  const ctxRef = useRef<AudioContext | null>(null);
  const output=useRef<ReturnType<typeof studioOutput>|null>(null)
  const clockWatch = useRef(createSoundClockWatch());
  /** Goes up when a dead context is given up. An element stays tied to its first context, so the app makes new ones (their key). */
  const [generation, setGeneration] = useState(0);
  const routes = useRef(new Map<HTMLAudioElement, Route>());
  const buffers = useRef<Float32Array | null>(null);
  const levelsRef = useRef(levels);
  levelsRef.current = levels;
  const activeRef = useRef(active);
  activeRef.current = active;
  /*
   * Edit timing plays the dub live from its lines (liveDubEngine.ts) rather
   * than from the synced dub's file. That dub comes in here, through the dub's
   * own fader and meter. The original stays the clock even with the dub
   * soloed, so it then plays silenced (`silenceSource`).
   */
  /** `bed`: the original played by the live dub in V1's pieces; its element is then only the clock (`hush`). */
  const live = useRef<{ route: Route | null; music: Route | null; bed: Route | null; active: boolean; hush: boolean; silenceSource: () => boolean }>({ route: null, music: null, bed: null, active: false, hush: false, silenceSource: () => false });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(levels));
    } catch {
      /* Storage off: the levels last until the app closes. */
    }
  }, [levels]);

  const apply = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const levelOf = (track: MixerTrack) => (activeRef.current ? gainOf(levelsRef.current[track]) : 1);
    // A short ramp, so a fader moved during playback doesn't click.
    (Object.keys(elements) as MixerTrack[]).forEach((track) => {
      const el = elements[track].current;
      const route = el && routes.current.get(el);
      if (!route) return;
      const silenced = track === 'source' && (live.current.hush || (live.current.active && live.current.silenceSource()));
      route.gain.gain.setTargetAtTime(silenced ? 0 : levelOf(track), ctx.currentTime, 0.015);
    });
    live.current.route?.gain.gain.setTargetAtTime(levelOf('synth'), ctx.currentTime, 0.015);
    live.current.bed?.gain.gain.setTargetAtTime(levelOf('source'), ctx.currentTime, 0.015);
    // In Video edit the music is a track of its own (its strip in the Mixer); elsewhere it is part of the dub.
    live.current.music?.gain.gain.setTargetAtTime(monitorSound() ? 1 : levelOf('synth'), ctx.currentTime, 0.015);
  }, [elements]);

  useEffect(apply, [levels, active, apply]);
  useEffect(
    () =>
      onMonitorSound((sound) => {
        // Video edit opened: its sound code is loaded now, so the first Play already has the settings.
        if (sound && !output.current) {
          try {
            contextOf();
          } catch (e) {
            console.warn('Player mixer unavailable:', e);
          }
        }
        output.current?.apply(sound);
        apply();
      }),
    [apply]
  );

  /*
   * Routed through the context, an element plays only while the context runs:
   * suspended (an output device changed or slept, the system took the audio),
   * the element still says it is playing with all its data, but its time
   * stands still. The playhead stopped there and the picture replayed the
   * same half second over and over (user report, 2026-12-15). So while
   * anything routed is playing, a context that stops is started again.
   */
  const playingThrough = () => [...routes.current.keys()].some((el) => el.isConnected && !el.paused) || live.current.active;
  /**
   * Starts the context again if something should be heard through it. Cheap:
   * call it as often as needed while playing. True when the context was dead
   * (it says "running" but its clock stands still, services/soundClock.ts)
   * and was given up: `generation` goes up, and the caller plays on with the
   * new elements.
   */
  const wake = useCallback((): boolean => {
    const ctx = ctxRef.current;
    if (!ctx || ctx.state === 'closed' || !playingThrough()) return false;
    if (ctx.state !== 'running') {
      console.warn(`Player audio was ${ctx.state}: starting it again`);
      ctx.resume().catch(() => {});
      return false;
    }
    if (!clockWatch.current.look(ctx.currentTime, performance.now())) return false;
    logToBackend("Player: the sound said it was running but its clock stood still, and held the picture; it was started anew.");
    ctx.removeEventListener('statechange', onStateChange);
    output.current?.dispose();
    output.current = null;
    ctxRef.current = null;
    routes.current.clear();
    live.current.route = live.current.music = live.current.bed = null;
    // Never closed or suspended: on a dead context either call holds the whole page for good (measured, Electron 44).
    deadContexts.push(ctx);
    setGeneration((n) => n + 1);
    return true;
  }, []);
  /** Only the app's timer, which knows where playing was, may give a context up. */
  const onStateChange = useCallback(() => {
    if (ctxRef.current?.state !== 'running') wake();
  }, [wake]);

  const contextOf = () => {
    if (!ctxRef.current) {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      ctx.addEventListener('statechange', onStateChange);
      output.current=studioOutput(ctx)
      output.current.apply(monitorSound());
      ctxRef.current = ctx;
    }
    return ctxRef.current;
  };

  /** Routes the elements about to play and wakes the audio context. Call from the play. */
  const prepare = useCallback(
    (els: HTMLAudioElement[]) => {
      try {
        const ctx = contextOf();
        // Elements replaced by a new file leave the graph.
        routes.current.forEach((route, el) => {
          if (el.isConnected) return;
          route.analyser.disconnect();
          routes.current.delete(el);
        });
        els.forEach((el) => {
          if (routes.current.has(el)) return;
          const gain = ctx.createGain();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          ctx.createMediaElementSource(el).connect(gain);
          gain.connect(analyser);
          analyser.connect(el===elements.synth.current?output.current!.voice:output.current!.input);
          routes.current.set(el, { gain, analyser });
        });
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        apply();
      } catch (e) {
        // Without Web Audio the elements play on their own, at full level.
        console.warn('Player mixer unavailable:', e);
      }
    },
    [apply]
  );

  /**
   * Turns the live dub on or off. While it is on, the synced dub's element is
   * not played, and `silenceSource` says when the original is only the clock.
   */
  const setLive = useCallback(
    (active: boolean, silenceSource: () => boolean, hush = false) => {
      live.current.active = active;
      live.current.hush = hush;
      live.current.silenceSource = silenceSource;
      apply();
    },
    [apply]
  );

  /** Where the live dub plays into, and each sound track (with the music, or by itself in Video edit), through the dub's fader and meters; null without Web Audio. */
  const liveOutput = useCallback((): { ctx: AudioContext; input: AudioNode; track: (id?: string) => AudioNode; bed: AudioNode } | null => {
    try {
      const ctx = contextOf();
      if (!live.current.route) {
        const routeTo = (bus: AudioNode): Route => {
          const gain = ctx.createGain();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          gain.connect(analyser);
          analyser.connect(bus);
          return { gain, analyser };
        };
        live.current.route = routeTo(output.current!.voice);
        live.current.music = routeTo(output.current!.music);
        output.current!.tracksInto(live.current.music.gain);
        live.current.bed = routeTo(output.current!.input);
        apply();
      }
      return { ctx, input: live.current.route.gain, track: (id) => output.current!.track(id), bed: live.current.bed!.gain };
    } catch (e) {
      console.warn('Live dub unavailable:', e);
      return null;
    }
  }, [apply]);

  /** The track's peak level right now, 0 to 1 after its fader; 0 when it is not playing. */
  const peakOf = useCallback(
    (track: MixerTrack): number => {
      const el = elements[track].current;
      const liveRoute = track === 'synth' && live.current.active ? live.current.route : track === 'source' && live.current.hush ? live.current.bed : null;
      const route = liveRoute || (el && routes.current.get(el));
      if (!route || (!liveRoute && el?.paused)) return 0;
      const size = route.analyser.fftSize;
      if (!buffers.current || buffers.current.length !== size) buffers.current = new Float32Array(size);
      let peak = 0;
      for (const { analyser } of liveRoute && track === 'synth' && live.current.music ? [route, live.current.music] : [route]) {
        analyser.getFloatTimeDomainData(buffers.current);
        for (let i = 0; i < size; i++) peak = Math.max(peak, Math.abs(buffers.current[i]));
      }
      return peak;
    },
    [elements]
  );

  /** What comes out right now, 0 to 1: the original, the dub and the music added sample by sample. */
  const mainPeak = useCallback((): number => {
    const all: AnalyserNode[] = [];
    for (const track of ['source', 'synth'] as const) {
      const el = elements[track].current;
      const liveRoute = track === 'synth' && live.current.active ? live.current.route : track === 'source' && live.current.hush ? live.current.bed : null;
      const route = liveRoute || (el && !el.paused && routes.current.get(el));
      if (route) all.push(route.analyser);
      if (track === 'synth' && liveRoute && live.current.music) all.push(live.current.music.analyser);
    }
    if (all.length === 0) return 0;
    const size = all[0].fftSize;
    if (!buffers.current || buffers.current.length !== size) buffers.current = new Float32Array(size);
    const sum = new Float32Array(size);
    for (const analyser of all) {
      analyser.getFloatTimeDomainData(buffers.current);
      for (let i = 0; i < size; i++) sum[i] += buffers.current[i];
    }
    let peak = 0;
    for (let i = 0; i < size; i++) peak = Math.max(peak, Math.abs(sum[i]));
    return peak;
  }, [elements]);

  const setLevel = useCallback((track: MixerTrack, patch: Partial<TrackLevel>) => {
    setLevels((prev) => ({ ...prev, [track]: { ...prev[track], ...patch } }));
  }, []);

  return { levels, setLevel, prepare, peakOf, mainPeak, setLive, liveOutput, wake, generation };
};
