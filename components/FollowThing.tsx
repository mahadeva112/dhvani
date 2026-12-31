import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Crosshair, Loader2, Square, Unlink2 } from 'lucide-react';
import { StableLabel } from './StableLabel';
import { followFrameAt, followFrames, followPoint, isFlat, setSheetCorner, sheetAt, type Follow } from '../services/follow';
import { runFollow, type FollowJob } from '../services/followRun';
import type { ReviewClock } from './ReviewVideoPanel';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle } from './InspectorCard';
import { useTakeKeys } from './firstKeys';
import { useLiveFrame } from './useLiveTime';

/*
 * Stick to a thing: a box is drawn round a thing in the picture, it is found
 * in every frame on this computer (services/followRun.ts), and a text or a
 * mask then goes with it. Here: the run itself, the box drawn on the Program,
 * and the rows the Inspector has for it.
 */

export interface PickedBox {
  /** Its middle and size, shares of what it was drawn on. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Follower {
  /** What it is being found for (a text's or a mask's id), and how far it is; null when nothing is. */
  busy: { id: string; share: number } | null;
  /** What came of the last one, and whose it was. */
  note: { id: string; text: string } | null;
  run: (id: string, job: FollowJob, onFound: (follow: Follow) => void) => void;
  stop: () => void;
  say: (id: string, text: string) => void;
}

export const useFollower = (): Follower => {
  const [busy, setBusy] = useState<Follower['busy']>(null);
  const [note, setNote] = useState<Follower['note']>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const run = useCallback<Follower['run']>((id, job, onFound) => {
    abort.current?.abort();
    const mine = new AbortController();
    abort.current = mine;
    setNote(null);
    setBusy({ id, share: 0 });
    let last = 0;
    void runFollow(job, {
      signal: mine.signal,
      onProgress: (share) => {
        if (abort.current !== mine || (share - last < 0.01 && share < 1)) return;
        last = share;
        setBusy({ id, share });
      },
    })
      .then((made) => {
        if (mine.signal.aborted) return;
        if ('why' in made) return setNote({ id, text: made.why });
        onFound(made.follow);
        const lost = (made.follow.lost ?? []).reduce((n, [a, b]) => n + b - a + 1, 0);
        const all = followFrames(made.follow);
        if (made.follow.scene)
          return setNote({ id, text: `It stands in the scene now, in ${all - lost} of ${all} frames${made.short ? ', the most that is worked out at once' : ''}.${made.stood ? ' Nothing flat was found there to lie on, so it faces the camera: drag the four yellow corners onto the floor or the wall, or draw the box again on a part with more detail.' : ''}` });
        setNote({ id, text: `Found in ${all - lost} of ${all} frames${lost ? ': where it was out of sight, it goes straight on to where it came back' : ''}${made.short ? ', the most that is followed at once: past them it stays where it was last' : ''}. Ctrl + Z takes it back.` });
      })
      .catch((err) => {
        if (!mine.signal.aborted) setNote({ id, text: `It could not be followed: ${err instanceof Error ? err.message : String(err)}` });
      })
      .finally(() => {
        if (abort.current !== mine) return;
        abort.current = null;
        setBusy(null);
      });
  }, []);
  const stop = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setBusy(null);
  }, []);
  const say = useCallback((id: string, text: string) => setNote({ id, text }), []);
  return { busy, note, run, stop, say };
};

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * Drawing the box round the thing, on a layer of the picture's own shape. A
 * click without a drag takes a box of a usual size round it. Esc leaves.
 */
