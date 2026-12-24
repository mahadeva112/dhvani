import type { BatchJob, EditedSubtitle } from '../types';
import type { SyncReport, SyncUnitReport } from './syncService';
import { autoMark, DUB_LOCK, isAudioClip, isClip, isOriginalClip, measureEdits, partEnd, partsOf, type SyncBank, type SyncBankLine, type SyncEditPart, type SyncEdits, type SyncLineEdit } from './syncEditModel.ts';
import { subtitleEditKey } from './subtitleEdits.ts';
import { updateVideoInserts, videoInsertClipKey } from './videoInsertAudio.ts';
import { freeVideoTrack, insertFrom, insertSpeed, insertTrack, keyValue, videoInsertEnd, type ClipKeys, type KeyParam, type VideoInsert, type VideoTrim } from './videoEdit.ts';
import { centreAt, type FrameKey, type VideoFrame } from './videoFrame.ts';
import { cleanV1Fx, type V1Fx } from './v1Fx.ts';
import type { TimelineFields } from './timelines.ts';
import { cutByMap, mapRuns, mostlyIn, movedTime, regionAt, runEnd, runsEnd, runsOf, savedRuns, type Region, type TimeMap, type V1Runs } from './v1Runs.ts';

/*
 * What goes along when V1's pieces are moved, taken off or closed up
 * (services/v1Runs.ts): one change of the project, from the map of where each
 * stretch of the old timeline went.
 *
 * Always, as it is V1 itself: its cuts, effects, keyframes and the Frame's
 * window, the original's sound, and the background kept under the dub. With
 * Link on, what belongs to the piece: its dub lines and captions, the clips,
 * texts and looks over it, its markers. A dub line goes with the sentence it
 * dubs, even where it runs a little past the cut. Music and sounds the user
 * added stay where they are, and so does anything on a locked track.
 *
 * Sync's own report and bank are moved too, not only the edits, so a line in
 * sync with the picture still reads as in sync, Auto-fix keeps it with its
 * original, and a retake lands there.
 */

/** Less of a sentence than this on the other side of a cut goes with the rest of it; more, and the sentence is cut there. */
const SPLIT_SPEECH = 0.6;
const FRAME = 1 / 60;
/** An end for a trim that cuts nothing off: every reader stops at the timeline's own. */
const OPEN_END = 360000;
const ms = (v: number) => Math.round(v * 1000) / 1000;
let made = 0;
const newId = (stem: string) => `${stem}~${Date.now().toString(36)}${(++made).toString(36)}`;

type Dub = { bank: SyncBank; base: SyncReport; edits: SyncEdits | null | undefined; takes: BatchJob['syncTakes'] };
/** Where stretches of the dub as it was went, for the captions over them. */
type Went = Region[];

const markAuto = (before: SyncLineEdit, parts: SyncEditPart[]): Pick<SyncLineEdit, 'auto'> => (before.auto && before.auto === autoMark(before.parts) ? { auto: autoMark(parts) } : {});

/** A part cut wherever the map takes its stretches different ways, each moved; stretches taken off are left out. */
export const cutPart = (part: SyncEditPart, map: TimeMap): SyncEditPart[] => {
  const pieces = cutByMap(map, part.start, partEnd(part));
  return pieces.map((p, n) => ({
    ...part,
    ...(n > 0 && { id: newId(part.id) }),
    start: ms(p.start + p.by),
    from: part.from + (p.start - part.start) * part.rate,
    to: part.from + (p.end - part.start) * part.rate,
    fadeIn: n === 0 && p.start <= part.start + 1e-6 ? part.fadeIn : 0,
    fadeOut: n === pieces.length - 1 && p.end >= partEnd(part) - 1e-6 ? part.fadeOut : 0,
  }));
};

