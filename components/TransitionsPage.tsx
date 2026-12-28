import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { InspectorRange } from './InspectorCard';
import { SmoothStrip } from './SmoothCuts';
import type { SmoothFrames } from '../services/smoothCuts';
import { CUT_FX, cutFxName, setCutFx, setCutJoin, type CutFx, type CutFxKind } from '../services/cutFx';
import { JOIN_SECONDS, READY_JOINS, type Join } from '../services/joins';
import { loadEffects, useTransitions } from '../services/effectStore';
import { JoinSettings, JoinTile } from './JoinTiles';
import { startCardDrag } from './LibraryMarks';
import { AddsTo, LibraryTile, TileGrid, TileHead } from './LibraryTile';
import { type TransitionKind } from '../services/videoEdit';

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
const CUT_SWATCH: Record<Exclude<CutFxKind, 'made'>, string> = {
  smooth: `linear-gradient(90deg,${A},${A} 20%,${B} 80%,${B})`,
  whip: `linear-gradient(90deg,${A},${A}66 35%,${B}66 65%,${B})`,
  zoomBlur: `radial-gradient(circle at 50% 50%,${B} 15%,${B}88 35%,${A} 80%)`,
  lightLeak: `linear-gradient(90deg,${A},#ffb347 40%,#ff6f61 60%,${B})`,
  flash: `linear-gradient(90deg,${A},#fff 45% 55%,${B})`,
  dip: `linear-gradient(90deg,${A},#000 45% 55%,${B})`,
  glitch: `linear-gradient(90deg,${A} 40%,#ff2d55 40% 46%,#22d3ee 46% 52%,${B} 52%)`,
};


/** The kinds, as DaVinci's Video Transitions are filed; the last is V1's own cuts. */
const KINDS: { id: string; kinds: TransitionKind[] }[] = [
  { id: 'Dissolve', kinds: ['dissolve', 'black', 'white', 'lightLeak'] },
  { id: 'Wipe', kinds: ['wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown', 'iris'] },
  { id: 'Slide', kinds: ['slideLeft', 'slideRight', 'slideUp', 'slideDown'] },
  { id: 'Fast moves', kinds: ['whipLeft', 'whipRight', 'zoomBlur'] },
];
const V1_KIND = 'On V1’s cuts';
/** Drawn from both pictures, on V1's cuts and between clips alike: Dhvani's own, and those an AI app made. */
const BOTH_KIND = 'Advanced';
const MADE_KIND = 'Made with AI';
/** The kinds and how many each has (the Library's list of kinds). */
export const transitionKinds = (onV1: boolean, made = 0) => [{ id: BOTH_KIND, count: READY_JOINS.length }, ...(made ? [{ id: MADE_KIND, count: made }] : []), ...KINDS.map((k) => ({ id: k.id, count: k.kinds.length })), ...(onV1 ? [{ id: V1_KIND, count: CUT_FX.length }] : [])];

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

/** The transitions a search finds (the Effects Library's one search). */
export const findTransitions = (query: string) => {
  const q = query.trim().toLowerCase();
  return TILES.filter((t) => !q || t.label.toLowerCase().includes(q) || t.hint.toLowerCase().includes(q)).map((t) => t.kind as string);
};
const joinFound = (m: { name: string; about?: string }, q: string) => !q || m.name.toLowerCase().includes(q) || Boolean(m.about?.toLowerCase().includes(q));