export const PickThing: React.FC<{ aspect: number; onPick: (box: PickedBox) => void; onLeave: () => void; /** What the box is drawn round, in words. */ hint?: string }> = ({ aspect, onPick, onLeave, hint = 'Drag a box round the thing' }) => {
  const from = useRef<{ x: number; y: number } | null>(null);
  const [draw, setDraw] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useTakeKeys((e) => {
    if (e.key !== 'Escape') return false;
    onLeave();
    return true;
  });
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)) };
  };
  const span = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  return (
    <div className="absolute inset-0 z-30 grid place-items-center [container-type:size]">
      <div
        data-pick-thing=""
        className="relative overflow-hidden cursor-crosshair touch-none"
        style={{ width: `min(100cqw, ${aspect * 100}cqh)`, aspectRatio: String(aspect) }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = at(e);
        }}
        onPointerMove={(e) => from.current && setDraw(span(from.current, at(e)))}
        onPointerUp={(e) => {
          if (!from.current) return;
          const box = span(from.current, at(e));
          const middle = from.current;
          from.current = null;
          setDraw(null);
          // As wide as an eighth of the picture's height, and as tall, round a plain click.
          if (box.w * aspect < 0.02 || box.h < 0.02) return onPick({ x: r4(middle.x), y: r4(middle.y), w: r4(0.13 / aspect), h: 0.13 });
          onPick({ x: r4(box.x + box.w / 2), y: r4(box.y + box.h / 2), w: r4(box.w), h: r4(box.h) });
        }}
        onPointerCancel={() => {
          from.current = null;
          setDraw(null);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {draw ? (
          <span
            className="absolute border-2 border-amber-300 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
            style={{ left: `${draw.x * 100}%`, top: `${draw.y * 100}%`, width: `${draw.w * 100}%`, height: `${draw.h * 100}%` }}
          />
        ) : (
          <span className="absolute left-1/2 top-3 -translate-x-1/2 px-2.5 h-6 leading-6 rounded bg-black/75 text-[12px] text-white whitespace-nowrap pointer-events-none">{hint} · Esc to leave</span>
        )}
      </div>
    </div>
  );
};

const CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

/**
 * The thing as it was found, over the picture: its box now and the way it
 * goes; a broken line where it was out of sight. Laid flat on it, its four
 * corners can be dragged onto the thing's own (`onChange`).
 */
