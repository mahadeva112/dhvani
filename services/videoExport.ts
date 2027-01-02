import { camerasOver, cameraEnter, isHdrCodec, takeCamera } from './hdrRoom.ts';
import { ownSize, playFile } from './playFile.ts';
import { pngMaker } from './pngFrames';
import { loadPictures, shadePictures } from './textDeco';
import { DhvaniApiError, apiGetBlob, apiJson, apiPutBlob, apiPutBlobLines, apiPutBlobWithProgress } from './apiClient';
import { captionFont, drawCaption, styleForCue, type CaptionCue, type CaptionStyle } from './captionStyle';
import { DEFAULT_TRANSFORM, hasKeys, insertLayers, joinsApart, isMoved, shiftKeys, transformAt, videoInsertEnd, type ClipKeys, type ClipTransform, type SaidWord, type VideoInsert, type VideoTracks, type VideoTrim } from './videoEdit';
import { soundRuns, sourceAt, type V1Runs } from './v1Runs';
import { overlayAt, overlayRun, type ExportQuality } from './videoExportPlan';
import { codecExt, type ExportFormat } from './exportPresets';
import { drawTextCover, drawTextItem, loadCovers, type TextItem } from './textOverlay';
import { v1FxDrawn, v1FxForExport, v1SourceTime } from './v1Fx';
import { layUnder, v1Joins } from './joins';
import { looksForExport, noiseForExport, type VideoLook } from './videoLooks';
import type { CutFx } from './cutFx';
import type { PlacedFade } from './v1Fades';
import { personPasses, type PersonPass } from './personLook';
import { maskVideo } from './maskVideo';
import { rampSource, rampSteps } from '../server/lib/clipFx.js';
import { lottieReady } from './lottieLayer';
import { hasClip, prepareClips } from './comp/stream.ts';
import { compsReady, madeTrouble } from './comp/item';
import { drawPass, type Drawn, type EffectPass } from './videoEffectPass';
import type { Effect } from './comp/model';
import { MaskStore, cutFrameInto, drawBehindTexts, frameAt, framePlace, loadPersonCutout, openHiddenVideo, readFps, type PersonMask } from './personCutout';
export { EXPORT_HEIGHTS, captionRun, exportSize, heightFor, heightsFor, largerBy, type CaptionFrame, type ExportQuality } from './videoExportPlan';

/*
 * Video edit's MP4, from the page's side: the captions drawn as pictures the
 * size of the MP4 with the preview's own drawing, then the video, the dub
 * and those pictures sent to the local server, which makes the MP4 with
 * ffmpeg (server/lib/videoExport.js).
 */

/** Of making an MP4 with effects on the video, the share that drawing them is; 'encode' goes on from there. */
export const EFFECTS_PART = 0.6;

/** One sound track rendered alone, with what the mix does to it. */
export interface TrackStem {
  id: string;
  blob: Blob;
  /** Its bus and own sound (syncEditModel's AudioTrack). */
  bus?: string;
  sound?: import('./videoEdit').TrackSound;
}

export interface VideoExportProgress {
  /** 'effects': drawing Motion's effects on the video's frames. 'person': cutting them out of the frames whose looks need it; 'captions': drawing them; 'upload': sending the video and dub; 'encode': making the MP4. */
  phase: 'person' | 'captions' | 'upload' | 'effects' | 'encode';
  /** 0..1 of the phase. */
  share: number;
  encoder: string | null;
}

/**
 * One export's files kept on the server between stills of the same video, so
 * it goes up once: the job, what is in it already, and the person's cutter.
 * services/videoStills.ts opens and closes it.
 */
export interface StillJob {
  id: string;
  /** V1's file: read once, as reading it again copies all of it. */
  video: Blob;
  /** The video and the dub are there. */
  sent: boolean;
  /** Each clip's file, by its name there. */
  files: Map<File, string>;
  cutter: Cutter | null;
}
/** V1 off screen, to cut the person out of its frames. */
type Cutter = { video: HTMLVideoElement; url: string; fps: number; segmenter: Awaited<ReturnType<typeof loadPersonCutout>>; store: MaskStore };
export const closeCutter = (cutter: Cutter | null) => {
  if (!cutter) return;
  cutter.video.removeAttribute('src');
  cutter.video.load();
  URL.revokeObjectURL(cutter.url);
};

export interface VideoExportResult {
  /** With `still`: that frame, a JPEG in base64. */
  still?: string;
  /** A loudness target the export brought the sound to (pack 6): its LUFS, and what the mix measured before. */
  loudness?: { target: number; measured: number };
  autoDialogue?: { state: string; checked?: number; adjusted?: number; peakSpeedPercent?: number; reviewCount?: number; reason?: string };
  path: string;
  /** With `keepHere`: the MP4 itself. */
  file?: Blob;
  bytes: number;
  encoder: string;
  /** What it was made as ("H.265"), and its frame rate when one was asked for. */
  format?: string;
  fps?: string | null;
  width: number;
  height: number;
  duration: number;
}

