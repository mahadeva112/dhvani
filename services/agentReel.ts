/*
 * The reel tools of AI apps (MCP tools dhvani_app_shots, dhvani_app_reactions):
 * what each shot shows, so captions go where they belong in it, and the
 * laughter and applause of the original laid under the dub. Commands of
 * services/agentMore.ts AI_MORE.
 */

import type { BatchJob } from '../types';
import type { AiMore } from './agentMore';
import { reactionClips, reactionsIn, withReactions } from './agentShots';
import { isMoved, mainKeys, mainTransform, normalizeVideoMix } from './videoEdit';
import { isEditOnly } from './editOnly';
import { DUB_LOCK, partEnd, partsOf } from './syncEditModel';
import { levelsOf, seeShots, type ShotSeen } from './reelLook';
import { findScenes, SCENE_LEVELS, type SceneLevel } from './videoAnalyse';
import { runsEnd, placesOf } from './v1Runs';
import { normalizeFrame } from './videoFrame';
import { readDuration } from '../components/VideoInsertLane';

const r2 = (v: number) => Math.round(v * 100) / 100;
/** An answer is given by then: the app waits no longer, and the other tools wait for this one. What is being looked at goes on. */
const ANSWER_MS = 50_000;
/** What was found in a project's video, for as long as the window is open: a second call goes on from there. */
interface Looked {
  size: number;
  level: string;
  cuts: Promise<number[]>;
  seen: Map<string, ShotSeen>;
  looking: Promise<void> | null;
  /** Stops the search for cuts when another level or video is asked for. */
  stop: AbortController;
  /** When it was last asked for: nobody asking for a while, the looking stops. */
  asked: number;
}
const FORGOTTEN_MS = 90_000;
const looked = new Map<string, Looked>();
const soon = <T,>(work: Promise<T>, ms: number): Promise<{ value: T } | null> =>
  Promise.race([work.then((value) => ({ value })), new Promise<null>((done) => setTimeout(() => done(null), Math.max(0, ms)))]);

export const shots = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const until = Date.now() + ANSWER_MS;
  const video = await m.videoOf(job);
  if (!video) throw new Error('This project has no video. Add one with dhvani_app_add_video.');
  const level = (SCENE_LEVELS.find((l) => l.id === m.args.level)?.id ?? 'normal') as SceneLevel;
  const length = await readDuration(video as File, new AbortController().signal);
  if (!(length > 0)) throw new Error('The project\'s video could not be read here.');
  let known = looked.get(job.id);
  if (!known || known.size !== video.size || known.level !== level) {
    known?.stop.abort();
    const stop = new AbortController();
    const fresh: Looked = { size: video.size, level, cuts: findScenes(video, level, { signal: stop.signal }), seen: new Map(), looking: null, stop, asked: Date.now() };
    known = fresh;
    looked.set(job.id, fresh);
    // One that failed is tried again the next time it is asked for.
    fresh.cuts.catch(() => {
      if (looked.get(job.id) === fresh) looked.delete(job.id);
    });
  }
  known.asked = Date.now();
  const mine = known;
  const again = { working: true, next: 'Still looking through the video. Call dhvani_app_shots again with the same arguments; it goes on from here.' };
  const found = await soon(mine.cuts, until - Date.now());
  if (!found) return again;
  const edges = [0, ...found.value, length];
  const [low, high] = [Number(m.args.from) || 0, m.args.to === undefined ? Infinity : Number(m.args.to)];
  // On the timeline, as V1 plays them now: a shot cut in two is listed twice, one taken off not at all.
  const list = edges
    .slice(1)
    .flatMap((to, i) => placesOf(job.videoRuns, edges[i], to).map((p) => ({ from: edges[i] + p.from, to: edges[i] + p.from + Math.min(p.length, to - edges[i] - p.from), at: p.start })))
    .filter((s) => s.to - s.from > 0.04 && s.at < high && s.at + s.to - s.from > low)
    .sort((a, b) => a.at - b.at);
  const frame = normalizeFrame(job.videoFrame);
  const keyOf = (s: (typeof list)[number]) => `${s.from.toFixed(3)}-${s.to.toFixed(3)}@${frame.keys.length ? s.at.toFixed(3) : ''}${JSON.stringify(frame)}`;
  if (m.args.look !== false) {
    while (list.some((s) => !mine.seen.has(keyOf(s)))) {
      // One look at a time, also when a call before this one is still at it.
      const wanted = () => looked.get(job.id) === mine && Date.now() - mine.asked < FORGOTTEN_MS && Boolean(m.now(job.id));
      if (!wanted()) throw new Error('The project was closed, or its shots were asked for in another way meanwhile. Ask again.');
      mine.looking ??= seeShots(video, list.filter((s) => !mine.seen.has(keyOf(s))), frame, (s, seen) => mine.seen.set(keyOf(s), seen), wanted).finally(() => {
        mine.looking = null;
      });
      if (!(await soon(mine.looking, until - Date.now()))) return { ...again, shotsLookedAt: list.filter((s) => mine.seen.has(keyOf(s))).length, of: list.length };
    }
  }
  const seen = list.map((s) => (m.args.look === false ? undefined : mine.seen.get(keyOf(s))));
  const moved = Boolean(mainKeys(job.videoTransform)) || isMoved(mainTransform(job.videoTransform));
  const split = list.flatMap((s, i) => (seen[i]?.split?.captionLook ? [{ from: r2(s.at), to: r2(s.at + s.to - s.from) }] : []));
  return {
    shots: list.map((s, i) => ({ shot: i + 1, start: Math.round(s.at * 1000) / 1000, end: Math.round((s.at + s.to - s.from) * 1000) / 1000, ...seen[i] })),
    ...(split.length && { splitScreen: split, splitNote: 'Two pictures, one over the other. Captions just over the seam, near the upper person: dhvani_app_captions {action: "look", spans: splitScreen, look: that shot\'s split.captionLook, trim: true}.' }),
    ...(moved && { placesNote: 'V1 is moved or zoomed on the timeline: the places here are of its picture before that. Check with dhvani_app_frames.' }),
    end: r2(Math.max(job.videoRuns ? runsEnd(job.videoRuns) : length, 0)),
  };
};

