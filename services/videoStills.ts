import { apiJson } from './apiClient';
import type { CaptionCue, CaptionStyle } from './captionStyle';
import type { CutFx } from './cutFx';
import type { PlacedFade } from './v1Fades';
import { silentWav } from './editOnly';
import type { TextItem } from './textOverlay';
import type { V1Runs } from './v1Runs';
import { closeCutter, exportVideoMp4, type StillJob } from './videoExport';
import type { ClipKeys, ClipTransform, SaidWord, VideoInsert, VideoTracks, VideoTrim } from './videoEdit';
import { cropPath, cropSize, type VideoFrame } from './videoFrame';
import type { VideoLook } from './videoLooks';
import { onScreenAt, stillSize, stillStretch, type OnScreen, type StillSide } from './videoStillPlan';

/*
 * Frames of the open project for an AI app (dhvani_app_frames): the MP4's own
 * maker asked for one picture at a time, so what the AI app sees is what the
 * MP4 will have, texts, comps, looks, transitions and all. The video goes to
 * the local server once and stays there a few minutes for the next look.
 */

/** Everything of the project a frame is drawn from, as the Export window has it. */
export interface StillParts {
  loadVideo: () => Promise<Blob>;
  videoName: string;
  /** Where the video plays from: another one is another video. */
  videoUrl?: string;
  videoSize: { width: number; height: number } | null;
  length: number;
  trim: VideoTrim | null;
  runs?: V1Runs | null;
  inserts?: VideoInsert[] | null;
  videoTracks?: VideoTracks | null;
  insertLimit: number;
  captions: CaptionCue[];
  words: SaidWord[];
  style: CaptionStyle;
  texts?: TextItem[];
  looks?: VideoLook[];
  cutFx?: CutFx[];
  v1Fades?: PlacedFade[];
  transform?: ClipTransform | null;
  transformKeys?: ClipKeys | null;
  frame?: VideoFrame;
}

export interface Still extends OnScreen {
  at: number;
  /** A JPEG in base64. */
  jpeg: string;
}

const KEEP_MS = 5 * 60_000;
let open: { url: string; job: StillJob; timer: number } | null = null;

const close = () => {
  if (!open) return;
  const { job, timer } = open;
  open = null;
  window.clearTimeout(timer);
  closeCutter(job.cutter);
  void fetch(`/api/video-export/${encodeURIComponent(job.id)}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);
};
if (typeof window !== 'undefined') window.addEventListener('pagehide', close);

const jobFor = async (url: string, loadVideo: () => Promise<Blob>, signal: AbortSignal): Promise<{ job: StillJob; used: boolean }> => {
  if (open && open.url === url) {
    window.clearTimeout(open.timer);
    return { job: open.job, used: true };
  }
  close();
  const video = await loadVideo();
  const { id } = await apiJson<{ id: string }>('/video-export', { body: {}, signal, retry: false });
  open = { url, job: { id, video, sent: false, files: new Map(), cutter: null }, timer: 0 };
  return { job: open.job, used: false };
};

/** The frames at `times` (seconds of the timeline), in order. */
export const makeStills = async (parts: StillParts, times: number[], side: StillSide, signal: AbortSignal): Promise<{ width: number; height: number; frames: Still[] }> => {
  const { videoSize, frame } = parts;
  if (!videoSize) throw new Error('The video is not ready yet.');
  const framed = frame && frame.ratio !== 'source' ? cropSize(videoSize, frame.ratio) : null;
  const size = stillSize(framed ?? videoSize, side);
  const url = parts.videoUrl ?? parts.videoName;
  const one = async (at: number): Promise<string> => {
    const trim = stillStretch(at, parts.trim);
    const draw = (job: StillJob) =>
      exportVideoMp4({
        ...parts,
        still: { job, at },
        video: job.video,
        dub: silentWav(1, 8000, 1),
        autoDialogue: false,
        burn: parts.captions.length > 0,
        trim,
        size,
        quality: 'high',
        name: 'still',
        crop: framed && frame ? { width: framed.width, height: framed.height, path: cropPath(frame, videoSize, framed, trim) } : null,
        signal,
      });
    const { job, used } = await jobFor(url, parts.loadVideo, signal);
    try {
      return (await draw(job)).still ?? '';
    } catch (err) {
      // What is in the job is not sure any more. One kept from before may just be gone (the server restarted): once more with a new one.
      close();
      if (!used || signal.aborted) throw err;
      return (await draw((await jobFor(url, parts.loadVideo, signal)).job)).still ?? '';
    }
  };
  try {
    const frames: Still[] = [];
    for (const at of times) {
      const jpeg = await one(at);
      if (!jpeg) throw new Error(`No picture came back for ${at} s.`);
      frames.push({ at, jpeg, ...onScreenAt(parts, at) });
    }
    return { ...size, frames };
  } finally {
    if (open) open.timer = window.setTimeout(close, KEEP_MS);
  }
};
