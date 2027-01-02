/*
 * The second half of what AI apps can do in the open app (App.tsx
 * runAiCommand has the first): V1's pieces and effects, the sound settings,
 * Fit to Fill, takes, renders, nested timelines, cutting by words, Story, My
 * style, Memory, Say it, the voice changer, grammar, the transcript as a file,
 * what was learned, ClickUp and the archive.
 *
 * Each command uses the same functions as the app's own buttons, and what it
 * changes is one step of Undo with the AI app's name on it.
 */

import { ownSize, playFile } from './playFile.ts';
import type { BatchJob } from '../types';
import { readDuration, readInsertAudio } from '../components/VideoInsertLane';
import { readMedia } from '../components/MediaBin';
import { exportCatalog } from '../components/useAppMemory';
import { changeSettings, soundFrom } from '../components/voiceChanger/settings';
import { RUN_KEY } from './projectHistory';
import { changeStrip, fadePiece, openFillers, openPauses, pieceEdit, scriptCut, scriptCutState, v1EffectsState, v1State, withV1Effects, type CutCtx, type PieceOp } from './agentPieces';
import { apiGet, apiGetAudio, apiPutBlob } from './apiClient';
import { CATEGORIES } from '../server/lib/archiveNamer.js';
import { archiveState, newArchive, readArchiveStatus, saveToArchive, withCategory } from './archive';
import { decodeAudioBlobUrl } from './audioService';
import { fillSpot, fitClip, fitSpeed, replaceClip, v1Gaps } from './clipFill';
import { addTakes, dropTake, keepTake, playTake, takesOf } from './clipTakes';
import { addTaskComment, clickupConnected, listClickupTasks, logToClickup, projectClickup, readClickupTask, readTaskComments, readTaskTime, setTaskField, setTaskTimer, type ClickupTask } from './clickup';
import { normalizeCutFx } from './cutFx';
import { isEditOnly } from './editOnly';
import type { ExportMakers } from './exportPlace';
import { checkGrammar } from './grammarCheck';
import { bookOf, ownStyleName } from './ownStyles';
import { checkScript, fetchLearned, forgetLine, learnScript, scriptToTeach, setLearnedUse, settleWord } from './learnedLines';
import { withTakeWords } from './lineVoice';
import { changeMemory, loadMemory, memoryNow, understand, type MemoryItem } from './memory';
import { loadMyStyle, storeMyStyle, styleOf, withTrait, type Style } from './myStyle';
import { nestPicked, openNested, fieldsFor, outerOf, takeApart } from './nested';
import { makeNest } from './nestMake';
import { FORMAT_ROWS, findFormat, formatSummary, hasRow, partsOfSpec, putFormat, rowText, takeOffFormat, withLanguageFonts, withoutRows, type EditFormat, type FormatParts, type RowId } from './formats';
import { cardOf, deleteFormat, findAnyFormat, formatOfProject, loadFormats, putContext, saveFormat, withCard, withLogo, withReady } from './formatStore';
import { READY_FORMATS, aboutReady } from './readyFormats';
import { reactions, shots } from './agentReel';
import { projectName } from './projects';
import { renderState, v1Ready, type V1Parts, type V1Render } from './rendered';
import { readStick, stickV1Mask } from './agentFollow';
import { makeClipRender, makeV1Render } from './renderMake';
import { applySay, askSayIt, keepDraft, quickSay, sayBase, type QuickSay } from './sayIt';
import { scriptLinesOf } from './scriptCuts';
import { STORY_START, addStory, applyPlaces, aspectOf, discardStory, dropPart, keepStory, lastTextChoice, openStory, partNow, partRoom, placeTexts, resizePart, settleOffer, startSeconds, superText, versionsOf, type StoryOptions, type VideoStory } from './story';
import { measureText } from './storyApi';
import { readUnder } from './pictureRead';
import { roomOf } from './roomListen';
import { runStory, storyCost, withSeen, type Footage } from './storyRun';
import { SUPER_LOOKS } from './superLooks';
import { speakerOf } from './speakers';
import type { SyncEdits } from './syncEditModel';
import { syncedSegments } from './syncService';
import { lineCuesOf, wordsOnTimeline } from './voiceWords';
import { TEXT_INS } from './textOverlay';
import { timecodeFps } from './timecode';
import { kindOf } from './timelineMedia';
import { addTimeline, freeName, removeTimeline, renameTimeline, switchTimeline, timelinesOf } from './timelines';
import { describeTimingProblem, transcriptFileName, transcriptParagraphs, transcriptSrt } from './transcriptExport';
import { v1SourceTime } from './v1Fx';
import type { ArrangeHow } from './v1Arrange';
import { runsEnd, sourceAt, type TimeMap } from './v1Runs';
import { makeReversed } from './videoAnalyse';
import { insertFrom, insertLength, insertSpeed, insertTrack, mainKeys, mainTransform, mediaKey, normalizeVideoMix, turnedClip, videoTimelineEnd, type MediaItem, type VideoInsert } from './videoEdit';
import { cropSize, type FrameRatio } from './videoFrame';
import { aspectOfJob } from './pictureAspect';
import type { ChangeVideoInserts, VideoInsertAudio } from './videoInsertAudio';
import { normalizeLooks } from './videoLooks';
import { VOICE_CHANGER_MODELS, voiceChangeCredits, voiceLines, type LineProgress, type SpeakerVoices, type VoiceChangeSettings, type VoiceLine } from './voiceChangeService';
import { VOICE_EFFECTS, type VoiceEffect } from './voiceEffects';
import { afterTime, cutEverything, moveAfter } from './wholeTimeline';

/** The handlers of the project now open: read again after every wait. */
export interface AiMoreLive {
  handleArrangeV1: (map: TimeMap, how: ArrangeHow, label: string) => void;
  handleWholeEdit: (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string) => void;
  handleVideoInsertsChange: ChangeVideoInserts;
  handleSyncEditsChange: (edits: SyncEdits, label?: string) => void;
  handleVoiceChangerRun: (
    what: { voices: SpeakerVoices; settings: VoiceChangeSettings } | { effect: VoiceEffect },
    run: { keys: string[]; onLine: (key: string, progress: LineProgress) => void; signal: AbortSignal; step?: { label: string; key: string } }
  ) => Promise<{ changed: number; error: string | null }>;
  handleVoiceChangerBack: (keys: string[], step?: { label: string; key?: string }) => void;
  handleVoiceChangerKeep: (keys: string[], step?: { label: string; key?: string }) => void;
  fileMakers: ExportMakers;
  availableVoices: { voice_id: string; name: string }[];
  /** Reads the account's voices again: one made or added elsewhere is not in the list yet. */
  refreshVoices: () => Promise<void>;
  memoryKeep: (item: Omit<MemoryItem, 'id' | 'on' | 'at'>, replaces?: string[]) => Promise<MemoryItem>;
  memoryAbout: { language: string; people: string[] };
  memoryStyle: (tall: boolean) => Style;
}

/** What a command gets from the app. */
export interface AiMore {
  args: Record<string, unknown>;
  client: string;
  projectFor: (projectId: unknown) => BatchJob;
  /** The project as it is now. */
  now: (id: string) => BatchJob | undefined;
  /** Opens it on screen and waits until its handlers work on it. */
  open: (job: BatchJob) => Promise<BatchJob>;
  update: (id: string, change: (job: BatchJob) => Partial<BatchJob>, step?: { label?: string; key?: string }) => void;
  /** Without a step of Undo. */
  save: (id: string, fields: Partial<BatchJob>) => void;
  task: (jobId: string, kind: string, work: () => Promise<unknown>) => void;
  buffers: (more: Record<string, AudioBuffer>) => void;
  bufferOf: (file: string) => AudioBuffer | undefined;
  limitOf: (job: BatchJob) => number;
  videoOf: (job: BatchJob) => Promise<Blob | null>;
  /** A file as a new project, opened. */
  addFile: (file: File, language: string) => Promise<BatchJob>;
  /** The same for a ClickUp task's video, with its archive name and language. */
  addTaskVideo: (file: File, task: ClickupTask) => Promise<BatchJob>;
  languageOf: (job: BatchJob) => string;
  pauseOf: () => number;
  editLines: (projectId: string, edits: { line: number; text: string }[]) => Promise<unknown>;
  live: () => AiMoreLive;
}

const STATUS = 'Ask dhvani_app_project_status until task.state is done.';
/** The project once a change made on it is in: a change shows with the next render, and what is read before that is the old one. */
const settled = async (m: AiMore, was: BatchJob): Promise<BatchJob> => {
  for (let n = 0; n < 60 && m.now(was.id) === was; n++) await new Promise((done) => setTimeout(done, 25));
  return m.now(was.id) ?? was;
};
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const never = () => new AbortController().signal;
const r2 = (v: number) => Math.round(v * 100) / 100;