/** The regions a stretch of speech is really in: one, unless a good part of it is on each side of a cut. */
const speechIn = (map: TimeMap, start: number, end: number): Region[] => {
  const inside = map.filter((r) => Math.min(end, r.end) - Math.max(start, r.start) >= SPLIT_SPEECH);
  const ways = new Set(inside.map((r) => r.by));
  return ways.size > 1 ? inside : [mostlyIn(map, start, end)];
};

const shiftLine = (line: SyncBankLine, by: number, rate: number): SyncBankLine => {
  if (by === 0) return line;
  const d = Math.round(by * rate);
  return { ...line, startSample: Math.max(0, line.startSample + d), ...(line.chunks && { chunks: line.chunks.map((c) => ({ ...c, startSample: Math.max(0, c.startSample + d) })) }) };
};

/** The report's lines in the timeline's order, those whose original was taken off last; each measured again where it is now. */
const inOrder = (base: SyncReport, bank: SyncBank, end: number): SyncReport => {
  const units = base.units.map((u) => (u.cutAway ? { ...u, srcStart: end, srcEnd: end } : u)).sort((a, b) => Number(Boolean(a.cutAway)) - Number(Boolean(b.cutAway)) || a.srcStart - b.srcStart);
  return measureEdits({ ...base, units }, bank, null, units.map((u) => u.key));
};

/** The dub after a map. `link` off: it stays, and only where its original is changes. */
const mapDub = ({ bank, base, edits, takes }: Dub, map: TimeMap, link: boolean, end: number): Dub & { went: Went } => {
  const rate = bank.sampleRate;
  const went: Went = [];
  const byKey = new Map(bank.lines.map((line) => [line.key, line]));
  const lines = new Map(byKey);
  const next: SyncEdits = { ...edits };
  const nextTakes = { ...takes };
  /** Where a line's own speech goes: with the sentence it dubs, or by its own place when it was moved far from it. */
  const regionsFor = (unit: SyncUnitReport | undefined, start: number, finish: number) => {
    const near = unit && !unit.cutAway && start < unit.srcEnd + 1 && finish > unit.srcStart - 1;
    return near ? speechIn(map, unit.srcStart, unit.srcEnd) : speechIn(map, start, finish);
  };
  const units = base.units.map((unit) => {
    const line = byKey.get(unit.key);
    if (link && line) {
      const parts = partsOf(edits, line, rate);
      const own = parts.filter((p) => !p.copy);
      const copies = parts.filter((p) => p.copy).flatMap((p) => {
        const { by } = mostlyIn(map, p.start, partEnd(p));
        return by === null ? [] : [by === 0 ? p : { ...p, start: ms(p.start + by) }];
      });
      const edit = edits?.[unit.key];
      if (own.length > 0) {
        const start = Math.min(...own.map((p) => p.start));
        const finish = Math.max(...own.map(partEnd));
        const regions = regionsFor(unit, start, finish);
        const by = regions[0].by;
        for (const p of own) if (!p.muted) went.push(...(regions.length > 1 ? map.map((r) => ({ start: Math.max(p.start, r.start), end: Math.min(partEnd(p), r.end), by: r.by })).filter((r) => r.end > r.start) : [{ start: p.start, end: partEnd(p), by }]));
        if (regions.length > 1 || by === null) {
          const kept = regions.length > 1 ? own.flatMap((p) => cutPart(p, map)) : [];
          next[unit.key] = { ...(edit ?? { locked: false }), parts: [...kept, ...copies], trim: undefined };
        } else if (by !== 0) {
          lines.set(unit.key, shiftLine(line, by, rate));
          if (nextTakes[unit.key])
            nextTakes[unit.key] = {
              ...nextTakes[unit.key],
              takes: nextTakes[unit.key].takes.map((t) => (t.chunks ? { ...t, chunks: t.chunks.map((c) => ({ ...c, startSample: Math.max(0, c.startSample + Math.round(by * rate)) })) } : t)),
            };
          if (edit) {
            const moved = [...own.map((p) => ({ ...p, start: ms(p.start + by) })), ...copies];
            next[unit.key] = { ...edit, parts: moved, ...(edit.trim && { trim: { start: edit.trim.start + by, end: edit.trim.end + by } }), ...markAuto(edit, moved) };
          }
        } else if (edit && copies.some((c, n) => c !== parts.filter((p) => p.copy)[n])) next[unit.key] = { ...edit, parts: [...own, ...copies] };
      } else if (edit && copies.length !== parts.length) next[unit.key] = { ...edit, parts: copies };
    }
    if (unit.cutAway) return unit;
    const { by } = mostlyIn(map, unit.srcStart, unit.srcEnd);
    if (by === null) return { ...unit, cutAway: true };
    return by === 0 ? unit : { ...unit, srcStart: ms(unit.srcStart + by), srcEnd: ms(unit.srcEnd + by), moved: ms((unit.moved ?? 0) + by) };
  });
  // Clips of the original on the dub: one standing in for a line goes with that line's sentence.
  if (link)
    for (const [key, edit] of Object.entries(next)) {
      if (!isOriginalClip(key)) continue;
      const unit = edit.standsFor && base.units.find((u) => u.key === edit.standsFor!.line);
      const parts = edit.parts.flatMap((p) => {
        const regions = regionsFor(unit || undefined, p.start, partEnd(p));
        if (regions.length > 1) return cutPart(p, map);
        const { by } = regions[0];
        return by === null ? [] : by === 0 ? [p] : [{ ...p, start: ms(p.start + by) }];
      });
      if (parts.length === 0) delete next[key];
      else if (parts.some((p, n) => p !== edit.parts[n]) || parts.length !== edit.parts.length) next[key] = { ...edit, parts };
    }
  const newBank = { ...bank, lines: bank.lines.map((line) => lines.get(line.key)!) };
  return { bank: newBank, base: inOrder({ ...base, units }, newBank, end), edits: Object.keys(next).length > 0 ? next : null, takes: takes ? nextTakes : takes, went };
};

