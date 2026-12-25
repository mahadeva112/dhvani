import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, FolderPlus, Loader2, Minus, Plus, Replace, Trash2 } from 'lucide-react';
import type { BatchJob } from '../types';
import { reportError } from '../services/errorPopup';
import { MY_STYLE_EVENT, loadMyStyle, remember, storeMyStyle, styleOf, type Habit, type Learned, type Style, type Trait } from '../services/myStyle';
import { loadTimelineAudio } from '../services/originalAudio';
import {
  STORY_START,
  startSeconds,
  addStory,
  applyPlaces,
  autoOf,
  aspectOf,
  discardStory,
  dropPart,
  fileLetter,
  hookOf,
  keepStory,
  learnFromStory,
  lookOf,
  makeStory,
  openStory,
  partNow,
  partRoom,
  placeTexts,
  remakeStory,
  resizePart,
  settleOffer,
  stillsFor,
  superText,
  keepTextChoice,
  lastTextChoice,
  swapPicture,
  versionsOf,
  waitingStories,
  withPlaces,
  type MadeStory,
  type SeenFile,
  type SpokenWord,
  type StoryLook,
  type StoryOptions,
  type StoryPart,
  type StorySource,
  type VideoStory,
} from '../services/story';
import { SUPER_LOOKS } from '../services/superLooks';
import { readUnder } from '../services/pictureRead';
import { hearFootage, measureText, planStory, seeFootage, tellFootage } from '../services/storyApi';
import type { AudioFileRecord } from '../services/syncEditModel';
import type { TextItem } from '../services/textOverlay';
import { VIDEO_ACCEPT, kindOf } from '../services/timelineMedia';
import { mediaKey, videoInsertEnd, type MediaItem } from '../services/videoEdit';
import { Segmented } from './InspectorCard';
import { readMedia } from './MediaBin';
import { DEFAULT_LANGUAGES } from './ProHeader';
import { Select, languageOptions } from './Select';
import { LearnedFromVideo, MyStyleWindow } from './StoryWindows';

/*
 * AI tools › Story (Mock A, 2026-12-25, docs/story-memory-mock.html): raw
 * footage in, a short film out. The app looks at every shot and hears what is
 * said, the AI plans the film, and it comes as a draft on a timeline of its
 * own, every clip and text an ordinary one. Keep it, and what was changed on
 * the way is offered to My style, for the next draft.
 */

/** What Story needs of the project; the wizard gives it. */
export interface StoryDesk {
  project: BatchJob;
  /** What the project's first timeline is called. */
  first: string;
  /** The project has a dub, silent on a story's timeline. */
  dubbed: boolean;
  apply: (change: (job: BatchJob) => Partial<BatchJob>, label: string, buffers?: Record<string, AudioBuffer>) => void;
  /** Keeps the looked-through footage and the choices; not a step of Undo. */
  save: (story: VideoStory) => void;
  /** What the app's memory says of a film's looks, a wide one or a tall one: over My style. */
  memoryStyle?: (tall: boolean) => Style;
  /** What is said in the project's own video, when it was transcribed already. */
  words: () => { words: SpokenWord[]; language: string } | null;
}

interface Footage {
  key: string;
  name: string;
  duration: number;
  thumb?: string | null;
  file: File;
}
type Phase = 'see' | 'hear' | 'tell' | 'plan' | 'sound' | 'place';
const PHASES: Record<Phase, string> = { see: 'Looking through the footage', hear: 'Hearing what is said', tell: 'Seeing what is in each shot', plan: 'Planning the story', sound: 'Putting it on the timeline', place: 'Finding room for the words in the picture' };
const USE_KEY = 'dhvani.myStyle.use';
const readUse = () => {
  try {
    return localStorage.getItem(USE_KEY) !== '0';
  } catch {
    return true;
  }
};
const clockOf = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const minutes = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

export type StoryTool = ReturnType<typeof useStory>;