const lengths = new Map<string, { size: number; seconds: number }>();
/** The project's own video: its file and how long it is. */
const videoFor = async (m: AiMore, job: BatchJob) => {
  const video = await m.videoOf(job);
  if (!video) throw new Error('This project has no video. Add one with dhvani_app_add_video.');
  const known = lengths.get(job.id);
  if (known?.size === video.size) return { video, source: known.seconds };
  const seconds = await readDuration(video as File, never());
  if (!(seconds > 0)) throw new Error('The project\'s video could not be read here.');
  lengths.set(job.id, { size: video.size, seconds });
  return { video, source: seconds };
};
const lengthOf = (m: AiMore, job: BatchJob, source: number) => Math.max(source, m.limitOf(job), runsEnd(job.videoRuns ?? []));
const firstOf = (m: AiMore, job: BatchJob) => `${m.languageOf(job)} dub`;
const step = (m: AiMore, label: string) => ({ label: `${m.client}: ${label}`, key: `ai-${label.replace(/\W+/g, '-')}-${Date.now()}` });
const fileFrom = async (offer: unknown): Promise<File> => {
  const { token, name } = offer as { token: string; name: string };
  const data = await apiGetAudio(`/agent/app/media/${encodeURIComponent(token)}`);
  return new File([data], name, { type: data.type || '' });
};
/** The file a command names: brought in with filePath, or in the Media bin already. */
const givenFile = async (m: AiMore, job: BatchJob): Promise<File> => {
  if (m.args.file) return fileFrom(m.args.file);
  const item = (job.videoMedia ?? []).find((x) => x.id === m.args.mediaId);
  if (!item) throw new Error('Give filePath, or mediaId of a file in the Media bin (dhvani_app_clips lists them).');
  return item.file;
};
const clipIn = (job: BatchJob, id: unknown): VideoInsert => {
  const clip = (job.videoInserts ?? []).find((c) => c.id === id);
  if (!clip) throw new Error(`No clip ${String(id ?? '')}; dhvani_app_clips lists them.`);
  return clip;
};
const unlocked = (job: BatchJob, clip: VideoInsert) => {
  if (job.videoTracks?.locked?.includes(insertTrack(clip))) throw new Error(`V${insertTrack(clip)} is locked: unlock it first (dhvani_app_video_tracks).`);
  return clip;
};
/** `next` in the place of `old` (or added), its sound read and put with it. */
const putClip = async (m: AiMore, jobId: string, old: VideoInsert | null, next: VideoInsert) => {
  const audio = next.still ? null : await readInsertAudio(next, never()).catch(() => null);
  const job = m.now(jobId);
  if (!job) throw new Error('The project was closed meanwhile.');
  const clips = job.videoInserts ?? [];
  if (old && clips.find((c) => c.id === old.id) !== old) throw new Error('The clip was changed in the app meanwhile. Read the clips and try again.');
  const list = old ? clips.map((c) => (c === old ? next : c)) : [...clips, next];
  m.live().handleVideoInsertsChange(list, videoTimelineEnd(list, m.limitOf(job)), audio ? [audio] : [], { linked: true });
  return { clipId: next.id, file: next.file.name, start: next.start, end: r2(next.start + insertLength(next)), track: insertTrack(next), ...(insertSpeed(next) !== 1 && { speed: r2(insertSpeed(next)) }) };
};

/* ---------- the timeline ---------- */

const v1Pieces = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  let job = m.projectFor(m.args.projectId);
  const { source } = await videoFor(m, job);
  if (action === 'read') return v1State(job, source);
  job = await m.open(job);
  const link = !job.captionLinkOff;
  const length = lengthOf(m, job, source);
  if (action === 'cut_all') {
    const at = num(m.args.at);
    if (at === undefined) throw new Error('Give at, in seconds.');
    const { updates, cut } = cutEverything(job, at, { source, length }, link);
    if (!cut) throw new Error(`Nothing on any track runs through ${at} s, so there is nothing to cut.`);
    m.live().handleWholeEdit(() => ({ updates }), `${m.client}: cut every track`);
    return { cut, at };
  }
  if (action === 'move_after') {
    const [at, by] = [num(m.args.at), num(m.args.by)];
    if (at === undefined || by === undefined) throw new Error('Give at (from there on) and by (seconds, minus for earlier).');
    const after = afterTime(job, at, { source });
    if (!after) throw new Error(`Nothing starts after ${at} s. Cut there first (cut_all).`);
    const moved = moveAfter(job, after, by, { source, length });
    if (!moved) throw new Error('It cannot go that way: what stays is right before it.');
    m.live().handleWholeEdit(() => ({ updates: moved.updates }), `${m.client}: move everything after`);
    return { from: after.at, moved: moved.by, ...(Math.abs(moved.by - by) > 0.01 && { note: 'Only this far: it met what stays.' }) };
  }
  if (action === 'fade') {
    const videoTransform = fadePiece(job, source, m.args as Parameters<typeof fadePiece>[2]);
    m.update(job.id, () => ({ videoTransform }), step(m, 'V1 fade'));
    return v1State({ ...job, videoTransform }, source);
  }
  const was = m.now(job.id) ?? job;
  const made = pieceEdit(job, source, { ...(m.args as object), op: action } as PieceOp);
  if ('runs' in made) m.update(job.id, () => ({ videoRuns: made.runs }), step(m, made.label));
  else m.live().handleArrangeV1(made.map, { source, length, link, ...(made.edge && { edge: made.edge, ripple: made.ripple }) }, `${m.client}: ${made.label}`);
  const now = await settled(m, was);
  return { ...v1State(now, source), ...(!('runs' in made) && link && { note: 'The dub, captions and texts over V1 went along (Link is on).' }) };
};

const v1Effects = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const sticking = m.args.stickMask as { maskId?: unknown; stick?: unknown } | undefined;
  if (!m.args.set && m.args.clear !== true && !sticking) return { effects: v1EffectsState(job.videoTransform) };
  const { video, source } = await videoFor(m, job);
  if (sticking) {
    const videoTransform = await stickV1Mask(job, video as File, lengthOf(m, job, source), String(sticking.maskId ?? ''), readStick(sticking.stick));
    m.update(job.id, () => ({ videoTransform }), step(m, 'V1 mask'));
    return { effects: v1EffectsState(videoTransform) };
  }
  const span = { start: num(m.args.start) ?? 0, end: num(m.args.end) ?? lengthOf(m, job, source) };
  const videoTransform = withV1Effects(job.videoTransform, span, (m.args.set as Record<string, unknown>) ?? {}, m.args.clear === true);
  m.update(job.id, () => ({ videoTransform }), step(m, 'V1 effects'));
  return { effects: v1EffectsState(videoTransform) };
};

const sound = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const shown = (raw: BatchJob['videoMix'], list = job.syncAudioTracks) => {
    const { sound: tracks, master, original, originalDb, buses } = normalizeVideoMix(raw);
    return {
      tracks: tracks ?? {},
      ...(buses && { buses }),
      ...(list?.length && { soundTracks: list.map(({ id, name, gainDb, bus, sound: own, line }) => ({ id, name, gainDb, goesTo: bus === 'dub' ? 'dub' : (buses?.find((b) => b.id === bus)?.name ?? 'music'), ...(own && { sound: own }), ...(line && { line }) })) }),
      master: master ?? {}, original: { heard: original, db: originalDb }, note: 'Only what is listed is on; everything else is off and touches no sample.' };
  };
  const strip = str(m.args.track);
  if (m.args.matchRoom) {
    const open = await m.open(job);
    const own = open.syncAudioTracks?.find((t) => t.id === strip || t.name === strip);
    const bus = normalizeVideoMix(open.videoMix).buses?.find((b) => b.id === strip || b.name === strip);
    const of = own ? `track:${own.id}` : (bus?.id ?? (strip || 'dub'));
    if (of === 'original' || of === 'music' || of === 'master') throw new Error('Match the room is for a voice: the dub, a sound track with a voice on it, or a bus of them.');
    const heard = await roomOf(open, of, num(m.args.near) ?? null, m.bufferOf);
    if (!heard) throw new Error('There is too little speech to go by, in the original or in this strip.');
    if (!heard.room) return { matched: false, note: 'They sound alike already: nothing was set.' };
    const quiet = normalizeVideoMix(open.videoMix).original || heard.sure < 0.4;
    const room = { ...heard.room, heard: num(m.args.near) === undefined ? 'The whole video' : 'Round a moment', ...(quiet && heard.room.air && { airBy: 0 }) };
    const now = m.now(job.id) ?? open;
    const mix = normalizeVideoMix(now.videoMix);
    if (own) m.update(job.id, (j) => ({ syncAudioTracks: (j.syncAudioTracks ?? []).map((t) => (t.id === own.id ? { ...t, sound: { ...t.sound, room } } : t)) }), step(m, 'match the room'));
    else m.update(job.id, () => ({ videoMix: { ...mix, sound: { ...mix.sound, [of]: { ...mix.sound?.[of as 'dub'], room } } } }), step(m, 'match the room'));
    return { matched: true, room, ringsSeconds: heard.ring, ...(heard.sure < 0.4 && { note: 'There is music or noise under the original voice, so the room is a guess: ask the user to listen.' }) };
  }
  if (!m.args.set) return shown(job.videoMix);
  const changed = changeStrip(job.videoMix, job.syncAudioTracks, strip, m.args.set as Record<string, unknown>);
  m.update(job.id, () => changed, step(m, 'sound'));
  return shown(changed.videoMix, changed.syncAudioTracks);
};

const fillClip = async (m: AiMore) => {
  const job = await m.open(m.projectFor(m.args.projectId));
  const file = await givenFile(m, job);
  if (kindOf(file) !== 'video') throw new Error('Fit to Fill and Replace take a video.');
  const duration = await readDuration(file, never());
  if (!(duration > 0)) throw new Error(`${file.name} could not be read as a video here.`);
  const limit = m.limitOf(job);
  const from = Math.max(0, Math.min(duration - 0.1, num(m.args.from) ?? 0));
  const clips = job.videoInserts ?? [];
  if (m.args.clipId) unlocked(job, clipIn(job, m.args.clipId));
  const spot = fillSpot(clips, str(m.args.clipId) || null, num(m.args.at) ?? 0, limit, { locked: job.videoTracks?.locked, gaps: v1Gaps(job.videoRuns) });
  if (!spot) throw new Error('Give clipId (the clip whose place it takes), or at: a moment inside a gap between two clips or two pieces of V1.');
  if (m.args.mode === 'replace') {
    if (!spot.clip) throw new Error('Replace needs clipId: the clip to replace.');
    return putClip(m, job.id, spot.clip, replaceClip(spot.clip, crypto.randomUUID(), file, duration, from, limit));
  }
  const to = Math.min(duration, num(m.args.to) ?? duration);
  if (to - from < 0.1) throw new Error('to has to be after from.');
  const fresh = fitClip(crypto.randomUUID(), file, duration, from, to, spot);
  if (!fresh) throw new Error(`That would play at ${Math.round(fitSpeed(from, to, spot).speed * 100)} %; a clip plays at 25 to 400 %. Give a ${fitSpeed(from, to, spot).speed > 4 ? 'shorter' : 'longer'} stretch (from, to).`);
  return putClip(m, job.id, spot.clip, fresh);
};