/** The background kept under the dub is the original's own: cut and moved exactly as V1 is. */
const mapBackground = (edits: SyncEdits | null | undefined, map: TimeMap): SyncEdits | null => {
  if (!edits) return null;
  const out: SyncEdits = {};
  for (const [key, edit] of Object.entries(edits)) out[key] = isAudioClip(key) && edit.audio?.track === 'background' ? { ...edit, parts: edit.parts.flatMap((p) => cutPart(p, map)) } : edit;
  return out;
};

/* ---------- The picture's things ---------- */

/** Where something `start`–`end` over V1 goes: whole, shortened where a stretch under it was closed up, or null when it went with its piece. */
const placeOver = (map: TimeMap, start: number, end: number): { start: number; end: number; cut: number } | null => {
  const main = mostlyIn(map, start, end);
  const parts = cutByMap(map, start, end);
  const left = parts.reduce((sum, p) => sum + p.end - p.start, 0);
  // It goes with a piece taken off unless it runs on past it: over both its sides (a logo), or well over one.
  if (main.by === null && parts.length < 2 && left < Math.max(0.5, (end - start) / 4)) return null;
  const closes = map.some((r, n) => r.by === null && map[n + 1] && map[n + 1].by !== (map[n - 1]?.by ?? 0));
  if (!closes) return { start: ms(start + (main.by ?? 0)), end: ms(end + (main.by ?? 0)), cut: 0 };
  // A stretch closed up: what of it was under this goes, from its head, its tail or its middle.
  const from = parts[0].start + parts[0].by;
  return { start: ms(from), end: ms(from + left), cut: ms(parts[0].start - start) };
};

