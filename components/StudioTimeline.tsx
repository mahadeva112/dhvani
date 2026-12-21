import { useLiveFrame } from './useLiveTime';
import { useEffect, useRef, useState } from 'react';
import { ChevronRight, ChevronLeft, Check, X, Scissors, Undo2 } from 'lucide-react';
import { angleSequence, nestedBounds, type AngleCut } from '../services/editWorkspace.ts';
import {
  rollVideoInserts,
  clipAfter,
  insertTrack,
  videoInsertEnd,
  trimVideoInsert,
  slipVideoInsert,
  placeVideoInsert,
  type VideoInsert,
  type VideoTracks,
  type MediaItem,
} from '../services/videoEdit.ts';

function Angle({
  item,
  time,
  offset,
  play,
  change,
  cut,
}: {
  item: MediaItem;
  time: number;
  offset: number;
  play: boolean;
  change: (offset: number) => void;
  cut: () => void;
}) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = el.current!,
      url = URL.createObjectURL(item.file);
    v.src = url;
    return () => {
      v.pause();
      URL.revokeObjectURL(url);
    };
  }, [item.file]);
  const at = time + offset;
  const valid = at >= 0 && at < item.duration - 0.1;
  useEffect(() => {
    const v = el.current!;
    if (!v) return;
    if (!valid) {
      v.pause();
      return;
    }
    if (!v.seeking && Math.abs(v.currentTime - at) > (play ? 0.16 : 0.012)) v.currentTime = at;
    if (play && v.paused) void v.play().catch(() => {});
    if (!play) v.pause();
  }, [at, play, valid]);
  return (
    <div>
      <button type="button" disabled={!valid} title={item.file.name} onClick={cut}>
        <video ref={el} muted playsInline />
        <span>{valid ? item.file.name : 'Outside source'}</span>
      </button>
      <label>
        Offset (s) <input type="number" step=".1" value={offset} onChange={(e) => change(+e.target.value)} />
      </label>
    </div>
  );
}
export function Angles({
  items,
  time: reported,
  live,
  play,
  limit,
  inserts,
  tracks,
  save,
  close,
}: {
  items: MediaItem[];
  time: number;
  live?: () => number | null;
  play: boolean;
  limit: number;
  inserts: VideoInsert[];
  tracks?: VideoTracks | null;
  save: (v: VideoInsert[]) => void;
  close: () => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const switchAngle = (ev: KeyboardEvent) => {
      if (
        ev.repeat ||
        ev.altKey ||
        ev.ctrlKey ||
        ev.metaKey ||
        ev.shiftKey ||
        !/^Digit[1-9]$/.test(ev.code) ||
        (ev.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')
      )
        return;
      const button = grid.current?.querySelectorAll('button')[Number(ev.key) - 1];
      if (!button || button.disabled) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      button.click();
    };
    window.addEventListener('keydown', switchAngle, true);
    return () => window.removeEventListener('keydown', switchAngle, true);
  }, []);
  const [playTime, tick] = useState(reported);
  useLiveFrame(reported, play, live, (t) => tick((prev) => (Math.abs(t - prev) > 0.05 ? t : prev)));
  const time = play && live ? playTime : reported;
  const [offsets, set] = useState<Record<string, number>>({});
  const [cuts, C] = useState<AngleCut[]>([]),
    [error, E] = useState('');
  return (
    <section className="vs-source vs-angles">
      <div className="vs-source-title">
        <b>Multicam</b>
        <span>{cuts.length} cuts · 1–9 switch · picture only</span>
        <button onClick={close}>
          <X />
        </button>
      </div>
      <div className="vs-grid" ref={grid}>
        {items
          .filter((x) => x.kind === 'video')
          .map((item) => (
            <Angle
              key={item.id}
              item={item}
              time={time}
              play={play}
              offset={offsets[item.id] ?? 0}
              change={(v) => set({ ...offsets, [item.id]: v })}
              cut={() => {
                const at = live?.() ?? time;
                E('');
                C([...cuts.filter((c) => Math.abs(c.at - at) > 0.05), { angle: item, at, offset: offsets[item.id] ?? 0 }]);
              }}
            />
          ))}
      </div>
      <div className="vs-options">
        {error ||
          (!cuts.length
            ? 'Import videos in Media Pool. Set offsets, then click angles at the playhead.'
            : cuts.map((c) => c.at.toFixed(1)).join(' · '))}
      </div>
      <div className="vs-source-title">
        <button
          disabled={!cuts.length}
          onClick={() => {
            C(cuts.slice(0, -1));
            E('');
          }}
        >
          <Undo2 />
          Undo
        </button>
        <button
          disabled={!cuts.length}
          onClick={() => {
            try {
              save(angleSequence(cuts, limit, inserts, tracks));
              close();
            } catch (e) {
              E(String(e));
            }
          }}
        >
          <Check />
          Add cuts
        </button>
      </div>
    </section>
  );
}
export function CompoundTimeline({
  clips,
  all,
  limit,
  time,
  tracks,
  selected,
  pick,
  seek,
  change,
  close,
  split,
}: {
  clips: VideoInsert[];
  all: VideoInsert[];
  limit: number;
  time: number;
  tracks?: VideoTracks | null;
  selected?: VideoInsert | null;
  pick: (id: string) => void;
  seek: (t: number) => void;
  change: (clips: VideoInsert[]) => void;
  close: () => void;
  split: () => void;
}) {
  const [path, openPath] = useState<string[]>([]);
  const root = clips;
  for (const [level, id] of path.entries()) {
    const inner = clips.filter((c) => c.compound?.children?.[level]?.id === id);
    if (inner.length) clips = inner;
    else break;
  }
  const groups = new Map(
    clips.flatMap((c) => {
      const child = c.compound?.children?.[path.length];
      return child ? [[child.id, child.name] as const] : [];
    }),
  );
  const { start, span } = nestedBounds(clips, limit);
  const c = clips.find((x) => x.id === selected?.id);
  const right = c && clipAfter(c, all, limit);
  const canRoll = c && right && clips.includes(right) && Math.abs(videoInsertEnd(c, limit) - right.start) < 0.002;
  const locked = c && tracks?.locked?.includes(insertTrack(c));
  const apply = (next: VideoInsert | null) => {
    if (next && c && !locked) change(all.map((x) => (x === c ? next : x)));
  };
  return (
    <div className="vs-compound">
      <div className="vs-source-title">
        <button onClick={close}>
          <ChevronLeft />
          Timeline
        </button>
        <ChevronRight />
        {root[0].compound?.name}
        {path.map((id, i) => (
          <button key={id} onClick={() => openPath(path.slice(0, i))}>
            ↑ {clips[0].compound?.children?.[i]?.name}
          </button>
        ))}
        {[...groups].map(([id, name]) => (
          <button key={id} onClick={() => openPath([...path, id])}>
            Open {name}
          </button>
        ))}{' '}
        · {(time - start).toFixed(2)} s
        <span />
        {c && !locked && (
          <>
            <button title="Trim in to playhead" onClick={() => apply(trimVideoInsert(c, 'start', time, all, limit))}>
              Trim in
            </button>
            {canRoll && (
              <button
                title="Move the cut between these two shots without moving the outer edges"
                onClick={() => change(rollVideoInserts(c, right, time - right.start, all))}
              >
                Roll to head
              </button>
            )}
            <button onClick={split}>
              <Scissors />
              Split
            </button>
            <button title="Trim out to playhead" onClick={() => apply(trimVideoInsert(c, 'end', time, all, limit))}>
              Trim out
            </button>
            {[-0.1, 0.1].map((d) => (
              <button key={d} onClick={() => apply(slipVideoInsert(c, d))}>
                Slip {d}s
              </button>
            ))}
          </>
        )}
      </div>
      {clips.map((x) => (
        <div key={x.id} className="vs-subrow">
          <span>
            V{insertTrack(x)} · {x.file.name}
          </span>
          <div
            onPointerDown={(e) =>
              seek(start + (span * (e.clientX - e.currentTarget.getBoundingClientRect().left)) / e.currentTarget.clientWidth)
            }
          >
            <button
              aria-pressed={c === x}
              style={{ left: (100 * (x.start - start)) / span + '%', width: (100 * (videoInsertEnd(x, limit) - x.start)) / span + '%' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                pick(x.id);
                const t =
                  x.start +
                  ((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.clientWidth) *
                    (videoInsertEnd(x, limit) - x.start);
                seek(t);
                if (tracks?.locked?.includes(insertTrack(x))) return;
                const width = e.currentTarget.parentElement!.clientWidth;
                window.addEventListener(
                  'pointerup',
                  (ev) => {
                    if (Math.abs(ev.clientX - e.clientX) < 4) return;
                    const moved = placeVideoInsert(
                      x,
                      x.start + ((ev.clientX - e.clientX) * span) / width,
                      all.filter((v) => v !== x),
                      limit,
                      insertTrack(x),
                    );
                    if (moved) change(all.map((v) => (v === x ? moved : v)));
                  },
                  { once: true },
                );
              }}
            >
              {(x.start - start).toFixed(2)}s · {x.file.name}
            </button>
            <i style={{ left: (100 * (time - start)) / span + '%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