const clipTakes = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  let job = m.projectFor(m.args.projectId);
  const state = (clip: VideoInsert) => {
    const takes = takesOf(clip);
    return { clipId: clip.id, takes: (takes?.list ?? []).map((t, n) => ({ take: n + 1, file: t.file.name, from: t.from, ...(takes!.at === n && { plays: true }) })) };
  };
  if (action === 'read') return state(clipIn(job, m.args.clipId));
  job = await m.open(job);
  const clip = unlocked(job, clipIn(job, m.args.clipId));
  const limit = m.limitOf(job);
  const save = (next: VideoInsert) => {
    m.live().handleVideoInsertsChange((job.videoInserts ?? []).map((c) => (c.id === clip.id ? next : c)), limit, undefined, { linked: true });
    return state(next);
  };
  const n = Number(m.args.take) - 1;
  if (action === 'add') {
    if (clip.still === 'blur' || clip.still === 'solid') throw new Error('A colour or a blur box has no takes.');
    const file = await givenFile(m, job);
    const image = kindOf(file) === 'image';
    const duration = image ? 0 : await readDuration(file, never());
    if (!image && !(duration > 0)) throw new Error(`${file.name} could not be read here.`);
    const was = takesOf(clip)?.list.length ?? 1;
    const added = addTakes(clip, [{ file, duration, from: image ? 0 : Math.max(0, Math.min(duration - 0.1, num(m.args.from) ?? 0)), ...(image && { still: 'image' as const }) }]);
    if ((takesOf(added)?.list.length ?? 0) <= was) throw new Error('This clip has all the takes it can keep (12).');
    if (m.args.play !== true) return save(added);
    const next = playTake(added, was, crypto.randomUUID(), limit)!;
    return { ...(await putClip(m, job.id, clip, next)), ...state(next) };
  }
  if (action === 'play') {
    const next = playTake(clip, n, crypto.randomUUID(), limit);
    if (!next) throw new Error('No such take; action read lists them.');
    return { ...(await putClip(m, job.id, clip, next)), ...state(next) };
  }
  if (action === 'drop') {
    const next = dropTake(clip, n);
    if (next === clip) throw new Error('No such take, or it is the one that plays: play another first.');
    return save(next);
  }
  if (action === 'keep') return save(keepTake(clip));
  throw new Error('action is read, add, play, drop or keep.');
};

const reverseClip = async (m: AiMore) => {
  const job = await m.open(m.projectFor(m.args.projectId));
  const clip = unlocked(job, clipIn(job, m.args.clipId));
  if (clip.still || clip.freeze) throw new Error('A still or a freeze frame does not play, so it cannot play backwards.');
  m.task(job.id, 'turning a clip round', async () => {
    const back = clip.reversed ? [...(job.videoMedia ?? []), ...(job.videoInserts ?? [])].find((x) => mediaKey(x.file) === clip.reversed!.of)?.file : undefined;
    let next: VideoInsert;
    let media: MediaItem | null = null;
    if (back) next = turnedClip(clip, { back, duration: await readDuration(back, never()) });
    else {
      const from = insertFrom(clip);
      const to = from + insertLength(clip) * insertSpeed(clip);
      const whole = clip.duration <= 60;
      const made = await makeReversed(clip.file, whole ? 0 : Math.max(0, from - 5), whole ? clip.duration : Math.min(clip.duration, to + 5));
      next = turnedClip(clip, { ...made, duration: (await readDuration(made.file, never())) || made.to - made.from });
      // Its own file stays in the Media bin, to turn it back.
      if (!(job.videoMedia ?? []).some((x) => mediaKey(x.file) === mediaKey(clip.file))) media = { id: crypto.randomUUID(), kind: 'video', ...(await readMedia(clip.file, 'video')), file: clip.file } as MediaItem;
    }
    await m.open(job);
    const put = await putClip(m, job.id, clip, { ...next, id: crypto.randomUUID() });
    if (media) m.save(job.id, { videoMedia: [...(m.now(job.id)?.videoMedia ?? []), media] });
    return { ...put, backwards: Boolean(next.reversed) };
  });
  return { started: true, next: STATUS };
};

const renderInPlace = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  const v1Of = (job: BatchJob) => {
    const t = mainTransform(job.videoTransform);
    const parts: V1Parts = { looks: normalizeLooks(job.videoLooks), fx: t.fx, cutFx: normalizeCutFx(job.videoCutFx), source: (at) => sourceAt(job.videoRuns, v1SourceTime(t.fx, at).t) };
    return { t, parts };
  };
  let job = m.projectFor(m.args.projectId);
  if (action === 'read') {
    const { t, parts } = v1Of(job);
    const good = v1Ready(t.rendered, parts);
    return {
      clips: (job.videoInserts ?? []).filter((c) => c.rendered).map((c) => ({ clipId: c.id, file: c.file.name, state: renderState(c) })),
      v1: (t.rendered ?? []).map((r) => ({ start: r.start, end: r.end, state: good.includes(r) ? 'ready' : 'old' })),
      note: 'Only the preview plays a render: the MP4 and DaVinci are always made from the original.',
    };
  }
  job = await m.open(job);
  const saveV1 = (next: V1Render | null, gone?: { start: number; end: number }) =>
    m.update(
      job.id,
      (j) => {
        const { t, parts } = v1Of(j);
        const keys = mainKeys(j.videoTransform);
        const { rendered: _r, ...own } = t;
        const rest = v1Ready(t.rendered, parts).filter((r) => !(next && r.end > next.start + 0.01 && r.start < next.end - 0.01) && !(gone && r.end > gone.start + 0.01 && r.start < gone.end - 0.01));
        const rendered = [...rest, ...(next ? [next] : [])];
        return { videoTransform: { ...own, ...(rendered.length && { rendered }), ...(keys && { keys }) } };
      },
      step(m, 'render in place')
    );
  const saveClip = (id: string, change: (c: VideoInsert) => VideoInsert) => {
    const now = m.now(job.id)!;
    m.live().handleVideoInsertsChange((now.videoInserts ?? []).map((c) => (c.id === id ? change(c) : c)), m.limitOf(now), undefined, { linked: true });
  };
  const span = () => {
    const [start, end] = [num(m.args.start), num(m.args.end)];
    if (start === undefined || end === undefined || !(end > start)) throw new Error('Give clipId, or start and end of a stretch of V1.');
    return { start, end };
  };
  if (action === 'off') {
    if (m.args.clipId) saveClip(clipIn(job, m.args.clipId).id, ({ rendered: _r, ...rest }) => rest);
    else saveV1(null, span());
    return { off: true };
  }
  if (action !== 'render') throw new Error('action is read, render or off.');
  if (m.args.clipId) {
    const clip = clipIn(job, m.args.clipId);
    m.task(job.id, 'rendering a clip in place', async () => {
      const rendered = await makeClipRender(clip, { signal: never(), onProgress: () => {} });
      await m.open(job);
      if (!(m.now(job.id)?.videoInserts ?? []).some((c) => c.id === clip.id)) throw new Error('The clip was taken off while it was rendered.');
      saveClip(clip.id, (c) => ({ ...c, rendered }));
      return { clipId: clip.id, rendered: true };
    });
  } else {
    const at = span();
    const { video } = await videoFor(m, job);
    const { t, parts } = v1Of(job);
    m.task(job.id, 'rendering V1 in place', async () => {
      const made = await makeV1Render(video, job.file?.name ?? 'video.mp4', at.start, at.end, { ...parts, runs: job.videoRuns ?? null, transform: t }, { signal: never(), onProgress: () => {} });
      const now = m.now(job.id);
      if (!now || !v1Ready([made], v1Of(now).parts).length) throw new Error('V1 was changed while it was rendered: render it again.');
      saveV1(made);
      return { ...at, rendered: true };
    });
  }
  return { started: true, next: STATUS };
};

