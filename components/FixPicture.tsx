import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Loader2, Maximize2, Square, SquareDashedMousePointer } from 'lucide-react';
import { COST, largerSize, saidTime } from '../services/enlarge';
import type { EraseJob, EraseStep } from '../services/eraseRun';
import type { FollowJob } from '../services/followRun';
import type { NoiseClean } from '../services/videoLooks';
import { InspectorCard } from './InspectorCard';
import { ModelGate, gateButton, useModel } from './ModelGate';
import type { PickedBox } from './FollowThing';
import { formatTimecode } from './TimelineControls';

/*
 * AI tools › Fix the picture: a thing taken out of the main video, and a small
 * video or picture made twice as large. What comes back is a video of its own
 * on V1, over the old one, which stays as it is under it: taken off, the old
 * one is there again.
 */

export type EraseWay = EraseJob['way'];
const WAYS: { id: EraseWay; label: string; hint: string }[] = [
  { id: 'scene', label: 'Stands there', hint: 'A sign, a stand, a cable: it goes by as the camera moves' },
  { id: 'moves', label: 'Moves', hint: 'Somebody or something that goes about by itself: it is followed' },
  { id: 'picture', label: 'On the picture', hint: 'A logo, a time stamp, a scratch: always in the same place of the picture' },
];
/** Asked for in one go at most, seconds. */
const MOST = 60;
/** With no other stretch set, this much round the playhead of a long piece. */
const USUAL = 10;

export interface FixHost {
  /** The main video's own file, not its light copy. */
  file: () => Promise<Blob | null>;
  name: string;
  /** The piece of V1 at the playhead, on the timeline; null in a gap. */
  piece: { start: number; end: number } | null;
  /** It is a video already made here, taken as a whole: another thing goes from it too. */
  whole: boolean;
  time: () => number;
  /** The moment of the file V1 shows at a time of the timeline. */
  moment: (t: number) => number | null;
  /** Asks for a box on the picture. */
  pick: (hint: string, done: (box: PickedBox) => void) => void;
  picking: boolean;
  leavePick: () => void;
  /** A box drawn on the frame, as one on the video's own picture (services/followPicture.ts v1MaskJob). */
  boxOn: (box: PickedBox, span: { start: number; end: number }, t: number) => FollowJob['box'] | null;
  /** What V1 has of its own on a stretch (a mask, a speed change, a fade), which a new video over it would cover. */
  own: (span: { start: number; end: number }) => string[];
  /** Noise taken off V1 at a time, by a look. */
  noise: (t: number) => NoiseClean | undefined;
  /**
   * Puts what was made on V1: in place of the stretch of its file from the
   * moment `from`, wherever that plays by now. Where it went, or null when that
   * stretch was taken off meanwhile (the file is in the Media bin then).
   */
  onMade: (file: File, from: number, length: number) => { start: number; end: number } | null;
  /** The main video's picture (or what was made of it), in pixels. */
  size: { width: number; height: number } | null;
  fps: number;
  /** The picked clip, when it is a picture: it can be made larger by itself. */
  picture: { id: string; file: File } | null;
  onPicture: (id: string, file: File) => void;
}

type Step = EraseStep | 'follow' | 'enlarge';
interface Fixing {
  busy: { step: Step; share: number; left?: number | null } | null;
  /** What came of the last one, under its own card. */
  note: { of: 'erase' | 'enlarge'; text: string } | null;
  erase: (host: FixHost, way: EraseWay, span: { start: number; end: number }, box: PickedBox, t: number) => void;
  enlarge: (host: FixHost, what: { start: number; end: number } | 'picture') => void;
  stop: () => void;
}
const SAYS: Record<Step, string> = { enlarge: 'Drawing the detail', follow: 'Following it', look: 'Seeing how the camera moves', gather: 'Finding what is behind it', make: 'Making up what is never seen', draw: 'Drawing the frames' };

const OFF = 'It is done, but that part of V1 was taken off meanwhile: the new video is in Media.';

