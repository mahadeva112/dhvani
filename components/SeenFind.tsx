import React, { useEffect, useRef, useState } from 'react';
import { Download, Eye, X } from 'lucide-react';
import { NO_GRAPHICS, fetchModel, hasGraphics, modelState, stopModel, type ModelState } from '../services/aiModel';
import { findSeen, isEnglish, type Found } from '../services/seenFind';
import { openHiddenVideo, seekVideo } from '../services/personCutout';
import type { MediaItem } from '../services/videoEdit';
import { formatTimecode } from './TimelineControls';

/*
 * The Library's search, by what is seen: the moments of the main video and of
 * the files in Media that show the words typed. The part that does it is
 * fetched once, at the user's press; a video is looked through once. All on
 * this computer.
 */

const MAIN = 'main';
const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const button = 'h-7 px-2.5 shrink-0 rounded-md border border-[#2a2c32] bg-[#1b1d21] hover:bg-[#24262b] text-[11.5px] text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-default';

/** Small stills of a file at the moments found, made as they are needed. */
const stillsOf = async (file: Blob, times: number[], onStill: (t: number, src: string) => void, signal: AbortSignal) => {
  const canvas = document.createElement('canvas');
  const put = (from: CanvasImageSource, w: number, h: number, t: number) => {
    canvas.width = 192;
    canvas.height = Math.max(1, Math.round((192 * h) / w));
    canvas.getContext('2d')!.drawImage(from, 0, 0, canvas.width, canvas.height);
    onStill(t, canvas.toDataURL('image/jpeg', 0.8));
  };
  if (file.type.startsWith('image/')) {
    const img = await createImageBitmap(file);
    return put(img, img.width, img.height, times[0]);
  }
  const url = URL.createObjectURL(file);
  const video = await openHiddenVideo(url);
  try {
    for (const t of times) {
      if (signal.aborted) return;
      await seekVideo(video, t, signal);
      put(video, video.videoWidth, video.videoHeight, t);
    }
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
};

export const SeenFind: React.FC<{
  query: string;
  /** The project's main video, read only when it is looked through. */
  main: (() => Promise<Blob | null>) | undefined;
  mainName: string;
  /** Where a moment of the main video is on the timeline; null when that part is cut out. */
  onTimeline: (t: number) => number | null;
  media: MediaItem[];
  onMain: (t: number) => void;
  onMedia: (item: MediaItem, moment: { t: number; start: number; end: number }) => void;
}> = ({ query, main, mainName, onTimeline, media, onMain, onMedia }) => {
  const [part, setPart] = useState<ModelState | null>(null);
  const [able, setAble] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);
  const [answer, setAnswer] = useState<{ query: string; english: string; sure: boolean; found: Found[] } | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [stills, setStills] = useState<Record<string, string>>({});
  const run = useRef<AbortController | null>(null);
  const given = useRef({ main, media });
  given.current = { main, media };
  const files = media.filter((m) => m.kind !== 'audio' && !m.sub);
  const words = query.trim();

  useEffect(() => {
    let gone = false;
    void hasGraphics().then((yes) => !gone && setAble(yes));
    void modelState('find').then((s) => {
      if (gone) return;
      setPart(s);
      // It was coming already, from another window or before this was closed.
      if (s.going) void get();
    }, () => undefined);
    return () => {
      gone = true;
      run.current?.abort();
    };
  }, []);

  const get = async () => {
    setTrouble(null);
    try {
      await fetchModel('find', setPart);
    } catch (err) {
      setPart(await modelState('find').catch(() => null));
      if ((err as Error).name !== 'AbortError') setTrouble((err as Error).message);
    }
  };

  const look = async () => {
    run.current?.abort();
    const mine = new AbortController();
    run.current = mine;
    setTrouble(null);
    setBusy(0);
    try {
      const video = await given.current.main?.().catch(() => null);
      const list = [...(video ? [{ id: MAIN, file: video }] : []), ...given.current.media.filter((m) => m.kind !== 'audio' && !m.sub).map((m) => ({ id: m.id, file: m.file as Blob }))];
      if (!list.length) throw new Error('There is no video or picture to look through yet.');
      const got = await findSeen(list, words, { signal: mine.signal, onShare: (s) => run.current === mine && setBusy(s) });
      if (run.current !== mine) return;
      setAnswer({ query: words, ...got });
      setBusy(null);
      for (const { id, file } of list) {
        const times = got.found.filter((f) => f.file === id).map((f) => f.t);
        if (times.length) await stillsOf(file, times, (t, src) => run.current === mine && setStills((was) => ({ ...was, [`${id}:${t}`]: src })), mine.signal).catch(() => undefined);
      }
    } catch (err) {
      if (run.current !== mine || (err as Error).name === 'AbortError') return;
      setBusy(null);
      setTrouble((err as Error).message);
    }
  };

  // By itself a moment after the typing stops; words in another language wait for the button, as they go to the text model.
  const ready = Boolean(part?.ready) && able;
  const alone = ready && words.length > 2 && isEnglish(words);
  useEffect(() => {
    if (!alone || answer?.query === words) return;
    const timer = setTimeout(() => void look(), 600);
    return () => clearTimeout(timer);
  }, [alone, words]);

  if (!words || (!main && !files.length)) return null;
  const now = answer?.query === words ? answer : null;
  const shown = now?.found.flatMap((f) => {
    if (f.file !== MAIN) {
      const item = files.find((m) => m.id === f.file);
      return item ? [{ ...f, name: item.name || item.file.name, at: item.kind === 'image' ? '' : formatTimecode(f.t), go: () => onMedia(item, f) }] : [];
    }
    const t = onTimeline(f.t);
    return t === null ? [] : [{ ...f, name: mainName, at: formatTimecode(t), go: () => onMain(t) }];
  });
  return (
    <section aria-label="Seen in the video" className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-[11px] text-slate-400">
        <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="shrink-0">Seen in the video</span>
        {now?.sure && <span className="tabular-nums">{shown!.length}</span>}
        <span className="flex-1 h-px bg-edge" />
      </div>
      {!able ? (
        <p className="text-[11.5px] text-slate-500">{NO_GRAPHICS}</p>
      ) : part && !part.ready ? (
        part.going ? (
          <div className="flex items-center gap-2">
            <div role="progressbar" aria-label="Downloading" aria-valuenow={Math.round((100 * part.have) / part.bytes)} aria-valuemin={0} aria-valuemax={100} className="flex-1 h-1 rounded-full bg-[#2a2c32] overflow-hidden">
              <div className="h-full bg-indigo-400" style={{ width: `${(100 * part.have) / part.bytes}%` }} />
            </div>
            <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">{mb(part.have)} of {mb(part.bytes)}</span>
            <button type="button" onClick={() => void stopModel('find').then(setPart)} aria-label="Stop the download" title="Stop the download" className="w-6 h-6 shrink-0 rounded grid place-items-center text-slate-400 hover:text-white hover:bg-white/10 cursor-default">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-[11.5px] text-slate-400">Finds the moments that show “{words}”. It needs one download, then works on this computer without the internet.</p>
            <button type="button" onClick={() => void get()} className={`${button} self-start`} title={`${part.name}, ${part.license}, from Hugging Face`}>
              <Download className="w-3.5 h-3.5" /> Download · {mb(part.bytes)}
            </button>
          </div>
        )
      ) : busy !== null ? (
        <p role="status" className="text-[11.5px] text-slate-400 tabular-nums">Looking through the {files.length ? 'videos' : 'video'}… {Math.round(busy * 100)} %</p>
      ) : ready && !now ? (
        !alone && words.length > 1 && (
          <button type="button" onClick={() => void look()} className={`${button} self-start`} title="These words are put in English first, by the text model of your settings">
            <Eye className="w-3.5 h-3.5" /> Look for “{words.length > 18 ? `${words.slice(0, 17)}…` : words}”
          </button>
        )
      ) : (
        now && (
          <>
            {!now.sure && <p className="text-[11.5px] text-slate-500">{shown!.length ? 'Nothing clearly shows it. The nearest:' : 'Nothing shows it.'}</p>}
            {now.english.toLowerCase() !== now.query.toLowerCase() && <p className="text-[11px] text-slate-500 truncate" title={now.english}>Looked for: {now.english}</p>}
            <div className="grid grid-cols-2 gap-2">
              {shown!.map((f) => (
                <button key={`${f.file}:${f.t}`} type="button" onClick={f.go} title={`${f.name}${f.at ? ` · ${f.at}` : ''}`} className="group min-w-0 flex flex-col gap-1 text-left cursor-default focus:outline-none">
                  <span className="relative block aspect-video rounded-[4px] overflow-hidden bg-black border border-transparent group-hover:border-slate-500 group-focus-visible:border-indigo-400">
                    {stills[`${f.file}:${f.t}`] && <img src={stills[`${f.file}:${f.t}`]} alt="" className="w-full h-full object-cover" />}
                    {f.at && <span className="absolute bottom-1 right-1 px-1 rounded-[2px] bg-black/75 font-mono text-[10.5px] text-slate-100 tabular-nums">{f.at}</span>}
                  </span>
                  <span className="text-[11px] text-slate-400 truncate">{f.name}</span>
                </button>
              ))}
            </div>
          </>
        )
      )}
      {trouble && <p role="alert" className="text-[11.5px] text-amber-300">{trouble}</p>}
    </section>
  );
};
