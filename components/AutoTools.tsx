import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, ScanFace, ScanLine, Square, Zap } from 'lucide-react';
import { Select } from './Select';
import { findScenes, SCENE_LEVELS, type AnalyseProgress, type SceneLevel } from '../services/videoAnalyse';
import { reframeKeys, sampleTimes, subjectIn, trackKeys, type SubjectSample } from '../services/autoReframe';
import { cutPerson, loadPersonCutout, openHiddenVideo, seekVideo } from '../services/personCutout';
import type { FrameKey } from '../services/videoFrame';

/*
 * Video edit's auto tools (pack 8): Scene detect (cut V1 where the shots
 * change) and Auto reframe (the Frame follows the speaker). The light copies
 * once made here on a button (Proxy) make themselves: services/lightCopies.ts.
 */

const isStop = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const pct = (p: AnalyseProgress | number) => `${Math.round((typeof p === 'number' ? p : p.share) * 100)}%`;

/* --------------------------------- Scene detect --------------------------------- */

export interface ShotFinder {
  progress: AnalyseProgress | null;
  /** What the last run found: changes, and how many were new cuts. */
  found: { changes: number; added: number } | null;
  error: string | null;
  level: SceneLevel;
  setLevel: (level: SceneLevel) => void;
  run: () => void;
  stop: () => void;
}