export const useStory = ({
  desk,
  open: shown,
  videoName,
  videoFile,
  sourceAspect,
  media,
  onMediaChange,
  playhead,
  playing,
  onSeek,
  onPickText,
  onPickClip,
}: {
  desk: StoryDesk | undefined;
  /** Its page is open: only then is the project's own video read. */
  open: boolean;
  videoName: string;
  videoFile?: () => Promise<Blob | null>;
  sourceAspect: number;
  media: MediaItem[];
  onMediaChange?: (items: MediaItem[]) => void;
  playhead: number;
  playing: boolean;
  onSeek: (t: number) => void;
  onPickText: (id: string) => void;
  onPickClip: (id: string) => void;
}) => {
  const project = desk?.project;
  const kept = project?.videoStory ?? null;
  const film = project ? openStory(project) : null;

  /* ----- the footage ----- */
  const [own, setOwn] = useState<Footage | null>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const loadOwn = useRef(videoFile);
  loadOwn.current = videoFile;
  useEffect(() => {
    if (!shown || own || !loadOwn.current) return;
    let gone = false;
    void (async () => {
      const blob = await loadOwn.current!().catch(() => null);
      if (!blob || gone) return;
      const file = blob instanceof File ? blob : new File([blob], videoName, { type: blob.type || 'video/mp4', lastModified: 0 });
      const read = await readMedia(file, 'video').catch(() => null);
      if (read && !gone) setOwn({ key: mediaKey(file), name: file.name, duration: read.duration, thumb: read.thumb, file });
    })();
    return () => {
      gone = true;
    };
  }, [shown, own, videoName]);
  const footage = useMemo<Footage[]>(() => {
    const list = [...(own ? [own] : []), ...media.filter((m) => m.kind === 'video' && !m.sub).map((m) => ({ key: mediaKey(m.file), name: m.name || m.file.name, duration: m.duration, thumb: m.thumb, file: m.file }))];
    return list.filter((f, i) => list.findIndex((x) => x.key === f.key) === i).slice(0, 26);
  }, [own, media]);
  const out = new Set(kept?.out ?? []);
  const chosen = footage.filter((f) => !out.has(f.key));
  const options: StoryOptions = { ...STORY_START, ...lastTextChoice(), seconds: startSeconds(chosen.reduce((n, f) => n + f.duration, 0)), ...kept?.options };
  const aspect = aspectOf(film?.story.shape ?? options.shape, sourceAspect);
  const save = (patch: Partial<VideoStory>) => desk?.save({ ...latest.current.kept, ...patch });
  const latest = useRef({ kept, footage, project, media });
  latest.current = { kept, footage, project, media };

  const addFiles = async (files: File[]) => {
    if (!onMediaChange || !files.length) return;
    setAdding(true);
    setNote(null);
    const have = new Set(latest.current.media.map((m) => mediaKey(m.file)));
    const fresh: MediaItem[] = [];
    const bad: string[] = [];
    for (const file of files) {
      if (have.has(mediaKey(file)) || kindOf(file) !== 'video') {
        if (kindOf(file) !== 'video') bad.push(file.name);
        continue;
      }
      const read = await readMedia(file, 'video').catch(() => null);
      if (!read) bad.push(file.name);
      else {
        have.add(mediaKey(file));
        fresh.push({ id: crypto.randomUUID(), file, kind: 'video', ...read });
      }
    }
    if (fresh.length) onMediaChange([...latest.current.media, ...fresh]);
    setNote(bad.length ? `${bad.join(', ')} cannot be played here. An H.264 MP4 or WebM can.` : null);
    setAdding(false);
  };

  /* ----- My style ----- */
  const [traits, setTraits] = useState<Trait[]>(loadMyStyle);
  const [useMine, setUseMine] = useState(readUse);
  useEffect(() => {
    const again = () => setTraits(loadMyStyle());
    window.addEventListener(MY_STYLE_EVENT, again);
    return () => window.removeEventListener(MY_STYLE_EVENT, again);
  }, []);
  const changeTraits = (next: Trait[]) => {
    setTraits(next);
    storeMyStyle(next);
  };
  const changeUse = (on: boolean) => {
    setUseMine(on);
    try {
      localStorage.setItem(USE_KEY, on ? '1' : '0');
    } catch {
      // Kept for this window only.
    }
  };
  /** What was told is meant to be used whatever My style's switch says. */
  const toldStyle = desk?.memoryStyle?.(aspect < 1) ?? {};
  const inUse = traits.filter((t) => t.on).length;
  const style: Style = { ...(useMine ? styleOf(traits) : {}), ...toldStyle };

  /* ----- making it ----- */
  const [work, setWork] = useState<{ phase: Phase; share: number; seen: SeenFile[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const [listen, setListen] = useState(true);
  /** Another film is being set up while one is open. */
  const [fresh, setFresh] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const seenOf = (key: string) => latest.current.kept?.seen?.find((f) => f.key === key);
  /** What the next film still costs: stills for the AI to see, seconds for ElevenLabs to hear. */
  const cost = useMemo(() => {
    const shares = stillsFor(chosen.map((f) => f.duration));
    const ownWords = desk?.words();
    let stills = 0;
    let hear = 0;
    chosen.forEach((f, i) => {
      const seen = kept?.seen?.find((x) => x.key === f.key);
      if (!seen?.told) stills += seen?.looks.length ?? shares[i];
      if (seen?.words == null && seen?.sound !== false && !(own?.key === f.key && ownWords)) hear += f.duration;
    });
    return { stills, hear };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept, footage, own, asking]);

  const sourcesFor = (files: SeenFile[]): Record<string, StorySource> =>
    Object.fromEntries(
      files.flatMap((f, i) => {
        const it = latest.current.footage.find((x) => x.key === f.key);
        return it ? [[fileLetter(i), { file: it.file, duration: f.duration, width: f.width, height: f.height, looks: f.looks, sound: f.sound ? { id: `story:${f.key}`, duration: f.duration } : null }]] : [];
      })
    );

  /** Each text where the picture has room for it. A place the user has told or taught is theirs, and nothing is looked for. */
  const roomFor = async (made: MadeStory, look: Style, files: SeenFile[], frame: number, signal: AbortSignal, onProgress?: (share: number) => void): Promise<MadeStory> => {
    const texts = made.fields.videoTexts ?? [];
    if (look.place || !texts.length) return made;
    return withPlaces(made, await readUnder(texts, made.fields.videoInserts ?? [], files, frame, { signal, onProgress }), frame, measureText, look.size !== undefined);
  };

  const run = async (another: boolean) => {
    if (!desk || task.current) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    const { signal } = ctrl;
    setAsking(false);
    setNote(null);
    const keep = (files: SeenFile[]) => {
      const keys = new Set(files.map((f) => f.key));
      desk.save({ ...latest.current.kept, seen: [...(latest.current.kept?.seen ?? []).filter((f) => !keys.has(f.key)), ...files] });
    };
    try {
      const picked = another && film ? latest.current.footage.filter((f) => film.story.files.includes(f.key)) : chosen;
      const shares = stillsFor(picked.map((f) => f.duration));
      const total = picked.reduce((n, f) => n + f.duration, 0) || 1;
      let files: SeenFile[] = [];
      let done = 0;
      for (const [i, f] of picked.entries()) {
        const before = seenOf(f.key);
        if (before) files = [...files, before];
        else {
          setWork({ phase: 'see', share: done / total, seen: files });
          const seen = await seeFootage(f.file, f.key, shares[i], { signal, onProgress: (share) => setWork({ phase: 'see', share: (done + share * f.duration) / total, seen: files }) });
          files = [...files, seen];
          keep([seen]);
        }
        done += f.duration;
        setWork({ phase: 'see', share: done / total, seen: files });
      }
      const ownWords = desk.words();
      if (own && ownWords) files = files.map((f) => (f.key === own.key && !f.words ? { ...f, ...ownWords } : f));
      const quiet = files.filter((f) => f.sound && !f.words);
      if (listen)
        for (const [n, f] of quiet.entries()) {
          setWork({ phase: 'hear', share: n / quiet.length, seen: files });
          const heard = await hearFootage(picked.find((p) => p.key === f.key)!.file, signal);
          files = files.map((x) => (x.key === f.key ? { ...x, ...heard } : x));
          keep(files);
        }
      if (files.some((f) => !f.told)) {
        setWork({ phase: 'tell', share: 0, seen: files });
        files = await tellFootage(files, { signal, onFile: (seen) => setWork({ phase: 'tell', share: seen.flatMap((f) => f.looks).filter((l) => l.what).length / Math.max(1, seen.flatMap((f) => f.looks).length), seen }) });
        keep(files);
      }
      setWork({ phase: 'plan', share: 0, seen: files });
      const shape = another && film ? film.story.shape : options.shape;
      const versions = another && film && project ? versionsOf(project, film.story) : [];
      const plan = await planStory(
        files,
        { ...options, shape, tall: aspectOf(shape, sourceAspect) < 1 },
        { signal, letters: files.map((_, i) => fileLetter(i)), pace: typeof style.pace === 'number' ? style.pace : undefined, before: versions.map((v) => hookOf(v.story!.parts)).filter(Boolean) }
      );
      const sources = sourcesFor(files);
      // Only the footage that is heard is read for its sound, and only once for the project.
      setWork({ phase: 'sound', share: 0, seen: files });
      const heardIn = [...new Set(plan.parts.flatMap((p) => (p.voice ? [p.voice.file] : p.pictures.map((x) => x.file))))].filter((id) => sources[id]?.sound);
      const sounds: AudioFileRecord[] = [];
      const buffers: Record<string, AudioBuffer> = {};
      for (const [n, id] of heardIn.entries()) {
        const src = sources[id];
        setWork({ phase: 'sound', share: n / heardIn.length, seen: files });
        const there = latest.current.project?.syncAudioFiles?.find((s) => s.id === src.sound!.id);
        if (there) {
          src.sound = { id: there.id, duration: there.duration };
          continue;
        }
        const read = await loadTimelineAudio(src.file, src.duration, signal);
        if (!read) {
          src.sound = null;
          continue;
        }
        const { buffer, blob } = read;
        src.sound = { id: src.sound!.id, duration: buffer.duration };
        sounds.push({ id: src.sound.id, name: src.file.name, blob, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels });
        buffers[src.sound.id] = buffer;
      }
      signal.throwIfAborted();
      const mine = useMine && inUse > 0;
      const group = another && film ? film.story.group : crypto.randomUUID();
      const version = Math.max(0, ...versions.map((v) => v.story!.version)) + 1;
      const drawn = makeStory(plan, sources, { group, shape, aspect: aspectOf(shape, sourceAspect), style: { ...style, ...(options.words !== 'ai' && { noAi: true }) }, look: options.look, measure: measureText, dubbed: desk.dubbed, mix: latest.current.project?.videoMix, newId: () => crypto.randomUUID() });
      if (!drawn.parts.length) throw new Error('No picture of the plan could be put on the timeline.');
      setWork({ phase: 'place', share: 0, seen: files });
      const made = await roomFor(drawn, style, files, aspectOf(shape, sourceAspect), signal, (share) => setWork({ phase: 'place', share, seen: files }));
      signal.throwIfAborted();
      const name = plan.title ? `Story: ${plan.title}${version > 1 ? ` ${version}` : ''}` : `Story ${version}`;
      task.current = null;
      desk.apply((job) => addStory(job, desk.first, made, { id: crypto.randomUUID(), name, group, version, plan, files: files.map((f) => f.key), shape, mine, look: options.look, sounds }), another ? 'Another version of the story' : 'Make a story', Object.keys(buffers).length ? buffers : undefined);
      setFresh(false);
    } catch (err) {
      if (!signal.aborted) reportError(err, { title: 'The story could not be made', safe: 'Nothing on your timelines was changed. What was seen and heard already is kept for the next try.' });
    } finally {
      if (task.current === ctrl) task.current = null;
      setWork(null);
    }
  };
  const stop = () => {
    task.current?.abort();
    task.current = null;
    setWork(null);
  };
  /** Asks first when something is still to be paid for; else goes. */
  const make = () => (cost.stills > 0 || cost.hear > 0 ? setAsking(true) : void run(false));

  /* ----- the open film ----- */
  const inserts = project?.videoInserts ?? [];
  const parts = (film?.story.parts ?? []).flatMap((part) => {
    const now = partNow(part, inserts);
    return now ? [{ part, ...now }] : [];
  });
  const here = parts.find((p) => playhead >= p.start - 0.01 && playhead < p.end - 0.01) ?? parts[0] ?? null;
  const clipHere = here ? (here.clips.find((c) => playhead >= c.start - 0.01 && playhead < videoInsertEnd(c, Infinity) - 0.01) ?? here.clips[0]) : null;
  const change = (label: string, fn: (job: BatchJob) => Partial<BatchJob> | null) => desk?.apply((job) => fn(job) ?? {}, label);
  /* ----- a place for the texts ----- */
  const placing = useRef<AbortController | null>(null);
  const [finding, setFinding] = useState(false);
  useEffect(() => () => placing.current?.abort(), []);
  /** One look for places at a time; null when it was called off. */
  const looking = async <T,>(what: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
    placing.current?.abort();
    const ctrl = new AbortController();
    placing.current = ctrl;
    setFinding(true);
    try {
      return await what(ctrl.signal);
    } catch (err) {
      if (ctrl.signal.aborted) return null;
      throw err;
    } finally {
      if (placing.current === ctrl) {
        placing.current = null;
        setFinding(false);
      }
    }
  };
  /** Texts to find a place for, once the change that asks for it is on the timeline; `own`: their size is the user's. */
  const [wanted, setWanted] = useState<{ ids: string[]; own: boolean } | null>(null);
  const autoPlace = (ids: string[], own = false) => setWanted((w) => ({ ids: [...new Set([...(w?.ids ?? []), ...ids])], own: own || Boolean(w?.own) }));
  useEffect(() => {
    if (!wanted) return;
    // Settled first: a size being dragged asks at every step.
    const timer = setTimeout(() => {
      setWanted(null);
      const { project: job, kept: story } = latest.current;
      const open = job && openStory(job);
      if (!job || !open) return;
      const all = job.videoTexts ?? [];
      const texts = all.filter((t) => wanted.ids.includes(t.id));
      if (!texts.length) return;
      const first = Math.min(...texts.map((t) => t.start));
      const before = all.filter((t) => t.start < first && !wanted.ids.includes(t.id)).sort((a, b) => b.start - a.start)[0];
      void looking(async (signal) => {
        const frames = await readUnder(texts, job.videoInserts ?? [], story?.seen ?? [], aspect, { signal });
        const placed = placeTexts(texts, frames, { auto: open.story.auto, aspect, measure: measureText, own: wanted.own ? new Set(wanted.ids) : undefined, before });
        const there = latest.current.project;
        if (!there || openStory(there)?.slot.id !== open.slot.id) return;
        if (Object.keys(placed.auto).length) desk?.apply((now) => applyPlaces(now, placed) ?? {}, 'Find room for the words');
        else setNote('The picture under this text could not be read, so it stays where it is.');
      }).catch((err) => reportError(err, { title: 'No place could be found for the words', safe: 'They stay where they are.' }));
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);

  const go = (part: StoryPart, clipId?: string) => {
    const at = parts.find((p) => p.part.id === part.id);
    if (!at) return;
    const clip = clipId ? at.clips.find((c) => c.id === clipId) : null;
    // Playing, from its start; standing still, where its text has come in.
    onSeek((clip ?? at).start + (playing || clip ? 0.01 : (at.end - at.start) * 0.55));
    if (part.text && project?.videoTexts?.some((t) => t.id === part.text) && !clip) onPickText(part.text);
    else onPickClip((clip ?? at.clips[0]).id);
  };
  const [tab, setTab] = useState<'story' | 'shots'>('story');
  const seen = (film?.story.files ?? []).flatMap((key) => kept?.seen?.find((f) => f.key === key) ?? []);
  const learned = useMemo<Learned>(
    () => (film && !film.story.kept && project ? learnFromStory(project, aspect, measureText) : { habits: [], once: [] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project?.videoTexts, project?.videoInserts, project?.videoLooks, film?.story, aspect]
  );
  /** The AI's words come looking as the film's other texts do by now. */
  const offerStyle = { ...(film?.story.mine ? styleOf(traits) : {}), ...toldStyle, ...Object.fromEntries(learned.habits.map((h) => [h.key, h.value])) };
  const [window_, setWindow] = useState<{ kind: 'learned'; learned: Learned; from: string } | { kind: 'style' } | null>(null);
  const keep = () => {
    if (!film) return;
    const what = learned;
    change('Keep the story', keepStory);
    if (what.habits.length || what.once.length) setWindow({ kind: 'learned', learned: what, from: film.slot.name.replace(/^Story: /, '') });
    else setNote('The story is one of your timelines now.');
  };
  const canRemake = Boolean(film && !film.story.kept && inUse > 0 && !learned.habits.length && !learned.once.length && seen.length === film.story.files.length);
  const remake = async (mine: boolean) => {
    if (!film || !desk || mine === film.story.mine || placing.current) return;
    const { plan, group, shape, look } = film.story;
    const way: Style = { ...(mine ? styleOf(traits) : {}), ...toldStyle, ...(options.words !== 'ai' && { noAi: true }) };
    const drawn = makeStory(plan, sourcesFor(seen), { group, shape, aspect, style: way, look, measure: measureText, dubbed: desk.dubbed, mix: project?.videoMix, newId: () => crypto.randomUUID() });
    const id = film.slot.id;
    const made = await looking((signal) => roomFor(drawn, way, seen, aspect, signal)).catch(() => drawn);
    // Another timeline was opened meanwhile: it is not this draft's place any more.
    if (!made || (latest.current.project && openStory(latest.current.project)?.slot.id !== id)) return;
    desk.apply((job) => remakeStory(job, desk.first, made, crypto.randomUUID(), mine), mine ? 'The story in my style' : 'The story without my style');
  };
  const swap = (file: SeenFile, look: StoryLook) => {
    const it = footage.find((f) => f.key === file.key);
    if (!clipHere || !here || !it) return setNote('That file is not in the Media bin any more.');
    if (project && !swapPicture(project, clipHere.id, { file: it.file, ...file }, look, aspect)) return setNote('That shot is shorter than this picture.');
    change('Another picture in the story', (job) => swapPicture(job, clipHere.id, { file: it.file, duration: file.duration, width: file.width, height: file.height }, look, aspect));
    // What is under a text now is another picture: its place is looked for again, unless the user put it there.
    const under = film ? (project?.videoTexts ?? []).filter((t) => t.start < videoInsertEnd(clipHere, Infinity) && t.end > clipHere.start && autoOf(film.story, t)).map((t) => t.id) : [];
    if (under.length) autoPlace(under);
    setNote(`${here.part.role} shows “${look.what || 'this shot'}” now.`);
  };

  return {
    ready: Boolean(desk),
    options,
    setOptions: (patch: Partial<StoryOptions>) => {
      if (patch.language !== undefined || patch.look) keepTextChoice({ ...options, ...patch });
      save({ options: { ...options, ...patch } });
    },
    sourceAspect,
    footage,
    out,
    toggle: (key: string) => save({ out: out.has(key) ? [...out].filter((k) => k !== key) : [...out, key] }),
    chosen,
    addFiles,
    adding,
    note,
    setNote,
    work,
    stop,
    asking,
    setAsking,
    cost,
    listen,
    setListen,
    make,
    run,
    fresh,
    setFresh,
    film,
    versions: film && project ? versionsOf(project, film.story) : [],
    waiting: project ? waitingStories(project) : [],
    parts,
    here,
    clipHere,
    seen,
    aspect,
    texts: project?.videoTexts ?? [],
    room: (part: StoryPart) => (project ? partRoom(project, part) : { less: 0, more: 0 }),
    go,
    resize: (part: StoryPart, by: number) => change(by > 0 ? 'Longer part' : 'Shorter part', (job) => resizePart(job, part.id, by)),
    drop: (part: StoryPart) => change(`Take out ${part.role}`, (job) => dropPart(job, part.id)),
    offer: (part: StoryPart, use: boolean) => {
      const id = crypto.randomUUID();
      change(use ? 'Use the AI’s words' : 'Leave the AI’s words out', (job) => settleOffer(job, part.id, use, (words, key, span) => superText(id, words, key, span, offerStyle, aspect, measureText, film?.story.look)));
      if (use && !offerStyle.place) autoPlace([id], offerStyle.size !== undefined);
    },
    autoPlace,
    finding: finding || wanted !== null,
    isAuto: (item: TextItem) => Boolean(film && autoOf(film.story, item)),
    lookOf: (clipId: string) => {
      const clip = inserts.find((c) => c.id === clipId);
      return clip ? lookOf(clip, kept?.seen ?? []) : null;
    },
    swap,
    tab,
    setTab,
    keep,
    discard: () => film && desk?.apply((job) => discardStory(job, desk.first), 'Discard the story'),
    learned,
    canRemake,
    remake,
    traits,
    changeTraits,
    useMine,
    changeUse,
    inUse,
    window: window_,
    openStyle: () => setWindow({ kind: 'style' }),
    closeWindow: () => setWindow(null),
    remember: (habits: Habit[], from: string) => changeTraits(remember(traits, habits, from, () => crypto.randomUUID())),
  };
};

const quiet = 'h-7 px-2.5 rounded-md border border-[#2a2c31] text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-default';
const main = 'h-7 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white disabled:opacity-40 disabled:hover:bg-indigo-500 cursor-default';
const tiny = 'w-6 h-6 rounded grid place-items-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent cursor-default';
const card = 'rounded-md border border-[#2a2c31] bg-[#101114]';

const Line: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[4.2rem_minmax(0,1fr)] items-center gap-2">
    <span className="text-right text-[11px] text-slate-400">{label}</span>
    <div className="min-w-0 [&>span]:grid [&>span]:grid-flow-col [&>span]:auto-cols-fr [&_button]:!px-1 [&_button]:whitespace-nowrap">{children}</div>
  </div>
);
const Still: React.FC<{ look: StoryLook | null | undefined; thumb?: string | null; time?: string; dim?: boolean }> = ({ look, thumb, time, dim }) => {
  const src = look?.still ? `data:image/jpeg;base64,${look.still}` : thumb;
  return (
    <span className="relative block w-full aspect-video rounded overflow-hidden bg-black">
      {src && <img src={src} alt="" loading="lazy" draggable={false} className={`w-full h-full object-cover ${dim ? 'grayscale brightness-50' : ''}`} />}
      {time && <span className="absolute right-1 bottom-0.5 rounded-[3px] bg-black/75 px-1 text-[10px] leading-[14px] tabular-nums text-white">{time}</span>}
    </span>
  );
};
const Switch: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }> = ({ on, onChange, label, disabled }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className={`relative w-7 h-4 shrink-0 rounded-full transition-colors cursor-default disabled:opacity-40 ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}>
    <span className={`absolute top-[2px] w-3 h-3 rounded-full bg-white transition-all ${on ? 'left-[14px]' : 'left-[2px]'}`} />
  </button>
);

/** Every shot seen, in its files' order; a click puts one in the story when there is one. */
const Shots: React.FC<{ files: SeenFile[]; used?: ReadonlySet<StoryLook>; onPick?: (file: SeenFile, look: StoryLook) => void }> = ({ files, used, onPick }) => (
  <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 items-start">
    {files.flatMap((f, i) =>
      f.looks.map((l, n) => (
        <button
          key={`${f.key}:${n}`}
          type="button"
          disabled={!onPick || !l.use}
          onClick={() => onPick?.(f, l)}
          title={`${f.name}, ${clockOf(l.from)}${l.why ? `\n${l.why}` : ''}`}
          className={`min-w-0 text-left rounded cursor-default !whitespace-normal ${onPick && l.use ? 'hover:brightness-125' : ''}`}
        >
          <span className={`block rounded ring-1 ${used?.has(l) ? 'ring-indigo-400' : 'ring-[#26282e]'}`}>
            <Still look={l} time={clockOf(l.to - l.from)} dim={!l.use} />
          </span>
          <span className="block mt-1 text-[11px] leading-[1.35] text-slate-200">
            {fileLetter(i)}
            {n + 1}. {l.what || 'Not looked at yet'}
          </span>
          {l.what && <span className={`block text-[11px] leading-[1.35] ${l.use ? 'text-slate-500' : 'text-amber-300'}`}>{l.use ? l.why : `Left out: ${l.why || 'cannot be used'}`}</span>}
        </button>
      ))
    )}
  </div>
);

const StyleRow: React.FC<{ s: StoryTool }> = ({ s }) => (
  <div className={`${card} flex items-center gap-2.5 px-2.5 py-2`}>
    <Switch on={s.useMine && s.inUse > 0} disabled={!s.inUse} onChange={s.changeUse} label="Use my style" />
    <span className="flex-1 min-w-0">
      <span className="block text-[12px] font-semibold text-slate-100">My style</span>
      <span className="block text-[11px] text-slate-400 truncate">{s.inUse ? `${s.inUse} thing${s.inUse === 1 ? '' : 's'} learned from your videos` : 'Nothing learned yet'}</span>
    </span>
    <button type="button" onClick={s.openStyle} className={quiet}>
      Open
    </button>
  </div>
);

const LOOKS = [...SUPER_LOOKS.map((l) => ({ value: l.id, label: l.label, description: l.hint })), { value: 'plain', label: 'Plain', description: 'White letters with a soft shadow' }];

const Raw: React.FC<{ s: StoryTool }> = ({ s }) => {
  const input = useRef<HTMLInputElement>(null);
  const [about, setAbout] = useState(s.options.about);
  const length = s.chosen.reduce((n, f) => n + f.duration, 0);
  const own = s.sourceAspect < 0.7 ? '9:16' : Math.abs(s.sourceAspect - 16 / 9) < 0.05 ? '16:9' : 'Original';
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-2.5 p-2.5 [&>*]:shrink-0">
        {s.waiting.length > 0 && !s.film && <p className="text-[11px] text-slate-400">A story draft waits on “{s.waiting[0].name}”: open it from the timeline’s name over the picture.</p>}
        <span className="text-[11px] font-semibold text-slate-300">
          Raw footage{length > 0 && ` · ${minutes(length)}`}
        </span>
        {s.footage.map((f) => {
          const on = !s.out.has(f.key);
          return (
            <button key={f.key} type="button" role="checkbox" aria-checked={on} aria-label={f.name} onClick={() => s.toggle(f.key)} title={on ? 'In the story: click to leave it out' : 'Left out: click to use it'} className={`${card} grid grid-cols-[60px_minmax(0,1fr)_18px] items-center gap-2.5 p-1 pr-2.5 text-left cursor-default hover:border-slate-600`}>
              <Still look={null} thumb={f.thumb} dim={!on} />
              <span className="min-w-0">
                <span className={`block truncate text-[12px] ${on ? 'text-slate-100' : 'text-slate-500'}`}>{f.name}</span>
                <span className="block text-[11px] text-slate-500 tabular-nums">{clockOf(f.duration)}</span>
              </span>
              <span className={`w-4 h-4 rounded border grid place-items-center ${on ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-600'}`}>{on && <Check className="w-3 h-3" />}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => input.current?.click()} disabled={s.adding} className={quiet}>
          {s.adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />}
          Add footage
        </button>
        <input
          ref={input}
          type="file"
          accept={VIDEO_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            void s.addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        <Line label="Length">
          <Segmented value={String(s.options.seconds)} options={[['20', '20 s'], ['45', '45 s'], ['90', '90 s'], ['0', 'Auto']]} onChange={(v) => s.setOptions({ seconds: Number(v) })} label="How long the film is" />
        </Line>
        {own !== '9:16' && (
          <Line label="Shape">
            <Segmented<StoryOptions['shape']> value={s.options.shape} options={[['source', own], ['9:16', '9:16']]} onChange={(shape) => s.setOptions({ shape })} label="The film's shape" />
          </Line>
        )}
        <Line label="Super text">
          <Segmented<StoryOptions['words']> value={s.options.words} options={[['own', 'As said'], ['ai', '+ AI’s'], ['none', 'None']]} onChange={(words) => s.setOptions({ words })} label="Words on the picture" />
        </Line>
        {s.options.words !== 'none' && (
          <>
            <Line label="Text in">
              <Select size="sm" className="w-full" ariaLabel="The language of the words on the picture" value={s.options.language ?? ''} onChange={(language) => s.setOptions({ language })} options={[{ value: '', label: 'As spoken' }, ...languageOptions(DEFAULT_LANGUAGES)]} />
            </Line>
            <Line label="Design">
              <Select size="sm" className="w-full" ariaLabel="The design of the words on the picture" value={s.options.look ?? 'plain'} onChange={(look) => s.setOptions({ look: look as StoryOptions['look'] })} options={LOOKS} />
            </Line>
          </>
        )}
        <textarea
          value={about}
          rows={2}
          onChange={(e) => setAbout(e.target.value)}
          onBlur={() => about !== s.options.about && s.setOptions({ about })}
          aria-label="What the film is about"
          placeholder="What should people feel at the end? (optional)"
          className="w-full rounded-md border border-[#2a2c31] bg-[#0b0c0e] px-2 py-1.5 text-[12px] leading-relaxed text-slate-100 placeholder:text-slate-500 resize-none focus:outline-none focus:border-indigo-400"
        />
        <StyleRow s={s} />
        {s.asking && (
          <div role="group" aria-label="What it costs" className="rounded-md border border-indigo-400/50 bg-indigo-500/10 p-2.5 flex flex-col gap-2 text-[11.5px] leading-relaxed text-slate-200">
            <span className="font-semibold">This uses your keys</span>
            {s.cost.stills > 0 && <span>Your AI sees up to {s.cost.stills} stills and plans the film.</span>}
            {s.cost.hear > 0 && (
              <span className="flex items-start gap-2">
                <Switch on={s.listen} onChange={s.setListen} label="Hear what is said" />
                <span className="flex-1">{s.listen ? `ElevenLabs hears ${minutes(s.cost.hear)} of sound, once.` : 'What is said is not heard: a film of pictures only.'}</span>
              </span>
            )}
            <span className="flex gap-2">
              <button type="button" onClick={() => void s.run(false)} className={main}>
                Go on
              </button>
              <button type="button" onClick={() => s.setAsking(false)} className={quiet}>
                Not now
              </button>
            </span>
          </div>
        )}
      </div>
      <Foot note={s.note}>
        <button type="button" onClick={s.make} disabled={!s.chosen.length || s.asking || !s.ready} className={main}>
          Make the story
        </button>
        {s.film && (
          <button type="button" onClick={() => s.setFresh(false)} className={quiet}>
            Back
          </button>
        )}
        <span className="text-[11px] text-slate-500 truncate">{s.cost.stills > 0 || s.cost.hear > 0 ? 'Shows the cost first' : 'Uses your AI key'}</span>
      </Foot>
    </>
  );
};

const Foot: React.FC<{ note?: string | null; children: React.ReactNode }> = ({ note, children }) => (
  <div className="shrink-0 border-t border-black bg-slate-900/60 p-2.5 flex flex-col gap-2">
    {note && (
      <p role="status" className="text-[11.5px] leading-relaxed text-emerald-300">
        {note}
      </p>
    )}
    <div className="flex items-center gap-2 min-w-0">{children}</div>
  </div>
);

const Working: React.FC<{ s: StoryTool }> = ({ s }) => {
  const { phase, share, seen } = s.work!;
  const count = seen.reduce((n, f) => n + f.looks.length, 0);
  const left = seen.reduce((n, f) => n + f.looks.filter((l) => !l.use).length, 0);
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-2.5 p-2.5 [&>*]:shrink-0">
        <span role="status" className="text-[12px] font-semibold text-slate-100">
          {PHASES[phase]}…
        </span>
        <span className="block h-1 rounded-full bg-slate-800 overflow-hidden">
          <span className={`block h-full bg-indigo-400 transition-[width] ${phase === 'plan' ? 'animate-pulse' : ''}`} style={{ width: `${phase === 'plan' ? 100 : Math.round(share * 100)}%` }} />
        </span>
        <span className="text-[11px] text-slate-400">{phase === 'place' ? 'On this computer, away from faces and logos' : count > 0 ? `${count} shot${count === 1 ? '' : 's'} seen${left ? ` · ${left} left out` : ''}` : 'On this computer; nothing is sent yet'}</span>
        <Shots files={seen} />
      </div>
      <Foot>
        <button type="button" onClick={s.stop} className={quiet}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          Stop
        </button>
        <span className="text-[11px] text-slate-500 truncate">What is done is kept</span>
      </Foot>
    </>
  );
};

const PartCard: React.FC<{ s: StoryTool; at: StoryTool['parts'][number]; only: boolean }> = ({ s, at, only }) => {
  const { part, clips, start, end } = at;
  const look = s.lookOf(clips[0].id);
  const text = s.texts.find((t) => t.id === part.text)?.text.replace(/\s+/g, ' ');
  const room = s.room(part);
  const on = s.here?.part.id === part.id;
  return (
    <div onClick={() => s.go(part)} title={part.why} className={`${card} grid grid-cols-[86px_minmax(0,1fr)] gap-2.5 p-1.5 cursor-default ${on ? '!border-indigo-400 !bg-[#171a2b]' : 'hover:border-slate-600'}`}>
      <Still look={look?.look} time={clips.length > 1 ? `${clips.length} shots` : undefined} />
      <div className="min-w-0 flex flex-col">
        <button type="button" onClick={() => s.go(part)} className="text-left truncate text-[11px] leading-[18px] text-slate-400 cursor-default">
          <span className="font-semibold text-slate-100">{part.role}</span>
          {look?.look.what && ` · ${look.look.what}`}
        </button>
        <span className={`truncate text-[12px] leading-[19px] ${text ? 'font-semibold text-slate-100' : 'text-slate-500'}`} title={part.heard ? `Heard: ${part.heard}` : 'Nobody speaks here'}>
          {text || (part.offer ? 'No text yet' : 'No text')}
        </span>
        <div className="flex items-center -ml-1.5" onClick={(e) => e.stopPropagation()}>
          <button type="button" disabled={room.less < 0.1} onClick={() => s.resize(part, -0.4)} title={room.less < 0.1 && part.heard ? 'As short as what is said in it' : 'Shorter'} aria-label={`${part.role}: shorter`} className={tiny}>
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="min-w-[2.4rem] text-center text-[11px] tabular-nums text-slate-200">{(end - start).toFixed(1)} s</span>
          <button type="button" disabled={room.more < 0.1} onClick={() => s.resize(part, 0.4)} title="Longer" aria-label={`${part.role}: longer`} className={tiny}>
            <Plus className="w-3.5 h-3.5" />
          </button>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => {
              s.go(part, clips[0].id);
              s.setTab('shots');
            }}
            title="Another shot"
            aria-label={`${part.role}: another shot`}
            className={tiny}
          >
            <Replace className="w-3.5 h-3.5" />
          </button>
          <button type="button" disabled={only} onClick={() => s.drop(part)} title="Take this part out and close the gap" aria-label={`${part.role}: take out`} className={tiny}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {part.offer && (
        <div onClick={(e) => e.stopPropagation()} className="col-span-2 rounded bg-amber-400/10 px-2 py-1.5 flex items-center gap-1.5">
          <span className="flex-1 min-w-0 text-[11px] leading-snug text-amber-200">
            Written by AI: <span className="font-semibold">{part.offer}</span>
          </span>
          <button type="button" onClick={() => s.offer(part, true)} className={`${quiet} !h-6 !px-2 !text-[11px]`}>
            Use
          </button>
          <button type="button" onClick={() => s.offer(part, false)} className={`${quiet} !h-6 !px-2 !text-[11px]`}>
            Leave out
          </button>
        </div>
      )}
    </div>
  );
};

const Film: React.FC<{ s: StoryTool; onSwitch?: (id: string) => void }> = ({ s, onSwitch }) => {
  const { slot, story } = s.film!;
  const at = s.versions.findIndex((v) => v.id === slot.id);
  const shots = s.seen.reduce((n, f) => n + f.looks.length, 0);
  const total = s.parts.length ? Math.max(...s.parts.map((p) => p.end)) : 0;
  const used = new Set(s.parts.flatMap((p) => p.clips.flatMap((c) => s.lookOf(c.id)?.look ?? [])));
  const n = s.learned.habits.length;
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-2 p-2.5 [&>*]:shrink-0">
        {!story.kept && s.inUse > 0 && (s.canRemake || story.mine) && (
          <div className={`${card} flex items-center gap-2 px-2.5 py-1.5`}>
            <span className="flex-1 min-w-0 text-[11.5px] text-slate-200 truncate">{story.mine ? 'Drafted in your style' : 'Drafted plain'}</span>
            <span title={s.canRemake ? undefined : 'You changed this draft: it stays as you made it'} className={s.canRemake ? '' : 'opacity-40 pointer-events-none'}>
              <Segmented<'mine' | 'plain'> value={story.mine ? 'mine' : 'plain'} options={[['mine', 'Mine'], ['plain', 'Plain']]} onChange={(v) => s.remake(v === 'mine')} label="With my style or without it" />
            </span>
          </div>
        )}
        <div className="[&>span]:grid [&>span]:grid-cols-2">
          <Segmented<'story' | 'shots'> value={s.tab} options={[['story', 'Story'], ['shots', `Shots · ${shots}`]]} onChange={s.setTab} label="The story or the shots" />
        </div>
        {s.tab === 'shots' ? (
          <>
            <p className="text-[11px] text-indigo-200">{s.here ? `Click a shot to show it in ${s.here.part.role}, at the playhead` : 'No picture at the playhead'}</p>
            <Shots files={s.seen} used={used} onPick={s.here ? s.swap : undefined} />
          </>
        ) : (
          <>
            <div className="flex items-center gap-0.5">
              <span className="text-[12px] font-semibold text-slate-100 truncate">{story.kept ? slot.name : `Version ${Math.max(0, at) + 1} of ${s.versions.length}`}</span>
              {!story.kept && s.versions.length > 1 && onSwitch && (
                <>
                  <button type="button" disabled={at <= 0} onClick={() => onSwitch(s.versions[at - 1].id)} title="The version before" aria-label="The version before" className={tiny}>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" disabled={at < 0 || at >= s.versions.length - 1} onClick={() => onSwitch(s.versions[at + 1].id)} title="The version after" aria-label="The version after" className={tiny}>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <span className="flex-1" />
              <span className="text-[11px] tabular-nums text-slate-400">{total.toFixed(1)} s</span>
            </div>
            {s.parts.map((p) => (
              <PartCard key={p.part.id} s={s} at={p} only={s.parts.length < 2} />
            ))}
            {!story.kept && (
              <button type="button" onClick={() => void s.run(true)} title="Another film of the same footage, beside this one (uses your AI key)" className={quiet}>
                Another version
              </button>
            )}
          </>
        )}
      </div>
      <Foot note={s.note}>
        {story.kept ? (
          <>
            <span className="flex-1 text-[11.5px] text-emerald-300 truncate">Kept as a timeline</span>
            <button type="button" onClick={() => s.setFresh(true)} className={quiet}>
              New story
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={s.keep} title="Make it one of your timelines" className={main}>
              Keep
            </button>
            <button type="button" onClick={s.discard} title="Throw the draft away and go back to your timeline" className={quiet}>
              Discard
            </button>
            <span className="flex-1 text-right text-[11px] text-slate-500 truncate" title={s.learned.habits.map((h) => `${h.label}: ${h.show}`).join('\n') || undefined}>
              {n > 0 ? `Noticed ${n} habit${n === 1 ? '' : 's'}` : 'A draft until you keep it'}
            </span>
          </>
        )}
      </Foot>
    </>
  );
};

export const StoryPanel: React.FC<{ story: StoryTool; onSwitch?: (id: string) => void }> = ({ story: s, onSwitch }) => {
  const { setNote } = s;
  const film = s.film?.slot.id;
  // What was said of the last thing done goes with the next.
  const clear = useCallback(() => setNote(null), [setNote]);
  useEffect(() => clear, [film, clear]);
  return (
    <>
      {s.work ? <Working s={s} /> : s.film && !s.fresh ? <Film s={s} onSwitch={onSwitch} /> : <Raw s={s} />}
      {s.window?.kind === 'learned' && <LearnedFromVideo learned={s.window.learned} onClose={s.closeWindow} onRemember={(habits) => s.remember(habits, s.window?.kind === 'learned' ? s.window.from : '')} />}
      {s.window?.kind === 'style' && <MyStyleWindow traits={s.traits} onChange={s.changeTraits} use={s.useMine} onUse={s.changeUse} onClose={s.closeWindow} />}
    </>
  );
};
