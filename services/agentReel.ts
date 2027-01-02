/*
 * The reel tools of AI apps (MCP tools dhvani_app_shots, dhvani_app_reactions):
 * what each shot shows, so captions go where they belong in it, and the
 * laughter and applause of the original laid under the dub. Commands of
 * services/agentMore.ts AI_MORE.
 */

import type { BatchJob } from '../types';
import type { AiMore } from './agentMore';
import { reactionClips, reactionsIn, withReactions } from './agentShots';
import { isMoved, mainKeys, mainTransform } from './videoEdit';
import { partEnd, partsOf } from './syncEditModel';
import { levelsOf, seeShots } from './reelLook';
import { findScenes, SCENE_LEVELS, type SceneLevel } from './videoAnalyse';
import { runsEnd, placesOf } from './v1Runs';
import { normalizeFrame } from './videoFrame';
import { readDuration } from '../components/VideoInsertLane';

const r2 = (v: number) => Math.round(v * 100) / 100;
/** More shots than this are only listed: looking at all of them would take minutes. */
const MOST_SEEN = 150;
const cutsKept = new Map<string, { size: number; level: string; cuts: number[] }>();

export const shots = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const video = await m.videoOf(job);
  if (!video) throw new Error('This project has no video. Add one with dhvani_app_add_video.');
  const level = (SCENE_LEVELS.find((l) => l.id === m.args.level)?.id ?? 'normal') as SceneLevel;
  const length = await readDuration(video as File, new AbortController().signal);
  if (!(length > 0)) throw new Error('The project\'s video could not be read here.');
  const kept = cutsKept.get(job.id);
  const cuts = kept?.size === video.size && kept.level === level ? kept.cuts : await findScenes(video, level);
  cutsKept.set(job.id, { size: video.size, level, cuts });
  const edges = [0, ...cuts, length];
  const [low, high] = [Number(m.args.from) || 0, m.args.to === undefined ? Infinity : Number(m.args.to)];
  // On the timeline, as V1 plays them now: a shot cut in two is listed twice, one taken off not at all.
  const list = edges
    .slice(1)
    .flatMap((to, i) => placesOf(job.videoRuns, edges[i], to).map((p) => ({ from: edges[i] + p.from, to: edges[i] + p.from + Math.min(p.length, to - edges[i] - p.from), at: p.start })))
    .filter((s) => s.to - s.from > 0.04 && s.at < high && s.at + s.to - s.from > low)
    .sort((a, b) => a.at - b.at);
  const seen = m.args.look === false ? [] : await seeShots(video, list.slice(0, MOST_SEEN), normalizeFrame(job.videoFrame));
  const moved = Boolean(mainKeys(job.videoTransform)) || isMoved(mainTransform(job.videoTransform));
  const split = list.flatMap((s, i) => (seen[i]?.split ? [{ from: r2(s.at), to: r2(s.at + s.to - s.from) }] : []));
  return {
    shots: list.map((s, i) => ({ shot: i + 1, start: Math.round(s.at * 1000) / 1000, end: Math.round((s.at + s.to - s.from) * 1000) / 1000, ...seen[i] })),
    ...(split.length && { splitScreen: split, splitNote: 'Two pictures, one over the other. Captions just over the seam, near the upper person: dhvani_app_captions {action: "look", spans: splitScreen, look: that shot\'s split.captionLook}.' }),
    ...(list.length > MOST_SEEN && m.args.look !== false && { note: `Only the first ${MOST_SEEN} shots were looked at; ask for the rest with from and to.` }),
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
  const job = await m.open(m.projectFor(m.args.projectId));
  if (action === 'remove') {
    if (!reactionClips(job.syncEdits ?? {}).length) return { laid: [], note: 'None were laid.' };
    m.live().handleSyncEditsChange(withReactions(job.syncEdits ?? {}, []), `${m.client}: take the laughter off`);
    return { laid: [] };
  }
  if (action !== 'read' && action !== 'lay') throw new Error('action is read, lay or remove.');
  if (action === 'lay' && (!job.syncBank || !job.syncBaseReport)) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
  for (let n = 0; n < 240 && !m.now(job.id)?.audioBuffer; n++) await new Promise((done) => setTimeout(done, 250));
  const audio = m.now(job.id)?.audioBuffer;
  const levels = audio && (await levelsOf(audio));
  if (!levels) throw new Error('The original\'s sound could not be read here.');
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