export const FollowTrail: React.FC<{ follow: Follow; /** Where the owner's clock starts on the timeline. */ from: number; clock: ReviewClock; onChange?: (follow: Follow) => void }> = ({ follow: given, from, clock, onChange }) => {
  const box = useRef<SVGPolygonElement>(null);
  const shape = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Follow | null>(null);
  const follow = draft ?? given;
  const flat = isFlat(follow) ? follow : null;
  const place = (t: number) => {
    if (!box.current) return;
    const at = t - from;
    const n = followFrameAt(follow, at);
    const [x0, y0] = [follow.path[follow.ref * 4], follow.path[follow.ref * 4 + 1]];
    if (flat) {
      const q = sheetAt(flat, at);
      box.current.setAttribute('points', [0, 1, 2, 3].map((k) => `${q[k * 2] * 100},${q[k * 2 + 1] * 100}`).join(' '));
      shape.current?.querySelectorAll<HTMLElement>('[data-sheet-corner]').forEach((el, k) => {
        el.style.left = `${q[k * 2] * 100}%`;
        el.style.top = `${q[k * 2 + 1] * 100}%`;
      });
      box.current.setAttribute('stroke-dasharray', follow.lost?.some(([a, b]) => n >= a && n <= b) ? '4 4' : '');
      return;
    }
    const all = { ...follow, size: true, turn: true, smooth: 0 };
    const corner = (u: number, v: number) => {
      const p = followPoint(all, at, x0 + u * follow.box.w, y0 + v * follow.box.h);
      return `${p.x * 100},${p.y * 100}`;
    };
    box.current.setAttribute('points', [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)].join(' '));
    box.current.setAttribute('stroke-dasharray', follow.lost?.some(([a, b]) => n >= a && n <= b) ? '4 4' : '');
  };
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, place);
  useEffect(() => place(clock.getLiveTime?.() ?? clock.currentTime));
  const line = Array.from({ length: followFrames(follow) }, (_, n) => `${follow.path[n * 4] * 100},${follow.path[n * 4 + 1] * 100}`).join(' ');
  return (
    <div className={`absolute inset-0 grid place-items-center [container-type:size] pointer-events-none ${flat ? 'z-20' : ''}`}>
      <div ref={shape} className="relative" style={{ width: `min(100cqw, ${follow.aspect * 100}cqh)`, aspectRatio: String(follow.aspect) }}>
      <svg data-follow-trail="" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 w-full h-full overflow-visible">
        <polyline points={line} fill="none" stroke="#fbbf24" strokeOpacity="0.7" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
        <polygon ref={box} fill="none" stroke="#fbbf24" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      {flat && onChange && CORNERS.map((name, k) => (
        <span
          key={name}
          role="button"
          aria-label={`${name} corner of the thing`}
          title={`${name} corner: drag it onto the thing's own, and the text lies as the thing does`}
          data-sheet-corner=""
          className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-amber-300 border-2 border-black/70 pointer-events-auto touch-none cursor-move"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const at = (clock.getLiveTime?.() ?? clock.currentTime) - from;
            const r = shape.current!.getBoundingClientRect();
            let last: Follow | null = null;
            const move = (ev: PointerEvent) => {
              const next = setSheetCorner(flat, at, k, (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
              if (!next) return;
              last = next;
              setDraft(next);
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              window.removeEventListener('pointercancel', up);
              setDraft(null);
              if (last) onChange(last);
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      ))}
      </div>
    </div>
  );
};

/** The Inspector's rows for what an owner is stuck to. */
export const FollowCard: React.FC<{
  /** Whose it is: a text's or a mask's id. */
  id: string;
  /** 'text' or 'mask', for the words. */
  what: string;
  follow?: Follow;
  follower: Follower;
  /** The box is being drawn for this one now. */
  picking: boolean;
  onPick: () => void;
  /** Put in the scene instead, by how the camera moves: facing the camera, or lying on what is in the box. Only a text can. */
  onScene?: (way: 'stand' | 'lie') => void;
  onLeave: () => void;
  onChange: (follow: Follow | undefined) => void;
  /** Why it has to be found again, in words: the picture lies another way now, or it shows for longer. */
  stale?: string | null;
  /** Without a card of its own: inside another one. */
  bare?: boolean;
}> = ({ id, what, follow, follower, picking, onPick, onScene, onLeave, onChange, stale, bare = false }) => {
  const busy = follower.busy?.id === id ? follower.busy : null;
  const note = follower.note?.id === id ? follower.note.text : null;
  const button = 'h-7 px-2.5 rounded-[3px] border text-[11.5px] flex items-center gap-1.5 whitespace-nowrap cursor-default disabled:opacity-40';
  const rows = (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {/* One button in every state, as wide as its longest words, so what stands after it stays */}
        <button
          type="button"
          aria-pressed={busy ? undefined : picking}
          onClick={busy ? follower.stop : picking ? onLeave : onPick}
          title={busy ? 'Stop' : `Draw a box round a thing in the picture (a hand, a sign, a car, a face): the ${what} then goes with it, frame by frame`}
          className={`${button} ${busy ? 'border-edge text-slate-200 hover:bg-white/5' : picking ? 'border-amber-300 text-amber-100 bg-amber-400/15' : 'border-violet-400/60 text-violet-100 hover:bg-violet-500/15'}`}
        >
          <StableLabel at={busy ? 0 : picking ? 1 : 2} className="gap-1.5">
            {[
              <React.Fragment key="busy">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Finding it <span className="inline-block min-w-[3ch] text-right tabular-nums">{Math.round((busy?.share ?? 0) * 100)}</span> %</span>
                <Square className="w-2.5 h-2.5 fill-current" />
              </React.Fragment>,
              <React.Fragment key="draw"><Crosshair className="w-3.5 h-3.5" /> Draw the box…</React.Fragment>,
              <React.Fragment key="pick"><Crosshair className="w-3.5 h-3.5" /> {follow && !follow.scene ? 'Pick again' : 'Pick a thing'}</React.Fragment>,
            ]}
          </StableLabel>
        </button>
        {onScene && (
          <>
            <button type="button" disabled={Boolean(busy) || picking} onClick={() => onScene('stand')} title="Works out how the camera moves, and stands the text at the place you draw a box on: it stays there as the camera goes by" className={`${button} border-violet-400/60 text-violet-100 hover:bg-violet-500/15`}>
              <Box className="w-3.5 h-3.5" />
              Stand in the scene
            </button>
            <button type="button" disabled={Boolean(busy) || picking} onClick={() => onScene('lie')} title="The same, but laid on what is in the box: a floor, a road, a wall" className={`${button} border-violet-400/60 text-violet-100 hover:bg-violet-500/15`}>
              Lay on a floor or wall
            </button>
          </>
        )}
        {follow && (
          <button type="button" disabled={Boolean(busy)} onClick={() => onChange(undefined)} title={`The ${what} no longer goes with it`} className={`${button} border-edge text-slate-200 hover:bg-white/5`}>
            <Unlink2 className="w-3.5 h-3.5" />
            Let go
          </button>
        )}
      </div>
      {follow && (
        <>
          {follow.quad && !follow.scene && (
            <InspectorRow label="Lie flat on it">
              <InspectorToggle label="Lie flat on it" on={Boolean(follow.flat)} onChange={(flat) => onChange({ ...follow, flat: flat || undefined })} />
            </InspectorRow>
          )}
          {isFlat(follow) ? (
            <>
              <p className="text-[11px] leading-snug text-slate-500">
                {follow.scene
                  ? 'It has its own place in the scene. Move, size and style it as any text; drag the four yellow corners to lean it another way.'
                  : `For a sign, a screen, a wall or a page: the ${what} leans as it does.${what === 'text' ? ' If it is at an angle already, drag the four yellow corners onto its own.' : ''}`}
              </p>
              {follow.corners && (
                <button type="button" onClick={() => onChange({ ...follow, corners: undefined })} title="The box as it was drawn, seen from the front" className={`${button} self-start border-edge text-slate-200 hover:bg-white/5`}>
                  Corners back to the box
                </button>
              )}
            </>
          ) : (
            <>
              <InspectorRow label="Size too">
                <InspectorToggle label="Size too" on={follow.size} onChange={(size) => onChange({ ...follow, size })} />
              </InspectorRow>
              <InspectorRow label="Turn too">
                <InspectorToggle label="Turn too" on={follow.turn} onChange={(turn) => onChange({ ...follow, turn })} />
              </InspectorRow>
            </>
          )}
          {(follow.lost?.length ?? 0) > 0 && (
            <InspectorRow label="Hide when lost">
              <InspectorToggle label="Hide when lost" on={Boolean(follow.hide)} onChange={(hide) => onChange({ ...follow, hide: hide || undefined })} />
            </InspectorRow>
          )}
          <InspectorRange label="Smooth" value={follow.smooth} min={0} max={1} step={0.01} shown={`${Math.round(follow.smooth * 100)} %`} onChange={(smooth) => onChange({ ...follow, smooth })} def={0} />
        </>
      )}
      {stale && !busy && <p className="text-[11px] leading-snug text-amber-200/90">{stale}</p>}
      {note && <p role="status" className="text-[11px] leading-snug text-slate-400">{note}</p>}
      {!follow && !note && <p className="text-[11px] leading-snug text-slate-500">The {what} stays where it is on the thing as that moves; drag it to sit elsewhere on it.</p>}
    </>
  );
  if (bare) return rows;
  return (
    <InspectorCard icon={Crosshair} title="Stick to a thing" value={busy ? `${Math.round(busy.share * 100)} %` : follow ? 'on' : 'off'} onReset={() => onChange(undefined)} resetDisabled={!follow} resetTip={`The ${what} no longer goes with it`}>
      {rows}
    </InspectorCard>
  );
};
