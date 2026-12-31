import React, { useRef, useState } from 'react';
import { Check, FileVideo, Loader2, X } from 'lucide-react';
import { CenteredPanel } from './CenteredPanel';
import { readMedia } from './MediaBin';
import { VIDEO_ACCEPT, kindOf } from '../services/timelineMedia';
import { clipSpan, readTimeline, sameFileName, wantedFiles, type ImportedTimeline } from '../services/timelineImport';
import { MAX_SPEED, MIN_SPEED, stillClip, type MediaItem, type VideoInsert } from '../services/videoEdit';
import { timecodeFps } from '../services/timecode';

/*
 * Bring in XML or EDL (Mock A, 2026-12-22): a cut made in Premiere, Resolve or
 * Final Cut as a new timeline here. Its clips find their files by name in the
 * Media bin and the project's own video; the rest are picked by hand.
 */

const button = 'h-8 px-3 rounded-md text-[12px] whitespace-nowrap cursor-default disabled:opacity-40';

export const TimelineImportWindow: React.FC<{
  open: boolean;
  onClose: () => void;
  media: MediaItem[];
  /** The project's own video: its name, and the file when it is needed. */
  video: { name: string; file: () => Promise<File | null> };
  /** The clips on a new timeline of this name; `files` are those just picked, for the Media bin. */
  onMake: (name: string, clips: VideoInsert[], files: MediaItem[]) => void;
}> = ({ open, onClose, media, video, onMake }) => {
  const [made, setMade] = useState<{ from: string; timeline: ImportedTimeline } | null>(null);
  const [picked, setPicked] = useState<MediaItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const listInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const close = () => {
    setMade(null);
    setPicked([]);
    setError(null);
    onClose();
  };
  const read = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setMade({ from: file.name, timeline: readTimeline(await file.text(), timecodeFps()) });
    } catch (err) {
      setMade(null);
      setError(err instanceof Error ? err.message : 'This file could not be read.');
    }
  };
  const held = [...media.filter((m) => !m.sub && m.kind !== 'audio'), ...picked];
  const wanted = made ? wantedFiles(made.timeline) : [];
  const itemFor = (name: string) => held.find((m) => sameFileName(m.file.name, name));
  const found = (name: string) => Boolean(itemFor(name)) || sameFileName(video.name, name);
  const missing = wanted.filter((name) => !found(name));
  const pick = async (files: File[]) => {
    setWorking(true);
    const items: MediaItem[] = [];
    for (const file of files) {
      const kind = kindOf(file);
      if (!kind || kind === 'audio') continue;
      const info = await readMedia(file, kind).catch(() => null);
      if (info) items.push({ id: crypto.randomUUID(), file, kind, ...info });
    }
    setPicked((was) => [...was, ...items]);
    const strange = files.filter((f) => !wanted.some((name) => sameFileName(f.name, name)));
    setError(strange.length ? `${strange[0].name} is not a file this timeline uses.` : null);
    setWorking(false);
  };
  const make = async () => {
    if (!made) return;
    setWorking(true);
    try {
      let own: MediaItem | null = null;
      const clips: VideoInsert[] = [];
      let out = 0;
      for (const clip of made.timeline.clips) {
        let item = itemFor(clip.file);
        if (!item && sameFileName(video.name, clip.file)) {
          if (!own) {
            const file = await video.file();
            const info = file && (await readMedia(file, 'video').catch(() => null));
            if (file && info) own = { id: 'own', file, kind: 'video', ...info };
          }
          item = own ?? undefined;
        }
        if (!item) {
          out++;
          continue;
        }
        const at = { id: crypto.randomUUID(), file: item.file, start: Math.round(clip.start * 1000) / 1000, track: Math.min(64, clip.track + 1) };
        if (item.kind === 'image') {
          clips.push({ ...stillClip(at.id, item.file, at.start, at.track, 'image'), length: clip.length });
          continue;
        }
        const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, clip.speed));
        const span = clipSpan({ ...clip, speed }, item.duration);
        if (!span) {
          out++;
          continue;
        }
        clips.push({ ...at, duration: item.duration, from: span.from, length: span.length, ...(Math.abs(speed - 1) > 0.001 && { speed }) });
      }
      if (!clips.length) throw new Error('None of its clips could be placed: their files are missing, or are shorter than the timeline says.');
      onMake(made.timeline.name || made.from.replace(/\.[^.]+$/, ''), clips, picked.filter((p) => clips.some((c) => c.file === p.file)));
      if (out) console.warn(`${out} clips of ${made.from} were left out.`);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The timeline could not be made.');
    } finally {
      setWorking(false);
    }
  };
  return (
    <CenteredPanel open={open} onClose={close} label="Bring in a timeline" className="max-w-[520px] p-5 gap-3">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h2 className="text-[15px] font-semibold">Bring in a timeline</h2>
          <p className="text-[12px] text-slate-400">An FCPXML, Final Cut Pro XML or EDL from Premiere, Resolve or Final Cut opens as a new timeline. Its video clips come in; the dub stays as it is.</p>
        </div>
        <button type="button" aria-label="Close" onClick={close} className="w-8 h-8 rounded-md text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center cursor-default"><X className="w-4 h-4" /></button>
      </div>
      <input ref={listInput} type="file" className="hidden" accept=".xml,.fcpxml,.edl" aria-label="Timeline file" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={fileInput} type="file" className="hidden" multiple accept={VIDEO_ACCEPT} aria-label="Missing files" onChange={(e) => { void pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {!made ? (
        <button type="button" onClick={() => listInput.current?.click()} className={`${button} self-start bg-indigo-600 text-white hover:bg-indigo-500`}>Choose the file…</button>
      ) : (
        <>
          <p className="text-[12px] text-slate-200">
            <b className="font-semibold">{made.timeline.name || made.from}</b> · {made.timeline.clips.length} {made.timeline.clips.length === 1 ? 'clip' : 'clips'} from {wanted.length} {wanted.length === 1 ? 'file' : 'files'}
          </p>
          <ul className="max-h-[220px] overflow-y-auto rounded-md border border-[#2a2c32] divide-y divide-[#2a2c32]">
            {wanted.map((name) => (
              <li key={name} className="h-8 px-2.5 flex items-center gap-2 text-[12px]">
                <FileVideo className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                <span className="flex-1 min-w-0 truncate" title={name}>{name}</span>
                {found(name) ? <Check className="w-3.5 h-3.5 text-emerald-300" aria-label="Found" /> : <span className="text-amber-300">Missing</span>}
              </li>
            ))}
          </ul>
          {made.timeline.left.length > 0 && <p className="text-[12px] text-slate-400">Not brought in: {made.timeline.left.join(', ')}.</p>}
        </>
      )}
      {error && !made && <p role="alert" className="text-[12px] text-rose-300">{error}</p>}
      {made && (
        <div className="flex items-center gap-2 pt-1">
          {missing.length > 0 && <button type="button" disabled={working} onClick={() => fileInput.current?.click()} className={`${button} border border-[#2a2c32] hover:bg-white/5`}>Choose the missing files…</button>}
          <span className="flex-1 min-w-0">{error && <span role="alert" className="line-clamp-2 text-[12px] leading-[17px] text-rose-300" title={error}>{error}</span>}</span>
          <button type="button" disabled={working || missing.length === wanted.length} onClick={() => void make()} className={`${button} bg-indigo-600 text-white hover:bg-indigo-500 flex items-center gap-1.5`}>
            {working && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {missing.length ? 'Make it without them' : 'Make the timeline'}
          </button>
        </div>
      )}
    </CenteredPanel>
  );
};
