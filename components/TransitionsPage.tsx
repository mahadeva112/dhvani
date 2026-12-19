import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { CUT_FX, setCutFx, type CutFx, type CutFxKind } from '../services/cutFx';
import { FavouriteStar, type LibraryMarks } from './LibraryMarks';
import { clipBefore, transitionKind, type TransitionKind, type VideoInsert } from '../services/videoEdit';

/*
 * Video edit's Transitions page: a tile per transition, laid on the cut
 * nearest the playhead (or into the picked clip), and the transitions the
 * timeline has, to go to one.
 */

const A = '#6d5ce8';
const B = '#14b8a6';
const TILES: { kind: TransitionKind; label: string; hint: string; swatch: string }[] = [
  { kind: 'dissolve', label: 'Cross dissolve', hint: 'The clip before fades into the next (Ctrl + T)', swatch: `linear-gradient(90deg,${A},${B})` },
  { kind: 'black', label: 'Dip to black', hint: 'The clip before goes to black, the next comes up from it', swatch: `linear-gradient(90deg,${A},#000 50%,${B})` },
  { kind: 'white', label: 'Dip to white', hint: 'The clip before goes to white, the next comes up from it', swatch: `linear-gradient(90deg,${A},#fff 50%,${B})` },
  { kind: 'wipeLeft', label: 'Wipe from left', hint: 'The next clip is uncovered from the left edge', swatch: `linear-gradient(90deg,${B} 45%,#fff 45% 48%,${A} 48%)` },
  { kind: 'wipeRight', label: 'Wipe from right', hint: 'The next clip is uncovered from the right edge', swatch: `linear-gradient(90deg,${A} 52%,#fff 52% 55%,${B} 55%)` },
  { kind: 'wipeUp', label: 'Wipe from top', hint: 'The next clip is uncovered from the top', swatch: `linear-gradient(180deg,${B} 45%,#fff 45% 49%,${A} 49%)` },
  { kind: 'wipeDown', label: 'Wipe from bottom', hint: 'The next clip is uncovered from the bottom', swatch: `linear-gradient(180deg,${A} 51%,#fff 51% 55%,${B} 55%)` },
  { kind: 'slideLeft', label: 'Slide from left', hint: 'The next clip slides in from the left, over the one before', swatch: `linear-gradient(90deg,${B} 50%,#000 50% 53%,${A} 53%)` },
  { kind: 'slideRight', label: 'Slide from right', hint: 'The next clip slides in from the right, over the one before', swatch: `linear-gradient(90deg,${A} 47%,#000 47% 50%,${B} 50%)` },
  { kind: 'slideUp', label: 'Slide from top', hint: 'The next clip slides down from the top, over the one before', swatch: `linear-gradient(180deg,${B} 50%,#000 50% 54%,${A} 54%)` },
  { kind: 'slideDown', label: 'Slide from bottom', hint: 'The next clip slides up from the bottom, over the one before', swatch: `linear-gradient(180deg,${A} 46%,#000 46% 50%,${B} 50%)` },
  { kind: 'iris', label: 'Iris', hint: 'The next clip opens in a circle from the middle', swatch: `radial-gradient(circle at 50% 50%,${B} 30%,#fff 30% 33%,${A} 33%)` },
  { kind: 'whipLeft', label: 'Whip from left', hint: 'The next clip flies in from the left, smeared like a fast camera pan', swatch: `linear-gradient(90deg,${B} 30%,${B}88 45%,${A}88 60%,${A})` },
  { kind: 'whipRight', label: 'Whip from right', hint: 'The next clip flies in from the right, smeared like a fast camera pan', swatch: `linear-gradient(90deg,${A},${A}88 40%,${B}88 55%,${B} 70%)` },
  { kind: 'zoomBlur', label: 'Zoom blur', hint: 'The next clip rushes in from big and soft to sharp', swatch: `radial-gradient(circle at 50% 50%,${B} 20%,${B}99 40%,${A} 75%)` },
  { kind: 'lightLeak', label: 'Light leak', hint: 'The next clip fades up through a warm burst of light, like film flashing', swatch: `linear-gradient(90deg,${A},#ffb347 40%,#ff6f61 60%,${B})` },
];