const timelines = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  let job = m.projectFor(m.args.projectId);
  const first = firstOf(m, job);
  const state = (j: BatchJob) => {
    const { current, list } = timelinesOf(j, first);
    return { open: current, timelines: list.map((t) => ({ id: t.id, name: t.name, ...(t.id === current && { open: true }), ...(t.nest && { nested: true }), ...(t.story && { story: t.story.kept ? 'kept' : 'draft' }) })), nestedClips: (j.videoInserts ?? []).filter((c) => c.nest).map((c) => ({ clipId: c.id, timeline: c.nest!.id, start: c.start })) };
  };
  if (action === 'read') return state(job);
  job = await m.open(job);
  const { current, list } = timelinesOf(job, first);
  const change = async (fn: (j: BatchJob) => Partial<BatchJob>, label: string) => {
    const was = m.now(job.id) ?? job;
    m.update(job.id, fn, step(m, label));
    return state(await settled(m, was));
  };
  const name = str(m.args.name).slice(0, 60);
  const named = (base: string) => (list.some((t) => t.name === base) ? freeName(list, base) : base);
  if (action === 'switch') {
    if (!list.some((t) => t.id === m.args.timelineId)) throw new Error('No such timeline; action read lists them.');
    return change((j) => switchTimeline(j, first, String(m.args.timelineId)), 'open a timeline');
  }
  if (action === 'new' || action === 'duplicate') {
    const copy = action === 'duplicate';
    const base = name || (copy ? list.find((t) => t.id === current)!.name : 'Timeline');
    return change((j) => addTimeline(j, first, { id: crypto.randomUUID(), name: name ? named(base) : freeName(list, base), copy }), copy ? 'duplicate the timeline' : 'new timeline');
  }
  if (action === 'rename') {
    if (!name) throw new Error('Give name.');
    return change((j) => renameTimeline(j, first, str(m.args.timelineId) || current, name), 'rename a timeline');
  }
  if (action === 'delete') {
    if (list.length < 2) throw new Error('The only timeline stays.');
    if (m.args.timelineId !== current) throw new Error('Only the open timeline is deleted: switch to it first, and give its timelineId.');
    return change((j) => removeTimeline(j, first), 'delete a timeline');
  }
  if (action === 'open_nested') {
    if (!clipIn(job, m.args.clipId).nest) throw new Error('That clip is not a nested timeline.');
    return change((j) => openNested(j, first, String(m.args.clipId)), 'open the nested timeline');
  }
  if (action === 'back') {
    const outer = outerOf(job);
    if (!outer) throw new Error('The open timeline is not a nested one.');
    return change((j) => switchTimeline(j, first, outer.id), `back to ${outer.name}`);
  }
  if (action === 'take_apart') {
    unlocked(job, clipIn(job, m.args.clipId));
    const apart = takeApart(job, String(m.args.clipId), m.limitOf(job), () => crypto.randomUUID());
    if (!apart) throw new Error('It is not a nested timeline, or its timeline is not in the project any more.');
    return change(() => apart, 'take the timeline apart');
  }
  if (action === 'nest') {
    const clipIds = new Set((Array.isArray(m.args.clipIds) ? m.args.clipIds : []).map(String));
    const textIds = new Set((Array.isArray(m.args.textIds) ? m.args.textIds : []).map(String));
    clipIds.forEach((id) => unlocked(job, clipIn(job, id)));
    for (const id of textIds) if (!(job.videoTexts ?? []).some((t) => t.id === id)) throw new Error(`No text ${id}.`);
    const fields = fieldsFor(job, clipIds, textIds);
    if (!fields) throw new Error('Give clipIds and textIds to put on a timeline of their own.');
    const called = named(name || 'Intro');
    const ratio = (job.videoFrame?.ratio ?? 'source') as FrameRatio;
    const video = await m.videoOf(job);
    const own = video ? await sizeOf(video).catch(() => null) : null;
    m.task(job.id, 'making a nested timeline', async () => {
      const files = Object.fromEntries((job.syncAudioFiles ?? []).map((f) => [f.id, f]));
      const load = async (id: string) => {
        const ready = m.bufferOf(id);
        const record = job.syncAudioFiles?.find((f) => f.id === id);
        if (ready || !record) return ready ?? null;
        const url = URL.createObjectURL(record.blob);
        return decodeAudioBlobUrl(url).finally(() => URL.revokeObjectURL(url));
      };
      const { audio, ...made } = await makeNest(fields, called, { size: cropSize(own ?? { width: 1920, height: 1080 }, ratio), fps: timecodeFps(), files, load }, { signal: never(), onProgress: () => {} });
      const read = await readMedia(made.file, 'video').catch(() => null);
      const now = m.now(job.id);
      if (!now || timelinesOf(now, first).current !== current || JSON.stringify(fieldsFor(now, clipIds, textIds)) !== JSON.stringify(fields)) throw new Error('What was to be nested was changed meanwhile. Nothing was changed; try again.');
      const clipId = crypto.randomUUID();
      const media = { id: crypto.randomUUID(), kind: 'video' as const, duration: made.end - made.start, ...read, file: made.file, name: called };
      if (audio) m.buffers({ [clipId]: audio.buffer });
      m.update(job.id, (j) => nestPicked(j, first, m.limitOf(j), { id: crypto.randomUUID(), name: called, clipId, clipIds, textIds, made: { ...made, media } }), step(m, `new timeline ${called}`));
      return { clipId, name: called };
    });
    return { started: true, next: STATUS };
  }
  throw new Error('action is read, switch, new, duplicate, rename, delete, nest, open_nested, back or take_apart.');
};
const sizeOf = (file: Blob) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(playFile(file));
    const end = (then: () => void) => {
      v.onloadedmetadata = v.onerror = null;
      then();
      v.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
    v.preload = 'metadata';
    v.onloadedmetadata = () => end(() => (v.videoWidth ? resolve(ownSize(file, { width: v.videoWidth, height: v.videoHeight })) : reject(new Error('The video has no picture.'))));
    v.onerror = () => end(() => reject(new Error('The video could not be read.')));
    v.src = url;
  });

/* ---------- cutting by words ---------- */

/** The dub's words where they are heard, by cue, as the captions have them. */
export const dubWordsOf = (job: BatchJob) => {
  const units = job.syncReport?.units;
  if (!job.syncBank || !units) return null;
  const { sampleRate } = job.syncBank;
  const lines = lineCuesOf(job.syncBank, units, job.segments);
  const words = wordsOnTimeline(lines, withTakeWords(job.voiceWords, lines, units, job.syncTakes, sampleRate), job.syncEdits, sampleRate, job.syncTakes);
  return words.size ? words : null;
};

const scriptCuts = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  if (!job.segments?.length) throw new Error('This project has no transcript. Transcribe it first.');
  const { source } = await videoFor(m, job);
  const dubbed = Boolean(job.syncBank && job.syncReport) && !isEditOnly(job);
  const voice = m.args.voice === 'dub' ? 'dub' : 'original';
  if (voice === 'dub' && !dubbed) throw new Error('This project has no dub: use voice original.');
  const ctx: CutCtx = {
    lines: scriptLinesOf(job.segments, {
      ...(dubbed && { dubWords: dubWordsOf(job), synced: syncedSegments(job.segments, job.syncReport!) }),
      speakers: new Set(job.segments.map(speakerOf)).size > 1,
      runs: job.videoRuns,
    }),
    trim: job.videoTrim,
    length: lengthOf(m, job, source),
    dubbed,
    language: job.detectedLanguage || job.sourceLanguage || '',
    fps: timecodeFps(),
  };
  const action = str(m.args.action) || 'read';
  const min = Math.max(0.2, num(m.args.min) ?? 0.8);
  const keep = Math.max(0, num(m.args.keep) ?? 0.2);
  if (action === 'read') {
    const pauses = openPauses(ctx, voice, min, keep);
    return {
      ...scriptCutState(ctx, voice, num(m.args.from) ?? 1, num(m.args.to) ?? 0),
      pauses: { count: pauses.length, seconds: r2(pauses.reduce((n, p) => n + p.end - p.start, 0)), longerThan: min },
      fillers: openFillers(ctx),
    };
  }
  const { trim, cut } = scriptCut(ctx, voice, { ...m.args, action, min, keep });
  m.update(job.id, () => ({ videoTrim: trim }), step(m, 'cut by words'));
  if (cut < 0) return { putBackSeconds: -cut };
  return { cutSeconds: cut, note: 'Cut out of the MP4 and DaVinci; the timeline keeps it, so put_back brings it back.', ...(dubbed && { dub: 'The dub at those moments goes with it.' }) };
};

/* ---------- Story, My style, Memory, Say it ---------- */

const OPTIONS = {
  words: ['own', 'ai', 'none'],
  shape: ['source', '9:16'],
};
const story = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  let job = m.projectFor(m.args.projectId);
  const video = await m.videoOf(job);
  const size = video ? await sizeOf(video).catch(() => null) : null;
  const sourceAspect = size ? size.width / size.height : 16 / 9;
  const media = (job.videoMedia ?? []).filter((x) => x.kind === 'video' && !x.sub);
  const list: Footage[] = media.map((x) => ({ key: mediaKey(x.file), name: x.name || x.file.name, duration: x.duration, file: x.file }));
  let own: string | null = null;
  if (video) {
    const file = video instanceof File ? video : new File([video], job.file?.name ?? 'video.mp4', { type: video.type || 'video/mp4', lastModified: 0 });
    own = mediaKey(file);
    list.unshift({ key: own, name: file.name, duration: (await videoFor(m, job)).source, file });
  }
  const footage = list.filter((f, i) => list.findIndex((x) => x.key === f.key) === i).slice(0, 26);
  const words = (job.segments ?? []).flatMap((s) => (s.words ?? []).map((w) => ({ text: w.text, start: w.start, end: w.end })));
  const known = own && words.length ? own : null;
  const pickedNames = Array.isArray(m.args.files) ? m.args.files.map(String) : null;
  const out = new Set(job.videoStory?.out ?? []);
  const chosen = pickedNames ? footage.filter((f) => pickedNames.includes(f.name)) : footage.filter((f) => !out.has(f.key));
  const draft = (j: BatchJob) => {
    const open = openStory(j);
    if (!open) return null;
    return {
      timeline: open.slot.name,
      kept: Boolean(open.story.kept),
      versions: versionsOf(j, open.story).map((v) => ({ timelineId: v.id, name: v.name })),
      parts: open.story.parts.flatMap((p) => {
        const at = partNow(p, j.videoInserts ?? []);
        if (!at) return [];
        const room = partRoom(j, p);
        return [{ partId: p.id, role: p.role, why: p.why, start: r2(at.start), end: r2(at.end), heard: p.heard, ...(p.text && { textId: p.text }), ...(p.offer && { offeredWords: p.offer }), canShorten: r2(room.less), canLengthen: r2(room.more) }];
      }),
    };
  };
  const wanted = m.args.options && typeof m.args.options === 'object' ? (m.args.options as Partial<StoryOptions>) : {};
  const options: StoryOptions = { ...STORY_START, ...lastTextChoice(), seconds: startSeconds(chosen.reduce((n, f) => n + f.duration, 0)), ...job.videoStory?.options, ...wanted };
  if (!OPTIONS.words.includes(options.words)) throw new Error(`options.words is ${OPTIONS.words.join(', ')}.`);
  if (!OPTIONS.shape.includes(options.shape)) throw new Error(`options.shape is ${OPTIONS.shape.join(' or ')}.`);
  if (options.look !== 'plain' && !SUPER_LOOKS.some((l) => l.id === options.look)) throw new Error(`options.look is plain, ${SUPER_LOOKS.map((l) => l.id).join(', ')}.`);
  const cost = storyCost(chosen, job.videoStory?.seen, known);
  if (action === 'read')
    return {
      footage: footage.map((f) => ({ name: f.name, seconds: r2(f.duration), used: chosen.includes(f), seen: Boolean(job.videoStory?.seen?.some((x) => x.key === f.key && x.told)) })),
      options,
      designs: ['plain', ...SUPER_LOOKS.map((l) => l.id)],
      cost: { stillsForAi: cost.stills, secondsHeardByElevenLabs: Math.round(cost.hear) },
      draft: draft(job),
    };
  const first = firstOf(m, job);
  const film = openStory(job)?.story;
  const styleFor = (mine: boolean, shape: StoryOptions['shape']): Style => ({ ...(mine ? styleOf(loadMyStyle()) : {}), ...m.live().memoryStyle(aspectOf(shape, sourceAspect) < 1) });
  if (action === 'make' || action === 'another') {
    const again = action === 'another' ? film : null;
    if (action === 'another' && !film) throw new Error('No story is open: make one first.');
    if (!chosen.length) throw new Error('There is no footage: add_media brings videos in, or name them in files as action read does.');
    if (chosen.length && pickedNames && chosen.length < pickedNames.length) throw new Error('Some of those files are not in the project; action read lists the footage.');
    const mine = m.args.useMyStyle !== false && loadMyStyle().some((t) => t.on);
    job = await m.open(job);
    const at = timelinesOf(job, first).current;
    m.task(job.id, 'making a story', async () => {
      const made = await runStory(
        {
          footage: again ? footage.filter((f) => again.files.includes(f.key)) : chosen,
          seen: job.videoStory?.seen,
          known: known ? { key: known, words, language: job.detectedLanguage || job.sourceLanguage || '' } : null,
          listen: m.args.listen !== false,
          options: again ? { ...options, shape: again.shape } : options,
          sourceAspect,
          style: styleFor(mine, again?.shape ?? options.shape),
          versions: again ? versionsOf(job, again).map((v) => v.story!) : [],
          group: again?.group ?? crypto.randomUUID(),
          haveSounds: () => m.now(job.id)?.syncAudioFiles,
          mix: () => m.now(job.id)?.videoMix,
          dubbed: !isEditOnly(job),
        },
        { signal: never(), onWork: () => {}, keep: (files) => m.save(job.id, { videoStory: withSeen(m.now(job.id)?.videoStory, files) as VideoStory }) }
      );
      const now = m.now(job.id);
      if (!now) throw new Error('The project was closed meanwhile.');
      if (timelinesOf(now, first).current !== at) throw new Error('Another timeline was opened meanwhile. What was seen and heard is kept: make it again.');
      m.buffers(made.buffers);
      const before = m.now(job.id) ?? now;
      m.update(
        job.id,
        (j) => addStory(j, first, made.made, { id: crypto.randomUUID(), name: made.name, group: made.group, version: made.version, plan: made.plan, files: made.files.map((f) => f.key), shape: made.shape, mine, look: options.look, sounds: made.sounds }),
        step(m, again ? 'another version of the story' : 'make a story')
      );
      return draft(await settled(m, before));
    });
    return { started: true, cost: { stillsForAi: cost.stills, secondsHeardByElevenLabs: m.args.listen === false ? 0 : Math.round(cost.hear) }, next: `It comes as a draft on a timeline of its own; the other timelines stay. ${STATUS}` };
  }
  if (!film) throw new Error('No story is open. dhvani_app_timelines lists the timelines; switch to the story\'s first.');
  job = await m.open(job);
  const change = async (fn: (j: BatchJob) => Partial<BatchJob> | null, label: string, problem: string) => {
    const was = m.now(job.id) ?? job;
    if (!Object.keys(fn(job) ?? {}).length) throw new Error(problem);
    m.update(job.id, (j) => fn(j) ?? {}, step(m, label));
    return { draft: draft(await settled(m, was)) };
  };
  const partId = str(m.args.partId);
  if (action === 'keep') return change(keepStory, 'keep the story', 'It is kept already.');
  if (action === 'discard') return change((j) => discardStory(j, first), 'discard the story', 'It could not be discarded: there is no timeline to go back to.');
  if (action === 'resize') return change((j) => resizePart(j, partId, num(m.args.by) ?? 0), 'length of a part', 'That part cannot be made that long or short; canShorten and canLengthen say how far.');
  if (action === 'drop') return change((j) => dropPart(j, partId), 'take out a part', 'No such part, or it is the last one.');
  if (action === 'words') {
    const use = m.args.use !== false;
    const part = film.parts.find((p) => p.id === partId);
    if (!part?.offer) throw new Error('That part has no words offered by the AI.');
    const aspect = aspectOf(film.shape, sourceAspect);
    const style = styleFor(film.mine, film.shape);
    const id = crypto.randomUUID();
    const done = await change((j) => settleOffer(j, partId, use, (said, key, at) => superText(id, said, key, at, style, aspect, measureText, film.look)), use ? 'use the AI’s words' : 'leave the AI’s words out', 'That could not be done.');
    if (use && !style.place) {
      const now = m.now(job.id);
      const texts = (now?.videoTexts ?? []).filter((t) => t.id === id);
      const frames = await readUnder(texts, now?.videoInserts ?? [], now?.videoStory?.seen ?? [], aspect, { signal: never() }).catch(() => null);
      if (frames && now) {
        const placed = placeTexts(texts, frames, { auto: openStory(now)?.story.auto, aspect, measure: measureText });
        if (Object.keys(placed.auto).length) m.update(job.id, (j) => applyPlaces(j, placed) ?? {}, step(m, 'find room for the words'));
      }
    }
    return done;
  }
  throw new Error('action is read, make, another, keep, discard, resize, drop or words.');
};