/** Keyframes on V1's clock: each stretch keeps its own, held at its edges by what they were there. */
const mapKeys = <K extends { t: number }>(keys: K[], map: TimeMap, at: (t: number) => K): K[] => {
  if (keys.length === 0 || (map.length === 1 && map[0].by === 0)) return keys;
  const out: K[] = [];
  const last = keys[keys.length - 1].t;
  for (const r of map) {
    if (r.by === null) continue;
    const by = r.by;
    const inside = keys.filter((k) => k.t >= r.start - 1e-6 && k.t < r.end - 1e-6);
    const first = r.start > 0 && !inside.some((k) => k.t - r.start < FRAME) ? [at(r.start)] : [];
    const edge = r.end - FRAME;
    const closing = Number.isFinite(r.end) && edge > r.start && !inside.some((k) => r.end - k.t < 2 * FRAME) ? [at(edge)] : [];
    if (r.start > last && !first.length && !inside.length) continue;
    out.push(...[...first, ...inside, ...closing].map((k) => ({ ...k, t: ms(k.t + by) })));
  }
  return out.sort((a, b) => a.t - b.t);
};
const mapClipKeys = (keys: ClipKeys | null | undefined, map: TimeMap): ClipKeys | null | undefined =>
  keys ? (Object.fromEntries(Object.entries(keys).map(([p, list]) => [p, mapKeys(list ?? [], map, (t) => ({ t, v: keyValue(keys[p as KeyParam], t, 0) }))])) as ClipKeys) : keys;

/** V1's cuts, what is left out, and the part the MP4 takes, after a map. */
export const mapTrim = (trim: VideoTrim | null | undefined, map: TimeMap, length: number): VideoTrim | null => {
  if (!trim) return null;
  const splits = [
    ...new Set(
      (trim.splits ?? []).flatMap((t) => {
        // A cut has two sides, and they can go different ways.
        const left = regionAt(map, t - 1e-3).by;
        const right = regionAt(map, t).by;
        return [left, right].filter((by): by is number => by !== null).map((by) => ms(t + by));
      })
    ),
  ].sort((a, b) => a - b);
  const removed = (trim.removed ?? []).flatMap((r) => cutByMap(map, r.start, r.end).map((p) => ({ start: ms(p.start + p.by), end: ms(p.end + p.by) }))).sort((a, b) => a.start - b.start);
  // In and Out are the timeline's own: they only follow a stretch closed up before them.
  const whole = trim.end >= length - 0.002;
  const edge = (t: number) => {
    let out = t;
    for (const [n, r] of map.entries()) if (r.by === null && map[n + 1]?.by !== (map[n - 1]?.by ?? 0)) out -= Math.max(0, Math.min(t, r.end) - r.start);
    return ms(Math.max(0, out));
  };
  const start = edge(trim.start);
  if (start <= 0.001 && whole && splits.length === 0 && removed.length === 0) return null;
  return { start, end: whole ? OPEN_END : edge(trim.end), ...(splits.length > 0 && { splits }), ...(removed.length > 0 && { removed }) };
};

const mapFx = (fx: V1Fx[] | undefined, map: TimeMap) =>
  fx?.length
    ? cleanV1Fx(
        fx.flatMap((e) => {
          const parts = cutByMap(map, e.start, e.end);
          // A ramp cut short is no longer that ramp.
          return parts.map((p, n) => ({ ...e, id: n === 0 ? e.id : newId(e.id), start: p.start + p.by, end: p.end + p.by, ...(p.end - p.start < e.end - e.start - 1e-3 && { ramp: undefined }) }));
        })
      )
    : fx;

const mapLooks = (looks: NonNullable<BatchJob['videoLooks']>, map: TimeMap) => {
  const cut = looks.flatMap((look) =>
    cutByMap(map, look.start, look.end).map((p, n) => {
      const into = p.start - look.start;
      const points = look.window?.points;
      return {
        ...look,
        id: n === 0 ? look.id : newId(look.id),
        start: ms(p.start + p.by),
        end: ms(p.end + p.by),
        ...(into > 0 && points?.length && { window: { ...look.window!, points: points.map((q) => ({ ...q, t: q.t - into })) } }),
        of: look.id,
      };
    })
  );
  cut.sort((a, b) => a.start - b.start);
  const out: typeof cut = [];
  for (const look of cut) {
    const last = out.find((l) => l.of === look.of && Math.abs(l.end - look.start) < 1e-3 && !l.window?.points?.length);
    if (last) last.end = look.end;
    else out.push(look);
  }
  return out.map(({ of: _of, ...look }) => look);
};