export const TransitionsPage: React.FC<{
  /** The lane's last word (why a transition could not go on), shown under the tiles. */
  note: string;
  onAdd: (kind: TransitionKind) => void;
  /** One drawn from both pictures: on the cut nearest the playhead, V1's or between two clips; `every`: on all of V1's. */
  onJoin: (join: Join, every: boolean) => void;
  /** The Effects Library's one search. */
  query?: string;
  /** The one kind shown alone, or null for every kind. */
  kind?: string | null;
  onOnly?: (kind: string) => void;
  /** Effects on V1's own cuts (where two shots of the one video meet). */
  cutFx?: CutFx[];
  /** V1's cut points (the Blade's and Scene detect's). */
  v1Cuts?: number[];
  playhead?: number;
  onCutFx?: (list: CutFx[]) => void;
  onSeek?: (t: number) => void;
  /** Pointing at a tile plays the cut nearest the playhead with it (the Viewer's Preview); null when the pointer leaves. */
  onPreview?: (p: { kind: TransitionKind; label: string } | { cutFx: CutFxKind; label: string } | { join: Join; label: string } | null) => void;
}> = ({ onPreview, note, onAdd, onJoin, query, kind = null, onOnly, cutFx = [], v1Cuts = [], playhead = 0, onCutFx, onSeek }) => {
  const [cutNote, setCutNote] = useState('');
  const made = useTransitions();
  useEffect(() => void loadEffects().catch(() => undefined), []);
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
  const bare = query !== undefined;
  const found = findTransitions(query ?? '');
  const q = (query ?? '').trim().toLowerCase();
  const v1Tiles = CUT_FX.filter((k) => !q || k.label.toLowerCase().includes(q) || k.hint.toLowerCase().includes(q));
  const swatch = (background: string) => <span className="absolute inset-0" style={{ background }} />;
  const tile = (t: (typeof TILES)[number]) => (
    <LibraryTile
      key={t.kind}
      label={t.label}
      thumb={swatch(t.swatch)}
      onClick={() => {
        onPreview?.(null);
        onAdd(t.kind);
      }}
      title={`${t.label}: ${t.hint}`}
      data-lib-card={`transition:${t.kind}`}
      draggable
      onDragStart={(e) => startCardDrag(e, `transition:${t.kind}`)}
      onPointerEnter={() => onPreview?.({ kind: t.kind, label: t.label })}
      onPointerLeave={() => onPreview?.(null)}
    />
  );
  const only = (id: string) => (onOnly && !kind ? () => onOnly(id) : undefined);
  return (
    <div className="flex flex-col gap-2">
      {!bare && (
        <AddsTo
          target={kind === V1_KIND ? 'the V1 cut at the playhead' : 'the cut at the playhead'}
          none=""
          hint="Put the playhead on a cut between two clips (or pick the clip after it), then click a transition. The MP4 has every one; DaVinci exports take cross dissolves, and the others go there as straight cuts."
        />
      )}
      {note && <p className="text-[11px] text-amber-300 leading-snug">{note}</p>}
      {([[BOTH_KIND, READY_JOINS], [MADE_KIND, made]] as const).map(([id, all]) => {
        const list = all.filter((m) => joinFound(m, q));
        if (!list.length || (kind && kind !== id)) return null;
        return (
          <section key={id} aria-label={id} data-lib-sub={bare ? undefined : id} className="flex flex-col gap-1">
            <TileHead label={id} count={list.length} onOnly={bare ? undefined : only(id)} />
            <TileGrid>
              {list.map((m) => (
                <JoinTile key={m.id} made={m} onClick={(every) => onJoin({ made: m }, every)} onPoint={onPreview && ((on) => onPreview(on ? { join: { made: m }, label: m.name } : null))} />
              ))}
            </TileGrid>
          </section>
        );
      })}
      {bare ? (
        found.length > 0 && <TileGrid>{TILES.filter((t) => found.includes(t.kind)).map(tile)}</TileGrid>
      ) : (
        KINDS.filter((k) => !kind || k.id === kind).map((k) => (
          <section key={k.id} aria-label={k.id} data-lib-sub={k.id} className="flex flex-col gap-1">
            <TileHead label={k.id} count={k.kinds.length} onOnly={only(k.id)} />
            <TileGrid>{k.kinds.map((id) => tile(TILES.find((t) => t.kind === id)!))}</TileGrid>
          </section>
        ))
      )}
      {onCutFx && v1Tiles.length > 0 && (!kind || kind === V1_KIND) && (
        <section aria-label={V1_KIND} data-lib-sub={bare ? undefined : V1_KIND} className="flex flex-col gap-1">
          <TileHead label={V1_KIND} count={v1Tiles.length} onOnly={bare ? undefined : only(V1_KIND)} />
          {!bare && <p className="text-[11px] text-slate-500 leading-snug">Where two shots of the one video meet. Shift + click puts it on every V1 cut.</p>}
          <TileGrid>
            {v1Tiles.map((k) => (
              <LibraryTile
                key={k.kind}
                label={k.label}
                thumb={swatch(CUT_SWATCH[k.kind as Exclude<CutFxKind, 'made'>])}
                onClick={(e) => {
                  onPreview?.(null);
                  putCutFx(k.kind, e.shiftKey);
                }}
                title={`${k.label}: ${k.hint} · Shift + click: on every V1 cut`}
                data-lib-card={`cutfx:${k.kind}`}
                draggable
                onDragStart={(e) => startCardDrag(e, `cutfx:${k.kind}`)}
                onPointerEnter={() => onPreview?.({ cutFx: k.kind, label: k.label })}
                onPointerLeave={() => onPreview?.(null)}
              />
            ))}
          </TileGrid>
          {cutNote && <p className="text-[11px] text-slate-400 leading-snug">{cutNote}</p>}
        </section>
      )}
    </div>
  );
};

