import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Loader2, Square, SquareDashedMousePointer } from 'lucide-react';
import type { EraseJob, EraseStep } from '../services/eraseRun';
import type { FollowJob } from '../services/followRun';
import { InspectorCard } from './InspectorCard';
import { ModelGate, gateButton, useModel } from './ModelGate';
import type { PickedBox } from './FollowThing';
import { formatTimecode } from './TimelineControls';

/*
 * AI tools › Fix the picture: a thing taken out of the main video. What comes
 * back is a video of its own on V1, over the old one, which stays as it is
 * under it: taken off, the thing is there again.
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
  /** Puts what was made on V1 at a time of the timeline. */
  onMade: (file: File, start: number, length: number) => void;
}

interface Fixing {
  busy: { step: EraseStep | 'follow'; share: number } | null;
  note: string | null;
  erase: (host: FixHost, way: EraseWay, span: { start: number; end: number }, box: PickedBox, t: number) => void;
  stop: () => void;
}
const SAYS: Record<EraseStep | 'follow', string> = { follow: 'Following it', look: 'Seeing how the camera moves', gather: 'Finding what is behind it', make: 'Making up what is never seen', draw: 'Drawing the frames' };

/** The run, kept by the editor so it goes on while other pages are open. */
export const useFixing = (): Fixing => {
  const [busy, setBusy] = useState<Fixing['busy']>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  const erase = useCallback<Fixing['erase']>((host, way, span, drawn, t) => {
    run.current?.abort();
    const mine = new AbortController();
    run.current = mine;
    let last = 0;
    const tell = (step: EraseStep | 'follow', share: number) => {
      if (run.current !== mine || (Math.abs(share - last) < 0.01 && share < 1)) return;
      last = share;
      setBusy({ step, share });
    };
    setNote(null);
    setBusy({ step: way === 'moves' ? 'follow' : 'look', share: 0 });
    void (async () => {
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
        const found = await runFollow({ source: { file }, start: from, end: to, at, moment: (x) => x, box }, { signal: mine.signal, onProgress: (share) => tell('follow', share) });
        if ('why' in found) throw new Error(found.why);
        follow = found.follow;
      }
      const { runErase } = await import('../services/eraseRun');
      const made = await runErase({ file, name: host.name, from, to, box, at, way, follow }, { signal: mine.signal, onProgress: tell });
      if (mine.signal.aborted) return;
      host.onMade(made.file, span.start + (made.from - from), made.duration);
      setNote(`Gone from ${formatTimecode(span.start + made.from - from)} to ${formatTimecode(span.start + made.from - from + made.duration)}. It is a video on V1, over the old one: delete it to have the old back.${made.made > made.frames / 10 ? ` ${made.made} of ${made.frames} frames had to be made up by themselves, so look them over.` : ''}`);
    })()
      .catch((err) => {
        if (!mine.signal.aborted) setNote(`It could not be taken out: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (run.current !== mine) return;
        run.current = null;
        setBusy(null);
      });
  }, []);
  const stop = useCallback(() => {
    run.current?.abort();
    run.current = null;
    setBusy(null);
  }, []);
  return { busy, note, erase, stop };
};

/** The stretch worked on: the piece at the playhead, or ten seconds round it in a long one; its ends can be set at the playhead. */
const spanOf = (piece: { start: number; end: number }, t: number, set: { start?: number; end?: number }) => {
  const long = piece.end - piece.start > USUAL * 2;
  const start = set.start !== undefined && set.start >= piece.start && set.start < piece.end ? set.start : long ? Math.max(piece.start, Math.min(t - USUAL / 2, piece.end - USUAL)) : piece.start;
  const end = set.end !== undefined && set.end > start && set.end <= piece.end ? set.end : long ? Math.min(piece.end, start + USUAL) : piece.end;
  return { start, end: Math.min(end, start + MOST) };
};

export const FixPicturePanel: React.FC<{ host: FixHost; fixing: Fixing }> = ({ host, fixing }) => {
  const model = useModel('erase');
  const [way, setWay] = useState<EraseWay>('scene');
  const [set, setSet] = useState<{ start?: number; end?: number }>({});
  const { piece } = host;
  const t = host.time();
  const span = piece && (host.whole ? piece : spanOf(piece, t, set));
  const { busy, note } = fixing;
  const inside = Boolean(span && t >= span.start && t < span.end);
  return (
    <div className="flex flex-col">
      <InspectorCard icon={Eraser} title="Remove a thing" value={busy ? `${Math.round(busy.share * 100)} %` : undefined} foldable={false}>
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
            {span ? (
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
            )}
            {busy ? (
              <div className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 shrink-0 text-slate-400 animate-spin" aria-hidden="true" />
                <span role="status" className="flex-1 min-w-0 truncate text-[11.5px] text-slate-300">
                  {SAYS[busy.step]}… <span className="tabular-nums">{Math.round(busy.share * 100)} %</span>
                </span>
                <button type="button" onClick={fixing.stop} className={gateButton}>
                  <Square className="w-3 h-3" /> Stop
                </button>
              </div>
            ) : host.picking ? (
              <button type="button" onClick={host.leavePick} className={`${gateButton} self-start`}>
                Leave it
              </button>
            ) : (
              <button
                type="button"
                disabled={!span || !inside}
                title={inside ? 'Draw a box round it on the picture; a little too large is better than too small' : 'Put the playhead inside the stretch, where the thing is in sight'}
                onClick={() => span && host.pick('Draw a box round what should go, its shadow too', (box) => fixing.erase(host, way, span, box, host.time()))}
                className={`${gateButton} self-start`}
              >
                <SquareDashedMousePointer className="w-3.5 h-3.5" /> Draw a box round it
              </button>
            )}
            {note && !busy && <p role="status" className="text-[11.5px] text-slate-400">{note}</p>}
          </div>
        )}
      </InspectorCard>
    </div>
  );
};