/** The run, kept by the editor so it goes on while other pages are open. */
export const useFixing = (): Fixing => {
  const [busy, setBusy] = useState<Fixing['busy']>(null);
  const [note, setNote] = useState<Fixing['note']>(null);
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  /** One at a time: a new one stops the one before. */
  const begin = useCallback((of: 'erase' | 'enlarge', step: Step, failed: string, work: (signal: AbortSignal, tell: (step: Step, share: number, left?: number | null) => void) => Promise<string>) => {
    run.current?.abort();
    const mine = new AbortController();
    run.current = mine;
    let last = { step, share: 0 };
    setNote(null);
    setBusy({ step, share: 0 });
    void work(mine.signal, (now, share, left) => {
      if (run.current !== mine || (now === last.step && Math.abs(share - last.share) < 0.01 && share < 1 && left === undefined)) return;
      last = { step: now, share };
      setBusy({ step: now, share, left });
    })
      .then((text) => run.current === mine && setNote({ of, text }))
      .catch((err) => {
        if (!mine.signal.aborted) setNote({ of, text: `${failed}: ${err instanceof Error ? err.message : String(err)}` });
      })
      .finally(() => {
        if (run.current !== mine) return;
        run.current = null;
        setBusy(null);
      });
  }, []);
  const erase = useCallback<Fixing['erase']>(
    (host, way, span, drawn, t) =>
      begin('erase', way === 'moves' ? 'follow' : 'look', 'It could not be taken out', async (signal, tell) => {
        const box = host.boxOn(drawn, span, t);
        const from = host.moment(span.start);
        const at = host.moment(t);
        if (!box || from === null || at === null) throw new Error('There is no video of V1 there.');
        if (box.x <= 0 || box.y <= 0 || box.x >= 1 || box.y >= 1) throw new Error('The box is off the video: draw it on the picture.');
        const file = await host.file();
        if (!file) throw new Error('The video could not be read.');
        const to = from + (span.end - span.start);
        let follow: EraseJob['follow'];
        if (way === 'moves') {
          const { runFollow } = await import('../services/followRun');
          const found = await runFollow({ source: { file }, start: from, end: to, at, moment: (x) => x, box }, { signal, onProgress: (share) => tell('follow', share) });
          if ('why' in found) throw new Error(found.why);
          follow = found.follow;
        }
        const { runErase } = await import('../services/eraseRun');
        const made = await runErase({ file, name: host.name, from, to, box, at, way, follow, noise: host.noise(t) }, { signal, onProgress: tell });
        const place = host.onMade(made.file, made.from, made.duration);
        if (!place) return OFF;
        return `Gone from ${formatTimecode(place.start)} to ${formatTimecode(place.end)}. It is a video on V1, over the old one: delete it to have the old back.${made.made > made.frames / 10 ? ` ${made.made} of ${made.frames} frames had to be made up by themselves, so look them over.` : ''}`;
      }),
    [begin]
  );
  const enlarge = useCallback<Fixing['enlarge']>(
    (host, what) =>
      begin('enlarge', 'enlarge', 'It could not be enlarged', async (signal, tell) => {
        const { enlargePicture, runEnlarge } = await import('../services/enlargeRun');
        const onProgress = (share: number, left: number | null) => tell('enlarge', share, left);
        if (what === 'picture') {
          const { id, file } = host.picture!;
          host.onPicture(id, await enlargePicture(file, file.name, { signal, onProgress }));
          return 'The picture is twice as large now, in the same place.';
        }
        const from = host.moment(what.start);
        const file = await host.file();
        if (from === null || !file) throw new Error('There is no video of V1 there.');
        const made = await runEnlarge({ file, name: host.name, from, to: from + (what.end - what.start), noise: host.noise(what.start) }, { signal, onProgress });
        const place = host.onMade(made.file, from, made.duration);
        if (!place) return OFF;
        return `Larger from ${formatTimecode(place.start)} to ${formatTimecode(place.end)}. It is a video on V1, over the old one. Export at the larger size to keep the detail.`;
      }),
    [begin]
  );
  const stop = useCallback(() => {
    run.current?.abort();
    run.current = null;
    setBusy(null);
  }, []);
  return { busy, note, erase, enlarge, stop };
};

/** The stretch worked on: the piece at the playhead, or ten seconds round it in a long one; its ends can be set at the playhead. */
const spanOf = (piece: { start: number; end: number }, t: number, set: { start?: number; end?: number }) => {
  const long = piece.end - piece.start > USUAL * 2;
  const start = set.start !== undefined && set.start >= piece.start && set.start < piece.end ? set.start : long ? Math.max(piece.start, Math.min(t - USUAL / 2, piece.end - USUAL)) : piece.start;
  const end = set.end !== undefined && set.end > start && set.end <= piece.end ? set.end : long ? Math.min(piece.end, start + USUAL) : piece.end;
  return { start, end: Math.min(end, start + MOST) };
};

const Busy: React.FC<{ busy: NonNullable<Fixing['busy']>; stop: () => void }> = ({ busy, stop }) => (
  <div className="flex items-center gap-2">
    <Loader2 className="w-3.5 h-3.5 shrink-0 text-slate-400 animate-spin" aria-hidden="true" />
    <span role="status" className="flex-1 min-w-0 truncate text-[11.5px] text-slate-300">
      {SAYS[busy.step]}… <span className="tabular-nums">{Math.round(busy.share * 100)} %{busy.left ? `, ${saidTime(busy.left)} left` : ''}</span>
    </span>
    <button type="button" onClick={stop} className={gateButton}>
      <Square className="w-3 h-3" /> Stop
    </button>
  </div>
);

