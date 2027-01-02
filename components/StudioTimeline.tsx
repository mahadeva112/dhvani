import { playFile } from '../services/playFile';
import { useLiveFrame } from './useLiveTime';
import { useEffect, useRef, useState } from 'react';
import { soundOutline } from '../services/videoAnalyse';
import { alignSounds } from '../services/soundSync';
import { AudioLines, ChevronRight, ChevronLeft, Check, X, Scissors, Undo2, UserRoundCheck } from 'lucide-react';
import { FollowSpeaker, V1_CAMERA } from './FollowSpeaker';
import type { Switch } from '../services/smartSwitch';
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
  note,
  change,
  cut,
}: {
  item: MediaItem;
  time: number;
  offset: number;
  play: boolean;
  /** What Sync by sound found for it. */
  note?: string;
  change: (offset: number) => void;
  cut: () => void;
}) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = el.current!,
      url = URL.createObjectURL(playFile(item.file));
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
        {note && <em role="status">{note}</em>}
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
  mainFile,
  mainName = 'The video',
  lines = [],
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
  /** The project's own video, whose sound the cameras are lined up with. */
  mainFile?: () => Promise<File | null>;
  mainName?: string;
  /** Who says what, when, on the timeline: for Follow who speaks. */
  lines?: { who: string; start: number; end: number }[];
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
  const cameras = items.filter((x) => x.kind === 'video' && !x.sub);
  const [following, setFollowing] = useState(false);
  const people = new Set(lines.map((l) => l.who)).size;
  /** The cuts Follow who speaks made, in place of those there were. */
  const follow = (switches: Switch[]) => {
    E('');
    C(switches.map(({ at, camera }) => ({ at, angle: cameras.find((c) => c.id === camera) ?? null, offset: offsets[camera] ?? 0 })));
  };
  const [syncing, setSyncing] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  /** Each camera's offset from its sound against the video's. */
  const syncBySound = async () => {
    const signal = (task.current = new AbortController()).signal;
    E('');
    try {
      setSyncing('Reading the video’s sound…');
      const file = await mainFile?.();
      const main = file && (await soundOutline(file, { signal }));
      if (!main) throw new Error('The video has no sound to line the cameras up with.');
      for (const [n, item] of cameras.entries()) {
        setSyncing(`Camera ${n + 1} of ${cameras.length}…`);
        const own = await soundOutline(item.file, { signal });
        const found = own && alignSounds(main, own);
        if (signal.aborted) return;
        if (found?.sure) set((was) => ({ ...was, [item.id]: Math.round(found.offset * 1000) / 1000 }));
        setNotes((was) => ({ ...was, [item.id]: !own ? 'No sound' : found?.sure ? 'Synced' : 'No match' }));
      }
    } catch (e) {
      if (!signal.aborted) E(e instanceof Error ? e.message : String(e));
    } finally {
      if (!signal.aborted) setSyncing('');
    }
  };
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
        {cameras.map((item) => (
            <Angle
              key={item.id}
              item={item}
              time={time}
              play={play}
              offset={offsets[item.id] ?? 0}
              note={notes[item.id]}
              change={(v) => {
                set({ ...offsets, [item.id]: v });
                setNotes((was) => ({ ...was, [item.id]: '' }));
              }}
              cut={() => {
                const at = live?.() ?? time;
                E('');
                C([...cuts.filter((c) => Math.abs(c.at - at) > 0.05), { angle: item, at, offset: offsets[item.id] ?? 0 }]);
              }}
            />
          ))}
          {cameras.length > 0 && (
            <div>
              <button
                type="button"
                className="vs-v1"
                title={`${mainName}: V1 itself, with no camera over it`}
                onClick={() => {
                  E('');
                  const at = live?.() ?? time;
                  C([...cuts.filter((c) => Math.abs(c.at - at) > 0.05), { angle: null, at, offset: 0 }]);
                }}
              >
                V1 · {mainName}
              </button>
            </div>
          )}
      </div>
      {following && (
        <FollowSpeaker
          lines={lines}
          limit={limit}
          cameras={[{ id: V1_CAMERA, name: `V1 · ${mainName}`, file: mainFile ?? null, offset: 0 }, ...cameras.map((c) => ({ id: c.id, name: c.file.name, file: async () => c.file, offset: offsets[c.id] ?? 0 }))]}
          onCuts={follow}
          onClose={() => setFollowing(false)}
        />
      )}
      {cuts.length > 1 && <ShotStrip cuts={cuts} cameras={cameras} limit={limit} />}
      <div className="vs-options">
        {syncing ||
          error ||
          (!cuts.length
            ? 'Import videos in Media. Sync by sound (or set the offsets), then click a camera at the playhead.'
            : cuts.length > 12 ? `${cuts.length} shots. Add cuts puts them on a track of their own.` : cuts.map((c) => c.at.toFixed(1)).join(' · '))}
      </div>
      <div className="vs-angle-tools">
        {mainFile && (
          <button disabled={!cameras.length || !!syncing || cuts.length > 0} title={cuts.length ? 'Undo the cuts first: they were made with the offsets as they are' : 'Finds each camera’s offset from its sound'} onClick={() => void syncBySound()}>
            <AudioLines />
            Sync by sound
          </button>
        )}
        <button
          aria-pressed={following}
          disabled={!cameras.length || !!syncing || people < 2}
          title={people < 2 ? 'The script has one speaker here: set the speakers first (Review)' : 'Cuts to the camera of whoever speaks, all through the video, from the script'}
          onClick={() => setFollowing((v) => !v)}
        >
          <UserRoundCheck />
          Follow who speaks
        </button>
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
/** The shots as they will follow, each camera in its colour. */
function ShotStrip({ cuts, cameras, limit }: { cuts: AngleCut[]; cameras: MediaItem[]; limit: number }) {
  const sorted = [...cuts].sort((a, b) => a.at - b.at);
  const colours = ['#6d7bf5', '#2f9e8f', '#c2693f', '#a855a8', '#5b8c3a', '#b8862b', '#4a86c5', '#b34d6d'];
  return (
    <div className="vs-shots" role="img" aria-label={`${sorted.length} shots`}>
      {sorted.map((c, n) => {
        const end = sorted[n + 1]?.at ?? limit;
        const camera = c.angle ? cameras.findIndex((x) => x.id === c.angle!.id) : -1;
        return (
          <span
            key={c.at}
            title={`${c.angle?.file.name ?? 'V1'} · ${c.at.toFixed(1)} to ${end.toFixed(1)} s`}
            style={{ left: `${(c.at / limit) * 100}%`, width: `${((end - c.at) / limit) * 100}%`, background: camera < 0 ? '#3a3c43' : colours[camera % colours.length] }}
          />
        );
      })}
    </div>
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