/** Finds where the shots change in the video (its light copy when there is one: the same times, far quicker) and hands them to `onFound`, which cuts V1 and says how many cuts were new. */
export const useShotFinder = (video: () => Promise<Blob | null>, onFound: (cuts: number[]) => number): ShotFinder => {
  const [progress, setProgress] = useState<AnalyseProgress | null>(null);
  const [found, setFound] = useState<{ changes: number; added: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<SceneLevel>('normal');
  const abort = useRef<AbortController | null>(null);
  const live = useRef({ video, onFound });
  live.current = { video, onFound };
  useEffect(() => () => abort.current?.abort(), []);
  const run = useCallback(() => {
    if (abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setFound(null);
    setProgress({ phase: 'upload', share: 0 });
    void (async () => {
      try {
        const blob = await live.current.video();
        if (!blob) throw new Error('The video is not here to find shots in.');
        const cuts = await findScenes(blob, level, { signal: controller.signal, onProgress: setProgress });
        setFound({ changes: cuts.length, added: live.current.onFound(cuts) });
      } catch (err) {
        if (!isStop(err) && !controller.signal.aborted) setError(message(err));
      } finally {
        if (abort.current === controller) abort.current = null;
        setProgress(null);
      }
    })();
  }, [level]);
  return { progress, found, error, level, setLevel, run, stop: () => abort.current?.abort() };
};

/** V1's Shots card in the Video inspector: find the shot changes and cut V1 at each. */
export const ShotsCard: React.FC<{ finder: ShotFinder; cuts: number }> = ({ finder, cuts }) => (
  <div className="mb-3 rounded-lg border border-edge bg-slate-900/60 px-3 py-2.5">
    <div className="flex items-center gap-2 text-[12px]">
      <ScanLine className="w-3.5 h-3.5 text-violet-300" />
      <span className="font-semibold text-slate-100">Shots</span>
      <span className="text-[11px] text-slate-500">{cuts > 0 ? `V1 in ${cuts + 1} pieces` : 'V1 in one piece'}</span>
    </div>
    <div className="mt-2 flex items-center gap-2">
      <Select
        value={finder.level}
        onChange={(v) => finder.setLevel(v as SceneLevel)}
        options={SCENE_LEVELS.map((l) => ({ value: l.id, label: l.label, hint: l.hint }))}
        segmented
        size="sm"
        ariaLabel="How many shot changes to find"
        disabled={finder.progress !== null}
      />
      <span className="flex-1" />
      {finder.progress ? (
        <button type="button" onClick={finder.stop} title="Stop finding shots" className="h-7 px-2.5 rounded-md text-[12px] border border-edge text-slate-200 hover:bg-white/5 inline-flex items-center gap-1.5 cursor-default">
          <Loader2 className="w-3 h-3 animate-spin" />
          {finder.progress.phase === 'upload' ? 'Sending…' : pct(finder.progress)}
          <Square className="w-2.5 h-2.5 fill-current" />
        </button>
      ) : (
        <button
          type="button"
          onClick={finder.run}
          title="Find where the shots change and cut V1 at each (nothing is left out: pick a piece and Delete to cut it out)"
          className="h-7 px-2.5 rounded-md text-[12px] font-medium bg-violet-500 hover:bg-violet-400 text-white whitespace-nowrap shrink-0 cursor-default"
        >
          Find shots
        </button>
      )}
    </div>
    <p className={`mt-2 text-[11px] leading-snug ${finder.error ? 'text-rose-300' : 'text-slate-500'}`}>
      {finder.error
        ? finder.error
        : finder.found
          ? finder.found.changes === 0
            ? 'No shot changes found. Try Many for soft changes.'
            : `${finder.found.changes} shot change${finder.found.changes === 1 ? '' : 's'} found · ${finder.found.added} new cut${finder.found.added === 1 ? '' : 's'} on V1 · Ctrl + Z takes them back`
          : 'Cuts V1 where the picture changes. Nothing is left out or moved.'}
    </p>
  </div>
);

/* --------------------------------- Auto reframe --------------------------------- */

export interface Reframer {
  /** 0–1 while it looks through the video, else null. */
  progress: number | null;
  note: string | null;
  run: () => void;
  stop: () => void;
}

/**
 * Looks at the video twice a second (once past a quarter of an hour), finds
 * the speaker in each frame on this computer, and hands `onKeys` the
 * Frame's keyframes that follow them. `job()` says what to look at now.
 */
export const useReframer = (
  job: () => { url: string; span: { start: number; end: number }; removed: { start: number; end: number }[]; shots: number[]; share: { across: number; down: number }; /** The moment of the file at a time of the timeline, null in an empty stretch (services/v1Runs.ts sourceAt). */ at?: (t: number) => number | null } | null,
  onKeys: (keys: FrameKey[]) => void
): Reframer => {
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const live = useRef({ job, onKeys });
  live.current = { job, onKeys };
  useEffect(() => () => abort.current?.abort(), []);
  const run = useCallback(() => {
    if (abort.current) return;
    const what = live.current.job();
    if (!what) return;
    const controller = new AbortController();
    abort.current = controller;
    setNote(null);
    setProgress(0);
    void (async () => {
      let video: HTMLVideoElement | null = null;
      try {
        const [segmenter, v] = await Promise.all([loadPersonCutout(), openHiddenVideo(what.url)]);
        video = v;
        const times = sampleTimes(what.span, what.removed);
        const samples: SubjectSample[] = [];
        let seen = 0;
        for (let n = 0; n < times.length; n++) {
          if (controller.signal.aborted) throw new DOMException('Stopped', 'AbortError');
          const moment = what.at ? what.at(times[n]) : times[n];
          if (moment === null) continue;
          await seekVideo(video, moment, controller.signal);
          const mask = cutPerson(segmenter, video, video.videoWidth, video.videoHeight);
          const at = mask ? subjectIn(mask, what.share.across) : null;
          if (at) seen++;
          samples.push({ t: times[n], x: at?.x ?? null, y: at?.y ?? null });
          if (n % 4 === 0) setProgress(n / times.length);
        }
        if (seen === 0) {
          setNote('Nobody was found in the picture: the window was left where it is.');
          return;
        }
        const keys = reframeKeys(samples, what.shots, what.share, what.span);
        live.current.onKeys(keys);
        setNote(`Following the speaker: ${keys.length} keyframes${what.shots.length > 0 ? `, a jump at each of ${what.shots.length} cut${what.shots.length === 1 ? '' : 's'}` : ''} · Ctrl + Z takes them back`);
      } catch (err) {
        if (!isStop(err) && !controller.signal.aborted) setNote(`Auto reframe stopped: ${message(err)}`);
      } finally {
        if (video) {
          video.removeAttribute('src');
          video.load();
        }
        if (abort.current === controller) abort.current = null;
        setProgress(null);
      }
    })();
  }, []);
  return { progress, note, run, stop: () => abort.current?.abort() };
};

/** The Frame's Follow the speaker row. */
export const ReframeRow: React.FC<{ reframer: Reframer }> = ({ reframer }) => (
  <div className="flex flex-col gap-1.5">
    <div className="flex items-center gap-2 text-[11px]">
      {reframer.progress !== null ? (
        <button type="button" onClick={reframer.stop} title="Stop following the speaker" className="h-7 px-2.5 rounded-lg border border-edge text-slate-200 hover:bg-white/5 flex items-center gap-1.5 whitespace-nowrap cursor-default">
          <Loader2 className="w-3 h-3 animate-spin" />
          Looking {pct(reframer.progress)}
          <Square className="w-2.5 h-2.5 fill-current" />
        </button>
      ) : (
        <button
          type="button"
          onClick={reframer.run}
          title="Find the speaker in the picture (on this computer) and set keyframes so the window follows them: still while they stay, gliding when they move, a jump at each V1 cut"
          className="h-7 px-2.5 rounded-lg border border-violet-400/60 text-violet-100 hover:bg-violet-500/15 flex items-center gap-1.5 whitespace-nowrap cursor-default"
        >
          <ScanFace className="w-3.5 h-3.5" />
          Follow the speaker
        </button>
      )}
      <span className="text-slate-500 truncate">replaces these keyframes</span>
    </div>
    {reframer.note && <p className="text-[10.5px] leading-snug text-slate-400">{reframer.note}</p>}
  </div>
);

/** A text following the person (Track): looking, how far, what happened. */
export interface TextTracker {
  progress: number | null;
  note: string | null;
  run: (what: { url: string; start: number; end: number; x: number; y: number; at?: (t: number) => number | null }, onKeys: (keys: { x: { t: number; v: number }[]; y: { t: number; v: number }[] }) => void) => void;
  stop: () => void;
}

/**
 * Track: looks at the video ten times a second while a text shows, finds the
 * person in each frame on this computer (the same cut-out as Behind person),
 * and gives the text x and y keyframes that keep it where it sits from them.
 */
export const useTextTracker = (at?: (t: number) => number | null): TextTracker => {
  const moment = useRef(at);
  moment.current = at;
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const run = useCallback<TextTracker['run']>((asked, onKeys) => {
    if (abort.current) return;
    const what = { ...asked, at: asked.at ?? moment.current };
    const controller = new AbortController();
    abort.current = controller;
    setNote(null);
    setProgress(0);
    void (async () => {
      let video: HTMLVideoElement | null = null;
      try {
        const [segmenter, v] = await Promise.all([loadPersonCutout(), openHiddenVideo(what.url)]);
        video = v;
        const times: number[] = [];
        for (let t = what.start; t < what.end - 1e-6; t += 0.1) times.push(Math.round(t * 1000) / 1000);
        const samples: SubjectSample[] = [];
        for (let n = 0; n < times.length; n++) {
          if (controller.signal.aborted) throw new DOMException('Stopped', 'AbortError');
          await seekVideo(video, Math.min(what.at?.(times[n]) ?? times[n], Math.max(0, (video.duration || times[n]) - 0.05)), controller.signal);
          const mask = cutPerson(segmenter, video, video.videoWidth, video.videoHeight);
          const at = mask ? subjectIn(mask, 1) : null;
          samples.push({ t: times[n], x: at?.x ?? null, y: at?.y ?? null });
          if (n % 3 === 0) setProgress(n / times.length);
        }
        const keys = trackKeys(samples, what.start, { x: what.x, y: what.y });
        if (!keys) {
          setNote('Nobody was found in the picture while the text shows: it stays where it is.');
          return;
        }
        onKeys(keys);
        setNote(`Following the person: ${keys.x.length + keys.y.length} keyframes · Ctrl + Z takes them back`);
      } catch (err) {
        if (!isStop(err) && !controller.signal.aborted) setNote(`Track stopped: ${message(err)}`);
      } finally {
        if (video) {
          video.removeAttribute('src');
          video.load();
        }
        if (abort.current === controller) abort.current = null;
        setProgress(null);
      }
    })();
  }, []);
  return { progress, note, run, stop: () => abort.current?.abort() };
};