export const FixPicturePanel: React.FC<{ host: FixHost; fixing: Fixing }> = ({ host, fixing }) => {
  const model = useModel('erase');
  const large = useModel('enlarge');
  const [way, setWay] = useState<EraseWay>('scene');
  const [set, setSet] = useState<{ start?: number; end?: number }>({});
  const { piece, size, picture } = host;
  const t = host.time();
  const span = piece && (host.whole ? piece : spanOf(piece, t, set));
  const { busy, note } = fixing;
  const enlarging = busy?.step === 'enlarge';
  const inside = Boolean(span && t >= span.start && t < span.end);
  const work = span && size ? (span.end - span.start) * host.fps * size.width * size.height * COST : 0;
  // Past 1440 lines there is nothing to win, and each frame takes most of a minute.
  const to = size && Math.min(size.width, size.height) <= 1100 ? largerSize(size.width, size.height) : null;
  const big = Boolean(size && !to);
  const own = span && !host.whole ? host.own(span) : [];
  const covered = own.length > 0 && (
    <p className="text-[11.5px] leading-snug text-slate-400">
      V1 has {own.length > 1 ? `${own.slice(0, -1).join(', ')} and ${own[own.length - 1]}` : own[0]} here, which the new video would cover. Take it off V1, do this, then put it on the new video; or choose another stretch.
    </p>
  );
  const stretch = span ? (
    <div className="flex items-center gap-1.5 text-[11px]">
      <button type="button" disabled={Boolean(busy) || host.whole} onClick={() => setSet((was) => ({ ...was, start: t }))} title="Start at the playhead" className={`${gateButton} font-mono tabular-nums !px-2`}>
        {formatTimecode(span.start)}
      </button>
      <span className="text-slate-500">to</span>
      <button type="button" disabled={Boolean(busy) || host.whole} onClick={() => setSet((was) => ({ ...was, end: t }))} title="End at the playhead" className={`${gateButton} font-mono tabular-nums !px-2`}>
        {formatTimecode(span.end)}
      </button>
    </div>
  ) : (
    <p className="text-[11.5px] text-slate-500">Put the playhead on the main video.</p>
  );
  return (
    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar flex flex-col [&>*]:shrink-0">
      <InspectorCard icon={Eraser} title="Remove a thing" value={busy && !enlarging ? `${Math.round(busy.share * 100)} %` : undefined} foldable={false}>
        {!model.ready ? (
          <ModelGate model={model} why="Takes a microphone, a cable, a logo or a passer-by out of the video. What is behind it comes from the other frames, and what no frame shows is made up. It needs one download, then works on this computer without the internet." />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <div role="group" aria-label="How the thing moves" className="flex rounded bg-[#0c0d0f] p-0.5">
                {WAYS.map((w) => (
                  <button key={w.id} type="button" aria-pressed={way === w.id} disabled={Boolean(busy)} onClick={() => setWay(w.id)} title={w.hint} className={`flex-1 min-w-0 h-6 px-1.5 rounded text-[11px] truncate cursor-default ${way === w.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
                    {w.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">{WAYS.find((w) => w.id === way)!.hint}.</p>
            </div>
            {stretch}
            {busy && !enlarging ? (
              <Busy busy={busy} stop={fixing.stop} />
            ) : host.picking ? (
              <button type="button" onClick={host.leavePick} className={`${gateButton} self-start`}>
                Leave it
              </button>
            ) : (
              <button
                type="button"
                disabled={!span || !inside || Boolean(busy) || own.length > 0}
                title={inside ? 'Draw a box round it on the picture; a little too large is better than too small' : 'Put the playhead inside the stretch, where the thing is in sight'}
                onClick={() => span && host.pick('Draw a box round what should go, its shadow too', (box) => fixing.erase(host, way, span, box, host.time()))}
                className={`${gateButton} self-start`}
              >
                <SquareDashedMousePointer className="w-3.5 h-3.5" /> Draw a box round it
              </button>
            )}
            {!busy && covered}
            {note?.of === 'erase' && !busy && <p role="status" className="text-[11.5px] text-slate-400">{note.text}</p>}
          </div>
        )}
      </InspectorCard>
      <InspectorCard icon={Maximize2} title="Enlarge" value={enlarging ? `${Math.round(busy.share * 100)} %` : undefined} foldable={false}>
        {!large.ready ? (
          <ModelGate model={large} why="Makes a small video or picture twice as large, with its fine detail drawn in. It needs one download, then works on this computer without the internet." />
        ) : (
          <div className="flex flex-col gap-3">
            {picture ? <p className="text-[11.5px] text-slate-400 truncate" title={picture.file.name}>{picture.file.name}</p> : stretch}
            {!picture && size && span && (
              <p className="text-[11px] text-slate-500 tabular-nums">
                {big ? `The video is ${size.width} × ${size.height}: large enough as it is.` : `${size.width} × ${size.height} to ${to!.width} × ${to!.height}, ${saidTime(work)}.`}
              </p>
            )}
            {enlarging ? (
              <Busy busy={busy} stop={fixing.stop} />
            ) : (
              <button type="button" disabled={Boolean(busy) || (!picture && (!span || big || own.length > 0))} onClick={() => (picture ? fixing.enlarge(host, 'picture') : span && fixing.enlarge(host, span))} className={`${gateButton} self-start`}>
                <Maximize2 className="w-3.5 h-3.5" /> {picture ? 'Enlarge the picture' : 'Enlarge this stretch'}
              </button>
            )}
            {!busy && !picture && covered}
            {note?.of === 'enlarge' && !busy && <p role="status" className="text-[11.5px] text-slate-400">{note.text}</p>}
          </div>
        )}
      </InspectorCard>
    </div>
  );
};