const myStyle = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  const traits = loadMyStyle();
  const state = (list = traits) => ({ traits: list.map(({ id, name, key, label, show, on, from }) => ({ id, preset: name, about: key, label, value: show, on, ...(from && { from }) })) });
  if (action === 'read') return { ...state(), note: 'Learned from the stories the user kept. Used on the next story.' };
  const one = traits.find((t) => t.id === m.args.traitId);
  if (!one) throw new Error('No such trait; action read lists them.');
  if (action !== 'on' && action !== 'off' && action !== 'forget') throw new Error('action is read, on, off or forget.');
  const next = action === 'forget' ? traits.filter((t) => t !== one) : withTrait(traits, one.id, action === 'on');
  storeMyStyle(next);
  return state(next);
};

const memory = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  await loadMemory();
  const state = () => ({ on: memoryNow().on, items: memoryNow().items.map(({ id, area, text, how, scope, on }) => ({ id, area, text, how, scope, on })) });
  if (action === 'read') return state();
  if (action === 'use') {
    if (typeof m.args.on !== 'boolean') throw new Error('Give on: true or false.');
    await changeMemory((now) => ({ ...now, on: m.args.on as boolean }));
    return state();
  }
  if (action === 'tell') {
    const say = str(m.args.say);
    if (!say) throw new Error('Give say: what to remember, in the user\'s own words.');
    const { memoryAbout: about, availableVoices, memoryKeep } = m.live();
    const answer = await understand(
      {
        say,
        language: about.language,
        people: about.people,
        voices: availableVoices.map((v) => ({ id: v.voice_id, name: v.name })),
        exports: exportCatalog(),
        motions: TEXT_INS.map((x) => ({ id: x.id, name: x.label })),
        now: memoryNow().items.map(({ id, text, scope }) => ({ id, text, scope })),
      },
      never()
    );
    if (!answer.entries.length) return { remembered: [], ask: answer.ask || 'Dhvani could not tell what to remember. Say it in other words.' };
    const gone = memoryNow().items.filter((it) => answer.replaces.includes(it.id)).map((it) => it.text);
    const remembered: MemoryItem[] = [];
    for (const [n, { area, text, scope, set }] of answer.entries.entries()) remembered.push(await memoryKeep({ area, text, scope, how: 'told', seen: '', ...(set && { set }) }, n ? [] : answer.replaces));
    return { remembered: remembered.map(({ id, area, text, scope }) => ({ id, area, text, scope })), ...(gone.length && { tookThePlaceOf: gone }), note: 'Tell the user what was remembered, as written here.' };
  }
  const id = String(m.args.itemId ?? '');
  if (!memoryNow().items.some((it) => it.id === id)) throw new Error('No such item; action read lists them.');
  if (action === 'on' || action === 'off') await changeMemory((now) => ({ ...now, items: now.items.map((it) => (it.id === id ? { ...it, on: action === 'on' } : it)) }));
  else if (action === 'forget') await changeMemory((now) => ({ ...now, items: now.items.filter((it) => it.id !== id) }));
  else throw new Error('action is read, tell, on, off, forget or use.');
  return state();
};