/** Clips over V1 after a map, none over another on its track (one with no room goes a track up). */
const mapClips = (clips: VideoInsert[], map: TimeMap, limit: number, locked: number[]): VideoInsert[] => {
  const moved = clips.flatMap((clip) => {
    if (locked.includes(insertTrack(clip))) return [clip];
    const end = videoInsertEnd(clip, limit);
    const to = placeOver(map, clip.start, end);
    if (!to || to.end - to.start < 0.1) return [];
    const same = Math.abs(to.end - to.start - (end - clip.start)) < 1e-3;
    if (same) return [to.start === clip.start ? clip : { ...clip, start: to.start }];
    return [{ ...clip, start: to.start, length: ms(to.end - to.start), ...(to.cut > 0 && !clip.freeze && { from: ms(insertFrom(clip) + to.cut * insertSpeed(clip)) }) }];
  });
  const out: VideoInsert[] = [];
  const open = Math.max(limit, ...moved.map((c) => c.start + (c.length ?? c.duration) + 1));
  for (const clip of [...moved].sort((a, b) => a.start - b.start)) out.push({ ...clip });
  for (const [n, clip] of out.entries()) {
    const track = freeVideoTrack(clip, out.slice(0, n), open, insertTrack(clip), locked.filter((t) => t !== insertTrack(clip)));
    if (track !== insertTrack(clip)) clip.track = track;
  }
  // The clips' own order and objects where nothing changed, so nothing is drawn or saved again for them.
  const byId = new Map(out.map((c) => [c.id, c]));
  return moved.flatMap((c) => {
    const now = byId.get(c.id);
    return now ? [insertTrack(now) === insertTrack(c) ? c : now] : [];
  });
};

/** One timeline's own fields after a map: the open one's, or one that waits (services/timelines.ts). */
const mapFields = (fields: TimelineFields, map: TimeMap, link: boolean, length: number, files: BatchJob['syncAudioFiles'], lockedLanes: string[]): TimelineFields => {
  const out: TimelineFields = { ...fields };
  if (fields.videoTrim) out.videoTrim = mapTrim(fields.videoTrim, map, length);
  if (fields.videoTransform) out.videoTransform = { ...fields.videoTransform, ...(fields.videoTransform.keys && { keys: mapClipKeys(fields.videoTransform.keys, map) }), ...(fields.videoTransform.fx && { fx: mapFx(fields.videoTransform.fx, map) }) };
  if (fields.videoFrame?.keys?.length) {
    const frame = fields.videoFrame as VideoFrame;
    out.videoFrame = { ...frame, keys: mapKeys<FrameKey>(frame.keys, map, (t) => ({ t, ...centreAt(frame, t) })) };
  }
  if (fields.videoCutFx?.length)
    out.videoCutFx = fields.videoCutFx.flatMap((fx) => {
      // With the piece it opens; at the end of the last one, with that.
      const at = movedTime(map, fx.at) ?? movedTime(map, fx.at - 1e-3);
      return at === null ? [] : [{ ...fx, at }];
    });
  if (!link) return out;
  if (fields.videoTexts?.length)
    out.videoTexts = fields.videoTexts.flatMap((text) => {
      const to = placeOver(map, text.start, text.end);
      return to && to.end - to.start > 0.05 ? [to.start === text.start && to.end === text.end ? text : { ...text, start: to.start, end: to.end }] : [];
    });
  if (fields.videoLooks?.length) out.videoLooks = mapLooks(fields.videoLooks, map);
  if (fields.videoInserts?.length) {
    const clips = mapClips(fields.videoInserts, map, length, fields.videoTracks?.locked ?? []);
    const change = updateVideoInserts({ videoInserts: fields.videoInserts, syncEdits: fields.sounds, syncAudioTracks: fields.tracks, syncAudioFiles: files, syncLockedLanes: lockedLanes }, clips, Math.max(length, ...clips.map((c) => c.start + (c.length ?? c.duration))), [], { linked: true });
    out.videoInserts = clips;
    if ('syncEdits' in change) out.sounds = change.syncEdits;
    if ('syncAudioTracks' in change) out.tracks = change.syncAudioTracks;
  }
  return out;
};

