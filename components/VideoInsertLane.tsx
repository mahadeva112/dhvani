import React, { useEffect, useRef, useState } from 'react';
import { Film, Plus, X } from 'lucide-react';
import { loadTimelineAudio } from '../services/originalAudio';
import { placeVideoInsert, videoInsertEnd, type VideoInsert } from '../services/videoEdit';
import type { ChangeVideoInserts, VideoInsertAudio } from '../services/videoInsertAudio';
import { ReviewPicture, type ReviewClock } from './ReviewVideoPanel';
import type { ExtraLane } from './SyncEditTimeline';
import { useLiveFrame } from './useLiveTime';

const readDuration = (file: File, signal: AbortSignal) =>
  new Promise<number>((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const finish = (duration: number) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', fail);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    const fail = () => finish(0);
    const timeout = window.setTimeout(fail, 15000);
    signal.addEventListener('abort', fail, { once: true });
    video.onloadedmetadata = () => finish(video.videoWidth && Number.isFinite(video.duration) ? video.duration : 0);
    video.onerror = fail;
    video.preload = 'metadata';
    video.src = url;
  });

export const useVideoInsertLane = (
  clips: VideoInsert[],
  onChange: ChangeVideoInserts,
  limit: number,
  clock: ReviewClock,
  onSeek: (time: number) => void
) => {
  const picker = useRef<HTMLInputElement>(null);
  const importTask = useRef<AbortController | null>(null);
  const latest = useRef({ clips, onChange, limit });
  latest.current = { clips, onChange, limit };
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState('');
  const drag = useRef<{ id: string; x: number; start: number } | null>(null);
  const [draft, setDraft] = useState<VideoInsert | null>(null);
  useEffect(() => () => importTask.current?.abort(), []);

  const importFiles = async (files: File[], at: number) => {
    if (files.length === 0 || importTask.current) return;
    const task = new AbortController();
    importTask.current = task;
    setImporting(true);
    setMessage('');
    const ready: { clip: VideoInsert; audio: VideoInsertAudio | null }[] = [];
    const errors: string[] = [];
    try {
      for (const file of files) {
        const duration = await readDuration(file, task.signal);
        if (task.signal.aborted) return;
        if (!(duration > 0)) {
          errors.push(`${file.name} cannot play here. Try an H.264 MP4 or WebM.`);
          continue;
        }
        const { clips, limit } = latest.current;
        const clip = placeVideoInsert({ id: crypto.randomUUID(), file, duration, start: 0 }, at, [...clips, ...ready.map(({ clip }) => clip)], limit);
        if (!clip) {
          errors.push(`No room for ${file.name} here. Choose an open spot on V2.`);
          continue;
        }
        let audio: VideoInsertAudio | null = null;
        try {
          const extracted = await loadTimelineAudio(file, Math.min(duration, limit), task.signal);
          if (extracted) {
            const { buffer, blob } = extracted;
            audio = {
              buffer,
              record: { id: clip.id, name: file.name, blob, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels },
            };
          }
        } catch (err) {
          if (task.signal.aborted) return;
          console.warn(`Could not read the audio of ${file.name}:`, err);
          errors.push(`Could not read the audio from ${file.name}.`);
        }
        if (task.signal.aborted) return;
        ready.push({ clip, audio });
        at = videoInsertEnd(clip, limit);
      }
      const current = latest.current;
      const next = [...current.clips];
      const importedAudio: VideoInsertAudio[] = [];
      for (const { clip, audio } of ready) {
        const placed = placeVideoInsert(clip, clip.start, next, current.limit);
        if (!placed) {
          errors.push(`No room for ${clip.file.name} here. Choose an open spot on V2.`);
          continue;
        }
        next.push(placed);
        if (audio) importedAudio.push(audio);
      }
      if (next.length > current.clips.length) {
        current.onChange(next, current.limit, importedAudio);
        onSeek(next[current.clips.length].start);
      }
      setMessage(errors.join(' '));
    } finally {
      importTask.current = null;
      if (!task.signal.aborted) setImporting(false);
    }
  };

  const display = clips.map((clip) => draft?.id === clip.id ? draft : clip);
  const lane: ExtraLane = {
    key: 'video-inserts',
    height: 38,
    fileDrop: 'video',
    head: (
      <>
        <span className="font-mono text-[10.5px] font-semibold text-violet-300">V2</span>
        <span className="flex-1 truncate" title="Video inserts">Inserts</span>
        <input
          ref={picker}
          type="file"
          hidden
          accept="video/*,.mkv,.m4v,.mov,.mxf,.mts,.m2ts,.avi"
          multiple
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            void importFiles(files, clock.getLiveTime?.() ?? clock.currentTime);
          }}
        />
        <button
          type="button"
          disabled={importing || limit <= 0}
          aria-label="Add video at the playhead"
          title="Add video at the playhead"
          onClick={() => picker.current?.click()}
          className="shrink-0 grid place-items-center w-6 h-6 rounded text-violet-300 hover:bg-slate-800 disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </>
    ),
    render: ({ pct, onScreen, timeAt }) => (
      <>
        {clips.length === 0 && (
          <span className="absolute inset-y-0 left-2 flex items-center text-[11px] text-slate-500 pointer-events-none">Drop a video here</span>
        )}
        {display.map((clip) => {
          const end = videoInsertEnd(clip, limit);
          if (end <= clip.start || !onScreen(clip.start, end)) return null;
          return (
            <div
              key={clip.id}
              className="absolute top-1 bottom-1 min-w-1 flex rounded border border-violet-400/60 bg-violet-950 text-violet-100 overflow-hidden"
              style={{ left: `${pct(clip.start)}%`, width: `${pct(end) - pct(clip.start)}%` }}
            >
              <button
                type="button"
                title={`${clip.file.name} · Click to seek, drag to move`}
                className="flex-1 min-w-0 flex items-center gap-1.5 px-1.5 text-[11px] text-left cursor-grab active:cursor-grabbing touch-none select-none hover:bg-violet-800/50"
                onClick={(e) => { if (e.detail === 0) onSeek(clip.start); }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { id: clip.id, x: e.clientX, start: clip.start };
                }}
                onPointerMove={(e) => {
                  const from = drag.current;
                  if (from?.id !== clip.id || Math.abs(e.clientX - from.x) < 3) return;
                  setDraft(placeVideoInsert(clip, from.start + timeAt(e.clientX) - timeAt(from.x), clips, limit));
                }}
                onPointerUp={(e) => {
                  const from = drag.current;
                  drag.current = null;
                  setDraft(null);
                  if (from?.id !== clip.id) return;
                  if (Math.abs(e.clientX - from.x) < 3) {
                    onSeek(from.start);
                    return;
                  }
                  const moved = placeVideoInsert(clip, from.start + timeAt(e.clientX) - timeAt(from.x), clips, limit);
                  if (moved) onChange(clips.map((item) => item.id === clip.id ? moved : item), limit);
                }}
                onLostPointerCapture={() => {
                  drag.current = null;
                  setDraft(null);
                }}
              >
                <Film className="shrink-0 w-3.5 h-3.5" aria-hidden="true" />
                <span className="truncate">{clip.file.name}</span>
              </button>
              <button
                type="button"
                title="Remove clip"
                aria-label={`Remove ${clip.file.name}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onChange(clips.filter((item) => item.id !== clip.id), limit)}
                className="w-5 shrink-0 grid place-items-center text-violet-200/70 hover:bg-violet-800/70 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </>
    ),
  };
  return { lane, importFiles, status: importing ? 'Reading video and audio…' : message };
};

/** The inserted picture follows the same clock as the source, offset to its clip's start. */
export const VideoInsertPicture: React.FC<{ clips: VideoInsert[]; limit: number; clock: ReviewClock }> = ({ clips, limit, clock }) => {
  const activeAt = (time: number) => clips.find((clip) => time >= clip.start && time < videoInsertEnd(clip, limit));
  const [active, setActive] = useState(() => activeAt(clock.currentTime));
  const [media, setMedia] = useState<{ file: File; url: string } | null>(null);
  const latestTime = useRef(clock.currentTime);
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (time) => {
    latestTime.current = time;
    setActive(activeAt(time));
  });
  useEffect(() => setActive(activeAt(clock.getLiveTime?.() ?? clock.currentTime)), [clips, limit, clock.currentTime, clock.getLiveTime]);
  const file = active?.file;
  useEffect(() => {
    if (!file) {
      setMedia(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setMedia({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!active || !media || media.file !== file) return null;
  const offset = (time: number) => Math.max(0, time - active.start);
  return (
    <ReviewPicture
      key={active.id}
      video={{ url: media.url, name: active.file.name }}
      {...clock}
      currentTime={offset(clock.isPlaying ? latestTime.current : clock.currentTime)}
      getLiveTime={clock.getLiveTime ? () => {
        const time = clock.getLiveTime?.();
        return time == null ? null : offset(time);
      } : undefined}
      className="absolute inset-0"
    />
  );
};