/** Where the original's words are; what stands in brackets ("(laughter)") is not one. */
const spokenIn = (job: BatchJob) =>
  job.segments.flatMap((seg) => {
    const words = (seg.words ?? []).filter((w) => w.end > w.start && !/^[([].*[)\]]$/.test(w.text.trim()));
    return words.length ? words.map(({ start, end }) => ({ start, end })) : [{ start: seg.startTime, end: seg.endTime }];
  });

export const reactions = async (m: AiMore) => {
  const action = typeof m.args.action === 'string' ? m.args.action : 'read';
  if (action !== 'read' && action !== 'lay' && action !== 'remove') throw new Error('action is read, lay or remove.');
  const asked = m.projectFor(m.args.projectId);
  /** The project as it is this moment, open and free to change. Nothing may be waited for between this and the change. */
  const ready = async () => {
    const now = await m.open(asked);
    if (now.syncLockedLanes?.includes(DUB_LOCK)) throw new Error('The dub is locked in the app: ask the user to unlock it (the padlock on its name in the timeline) first.');
    return now;
  };
  if (action === 'remove') {
    const now = await ready();
    if (!reactionClips(now.syncEdits ?? {}).length) return { laid: [], note: 'None were laid.' };
    m.live().handleSyncEditsChange(withReactions(now.syncEdits ?? {}, []), `${m.client}: take the laughter off`);
    return { laid: [] };
  }
  const heard = (j: BatchJob) => {
    if (isEditOnly(j)) throw new Error('This project is edited without a dub: its own sound, laughter and all, plays already.');
    if (normalizeVideoMix(j.videoMix).original) throw new Error('The original plays under the dub already, laughter and all. Laid again it would be heard twice.');
  };
  if (action === 'lay') {
    if (!asked.syncBank || !asked.syncBaseReport) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
    heard(asked);
  }
  if (!asked.segments.length) throw new Error('This project has no transcript yet, so nobody knows where the speech is. Run dhvani_app_transcribe first.');
  await m.open(asked);
  for (let n = 0; n < 160 && !m.now(asked.id)?.audioBuffer; n++) await new Promise((done) => setTimeout(done, 250));
  const audio = m.now(asked.id)?.audioBuffer;
  if (!audio) throw new Error('The original\'s sound is still being read. Ask again in a moment.');
  const levels = await levelsOf(audio);
  if (!levels) throw new Error('This original (a long MP3, for one) can only be drawn, not listened to, so laughter cannot be found in it. The user can put parts of the original on the dub by hand in Audio edit.');
  // Read again: the project may have been changed, or another one opened, while the sound was heard.
  const job = action === 'lay' ? await ready() : (m.now(asked.id) ?? asked);
  if (action === 'lay') heard(job);
  const { found, steady } = reactionsIn(levels, spokenIn(job));
  const bank = job.syncBank;
  const voices = bank ? bank.lines.flatMap((line) => partsOf(job.syncEdits ?? {}, line, bank.sampleRate).filter((p) => !p.muted).map((p) => ({ start: p.start, end: partEnd(p) }))) : [];
  const placed = found.flatMap((f, i) => placesOf(job.videoRuns, f.start, f.end).map((p) => ({ n: i + 1, at: p.start, from: f.start + p.from, to: f.start + p.from + Math.min(p.length, f.end - f.start - p.from), db: f.db })));
  const shown = placed.map((p) => {
    const end = p.at + p.to - p.from;
    const under = voices.reduce((sum, v) => sum + Math.max(0, Math.min(end, v.end) - Math.max(p.at, v.start)), 0);
    return { reaction: p.n, start: r2(p.at), end: r2(end), dbAgainstTheSpeech: p.db, ...(under > 0.1 && { underTheDubSeconds: r2(under) }) };
  });
  const about = {
    ...(steady && { steadyNote: 'Nearly everything between the words is loud: music or a noisy place, not laughter. Ask the user before laying these.' }),
    note: 'Found by loudness between the words of the transcript: nobody has listened to them. Laughter over the speech itself is not here, as it cannot be parted from the voice.',
  };
  if (action === 'read') return { found: shown, laid: reactionClips(job.syncEdits ?? {}), ...about };
  const wanted = Array.isArray(m.args.reactions) ? new Set(m.args.reactions.map(Number)) : null;
  const chosen = placed.filter((p) => !wanted || wanted.has(p.n));
  if (!chosen.length) return { laid: [], ...about, note: 'No laughter or applause was found between the words.' };
  const edits = withReactions(job.syncEdits ?? {}, chosen, Math.max(-24, Math.min(12, Number(m.args.gainDb) || 0)));
  m.live().handleSyncEditsChange(edits, `${m.client}: laughter and applause of the original`);
  return { laid: reactionClips(edits), ...about, next: 'They are clips of the original under the dub, each of them the user\'s to move, trim or delete in Audio edit. Ask the user to hear them.' };
};