const mapCaptions = (cues: EditedSubtitle[], map: TimeMap, went: Went): EditedSubtitle[] =>
  cues
    .flatMap((cue) => {
      // With the voice under it; a caption over silence goes by its own place.
      let best: Region | null = null;
      let most = (cue.end - cue.start) * 0.3;
      for (const w of went) {
        const over = Math.min(cue.end, w.end) - Math.max(cue.start, w.start);
        if (over > most) {
          most = over;
          best = w;
        }
      }
      const { by } = best ?? mostlyIn(map, cue.start, cue.end);
      return by === null ? [] : [by === 0 ? cue : { ...cue, start: ms(cue.start + by), end: ms(cue.end + by) }];
    })
    .sort((a, b) => a.start - b.start);

type ArrangeJob = Pick<
  BatchJob,
  | 'syncBank' | 'syncBaseReport' | 'syncReport' | 'syncEdits' | 'syncTakes' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes' | 'syncMarkers' | 'subtitleEdits' | 'videoGenerations'
  | 'videoRuns' | 'videoTimelines' | 'videoTrim' | 'leadIn' | 'videoInserts' | 'videoTracks' | 'videoMix' | 'videoTexts' | 'videoFrame' | 'videoLooks' | 'videoCutFx' | 'videoTransform' | 'captionStyle'
>;

/**
 * The project with V1's pieces rearranged by `map`, everything that belongs
 * to them along (`link`), in one change. `source` is the video's own length,
 * `length` the timeline's before it.
 */
export const arrangeV1 = (job: ArrangeJob, map: TimeMap, { source, length, link }: { source: number; length: number; link: boolean }): Partial<BatchJob> => {
  const runs = mapRuns(runsOf(job.videoRuns, source), map);
  if (runs.length === 0) return {};
  const lanes = job.syncLockedLanes ?? [];
  const isOwn = (key: string, edits: SyncEdits) => isAudioClip(key) && edits[key]?.audio?.track !== 'background';
  const edits = job.syncEdits ?? {};
  // The open timeline's added sounds go through its own clips; the dub and the background are the project's.
  const sounds = Object.fromEntries(Object.entries(edits).filter(([key]) => isOwn(key, edits)));
  const dubEdits = Object.fromEntries(Object.entries(edits).filter(([key]) => !isOwn(key, edits)));
  const { sounds: soundsNow, tracks: tracksNow, ...fields } = mapFields(
    {
      videoTrim: job.videoTrim, videoInserts: job.videoInserts, videoTracks: job.videoTracks, videoTexts: job.videoTexts, videoFrame: job.videoFrame,
      videoLooks: job.videoLooks, videoCutFx: job.videoCutFx, videoTransform: job.videoTransform, sounds, tracks: job.syncAudioTracks,
    },
    map, link, length, job.syncAudioFiles, lanes
  );
  const out: Partial<BatchJob> = { ...(fields as Partial<BatchJob>), videoRuns: savedRuns(runs, source), syncAudioTracks: tracksNow };
  const moved = mapBackground(dubEdits, map);
  let went: Went = [];
  let dub: SyncEdits | null | undefined = moved;
  if (job.syncBank && job.syncBaseReport) {
    const done = mapDub({ bank: job.syncBank, base: job.syncBaseReport, edits: moved, takes: job.syncTakes }, map, link && !lanes.includes(DUB_LOCK), runsEnd(runs));
    ({ went, edits: dub } = done);
    Object.assign(out, { syncBank: done.bank, syncBaseReport: done.base, syncTakes: done.takes });
  }
  const all = { ...dub, ...soundsNow };
  out.syncEdits = Object.keys(all).length > 0 ? all : null;
  if (out.syncBank && out.syncBaseReport) out.syncReport = measureEdits(out.syncBaseReport, out.syncBank, out.syncEdits);
  const captions = subtitleEditKey('target', 'synced');
  const list = job.subtitleEdits?.[captions];
  if (link && list) out.subtitleEdits = { ...job.subtitleEdits, [captions]: { ...list, cues: mapCaptions(list.cues, map, went) } };
  if (link && job.syncMarkers?.length) {
    const closes = map.some((r, n) => r.by === null && map[n + 1] && map[n + 1].by !== (map[n - 1]?.by ?? 0));
    out.syncMarkers = job.syncMarkers.flatMap((marker) => {
      const time = movedTime(map, marker.time);
      return time === null ? (closes ? [] : [marker]) : [time === marker.time ? marker : { ...marker, time }];
    });
  }
  if (link && job.videoGenerations?.boxes?.length)
    out.videoGenerations = {
      ...job.videoGenerations,
      boxes: job.videoGenerations.boxes.flatMap((box) => {
        const to = placeOver(map, box.start, box.end);
        return to && to.end - to.start >= 0.5 ? [{ ...box, start: to.start, end: to.end }] : [];
      }),
    };
  if (job.videoTimelines)
    out.videoTimelines = { ...job.videoTimelines, list: job.videoTimelines.list.map((t) => (t.held ? { ...t, held: mapFields(t.held, map, link, length, job.syncAudioFiles, lanes) } : t)) };
  return out;
};