const pad5 = (n: number) => String(n).padStart(5, '0');
const VIDEO_EXTS = new Set(['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'mts', 'mpg', 'mpeg', 'wmv']);

/** The Frame window's corner at `t` seconds into the kept stretch: straight between the path's points, as ffmpeg's crop moves it. */
const cornerAt = (path: { t: number; x: number; y: number }[], t: number) => {
  if (path.length === 0) return { x: 0, y: 0 };
  if (t <= path[0].t) return { x: path[0].x, y: path[0].y };
  for (let n = 0; n + 1 < path.length; n++) {
    const a = path[n];
    const b = path[n + 1];
    if (t < b.t) {
      const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  const last = path[path.length - 1];
  return { x: last.x, y: last.y };
};

/** Runs `work` on each item, `limit` at a time. */
const eachLimited = async <T,>(items: T[], limit: number, work: (item: T, index: number) => Promise<void>) => {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        await work(items[at], at);
      }
    })
  );
};

/**
 * Makes the MP4 in Documents\DHVANI\Videos and returns where it is.
 * `burn` draws the captions over the picture; without it the MP4 has none.
 * `texts` (titles, names) are always drawn, as the Text tab placed them.
 * Aborting `signal` stops it, on the server too.
 */
export const exportVideoMp4 = async ({
  video,
  videoName,
  inserts: insertsGiven,
  videoTracks = null,
  insertLimit,
  runs = null,
  dub,
  autoDialogue = true,
  pauseOnly = false,
  captions,
  words,
  style,
  burn,
  texts = [],
  trim,
  size,
  quality,
  name,
  folder = null,
  replace = false,
  tracks = [],
  duck = false,
  duckDb = -9,master,
  sound,
  originalDb = null,
  crop = null,
  looks: looksGiven = [],
  cutFx = [],
  v1Fades = [],
  transform = null,
  transformKeys = null,
  paint,
  leadIn = 0,
  keepHere = false,
  nothingUnder = null,
  format = null,
  still = null,
  signal,
  onProgress,
}: {
  /** No MP4: the one frame at `at` seconds, inside `trim` (a short stretch round it), as the MP4 would show it. The job stays. */
  still?: { job: StillJob; at: number } | null;
  /** The codec, frame rate, bitrate and sound (pack 3); null makes an H.264 MP4 by quality. */
  format?: ExportFormat | null;
  video: Blob;
  videoName: string;
  inserts?: VideoInsert[] | null;
  /** Which video tracks are turned off: their clips are left out. */
  videoTracks?: VideoTracks | null;
  insertLimit?: number;
  /** V1's pieces where the user put them (services/v1Runs.ts); null while V1 is whole. */
  runs?: V1Runs | null;
  dub: Blob;
  autoDialogue?: boolean;
  pauseOnly?: boolean;
  /** Music and sounds to mix in, each as its own file at the level it was rendered with. */
  tracks?: TrackStem[];
  /** Turn the tracks (and the video's own sound) down while the dub speaks, by about `duckDb`. */
  duck?: boolean;
  duckDb?: number;
  master?:import('./videoEdit').MasterMix;
  /** Each track's sound settings, and the master's EQ and compressor (server/lib/soundMix.js). */
  sound?: import('./videoEdit').SoundSettings;
  /** The video's own sound under the dub at this level (dB), or null to leave it out. */
  originalDb?: number | null;
  /** The Frame's window: its size in the video's pixels and its corner along the kept stretch. */
  crop?: { width: number; height: number; path: { t: number; x: number; y: number }[] } | null;
  /** Colour grades over stretches (the Look lane), under the captions and texts. */
  looks?: VideoLook[];
  /** Effects on V1's cuts, on the dub's clock. */
  cutFx?: CutFx[];
  /** V1 fading in from black and out to it, as placed on its pieces (services/v1Fades.ts). */
  v1Fades?: PlacedFade[];
  /** V1 Transform: the main video zoomed, moved and turned in the frame. */
  transform?: ClipTransform | null;
  /** V1's own frames, each changed by the caller before anything else is drawn (services/eraseRun.ts). */
  paint?: Drawn['paint'];
  /** Rendered in place: the MP4 comes back as a file, and none is left in the Videos folder. */
  keepHere?: boolean;
  /** No video under the clips: what they leave is clear, in a see-through WebM (`video` is not used). */
  nothingUnder?: { fps: number; /** For an editor: ProRes 4444 with no sound, in a MOV. */ as?: 'prores' } | null;
  /** Seconds of black and silence before it all (the project's lead-in). */
  leadIn?: number;
  /** V1's keyframes (the dub's clock): the move changes over time. */
  transformKeys?: ClipKeys | null;
  captions: CaptionCue[];
  words: SaidWord[];
  style: CaptionStyle;
  burn: boolean;
  /** Text over the picture, as the Text tab set it. */
  texts?: TextItem[];
  trim: VideoTrim;
  size: { width: number; height: number };
  quality: ExportQuality;
  name: string;
  /** Where the MP4 goes; null = Documents\DHVANI\Videos. */
  folder?: string | null;
  /** The user picked this exact file in the Save dialog: write over one already there. */
  replace?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: VideoExportProgress) => void;
}): Promise<VideoExportResult> => {
  // An HDR film: each camera's log goes to HLG by its own light, and the looks work on that (services/hdrRoom.ts). A look on its lane covers the clips over V1 too.
  const filmed = isHdrCodec(format?.codec) && !still ? looksGiven.map((l) => (l.strength > 0 && l.end > trim.start && l.start < trim.end ? { ...takeCamera(l), from: l } : { look: l, camera: null, from: l })) : null;
  const looks = filmed ? filmed.map((f) => f.look) : looksGiven;
  const cameraOn = (filmed ?? []).flatMap(({ camera, from: { start, end } }) => (camera && end > trim.start && start < trim.end ? [{ camera, start: Math.max(start, trim.start), end: Math.min(end, trim.end) }] : []));
  const clipCamera = new Map<string, string>();
  // A clip's transition is a layer of its own, by the clip's id and a tilde.
  const ownId = (id: string) => id.replace(/~+$/, '');
  const inserts = filmed
    ? insertsGiven?.map((clip) => {
        if (clip.still || !clip.look?.strength || clip.start >= trim.end || videoInsertEnd(clip, insertLimit ?? trim.end) <= trim.start) return clip;
        const { look, camera } = takeCamera(clip.look);
        if (!camera) return clip;
        clipCamera.set(clip.id, camera);
        return { ...clip, look };
      })
    : insertsGiven;
  /** How a clip comes into an HDR film, on its own clock: by its own look's camera, or by the lane's for as long as it is over it. */
  const clipEnter = (layer: { id: string; start: number; end: number; still?: unknown; ownColor?: boolean }) => {
    if (!filmed || layer.still) return null;
    const own = clipCamera.get(ownId(layer.id));
    if (own) return [cameraEnter(own)];
    const over = layer.ownColor ? [] : camerasOver(layer, cameraOn);
    return over.length > 0 ? over.map(({ camera, ...when }) => ({ ...when, ...cameraEnter(camera) })) : null;
  };
  const id = still ? still.job.id : (await apiJson<{ id: string }>('/video-export', { body: {}, signal, retry: false })).id;
  const base = `/video-export/${encodeURIComponent(id)}`;
  // A still's job is not this call's to drop.
  let rendering = Boolean(still);
  const drop = () => void fetch(`/api${base}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);
  /** For texts behind the person: the video off screen to cut each frame from, and the cutter. */
  let cutter: Cutter | null = still?.job.cutter ?? null;
  /** V1 off screen for the cuts, opened once for the looks and the texts that need the person. */
  const openCutter = async () => {
    if (cutter) return cutter;
    const url = URL.createObjectURL(playFile(video));
    try {
      const hidden = await openHiddenVideo(url);
      const fps = await readFps(hidden);
      cutter = { video: hidden, url, fps, segmenter: await loadPersonCutout(), store: new MaskStore(fps, 240) };
      if (still) still.job.cutter = cutter;
      return cutter;
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  };
  try {
    let entries: { file: string; duration: number }[] | null = null;
    const layers = joinsApart(insertLayers(inserts ?? [], insertLimit ?? trim.end, videoTracks)).filter((layer) => layer.end > Math.max(layer.start, trim.start) && layer.start < trim.end);
    // Motion's effects on V1's stretches and on the clips, by the name the server asks for them with.
    const effectsOn = new Map<string, Drawn>();
    const named = (name: string, on: { paint?: Drawn['paint']; effects?: Effect[]; effectsFrom?: number; masks?: Drawn['masks']; masksFrom?: number; bg?: Drawn['bg']; join?: Drawn['join'] }) => {
      if (!on.effects && !on.masks && !on.join && !on.paint) return undefined;
      effectsOn.set(name, { ...(on.paint && { paint: on.paint }), effects: on.effects ?? [], from: on.effectsFrom ?? 0, masks: on.masks, masksFrom: on.masksFrom, bg: on.bg, join: on.join });
      return name;
    };
    const mainFx = paint ? [{ start: trim.start, end: trim.end, effects: named('m0', { paint }), masks: undefined, masksFrom: undefined }] : videoTracks?.v1Off || !transform?.fx?.length ? [] : v1FxForExport(transform.fx, trim.start, trim.end).map((fx, n) => ({ ...fx, effects: named(`m${n}`, fx), masks: undefined, masksFrom: undefined }));
    // Transitions of both pictures on V1's cuts: each side is a stretch of its own, over whatever effects are there.
    const joined = videoTracks?.v1Off
      ? []
      : v1Joins(cutFx, trim.removed ?? [], transform?.fx)
          .filter((j) => j.end > trim.start && j.start < trim.end)
          .map((j, n) => {
            const under = j.fx ? v1FxDrawn(j.fx) : { start: j.start, end: j.end };
            const on = under as { effects?: Effect[]; effectsFrom?: number; masks?: Drawn['masks']; masksFrom?: number; bg?: Drawn['bg'] };
            return {
              ...under,
              window: { from: j.start, to: j.end },
              lead: { at: j.held.t },
              effects: named(`m${mainFx.length + n}`, { effects: on.effects, effectsFrom: on.effectsFrom, masks: on.masks, masksFrom: on.masksFrom, bg: on.bg, join: { join: j.join, at: (t) => j.at(under.start + t), effects: j.held.effects, from: j.held.from } }),
              masks: undefined,
              masksFrom: undefined,
            };
          });
    const v1Drawn = [...mainFx, ...joined];
    layers.forEach((layer, n) => {
      const held = layer.join?.held;
      const joint = layer.join && held ? { join: layer.join, held } : null;
      named(`c${n}`, {
        ...layer,
        join: joint
          ? {
              join: joint.join,
              // Only while it comes in; past that the clip is as it is.
              at: (t) => (t < joint.join.seconds ? { progress: Math.min(1, Math.max(0, t / joint.join.seconds)), after: true, time: t } : null),
              lay: (onto, picture, picked) => layUnder(onto, picture, { size: picked, transform: joint.held.transform }, { size: { width: onto.canvas.width, height: onto.canvas.height }, transform: transformAt(layer.transform, layer.keys, layer.start) }, size),
            }
          : undefined,
      });
    });
    const wrong = madeTrouble(texts.filter((t) => t.end > trim.start && t.start < trim.end), [...effectsOn.values()].flatMap((e) => e.effects));
    if (wrong) throw new DhvaniApiError(wrong, { code: 'made_effect' });
    // Looks on the person alone, or on what is behind them: the person cut out of every frame they need, sent as a small video each.
    const persons: { file: string; at: number; pass: PersonPass; start: number; end: number; layer?: string }[] = [];
    const cuts = [
      ...(videoTracks?.v1Off ? [] : personPasses(looks).filter((p) => p.end > trim.start && p.start < trim.end).map((p) => ({ pass: p as PersonPass, start: Math.max(p.start, trim.start), end: Math.min(p.end, trim.end), layer: undefined as (typeof layers)[number] | undefined }))),
      ...layers.flatMap((layer) => (layer.person ? [{ pass: layer.person, start: 0, end: Math.min(layer.end, trim.end) - layer.start, layer: layer as (typeof layers)[number] | undefined }] : [])),
    ].filter((c) => c.pass.math || c.pass.blur > 0);
    if (cuts.length > 0) {
      let done = 0;
      const all = cuts.reduce((sum, c) => sum + (c.end - c.start), 0);
      onProgress?.({ phase: 'person', share: 0, encoder: null });
      for (const [n, c] of cuts.entries()) {
        const file = `cut_${pad5(n)}.ivf`;
        let own: { video: HTMLVideoElement; url: string } | null = null;
        try {
          const segmenter = await loadPersonCutout();
          let source: HTMLVideoElement;
          let store: MaskStore;
          let fps: number;
          /** The moment of the file shown `t` seconds on (the timeline's for V1, the clip's own for a clip); null where there is none. */
          let moment: (t: number) => number | null;
          if (c.layer) {
            const layer = c.layer;
            const url = URL.createObjectURL(playFile(layer.file));
            own = { video: await openHiddenVideo(url), url };
            source = own.video;
            const rate = layer.still ? 1 : await readFps(source);
            store = new MaskStore(rate, 240);
            const steps = layer.ramp ? rampSteps(layer.ramp, Math.max(0.01, layer.end - layer.start)) : null;
            fps = layer.freeze ? 5 : steps ? 30 : Math.min(60, rate * layer.speed);
            moment = (t) => layer.from + (layer.freeze ? 0 : steps ? rampSource(steps, t) : t * layer.speed);
          } else {
            const v1 = await openCutter();
            source = v1.video;
            store = v1.store;
            fps = v1.fps;
            moment = (t) => sourceAt(runs, v1SourceTime(transform?.fx, t).t);
          }
          // On the video's own frames, so each cut lies on the frame it was made from.
          const at = Math.floor(c.start * fps + 1e-6) / fps;
          const count = Math.max(1, Math.ceil((c.end - at) * fps));
          const began = done;
          const blob = await maskVideo(count, fps, { width: source.videoWidth, height: source.videoHeight }, async (k) => {
            const m = moment(at + (k + 0.5) / fps);
            return m === null ? null : cutFrameInto(store, segmenter, source, frameAt(m, store.fps), signal);
          }, { signal, onFrame: () => { done += 1 / fps; onProgress?.({ phase: 'person', share: Math.min(1, done / all), encoder: null }); } });
          done = began + (c.end - c.start);
          await apiPutBlob(`${base}/files/${file}`, blob, { signal, retry: false });
          // A touch early: a frame and its cut never fall either side of a rounding.
          persons.push({ file, at: at - 0.003, pass: c.pass, start: c.start, end: c.end, layer: c.layer?.id });
        } catch (err) {
          if (signal?.aborted) throw err;
          throw new DhvaniApiError(`The person could not be cut out on this computer, so the looks on them cannot go in the MP4. ${err instanceof Error ? err.message : ''}`.trim(), { code: 'person_cutout' });
        } finally {
          if (own) {
            own.video.removeAttribute('src');
            own.video.load();
            URL.revokeObjectURL(own.url);
          }
        }
      }
    }
    const personOf = (layer?: string) => persons.filter((p) => p.layer === layer).map(({ file, at, start, end, pass }) => ({ file, at, start, end, only: pass.only, blur: pass.blur, math: pass.math }));
    if ((burn && captions.length > 0) || texts.length > 0) {
      if (texts.some((t) => t.behind && t.end > trim.start && t.start < trim.end)) {
        try {
          await openCutter();
        } catch (err) {
          throw new DhvaniApiError(`The person could not be cut out on this computer, so texts on T2 cannot go behind them. ${err instanceof Error ? err.message : ''}`.trim(), { code: 'person_cutout' });
        }
      }
      const run = still ? overlayAt(burn ? captions : [], words, style, texts, trim, still.at, cutter?.fps ?? 0) : overlayRun(burn ? captions : [], words, style, texts, trim, cutter?.fps ?? 0);
      const textById = new Map(texts.map((t) => [t.id, t]));
      // One frame cut at a time: the video off screen can show only one.
      let cutting: Promise<unknown> = Promise.resolve();
      const maskAt = (t: number): Promise<PersonMask | null> => {
        const c = cutter;
        if (!c) return Promise.resolve(null);
        // The same frame, cut and softened as the preview draws it (frame by number, with the one before).
        // Nobody is in an empty stretch of V1.
        const moment = sourceAt(runs, v1SourceTime(transform?.fx, t).t);
        if (moment === null) return Promise.resolve(null);
        const next = cutting.then(() => cutFrameInto(c.store, c.segmenter, c.video, frameAt(moment, c.fps), signal));
        cutting = next.catch(() => undefined);
        return next;
      };
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new DhvaniApiError('The captions could not be drawn here.', { code: 'no_canvas' });
      // Draw with the font itself, not a stand-in while it loads.
      // Lotties: the player loaded before the first frame is drawn.
      await lottieReady(texts);
      await compsReady(texts);
      await document.fonts?.load(captionFont(style, 32), [...run.frames.slice(1, 40).map((f) => f.caption?.text ?? ''), ...texts.map((t) => t.text)].join(' ') || 'Aa').catch(() => undefined);
      await loadCovers(texts);
      // Pictures the looks draw (a backdrop picture, a logo beside a text).
      await loadPictures([...shadePictures(style.shade), ...captions.flatMap((c) => shadePictures(c.look?.shade)), ...texts.flatMap((t) => shadePictures(t.shade))]);
      let drawn = 0;
      onProgress?.({ phase: 'captions', share: 0, encoder: null });
      // A few at once: one is drawn while others are made and sent.
      const linked=texts.some(item=>item.comp && hasClip(item.comp));
      const pngs = pngMaker();
      await eachLimited(run.frames, linked?1:4, async (frame, index) => {
        if(linked) for(const shown of frame.texts){
          const c=textById.get(shown.id)?.comp;
          if(c&&hasClip(c))await prepareClips(c,(shown.ms??0)/1000);
        }
        if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
        const mask = frame.person !== null ? await maskAt(frame.person) : null;
        const draw = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          // What hides the video's own words (the Screen page's replacements) first: it is part of the picture.
          for (const shown of frame.texts) {
            const item = textById.get(shown.id);
            if (item?.cover) drawTextCover(ctx, item, canvas.width, canvas.height);
          }
          // Behind the person first (T2, cut round them in this very frame), then the captions, then T1.
          const behind = frame.texts.flatMap((shown) => {
            const item = textById.get(shown.id);
            return item?.behind ? [{ item, motion: { inShare: shown.inShare, outShare: shown.outShare, loopPhase: shown.loopPhase, ms: shown.ms } }] : [];
          });
          if (behind.length > 0) {
            const v = cutter?.video;
            const corner = crop && frame.person !== null ? cornerAt(crop.path, frame.person - trim.start) : null;
            const place = framePlace(
              canvas.width,
              canvas.height,
              // The crop is in the file's own pixels: what is cut from may be its light copy.
              v ? ownSize(video, { width: v.videoWidth, height: v.videoHeight }) : null,
              corner && crop ? { left: corner.x, top: corner.y, width: crop.width, height: crop.height } : null,
              transform || transformKeys ? transformAt(transform ?? DEFAULT_TRANSFORM, transformKeys, frame.person ?? 0) : null
            );
            drawBehindTexts(ctx, behind, mask, place);
          }
          if (frame.caption) drawCaption(ctx, frame.caption.text, styleForCue(style, frame.caption.look), canvas.width, canvas.height, frame.caption.saying, { inShare: frame.caption.inShare, outShare: frame.caption.outShare }, frame.caption.anim ?? null);
          for (const shown of frame.texts) {
            const item = textById.get(shown.id);
            if (item && !item.behind) drawTextItem(ctx, item, canvas.width, canvas.height, { inShare: shown.inShare, outShare: shown.outShare, loopPhase: shown.loopPhase, ms: shown.ms });
          }
        };
        draw();
        let blob = await pngs.png(canvas);
        if (!blob) {
          // No worker here. Drawn again: another frame may be on the canvas by now.
          draw();
          blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('A caption picture could not be made.'))), 'image/png'));
        }
        await apiPutBlob(`${base}/files/c_${pad5(index)}.png`, blob, { signal, retry: false });
        drawn++;
        onProgress?.({ phase: 'captions', share: drawn / run.frames.length, encoder: null });
      }).finally(pngs.close);
      entries = run.entries.map((entry) => ({ file: `c_${pad5(entry.frame)}.png`, duration: Math.round(entry.duration * 1e6) / 1e6 }));
    }

    // Each clip's picture as the preview draws it (insertLayers): bottom track first, so each is laid over the ones under it; one copy of a file used by several clips.
    const sent = still?.job.files ?? new Map<File, string>();
    const videoClips = layers.flatMap((layer) => {
      const known = sent.get(layer.file);
      const file = known ?? `insert_${pad5(sent.size)}.media`;
      if (!known) sent.set(layer.file, file);
      return [{ layer, file, blob: layer.file, upload: !known }];
    });
    const ext = (videoName.split('.').pop() || '').toLowerCase();
    const total = video.size + dub.size + tracks.reduce((s, t) => s + t.blob.size, 0) + videoClips.reduce((sum, clip) => sum + (clip.upload ? clip.blob.size : 0), 0) || 1;
    onProgress?.({ phase: 'upload', share: 0, encoder: null });
    if (!nothingUnder && !still?.job.sent) await apiPutBlobWithProgress(`${base}/files/video.${VIDEO_EXTS.has(ext) ? ext : 'mp4'}`, video, {
      signal,
      onProgress: (sent) => onProgress?.({ phase: 'upload', share: sent / total, encoder: null }),
    });
    if (!still?.job.sent) await apiPutBlobWithProgress(`${base}/files/dub.${dub.type.includes('mpeg') ? 'mp3' : 'wav'}`, dub, {
      signal,
      onProgress: (sent) => onProgress?.({ phase: 'upload', share: (video.size + sent) / total, encoder: null }),
    });
    if (still) still.job.sent = true;
    let sentBefore = video.size + dub.size;
    for (const [n, { blob: track }] of tracks.entries()) {
      const before = sentBefore;
      await apiPutBlobWithProgress(`${base}/files/track_${String(n).padStart(2, '0')}.${track.type.includes('mpeg') ? 'mp3' : 'wav'}`, track, {
        signal,
        onProgress: (sent) => onProgress?.({ phase: 'upload', share: (before + sent) / total, encoder: null }),
      });
      sentBefore += track.size;
    }
    for (const clip of videoClips) {
      if (!clip.upload) continue;
      const before = sentBefore;
      await apiPutBlobWithProgress(`${base}/files/${clip.file}`, clip.blob, {
        signal,
        onProgress: (sent) => onProgress?.({ phase: 'upload', share: (before + sent) / total, encoder: null }),
      });
      sentBefore += clip.blob.size;
    }

    let encoder: string | null = null;
    let done: VideoExportResult | null = null;
    let failure: DhvaniApiError | null = null;
    rendering = true;
    onProgress?.({ phase: 'encode', share: 0, encoder });
    const request = {
      autoDialogue, pauseOnly,
      name,
      folder,
      replace,
      ...(keepHere && { keepHere: true }),
      ...(nothingUnder && { nothingUnder: { fps: nothingUnder.fps }, clear: true, codec: nothingUnder.as ?? 'vp9' }),
      start: trim.start,
      end: trim.end,
      ...(still && { still: still.at }),
      // V1 pieces cut away in Video edit: the server leaves them out after drawing everything else.
      ...(trim.removed?.length && { cuts: trim.removed }),
      // V1's pieces rearranged: the server makes the video as V1 plays it first.
      ...(runs && { runs }),
      // Its sound cut apart from the picture (J and L cuts).
      ...(runs && soundRuns(runs) !== runs && { soundRuns: soundRuns(runs) }),
      ...(format && {
        codec: format.codec,
        fps: format.fps,
        bitrateMbps: format.bitrateMbps,
        audioKbps: format.audioKbps,
        sampleRate: format.sampleRate || undefined,
        loudness: format.loudness && format.loudness !== 'off' ? format.loudness : undefined,
      }),
      leadIn: leadIn > 0 ? leadIn : undefined,
      width: size.width,
      height: size.height,
      quality,
      captions: entries,
      duck,
      duckDb,master,
      sound,
      // Each track's bus and own sound, in the files' order.
      ...(tracks.some((t) => t.bus || t.sound) && { strips: tracks.map(({ bus, sound: own }) => ({ bus, sound: own })) }),
      originalDb,
      crop,
      looks: looksForExport(looks, trim.start, trim.end),
      ...(cameraOn.length > 0 && { enter: cameraOn.map(({ camera, start, end }) => ({ start, end, ...cameraEnter(camera) })) }),
      ...(looks.some((l) => l.noise) && { noise: noiseForExport(looks, trim.start, trim.end) }),
      ...(personOf().length > 0 && { persons: personOf() }),
      ...(cutFx.length > 0 && { cutFx: cutFx.filter((fx) => fx.kind !== 'made' && fx.at + fx.seconds / 2 > trim.start && fx.at - fx.seconds / 2 < trim.end) }),
      ...(v1Fades.some((f) => f.until > trim.start && f.start < trim.end) && {
        v1Fades: v1Fades.filter((f) => f.until > trim.start && f.start < trim.end).map((f) => ({ ...f, until: Number.isFinite(f.until) ? f.until : trim.end + 1 })),
      }),
      transform: transform && (isMoved(transform) || hasKeys(transformKeys)) ? transform : null,
      ...(transform?.hdr === 'keep' && { keepHdr: true }),
      // V1's own effects: green screen, glitch, motion blur, speed ramp, stabilise.
      ...(v1Drawn.length > 0 && { mainFx: v1Drawn }),
      // V1 off (the eye on its head): its picture black under the clips.
      ...(videoTracks?.v1Off && { pictureOff: true }),
      // On the MP4's own clock (0 at the trim's start).
      transformKeys: hasKeys(transformKeys) ? shiftKeys(transformKeys, -trim.start) : null,
      inserts: videoClips.map(({ file, layer }, n) => ({
        file,
        effects: effectsOn.has(`c${n}`) ? `c${n}` : undefined,
        ...(layer.join?.held && sent.has(layer.join.held.file) && { lead: { file: sent.get(layer.join.held.file), at: layer.join.held.t } }),
        start: layer.start,
        end: layer.end,
        from: layer.from,
        speed: layer.speed,
        freeze: layer.freeze,
        fadeIn: layer.fadeIn,
        fadeOut: layer.fadeOut,
        opacity: layer.opacity,
        transform: layer.transform,
        crop: layer.crop,
        // On the layer's own clock (0 at its start).
        keys: layer.keys ? shiftKeys(layer.keys, -layer.start) : null,
        dipIn: layer.dipIn,
        dipOut: layer.dipOut,
        reveal: layer.reveal,
        // Pack 5: stills, blur boxes, blend modes, stabilise.
        still: layer.still,
        box: layer.box,
        blur: layer.blur,
        blend: layer.blend,
        ownColor: layer.ownColor,
        stabilise: layer.stabilise,
        mask: layer.mask,
        // Effects (server/lib/clipFx.js), on the layer's own clock.
        ramp: layer.ramp,
        chroma: layer.chroma,
        glitch: layer.glitch,
        glitchAmount: layer.glitchAmount,
        motionBlur: layer.motionBlur,
        look: layer.look,
        ...(clipEnter(layer) && { enter: clipEnter(layer) }),
        person: personOf(layer.id)[0],
        slow: layer.slow,
      })),
    };
    // The render waits while the page draws effects on its frames; one that fails stops it.
    const rendered = new AbortController();
    const stopped = () => rendered.abort(signal?.reason);
    if (signal?.aborted) stopped();
    signal?.addEventListener('abort', stopped, { once: true });
    let drawing: Error | null = null;
    /** Stretches done, of those with effects. */
    let passed = 0;
    const effectsDone = (pass: EffectPass) => {
      const on = effectsOn.get(pass.name);
      const work = on ? drawPass(id, pass, on, { signal: rendered.signal, onFrame: (share) => onProgress?.({ phase: 'effects', share: Math.min(1, (passed + share) / effectsOn.size), encoder: null }) }).then(() => void passed++) : Promise.reject(new Error('The MP4 asked for effects that are not there.'));
      work.catch((err) => {
        if (rendered.signal.aborted) return;
        drawing = err instanceof Error ? err : new Error(String(err));
        rendered.abort(drawing);
      });
    };
    await apiPutBlobLines(
      `${base}/render`,
      new Blob([JSON.stringify(request)], { type: 'application/json' }),
      (line) => {
        if (line.effects) effectsDone(line.effects as EffectPass);
        if (line.encoder) encoder = line.encoder;
        if ((typeof line.progress === 'number' || line.encoder) && !line.effects) onProgress?.({ phase: 'encode', share: effectsOn.size > 0 ? EFFECTS_PART + (line.progress ?? 0) * (1 - EFFECTS_PART) : (line.progress ?? 0), encoder });
        if (line.done) done = line as VideoExportResult;
        if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
      },
      { signal: rendered.signal }
    ).catch((err) => {
      if (drawing && !signal?.aborted) throw new DhvaniApiError(`The effects on the video could not be drawn. ${drawing.message}`, { code: 'video_effects' });
      throw err;
    }).finally(() => signal?.removeEventListener('abort', stopped));
    if (failure) throw failure;
    if (!done) throw new DhvaniApiError('The MP4 stopped before it was finished.', { code: 'export_failed' });
    if (keepHere) {
      const file = await apiGetBlob(`${base}/made`, { signal });
      drop();
      return { ...(done as VideoExportResult), file };
    }
    return done;
  } catch (err) {
    // The render clears its own files; anything stopped before it is dropped here.
    if (!rendering) drop();
    throw err;
  } finally {
    if (!still) closeCutter(cutter);
  }
};

/** Where MP4s go unless the user picks another folder. */
export const defaultVideoFolder = () => apiJson<{ folder: string }>('/video-export/folder', { method: 'GET' }).then((r) => r.folder);

type DesktopSave = (options: { title?: string; defaultPath?: string; filters?: { name: string; extensions: string[] }[] }) => Promise<string | null>;

/** Splits "D:\Dubs\talk.mp4" into its folder and its name without .mp4 (or .mov, .webm). */
export const splitVideoPath = (full: string) => {
  const cut = Math.max(full.lastIndexOf('\\'), full.lastIndexOf('/'));
  const folder = cut > 0 ? full.slice(0, cut) : full;
  // "D:\talk.mp4" keeps its drive's root, not a bare "D:".
  return { folder: /^[A-Za-z]:$/.test(folder) ? `${folder}\\` : folder, name: full.slice(cut + 1).replace(/\.(mp4|mov|webm)$/i, '') };
};

/**
 * The system's Save dialog for the MP4: the desktop app's own, else one the
 * server opens on this machine. Answers the path picked, or null.
 */
export const pickVideoSavePath = async (folder: string, name: string, ext: 'mp4' | 'mov' | 'webm' = 'mp4'): Promise<string | null> => {
  const pickSave = (window as unknown as { dhvaniFiles?: { pickSave?: DesktopSave } }).dhvaniFiles?.pickSave;
  const sep = folder.includes('/') && !folder.includes('\\') ? '/' : '\\';
  if (pickSave) {
    const picked = await pickSave({
      title: 'Export video',
      defaultPath: folder ? `${folder.replace(/[\\/]+$/, '')}${sep}${name}.${ext}` : `${name}.${ext}`,
      filters: [{ name: ext === 'mov' ? 'QuickTime movie' : ext === 'webm' ? 'WebM video' : 'MP4 video', extensions: [ext] }],
    });
    if (!picked) return null;
    return picked.toLowerCase().endsWith(`.${ext}`) ? picked : `${picked}.${ext}`;
  }
  const { path } = await apiJson<{ path: string | null }>('/video-export/pick', { body: { folder, name, ext }, retry: false });
  return path;
};

export { codecExt };

/** Shows a finished MP4 in Explorer or Finder. */
export const revealExportedVideo = (path: string) => apiJson('/video-export/reveal', { body: { path } });