/**
 * The transitions on V1's own cuts, as the Inspector shows them with V1 picked (2026-12-19,
 * docs/library-inspector-fix-mock.html): what is on the timeline is set where it is picked, not in the Library.
 */
export const V1CutFxList: React.FC<{ cutFx: CutFx[]; onCutFx: (list: CutFx[]) => void; onSeek: (t: number) => void; /** How a Smooth Cut's frames are coming, by its id. */ smooth?: Map<string, SmoothFrames>; /** Plays a cut over and over; null stops. */ onPlayCut?: (fx: CutFx | null) => void; playing?: string | null }> = ({ cutFx, onCutFx, onSeek, smooth, onPlayCut, playing = null }) =>
  cutFx.length === 0 ? (
    <p className="text-[11px] text-slate-500">None: V1's cuts are straight cuts. The Library's Transitions page puts one on the cut at the playhead.</p>
  ) : (
    <div className="flex flex-col">
      {[...cutFx]
        .sort((a, b) => a.at - b.at)
        .map((fx) => (
          <React.Fragment key={fx.id}>
          <div className="h-7 px-1 rounded-[3px] flex items-center gap-2 text-[11.5px] text-slate-200 hover:bg-white/[0.04]">
            <button type="button" onClick={() => onSeek(fx.at)} title="Go to this cut" className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-default">
              <span className="font-mono tabular-nums text-slate-400">{fmt(fx.at)}</span>
              <span className="flex-1 truncate">{cutFxName(fx)}</span>
            </button>
            <span className="font-mono tabular-nums text-slate-500">{fx.seconds.toFixed(1)} s</span>
            <button type="button" aria-label="Take it off" title="Take it off" onClick={() => onCutFx(setCutFx(cutFx, fx.at, null))} className="w-6 h-6 grid place-items-center rounded text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-default">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {fx.kind === 'made' && fx.join && (
            <div className="flex flex-col px-1 pb-2">
              <InspectorRange label="Length" value={fx.seconds} min={0.2} max={3} step={0.05} shown={`${fx.seconds.toFixed(2)} s`} onChange={(s) => onCutFx(setCutJoin(cutFx, fx.at, fx.join!, s))} def={JOIN_SECONDS} />
              <JoinSettings join={fx.join} onChange={(join) => onCutFx(setCutJoin(cutFx, fx.at, join))} />
              {onPlayCut && (
                <button type="button" aria-pressed={playing === fx.id} onClick={() => onPlayCut(playing === fx.id ? null : fx)} className={`self-start mt-1 h-7 px-2.5 rounded-md text-[12px] whitespace-nowrap cursor-default ${playing === fx.id ? 'bg-indigo-500 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}`}>
                  {playing === fx.id ? 'Stop' : 'Play it'}
                </button>
              )}
            </div>
          )}
          {fx.kind === 'smooth' && (
            <div className="flex flex-col gap-1 px-1 pb-2">
              <InspectorRange label="Length" value={Math.round(fx.seconds * 25)} min={3} max={15} step={1} shown={`${Math.round(fx.seconds * 25)} fr`} onChange={(n) => onCutFx(setCutFx(cutFx, fx.at, 'smooth', n / 25))} def={7} />
              {smooth?.get(fx.id)?.frames.length ? <SmoothStrip frames={smooth.get(fx.id)!.frames} /> : null}
              <div className="flex flex-col items-start gap-1.5 text-[11px] leading-snug text-slate-400">
                {onPlayCut && (
                  <button type="button" aria-pressed={playing === fx.id} onClick={() => onPlayCut(playing === fx.id ? null : fx)} className={`h-7 px-2.5 rounded-md text-[12px] whitespace-nowrap cursor-default ${playing === fx.id ? 'bg-indigo-500 text-white' : 'border border-edge text-slate-200 hover:bg-white/5'}`}>
                    {playing === fx.id ? 'Stop' : 'Play it'}
                  </button>
                )}
                <span role="status" className={smooth?.get(fx.id)?.state === 'failed' ? 'text-amber-300' : ''}>
                  {smooth?.get(fx.id)?.state === 'making' ? 'Making its frames…' : smooth?.get(fx.id)?.state === 'failed' ? `Its frames could not be made here: ${smooth.get(fx.id)?.note ?? ''}` : 'Best on one shot, one camera. Where much moved, a clip over the cut hides it better.'}
                </span>
              </div>
            </div>
          )}
          </React.Fragment>
        ))}
    </div>
  );