/**
 * A dub fresh from Sync, which places every line on the video's own clock,
 * put where V1's pieces are: the lines of a piece taken off are not said.
 * Clips of the original and on tracks were never moved by Sync, and stay.
 */
export const placeOnRuns = (dub: Dub, runs: V1Runs): Dub => {
  // The video's clock cut as the runs are, each stretch with where it went.
  const map: TimeMap = [];
  let at = 0;
  for (const run of [...runs].sort((a, b) => a.from - b.from)) {
    if (run.from > at + 1e-6) map.push({ start: at, end: run.from, by: null });
    if (run.to > Math.max(at, run.from)) map.push({ start: Math.max(at, run.from), end: run.to, by: ms(run.at - run.from) });
    at = Math.max(at, run.to);
  }
  map.push({ start: at, end: Infinity, by: null });
  const clips = Object.fromEntries(Object.entries(dub.edits ?? {}).filter(([key]) => isClip(key)));
  const lines = Object.fromEntries(Object.entries(dub.edits ?? {}).filter(([key]) => !isClip(key)));
  const { bank, base, edits, takes } = mapDub({ ...dub, edits: lines }, map, true, runsEnd(runs));
  const all = { ...edits, ...clips };
  return { bank, base, edits: Object.keys(all).length > 0 ? all : null, takes };
};

/** Seconds a line of the report was moved with its piece: its place on the video's clock is that much earlier. */
export const movedBy = (unit: Pick<SyncUnitReport, 'moved'> | undefined | null) => unit?.moved ?? 0;

/** The places held for Sync (syncEditModel's lockedLines), on the video's clock as Sync works. */
export const heldOnSource = <T extends { start: number; end: number }>(locked: Record<string, T>, report: SyncReport | null | undefined): Record<string, T> => {
  const by = new Map((report?.units ?? []).map((u) => [u.key, movedBy(u)]));
  return Object.fromEntries(Object.entries(locked).map(([key, l]) => [key, by.get(key) ? { ...l, start: Math.max(0, l.start - by.get(key)!), end: l.end - by.get(key)! } : l]));
};

export { runEnd, videoInsertClipKey };