/** The V1 cut effects' tiles: how each looks at the cut. */
const CUT_SWATCH: Record<CutFxKind, string> = {
  whip: `linear-gradient(90deg,${A},${A}66 35%,${B}66 65%,${B})`,
  zoomBlur: `radial-gradient(circle at 50% 50%,${B} 15%,${B}88 35%,${A} 80%)`,
  lightLeak: `linear-gradient(90deg,${A},#ffb347 40%,#ff6f61 60%,${B})`,
  flash: `linear-gradient(90deg,${A},#fff 45% 55%,${B})`,
  dip: `linear-gradient(90deg,${A},#000 45% 55%,${B})`,
};

const NAMES = Object.fromEntries(TILES.map((t) => [t.kind, t.label])) as Record<TransitionKind, string>;

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

/** The transitions a search finds (the Effects Library's one search). */
export const findTransitions = (query: string) => {
  const q = query.trim().toLowerCase();
  return TILES.filter((t) => !q || t.label.toLowerCase().includes(q) || t.hint.toLowerCase().includes(q)).map((t) => t.kind as string);
};

export const TransitionsPage: React.FC<{
  clips: VideoInsert[];
  limit: number;
  /** The lane's last word (why a transition could not go on), shown under the tiles. */
  note: string;
  onAdd: (kind: TransitionKind) => void;
  onGo: (clip: VideoInsert) => void;
  /** The Effects Library's one search. */
  query?: string;
  /** Only these transitions, in this order (Favourites, Recently used); just the tiles. */
  only?: string[];
  marks?: LibraryMarks;
  /** Effects on V1's own cuts (where two shots of the one video meet). */
  cutFx?: CutFx[];
  /** V1's cut points (the Blade's and Scene detect's). */
  v1Cuts?: number[];
  playhead?: number;
  onCutFx?: (list: CutFx[]) => void;
  onSeek?: (t: number) => void;
}> = ({ clips, limit, note, onAdd, onGo, query, only, marks, cutFx = [], v1Cuts = [], playhead = 0, onCutFx, onSeek }) => {
  const [cutNote, setCutNote] = useState('');
  /** The V1 cut nearest the playhead (within a second), or none. */
  const nearCut = () => {
    const best = [...v1Cuts].sort((a, b) => Math.abs(a - playhead) - Math.abs(b - playhead))[0];
    return best !== undefined && Math.abs(best - playhead) <= 1 ? best : null;
  };
  const putCutFx = (kind: CutFxKind, every: boolean) => {
    if (!onCutFx) return;
    if (every) {
      if (v1Cuts.length === 0) return setCutNote('V1 has no cuts yet: cut it with the Blade, or Scene detect (⋯) to cut it at every shot change.');
      onCutFx(v1Cuts.reduce((list, at) => setCutFx(list, at, kind), cutFx));
      return setCutNote(`${CUT_FX.find((k) => k.kind === kind)?.label} on all ${v1Cuts.length} V1 cuts.`);
    }
    // On the V1 cut by the playhead; with none there, on the playhead itself (a shot change V1 is not cut at).
    const at = nearCut() ?? playhead;
    onCutFx(setCutFx(cutFx, at, kind));
    setCutNote(nearCut() === null ? `Put at the playhead (${fmt(at)}): no V1 cut within a second of it.` : '');
  };
  const bare = only !== undefined || query !== undefined;
  const found = query !== undefined ? findTransitions(query) : null;
  const pool = only ? only.map((id) => TILES.find((t) => t.kind === id)).filter((t): t is (typeof TILES)[number] => Boolean(t)) : TILES;
  const tiles = pool.filter((t) => !found || found.includes(t.kind));
  const placed = clips
    .filter((c) => transitionKind(c) && clipBefore(c, clips, limit))
    .sort((a, b) => a.start - b.start);
  return (
    <div className={`flex flex-col gap-3 ${bare ? '' : 'p-3'}`}>
      {!bare && <p className="text-[12px] text-slate-400 leading-snug">Put the playhead on a cut between two clips (or pick the clip after it), then click a transition.</p>}
      <div className="grid grid-cols-3 gap-2">
        {tiles.map((t) => (
          <button
            key={t.kind}
            type="button"
            onClick={() => {
              marks?.used('transition', t.kind);
              onAdd(t.kind);
            }}
            title={t.hint} className="group flex flex-col gap-1 rounded-lg p-1 text-left hover:bg-slate-800/70 cursor-default">
            <span className="relative block w-full aspect-video rounded-md ring-1 ring-edge group-hover:ring-violet-400/60" style={{ background: t.swatch }}>
              <span className="absolute right-1 bottom-1 w-5 h-5 rounded bg-black/60 text-white grid place-items-center opacity-0 group-hover:opacity-100">
                <Plus className="w-3.5 h-3.5" />
              </span>
              <FavouriteStar marks={marks} kind="transition" id={t.kind} label={t.label} />
            </span>
            <span className="text-[11.5px] text-slate-300 truncate px-0.5">{t.label}</span>
          </button>
        ))}
      </div>
      {note && <p className="text-[11.5px] text-amber-300 leading-snug">{note}</p>}
      {onCutFx && !only && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[10.5px] uppercase tracking-wider text-slate-500">On the video's own cuts (V1)</span>
          {!bare && <p className="text-[12px] text-slate-400 leading-snug">Where two shots of the one video meet: put the playhead on the cut and click one, or Shift + click for every V1 cut.</p>}
          <div className="grid grid-cols-3 gap-2">
            {CUT_FX.filter((k) => !query || k.label.toLowerCase().includes(query.trim().toLowerCase()) || k.hint.toLowerCase().includes(query.trim().toLowerCase())).map((k) => (
              <button
                key={k.kind}
                type="button"
                onClick={(e) => putCutFx(k.kind, e.shiftKey)}
                title={`${k.hint} · Shift + click: on every V1 cut`}
                className="group flex flex-col gap-1 rounded-lg p-1 text-left hover:bg-slate-800/70 cursor-default"
              >
                <span className="relative block w-full aspect-video rounded-md ring-1 ring-edge group-hover:ring-violet-400/60" style={{ background: CUT_SWATCH[k.kind] }}>
                  <span className="absolute right-1 bottom-1 w-5 h-5 rounded bg-black/60 text-white grid place-items-center opacity-0 group-hover:opacity-100">
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                </span>
                <span className="text-[11.5px] text-slate-300 truncate px-0.5">{k.label}</span>
              </button>
            ))}
          </div>
          {cutNote && <p className="text-[11.5px] text-slate-400 leading-snug">{cutNote}</p>}
          {!bare &&
            cutFx.map((fx) => (
              <div key={fx.id} className="h-8 px-2 rounded-md flex items-center gap-2 text-[12px] text-slate-200 hover:bg-slate-800">
                <button type="button" onClick={() => onSeek?.(fx.at)} title="Go to this cut" className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-default">
                  <span className="font-mono tabular-nums text-slate-400">{fmt(fx.at)}</span>
                  <span className="flex-1 truncate">{CUT_FX.find((k) => k.kind === fx.kind)?.label}</span>
                </button>
                <span className="font-mono tabular-nums text-slate-500">{fx.seconds.toFixed(1)} s</span>
                <button type="button" aria-label="Take it off" title="Take it off" onClick={() => onCutFx(setCutFx(cutFx, fx.at, null))} className="w-6 h-6 grid place-items-center rounded text-slate-400 hover:text-white hover:bg-slate-700 cursor-default">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
        </div>
      )}
      {!bare && (
      <>
      <div className="flex flex-col gap-1">
        <span className="text-[10.5px] uppercase tracking-wider text-slate-500">On the timeline</span>
        {placed.length === 0 ? (
          <p className="text-[12px] text-slate-500">None yet: cuts between clips are straight cuts.</p>
        ) : (
          placed.map((c) => (
            <button key={c.id} type="button" onClick={() => onGo(c)} title="Go to this cut and set it in the inspector" className="h-8 px-2 rounded-md flex items-center gap-2 text-left text-[12px] text-slate-200 hover:bg-slate-800 cursor-default">
              <span className="font-mono tabular-nums text-slate-400">{fmt(c.start)}</span>
              <span className="flex-1 truncate">{NAMES[transitionKind(c)!]}</span>
              <span className="font-mono tabular-nums text-slate-500">{(c.dissolve ?? 0).toFixed(1)} s</span>
            </button>
          ))
        )}
      </div>
      <p className="text-[11.5px] text-slate-500 leading-snug">The MP4 has every transition. DaVinci exports take cross dissolves; a dip, wipe, slide or iris goes there as a straight cut.</p>
      </>
      )}
    </div>
  );
};