/** A format's parts in words, as the Formats window shows them. */
const formatRows = (parts: FormatParts) => Object.fromEntries(FORMAT_ROWS.filter((r) => hasRow(parts, r.id)).map((r) => [r.label, rowText(parts, r.id)]));
const formatShown = (f: EditFormat) => ({
  formatId: f.id,
  name: f.name,
  ...(f.from === 'ready' && { readyMade: 'Comes with Dhvani: use it as it is, or change with a new name saves a copy.' }),
  ...(f.source && { readFrom: f.source }),
  ...(f.uses && { uses: f.uses }),
  has: formatRows(f.parts),
  ...(f.rules && { rules: f.rules }),
  ...((f.parts.title || (f.parts.logo && !f.parts.logo.data) || (f.parts.card && !f.parts.card.file)) && { asksFor: [...(f.parts.title ? ['the title’s words, with each video'] : []), ...(f.parts.logo && !f.parts.logo.data ? ['the logo’s picture (change with filePath)'] : []), ...(f.parts.card && !f.parts.card.file ? ['the end card’s picture or video (change with cardPath)'] : [])] }),
});
const formats = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  const all = await loadFormats();
  const asked = str(m.args.format);
  const one = (): EditFormat => {
    const found = findAnyFormat(all, asked);
    if (!found) throw new Error(`${asked ? `No one format is called “${asked}”` : 'Give format: its name'}. There are: ${withReady(all).map((f) => f.name + (f.uses ? ` (for: ${f.uses})` : '')).join(', ')}. Take one only when exactly one is meant; else ask the user which.`);
    return found;
  };
  const listed = (f: EditFormat) => ({ formatId: f.id, name: f.name, ...(f.uses && { uses: f.uses }), summary: formatSummary(f), ...(f.rules && { rules: f.rules }) });
  if (action === 'read') return asked ? formatShown(one()) : { formats: all.map(listed), readyMade: READY_FORMATS.map((f) => ({ ...listed(f), about: aboutReady(f.id) })) };

  const off = new Set((Array.isArray(m.args.leaveOut) ? m.args.leaveOut : []).filter((id): id is RowId => FORMAT_ROWS.some((r) => r.id === id)));
  const pictured = async (given: FormatParts) => {
    const parts = m.args.file ? await withLogo(given, await fileFrom(m.args.file)) : given;
    return m.args.card ? withCard(parts, await fileFrom(m.args.card)) : parts;
  };
  const free = (name: string, but?: string) => {
    if (!name) throw new Error('Give name: what the format is called.');
    if (all.some((f) => f.id !== but && f.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is a format called “${name}” already. Change that one (action change), or take another name.`);
    return name;
  };
  const keep = async (format: EditFormat) => {
    await saveFormat(format);
    return { saved: formatShown(findFormat(await loadFormats(), format.id) ?? format), note: 'Tell the user what was saved, as written here.' };
  };
  if (action === 'look' || action === 'save') {
    const fromProject = action === 'look' || m.args.fromProject === true;
    const job = fromProject ? m.projectFor(m.args.projectId) : null;
    const read = job ? await formatOfProject(job, m.limitOf(job)) : {};
    const parts = withoutRows(job ? partsOfSpec(m.args.spec, read) : withLanguageFonts(partsOfSpec(m.args.spec, read)), off);
    if (action === 'look') return { project: projectName(job!), has: formatRows(parts), note: 'Nothing is saved yet. Ask the user which of these belong to the format, then save with fromProject true, name, and leaveOut for the rest.' };
    return keep({ id: crypto.randomUUID(), name: free(str(m.args.name)), from: job ? 'project' : 'ai', source: job ? projectName(job) : '', at: Date.now(), uses: str(m.args.uses), parts: await pictured(parts), rules: str(m.args.rules) });
  }
  if (action === 'change') {
    const was = one();
    const name = str(m.args.name);
    const copy = was.from === 'ready';
    if (copy && !name) throw new Error(`“${was.name}” comes with Dhvani and stays as it is. Give name to save a changed copy of it as the user's own.`);
    return keep({ ...was, ...(copy && { id: crypto.randomUUID(), from: 'ai' as const }), name: name ? free(name, was.id) : was.name, at: Date.now(), parts: await pictured(withoutRows(partsOfSpec(m.args.spec, was.parts), off)), rules: typeof m.args.rules === 'string' ? m.args.rules : was.rules, uses: typeof m.args.uses === 'string' ? m.args.uses : was.uses });
  }
  if (action === 'delete') {
    const gone = one();
    if (gone.from === 'ready') throw new Error(`“${gone.name}” comes with Dhvani and cannot be deleted.`);
    await deleteFormat(gone.id);
    return { deleted: gone.name };
  }
  if (action !== 'use' && action !== 'take_off' && action !== 'keep') throw new Error('action is read, look, save, change, use, take_off, keep or delete.');
  const format = action === 'use' ? one() : null;
  const card = format ? await cardOf(format.parts) : null;
  const given = m.projectFor(m.args.projectId);
  const ratio = (given.videoFrame?.ratio ?? 'source') as FrameRatio;
  const video = format && (format.parts.fade || format.parts.card || format.parts.fit) ? await m.videoOf(given) : null;
  const shape = cropSize((video && (await sizeOf(video).catch(() => null))) || { width: 1920, height: 1080 }, ratio);
  const job = await m.open(m.projectFor(m.args.projectId));
  if (job.videoTimelines?.list.some((t) => t.id === job.videoTimelines!.current && t.nest)) throw new Error('A nested timeline is open: go back to the timeline it is in first (dhvani_app_timelines, action back).');
  if (format) {
    const put = putFormat(job, format, putContext(job, format, m.limitOf(job), { title: str(m.args.title), sub: str(m.args.sub), card, aspect: shape.width / shape.height }));
    m.live().handleWholeEdit(() => ({ updates: put.updates, render: put.render }), `${m.client}: format ${format.name}`);
    await settled(m, job);
    return {
      projectId: job.id,
      format: format.name,
      done: put.done,
      needs: put.needs.map((n) => n.text),
      ...(format.rules && { rules: format.rules, note: 'The app did what is in done. The rules are for you: follow them now with the other tools. Ask the user for what is in needs; for the title, use again with title.' }),
      ...(!format.rules && put.needs.length && { note: 'Ask the user for what is in needs; for the title, use again with title.' }),
      undo: 'dhvani_app_undo, or action take_off until it is kept.',
    };
  }
  const on = job.videoFormat;
  if (!on || on.kept) throw new Error('There is no format on this video that is not kept yet.');
  if (action === 'keep') {
    m.update(job.id, (now) => (now.videoFormat ? { videoFormat: { ...now.videoFormat, kept: true } } : {}), step(m, `keep the format ${on.name}`));
    return { kept: on.name };
  }
  const gone = takeOffFormat(job);
  m.live().handleWholeEdit(() => ({ updates: gone.updates, render: gone.render }), `${m.client}: format ${on.name} off`);
  await settled(m, job);
  return { takenOff: on.name, note: 'What was changed by hand since it was put on stays.' };
};

const sayIt = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const texts = job.videoTexts ?? [];
  const base = m.args.textId ? texts.find((t) => t.id === m.args.textId) : null;
  if (m.args.textId && !base) throw new Error(`No text ${String(m.args.textId)}; dhvani_app_project_status lists them.`);
  if (base && (base.comp || base.lottie || base.icon)) throw new Error('That one carries its own movement; change it with dhvani_app_edit_comp or dhvani_app_edit_text.');
  const aspect = await aspectOfJob(job);
  const length = m.limitOf(job);
  const quick = str(m.args.quick);
  if (quick) {
    if (!base) throw new Error('quick needs textId.');
    if (!['slower', 'faster', 'bigger', 'smaller'].includes(quick)) throw new Error('quick is slower, faster, bigger or smaller.');
    const item = quickSay(base, quick as QuickSay, aspect);
    m.update(job.id, (j) => ({ videoTexts: (j.videoTexts ?? []).map((t) => (t.id === base.id ? item : t)) }), step(m, `text ${quick}`));
    return { textId: base.id, done: quick };
  }
  const say = str(m.args.say);
  if (!say) throw new Error('Give say: one sentence on what the text says and does. Words to show go in quotes.');
  const playhead = Math.max(0, num(m.args.at) ?? base?.start ?? 0);
  const start = base ?? sayBase(playhead, length, texts);
  const others = texts.filter((t) => t.id !== start.id && !t.comp && t.text.trim()).sort((a, b) => Math.abs(a.start - start.start) - Math.abs(b.start - start.start));
  const answer = await askSayIt({ say, now: base ?? null, others, before: [], aspect, playhead, length }, never());
  const { item, warn } = applySay(start, answer, say, { length, aspect });
  m.update(job.id, (j) => ({ videoTexts: keepDraft(j.videoTexts ?? [], item, base ?? null) }), step(m, base ? 'text by a sentence' : 'new text by a sentence'));
  return { textId: item.id, text: item.text, start: item.start, end: item.end, does: answer.note, ...(warn && { warning: warn }), note: 'dhvani_app_edit_text changes it further; dhvani_app_undo takes it back.' };
};

/* ---------- voices and words ---------- */

/** What the last voice change by an AI app came to, by project: its credits are settled against the user's limit (mcp/budget.js). */
const lastVoiceRun = new Map<string, { credits: number; changed: number; of: number }>();

const voiceChanger = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  let job = m.projectFor(m.args.projectId);
  if (!job.syncBank || !job.syncBankBlob || !job.syncBaseReport) throw new Error('This project has no synced dub. Run dhvani_app_dub_sync first.');
  const all = voiceLines(job.syncBank, job.syncEdits, job.syncTakes, job.syncBaseReport);
  const asked = Array.isArray(m.args.lines) && m.args.lines.length ? new Set(m.args.lines.map(Number)) : null;
  const speaker = str(m.args.speaker);
  const lines = all.filter((l) => (!asked || asked.has(l.number)) && (!speaker || l.speaker === speaker));
  const creditsOf = (of: VoiceLine[]) => voiceChangeCredits(of.reduce((n, l) => n + l.sent, 0));
  const credits = creditsOf(lines);
  if (action === 'read') {
    const lastRun = lastVoiceRun.get(job.id);
    return {
      projectId: job.id,
      lines: lines.map((l) => ({ line: l.number, speaker: l.speaker, start: r2(l.start), seconds: r2(l.seconds), text: l.text, ...(l.voice && { changedInto: l.voice.name }), ...(l.effect && { effect: l.effect }), ...(l.check && { listenTo: l.check }) })),
      credits,
      models: VOICE_CHANGER_MODELS.map((x) => ({ id: x.id, label: x.label })),
      effects: VOICE_EFFECTS.map((x) => ({ id: x.id, label: x.label, hint: x.hint })),
      ...(lastRun && { lastRun }),
      note: 'Changing a voice costs about these ElevenLabs credits (a line under 1.5 s is sent with some of the speech around it, which is paid for too); an effect is free.',
    };
  }
  if (!lines.length) throw new Error('No line of the dub matches; action read lists them.');
  if (action === 'back' || action === 'keep') {
    const back = action === 'back';
    // Only a line that was changed has a voice to go back to, and only one to check can be kept.
    const now = lines.filter((l) => (back ? l.after : l.check));
    if (!now.length) throw new Error(back ? 'None of those lines has a changed voice or an effect, so there is nothing to go back to. Nothing was changed.' : 'None of those lines is waiting to be checked. Nothing was changed.');
    job = await m.open(job);
    const keys = now.map((l) => l.key);
    if (back) m.live().handleVoiceChangerBack(keys, step(m, 'old voice back'));
    else m.live().handleVoiceChangerKeep(keys, step(m, 'changed line kept'));
    const others = lines.filter((l) => !now.includes(l)).map((l) => l.number);
    return {
      lines: now.map((l) => l.number),
      ...(asked && others.length && { leftAsTheyWere: others }),
      note: back ? 'The take before the change plays again, where it was.' : 'Kept.',
    };
  }
  const keys = lines.map((l) => l.key);
  job = await m.open(job);
  let what: Parameters<AiMoreLive['handleVoiceChangerRun']>[0];
  if (action === 'effect') {
    if (!VOICE_EFFECTS.some((e) => e.id === m.args.effect)) throw new Error(`effect is ${VOICE_EFFECTS.map((e) => e.id).join(', ')}.`);
    what = { effect: m.args.effect as VoiceEffect };
  } else if (action === 'change') {
    const voices = m.args.voices && typeof m.args.voices === 'object' ? (m.args.voices as Record<string, unknown>) : {};
    const settings = changeSettings(soundFrom(m.args.settings && typeof m.args.settings === 'object' ? (m.args.settings as Record<string, unknown>) : {}));
    const speakers = [...new Set(lines.map((l) => l.speaker))];
    for (const name of Object.keys(voices)) if (!speakers.includes(name)) throw new Error(`No speaker ${name} in those lines: ${speakers.join(', ')}.`);
    const without = speakers.filter((s) => !str(voices[s]));
    if (without.length) throw new Error(`Give voices for ${without.join(', ')}, or name only the lines to change.`);
    const find = (id: unknown) => m.live().availableVoices.find((v) => v.voice_id === id);
    if (Object.values(voices).some((id) => !find(id))) {
      await m.live().refreshVoices().catch(() => {});
      // The new list is there with the next render.
      await new Promise((done) => setTimeout(done, 100));
    }
    const into: SpeakerVoices = {};
    for (const [name, id] of Object.entries(voices)) {
      if (String(id).startsWith('cartesia:')) throw new Error('Cartesia has no voice changer any more: give an ElevenLabs voice.');
      const voice = find(id);
      if (!voice) throw new Error(`No voice ${String(id)} on this account. Give a voice's id, not its name; dhvani_voices lists them.`);
      into[name] = { voiceId: voice.voice_id, name: voice.name.split(/\s+[-–—|]\s+/)[0] || voice.name };
    }
    what = { voices: into, settings };
  } else throw new Error('action is read, change, effect, back or keep.');
  const doing = action === 'effect' ? 'voice effect' : 'voice changer';
  const { label, key } = step(m, doing);
  lastVoiceRun.delete(job.id);
  m.task(job.id, action === 'effect' ? 'putting an effect on the voice' : 'changing the voice', async () => {
    const paid = new Set<string>();
    const notChanged = new Map<string, string>();
    const listenTo = new Set<string>();
    const lineOf = (k: string) => lines.find((l) => l.key === k)?.number ?? 0;
    const done = await m.live().handleVoiceChangerRun(what, {
      keys,
      signal: never(),
      step: { label, key: `${RUN_KEY}${key}` },
      onLine: (k, p) => {
        // What came back was paid for, silent or not; a line that was refused was not.
        if (p.state === 'done' || p.state === 'flag' || p.state === 'silent') paid.add(k);
        if (p.state === 'flag') listenTo.add(k);
        if (p.state === 'silent') notChanged.set(k, 'ElevenLabs gave it back silent, so it keeps the voice it had');
        if (p.state === 'error') {
          listenTo.delete(k);
          notChanged.set(k, p.message ?? 'It was not changed');
        }
      },
    });
    const spent = action === 'effect' ? 0 : creditsOf(lines.filter((l) => paid.has(l.key)));
    if (action === 'change') lastVoiceRun.set(job.id, { credits: spent, changed: done.changed, of: keys.length });
    // The run stops when every other line would fail too: those were never sent.
    if (done.error) for (const k of keys) if (!paid.has(k) && !notChanged.has(k)) notChanged.set(k, 'Not tried: the run stopped before it');
    const result = {
      changed: done.changed,
      of: keys.length,
      ...(action === 'change' && { credits: spent }),
      ...(notChanged.size && { notChanged: [...notChanged].map(([k, why]) => ({ line: lineOf(k), why })).sort((a, b) => a.line - b.line) }),
      ...(listenTo.size && { listenTo: [...listenTo].map(lineOf).sort((a, b) => a - b) }),
    };
    if (!done.changed) throw Object.assign(new Error(done.error ?? 'No line was changed.'), { result });
    return {
      ...result,
      note: `Each changed line kept its place and length; action back brings the old voice back.${listenTo.size ? ' The lines in listenTo were changed, but a word may be missing or the timing was far off: action read says what.' : ''}`,
    };
  });
  return { projectId: job.id, started: true, lines: keys.length, credits: action === 'effect' ? 0 : credits, next: STATUS };
};

const grammar = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const segments = job.segments ?? [];
  if (Array.isArray(m.args.fixes)) {
    const fixes = m.args.fixes as { line: number; fixed: string; was: string }[];
    const now = (line: number) => segments[line - 1]?.textTarget ?? segments[line - 1]?.targetText ?? '';
    const stale = fixes.filter((f) => now(f.line) !== f.was);
    const good = fixes.filter((f) => !stale.includes(f));
    if (!good.length) throw new Error('Those lines have changed since they were checked. Check them again.');
    return { result: await m.editLines(job.id, good.map((f) => ({ line: f.line, text: f.fixed }))), ...(stale.length && { changedSince: stale.map((f) => f.line) }) };
  }
  const asked = Array.isArray(m.args.lines) && m.args.lines.length ? new Set(m.args.lines.map(Number)) : null;
  const lines = segments.flatMap((s, n) => {
    const text = s.textTarget ?? s.targetText ?? '';
    if ((asked && !asked.has(n + 1)) || !text.trim()) return [];
    const gender = job.speakerProfiles?.[speakerOf(s)]?.gender;
    return [{ id: String(s.id), text, sourceText: s.textSource || s.originalText || '', ...(gender && { speaker: gender }) }];
  });
  if (!lines.length) throw new Error('There are no dub lines to check.');
  m.task(job.id, 'checking the grammar', async () => {
    const { fixes, unread } = await checkGrammar(lines as Parameters<typeof checkGrammar>[0], m.languageOf(job));
    return {
      checked: lines.length,
      fixes: fixes.map((f) => ({ line: segments.findIndex((s) => String(s.id) === f.id) + 1, was: f.text, fixed: f.fixed, kind: f.kind, why: f.why })),
      ...(unread && { unread }),
      note: 'Nothing was changed. Show the user the fixes; those they accept go back in fixes: [{line, was, fixed}].',
    };
  });
  return { started: true, lines: lines.length, next: STATUS };
};

const exportTranscript = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  if (!job.segments?.some((s) => (s.textSource || s.originalText || '').trim())) throw new Error('This project has no transcript.');
  const kind = m.args.format === 'srt' ? 'srt' : 'txt';
  let text: string;
  if (kind === 'txt') text = transcriptParagraphs(job.segments, m.pauseOf());
  else {
    const made = transcriptSrt(job.segments);
    if (made.kind === 'blocked') throw new Error(`The timing has to be fixed first: ${made.problems.slice(0, 5).map(describeTimingProblem).join('; ')}`);
    text = made.content;
  }
  const query = new URLSearchParams({ name: transcriptFileName(projectName(job), '').trim(), kind, ...(str(m.args.folder) && { folder: str(m.args.folder) }) });
  return { ...((await apiPutBlob(`/agent/app/subtitles?${query}`, new Blob([text], { type: 'text/plain;charset=utf-8' }))) as object), note: 'The original as it was transcribed; nothing was reworded.' };
};

const learned = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  const job = m.args.projectId || !str(m.args.language) ? m.projectFor(m.args.projectId) : null;
  const language = str(m.args.language) || m.languageOf(job!);
  // A project written in one of the user's own styles teaches that style.
  const book = job ? bookOf(job.promptPresetId, language) : language;
  const state = (l: Awaited<ReturnType<typeof fetchLearned>>) => ({ language: l.language, ...(book !== language && { style: ownStyleName(book) }), on: l.on, words: l.words, waitingForAYes: l.proposals, lines: l.pairs.length, last: l.pairs.slice(-50).map(({ id, english, line, was }) => ({ id, english, line, ...(was && { was }) })) });
  if (action === 'read') return state(await fetchLearned(language, { book }));
  if (action === 'check' || action === 'learn') {
    if (!job) throw new Error('Give projectId: the project whose script teaches.');
    const script = scriptToTeach(job.segments ?? [], job);
    if (action === 'check') return checkScript(language, script, { book });
    const done = await learnScript(language, script, projectName(job), book);
    return { added: done.added, ...state(done) };
  }
  if (action === 'use') {
    if (typeof m.args.on !== 'boolean') throw new Error('Give on: true or false.');
    return state(await setLearnedUse(language, m.args.on, book));
  }
  if (action === 'forget') return state(await forgetLine(language, String(m.args.lineId ?? ''), book));
  if (action === 'word') {
    const [word, say] = [str(m.args.word), str(m.args.say)];
    if (!word || !say || typeof m.args.accept !== 'boolean') throw new Error('Give word, say (as listed in waitingForAYes) and accept.');
    return state(await settleWord(language, { word, say }, m.args.accept, book));
  }
  throw new Error('action is read, check, learn, use, forget or word.');
};

/* ---------- outside the project ---------- */

const taskOf = (t: ClickupTask) => ({
  taskId: t.id, name: t.name, url: t.url, status: t.status, due: t.due, kind: t.kind, language: t.language, video: t.link, script: t.scriptLink,
  englishTitle: t.englishTitle, localTitle: t.localTitle, logs: t.logs, ...(t.assignees?.length && { people: t.assignees.map((a) => a.name) }),
});
const clickup = async (m: AiMore) => {
  const action = str(m.args.action) || 'tasks';
  if (!(await clickupConnected())) throw new Error('ClickUp is not connected. The user connects it in Dhvani with their own token; do not ask them for it here.');
  if (action === 'tasks') {
    const { tasks, statuses } = await listClickupTasks({ fresh: m.args.fresh === true });
    const [find, language, status] = [str(m.args.find).toLowerCase(), str(m.args.language).toLowerCase(), str(m.args.status).toLowerCase()];
    const hits = tasks.filter((t) => (!find || `${t.name} ${t.englishTitle} ${t.localTitle}`.toLowerCase().includes(find)) && (!language || t.language.toLowerCase() === language) && (!status || t.status.toLowerCase() === status));
    return { of: tasks.length, found: hits.length, tasks: hits.slice(0, 60).map(taskOf), statuses: statuses.map((s) => s.status) };
  }
  const job = m.args.projectId || !m.args.taskId ? m.projectFor(m.args.projectId) : null;
  const id = str(m.args.taskId) || job?.clickup?.taskId || '';
  if (!id) throw new Error('Give taskId: this project came from no ClickUp task (action link ties it to one).');
  if (action === 'task') {
    const { task, statuses } = await readClickupTask(id);
    return { ...taskOf(task), statuses: statuses.map((s) => s.status), fields: task.fields?.map((f) => ({ fieldId: f.id, name: f.name, value: f.text, editable: f.editable, ...(f.options && { options: f.options.map(({ id: o, name }) => ({ id: o, name })) }) })) };
  }
  if (action === 'comments') return readTaskComments(id);
  if (action === 'time') return readTaskTime(id);
  if (action === 'link') {
    if (!job) throw new Error('Give projectId: the project to tie to the task.');
    const { task } = await readClickupTask(id);
    m.save(job.id, { clickup: projectClickup(task) });
    return { linked: task.name, note: 'Only the project knows of it; nothing was written in ClickUp.' };
  }
  const text = str(m.args.text);
  if (action === 'log') {
    if (!text) throw new Error('Give text: the line to add to the task\'s log.');
    const { task } = await logToClickup(id, text, str(m.args.status) || undefined);
    if (job?.clickup?.taskId === id) m.save(job.id, { clickup: { ...job.clickup, status: task.status, statusColor: task.statusColor, loggedAt: Date.now() } });
    return taskOf(task);
  }
  if (action === 'comment') {
    if (!text) throw new Error('Give text.');
    return addTaskComment(id, text);
  }
  if (action === 'field') return taskOf((await setTaskField(id, String(m.args.fieldId ?? ''), String(m.args.value ?? ''))).task);
  if (action === 'timer') {
    if (m.args.timer !== 'start' && m.args.timer !== 'stop') throw new Error('timer is start or stop.');
    return setTaskTimer(id, m.args.timer);
  }
  throw new Error('action is tasks, task, comments, time, link, log, comment, field or timer.');
};

const ROLES = ['voice', 'subtitles', 'script', 'project'];
const archive = async (m: AiMore) => {
  const action = str(m.args.action) || 'read';
  // The archive's plan is worked out for the open project.
  const job = await m.open(m.projectFor(m.args.projectId));
  const planned = async (want: BatchJob['archive']) => {
    for (let n = 0; n < 60 && (archiveState().jobId !== job.id || (want !== undefined && JSON.stringify(archiveState().archive) !== JSON.stringify(want ?? null))); n++) await new Promise((r) => setTimeout(r, 50));
    return archiveState();
  };
  const state = async (want?: BatchJob['archive']) => {
    const { archive: now, plan } = await planned(want);
    const there = plan.target && plan.files.length ? await readArchiveStatus(plan.target, plan.files).catch(() => null) : null;
    return {
      on: Boolean(now?.on), active: plan.active, category: now?.category ?? null, fields: now?.fields ?? {}, root: now?.root ?? '', folder: plan.target ?? plan.folder,
      ...(plan.error && { problem: plan.error }), ...(plan.issues.length && { issues: plan.issues }),
      files: plan.files.map((f, n) => ({ role: f.role, folder: f.folder, name: f.name, saved: Boolean(there?.files[n]?.exists) })),
    };
  };
  if (action === 'read') return { ...(await state()), categories: (CATEGORIES as { id: string; label?: string; name?: string; fields: { key: string; label?: string }[] }[]).map((c) => ({ id: c.id, name: c.label ?? c.name, fields: c.fields.map((f) => f.key) })) };
  if (action === 'set') {
    let next = job.archive ?? newArchive(job);
    if (typeof m.args.category === 'string') {
      if (!(CATEGORIES as { id: string }[]).some((c) => c.id === m.args.category)) throw new Error('No such category; action read lists them.');
      next = withCategory(next, m.args.category);
    }
    if (m.args.fields && typeof m.args.fields === 'object') next = { ...next, fields: { ...next.fields, ...Object.fromEntries(Object.entries(m.args.fields).map(([k, v]) => [k, String(v ?? '')])) } };
    if (typeof m.args.root === 'string') next = { ...next, root: m.args.root.trim() };
    if (typeof m.args.on === 'boolean') next = { ...next, on: m.args.on };
    m.save(job.id, { archive: next });
    return state(next);
  }
  if (action === 'save') {
    const roles = Array.isArray(m.args.roles) && m.args.roles.length ? m.args.roles.map(String) : [];
    if (!roles.length || roles.some((r) => !ROLES.includes(r))) throw new Error(`Give roles: ${ROLES.join(', ')}.`);
    const { plan } = await planned(undefined);
    if (!plan.active || !plan.target) throw new Error('The archive is off or not complete. Set it first (action set); action read says what is missing.');
    m.task(job.id, 'saving into the archive', async () => {
      const saved: unknown[] = [];
      const there = m.args.replace === true ? null : await readArchiveStatus(plan.target!, plan.files);
      for (const role of roles) {
        const n = plan.files.findIndex((f) => f.role === role || (role === 'voice' && f.role === 'voice1'));
        if (n < 0) {
          saved.push({ role, note: 'This category has no place for it.' });
          continue;
        }
        if (there?.files[n]?.exists) {
          saved.push({ role, already: plan.files[n].name, note: 'It is there already and was left alone; replace true writes over it (ask the user).' });
          continue;
        }
        const make = m.live().fileMakers;
        const made =
          role === 'voice' ? await make.wav()
          : role === 'project' ? await make.project(false)
          : role === 'script' ? await make.script('dialogue')
          : { blob: await subtitlesOf(m, job), ext: '.srt', role: 'subtitles' as const };
        const as = (role === 'script' ? 'script' : made.role ?? role) as Parameters<typeof saveToArchive>[0];
        const done = await saveToArchive(as, made.blob, { quiet: true, replace: m.args.replace === true });
        saved.push({ role, ...(done ? (done.status === 'exists' ? { already: true, note: 'A file is there already and was left alone; replace true writes over it (ask the user).' } : { path: (done as { saved: { path: string } }).saved.path }) : { note: 'This category has no place for it.' }) });
      }
      return { saved };
    });
    return { started: true, next: STATUS };
  }
  throw new Error('action is read, set or save.');
};
const subtitlesOf = async (m: AiMore, job: BatchJob): Promise<Blob> => {
  const { generateSrtContent, srtOptionsFor } = await import('./srtService');
  const now = m.now(job.id) ?? job;
  return new Blob([generateSrtContent(now.segments, srtOptionsFor(now))], { type: 'text/srt' });
};

/** A download the backend finished (POST /link/jobs), opened as a project. */
const importLink = async (m: AiMore) => {
  const id = str(m.args.jobId);
  const info = await apiGet<{ state: string; name: string }>(`/link/jobs/${encodeURIComponent(id)}`);
  if (info.state !== 'done') throw new Error('The download is not done yet; action status follows it.');
  const task = str(m.args.clickupTaskId) ? (await readClickupTask(str(m.args.clickupTaskId))).task : null;
  const blob = await apiGetAudio(`/link/jobs/${encodeURIComponent(id)}/file`);
  const file = new File([blob], info.name, { type: blob.type || '' });
  const job = task ? await m.addTaskVideo(file, task) : await m.addFile(file, str(m.args.dubLanguage));
  return { projectId: job.id, name: projectName(job), language: m.languageOf(job), ...(task && { clickupTask: task.name }), next: 'Opened in Dhvani. dhvani_app_transcribe makes its transcript (credits: ask first).' };
};

const renameProject = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const name = str(m.args.name).slice(0, 200);
  if (!name) throw new Error('Give name.');
  m.save(job.id, { name });
  return { projectId: job.id, was: projectName(job), name };
};

/** The words, beats and loudness under a stretch of the timeline: what a motion title can follow. */
const compSound = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const { soundOfJob, soundReport } = await import('./agentSound');
  const text = str(m.args.textId) ? (job.videoTexts ?? []).find((t) => t.id === str(m.args.textId)) : undefined;
  if (str(m.args.textId) && !text) throw new Error(`No text ${str(m.args.textId)}; dhvani_app_project_status lists them.`);
  const from = Math.max(0, num(m.args.from) ?? text?.start ?? 0);
  const to = Math.min(from + 600, Math.max(from + 0.1, num(m.args.to) ?? text?.end ?? from + 60));
  const files = (job.syncAudioFiles ?? []).flatMap(({ id }) => { const b = m.bufferOf(id); return b ? [[id, b] as const] : []; });
  return soundReport(soundOfJob(job, Object.fromEntries(files)), from, to);
};

/** Moments by what is seen in them (services/seenFind.ts), in the project's video and the files of its Media bin. */
const findMoments = async (m: AiMore) => {
  const job = m.projectFor(m.args.projectId);
  const look = str(m.args.look);
  if (!look) throw new Error('look says what to find, in a few plain English words: "a man at a blackboard".');
  const [{ NO_GRAPHICS, hasGraphics, modelState }, { findSeen, isEnglish }] = await Promise.all([import('./aiModel'), import('./seenFind')]);
  if (!isEnglish(look)) throw new Error('Give look in English: the model knows no other language.');
  if (!(await hasGraphics())) throw new Error(NO_GRAPHICS);
  const part = await modelState('find');
  if (!part.ready) throw new Error(`It needs one download of ${Math.round(part.bytes / 1e6)} MB first. Ask the user to type something in the search of Video edit's Library and press Download there.`);
  const video = await m.videoOf(job);
  const media = (job.videoMedia ?? []).filter((x) => x.kind !== 'audio' && !x.sub);
  const files = [...(video ? [{ id: '', file: video }] : []), ...media.map((x) => ({ id: x.id, file: x.file as Blob }))];
  if (!files.length) throw new Error('This project has no video or picture to look through.');
  const { sure, found } = await findSeen(files, look);
  const { timelineAt } = await import('./v1Runs');
  const runs = job.videoRuns;
  return {
    look,
    found: found.map((f) => {
      const at = f.file ? null : timelineAt(runs, f.t);
      return { in: f.file ? 'media' : 'video', ...(f.file && { mediaId: f.file, name: media.find((x) => x.id === f.file)?.name }), fileTime: r2(f.t), from: r2(f.start), to: r2(f.end), ...(!f.file && { timelineTime: at === null ? 'cut out' : r2(at) }), score: r2(f.score) };
    }),
    note: sure ? 'The surest first. Look at them with dhvani_app_frames before saying what they show.' : 'Nothing clearly shows it; these are only the nearest.',
  };
};

/** Every command here by the name the bridge calls it. */
export const AI_MORE: Record<string, (m: AiMore) => Promise<unknown>> = {
  v1_pieces: v1Pieces,
  v1_effects: v1Effects,
  sound,
  fill_clip: fillClip,
  clip_takes: clipTakes,
  reverse_clip: reverseClip,
  render_in_place: renderInPlace,
  timelines,
  script_cuts: scriptCuts,
  find_moments: findMoments,
  shots,
  reactions,
  comp_sound: compSound,
  story,
  my_style: myStyle,
  memory,
  formats,
  say_it: sayIt,
  voice_changer: voiceChanger,
  grammar,
  export_transcript: exportTranscript,
  learned,
  clickup,
  archive,
  import_link: importLink,
  rename_project: renameProject,
};
