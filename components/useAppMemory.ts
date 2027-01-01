import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BatchJob, SpeakerVoice } from '../types';
import { CAPTION_PRESETS, DEFAULT_CAPTION_STYLE, normalizeCaptionStyle, type CaptionStyle } from '../services/captionStyle';
import { isEditOnly } from '../services/editOnly';
import type { Voice, VoiceExpression } from '../services/elevenLabsService';
import { reportError } from '../services/errorPopup';
import { BUILT_IN_PRESETS, readOwnPresets } from '../services/exportPresets';
import { LIST_KINDS } from '../services/exportView';
import { keepTicks, readTicks, type Ticks } from '../services/exportTicks';
import { fetchLearned } from '../services/learnedLines';
import { bookOf, isOwnStyle } from '../services/ownStyles';
import {
  addItems,
  changeMemory,
  inOrder,
  itemFits,
  keepForSadhguru,
  keptForSadhguru,
  loadMemory,
  memoryLoaded,
  memoryNow,
  rememberedStyle,
  rememberedVoices,
  setMemoryProject,
  startKindOf,
  startPlan,
  useMemory,
  type MemoryAbout,
  type MemoryItem,
  type MemorySet,
  type ProjectMemory,
  type StartKind,
} from '../services/memory';
import { askHabit, askWord, givesWay, noted, notedInDub, notedInExport, wordHabits, type Asked, type Noted } from '../services/memoryWatch';
import { projectName } from '../services/projects';
import { speakerOf } from '../services/speakers';
import { isCartesiaVoice } from '../services/cartesiaService';
import { isSadhguruName, isSadhguruVoice, madeForOtherLanguage } from '../services/speakerVoice';
import { hasTranscript } from '../services/steps';
import { DEFAULT_SRT_OPTIONS, loadSrtOptions, saveSrtOptions, type SrtOptions } from '../services/srtService';
import { measureText } from '../services/storyApi';
import { openStory } from '../services/story';
import type { SyncOptions } from '../services/syncService';
import { pickLengthByHand } from './SyncJoinSettings';
import { defaultSyncOptions, readOptions } from './SyncPanel';

/*
 * The memory at work in the open project (services/memory.ts): its settings
 * put on as a project starts, every request told which project it is about,
 * and the work watched for what the user does the same way again and again
 * (services/memoryWatch.ts).
 */

/** An export starting: its ticks as kept for the next time, and what its files are called (components/ExportNav.tsx). */
export const EXPORTED_EVENT = 'dhvani:exported';
/** The subtitle settings kept on this computer changed outside their own windows. */
export const SRT_OPTIONS_EVENT = 'dhvani:srt-options';
const SRT_PART = ['maxLinesPerCue', 'maxCharsPerLine', 'maxWordsPerLine', 'maxDurationSeconds', 'includePunctuation'] as const;
const srtPart = (o: SrtOptions) => Object.fromEntries(SRT_PART.map((k) => [k, o[k]])) as Required<Pick<SrtOptions, (typeof SRT_PART)[number]>>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What the app does unless told otherwise: no habit of the user's. */
const isUsual = (set: MemorySet): boolean => {
  if (set.kind === 'expression') return set.value === 'off';
  if (set.kind === 'sync') return set.preset === 'natural';
  if (set.kind === 'srt') return same(set.options, srtPart(DEFAULT_SRT_OPTIONS));
  if (set.kind === 'captions') return same(normalizeCaptionStyle(set.style), DEFAULT_CAPTION_STYLE);
  // One file of a kind is what the window opens with anyway.
  if (set.kind === 'export') return set.ticks.on.reduce((n, kind) => n + Math.max(1, set.ticks.picks[kind]?.length ?? 1), 0) < 2;
  return false;
};

/** Every file the Export window can be told to tick, for saying one in words. */
export const exportCatalog = () => [
  ...[...BUILT_IN_PRESETS, ...readOwnPresets()].map((p) => ({ id: `video:${p.id}`, name: `Video: ${p.name}` })),
  { id: 'srt:srt', name: 'Subtitles (SRT)' },
  { id: 'audio:wav', name: 'Dub audio (WAV)' },
  { id: 'audio:mp3', name: 'Dub audio (MP3)' },
  { id: 'davinci:package', name: 'DaVinci Resolve folder' },
  { id: 'project:full', name: 'The whole project (.dhvani)' },
  { id: 'script:docx', name: 'Script and transcript (Word)' },
];

export interface MemoryHere {
  id: string;
  name: string;
  about: MemoryAbout;
}
export type AppMemory = ReturnType<typeof useAppMemory>;

export const useAppMemory = ({
  job,
  style,
  language: selectedLanguage,
  voices,
  mainVoice,
  expression,
  onExpression,
  updateJob,
  updateJobWith,
}: {
  job: BatchJob | null;
  /** The translation style the project is written in (its `promptPresetId`, or the app's choice). */
  style: string;
  language: string;
  voices: Voice[];
  /** The voice the lead speaker reads in. */
  mainVoice: string;
  expression: VoiceExpression;
  onExpression: (e: VoiceExpression) => void;
  updateJob: (id: string, updates: Partial<BatchJob>) => void;
  updateJobWith: (id: string, change: (job: BatchJob) => Partial<BatchJob>, step?: { label?: string; key?: string }) => void;
}) => {
  const memory = useMemory();
  useEffect(() => {
    // An older backend has no memory: the app works without.
    const load = () => void loadMemory().catch(() => {});
    load();
    // Told in another window meanwhile.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, []);

  const language = job?.language || selectedLanguage;
  const voiceOf = useCallback((id: string | undefined) => voices.find((v) => v.voice_id === id), [voices]);
  const people = useMemo(() => {
    if (!job) return [];
    const names = [...new Set((job.segments ?? []).map(speakerOf).filter(Boolean))];
    const reading = names.length ? [mainVoice, ...Object.values(job.cast ?? {}).map((c) => c?.voiceId)] : [];
    const his = reading.some((id) => {
      const v = voiceOf(id);
      return v && isSadhguruVoice(v);
    });
    return [...new Set([...(his || isSadhguruName(projectName(job)) ? ['Sadhguru'] : []), ...names])];
  }, [job?.segments, job?.cast, job?.name, job?.file, mainVoice, voiceOf]);
  const reels = Boolean(job && (job.videoFrame?.ratio === '9:16' || job.videoStory?.options?.shape === '9:16'));
  const off = job?.memory?.off;
  const about = useMemo<MemoryAbout>(() => ({ language, people, reels, off: off ?? [] }), [language, people, reels, off]);
  // Before anything on the page can ask the server for something.
  const ownStyle = isOwnStyle(style) ? style : '';
  useLayoutEffect(() => setMemoryProject(job ? about : null, ownStyle), [job?.id, about, ownStyle]);

  /* ----- settings put on as a project starts ----- */
  const live = useRef({ job, expression, onExpression, updateJob, updateJobWith, about, language, selectedLanguage, voiceOf, mainVoice, worded: false });
  live.current = { ...live.current, job, expression, onExpression, updateJob, updateJobWith, about, language, selectedLanguage, voiceOf, mainVoice };
  /** What was put on in the project that just started, for the corner to say. */
  const [started, setStarted] = useState<{ project: string; ids: string[] } | null>(null);
  const readSetting = (kind: StartKind): unknown => {
    const now = live.current;
    if (kind === 'expression') return now.expression;
    if (kind === 'sync') return readOptions(now.job?.syncOptions);
    if (kind === 'srt') return loadSrtOptions();
    if (kind === 'captions') return now.job?.captionStyle ?? null;
    return readTicks();
  };
  /** As the app has it with nothing picked. */
  const usualSetting = (kind: StartKind): unknown => (kind === 'expression' ? 'off' : kind === 'sync' ? defaultSyncOptions() : kind === 'srt' ? DEFAULT_SRT_OPTIONS : null);
  const putSettings = (id: string, plan: NonNullable<ReturnType<typeof startPlan>>) => {
    const now = live.current;
    const updates: Partial<BatchJob> = { memory: plan.memory };
    for (const [kind, value] of Object.entries(plan.put) as [StartKind, unknown][]) {
      if (kind === 'expression') now.onExpression(value as VoiceExpression);
      else if (kind === 'sync') updates.syncOptions = typeof value === 'string' ? pickLengthByHand(readOptions(now.job?.syncOptions), value as Parameters<typeof pickLengthByHand>[1]) : (value as SyncOptions);
      else if (kind === 'srt') {
        saveSrtOptions({ ...loadSrtOptions(), ...(value as SrtOptions) });
        window.dispatchEvent(new Event(SRT_OPTIONS_EVENT));
      } else if (kind === 'captions') updates.captionStyle = value && Object.keys(value).length ? (value as Partial<CaptionStyle>) : null;
      else if (value) keepTicks(value as Ticks);
    }
    now.updateJob(id, updates);
  };
  const settle = (id: string, items: MemoryItem[], where: MemoryAbout, own: ProjectMemory) => {
    const plan = startPlan(items, where, own, readSetting, usualSetting);
    if (plan) putSettings(id, plan);
    return plan;
  };
  // Only projects made since there is a memory: one the user worked on before stays as they left it.
  const isNew = Boolean(job?.memory);
  useEffect(() => {
    const now = live.current.job;
    if (!now?.memory || !memoryLoaded() || !memory.on) return;
    const first = !now.memory.done;
    // Made while the memory was off, and dubbed since: past starting.
    if (first && now.syncEpoch) {
      live.current.updateJob(now.id, { memory: { ...now.memory, done: memory.items.filter(startKindOf).map((it) => it.id) } });
      return;
    }
    const plan = settle(now.id, memory.items, about, now.memory);
    if (first) {
      const used = memory.items.filter((it) => itemFits(it, about)).map((it) => it.id);
      if (!plan) live.current.updateJob(now.id, { memory: { ...now.memory, done: [] } });
      if (used.length) setStarted({ project: now.id, ids: used });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, isNew, memory.items, memory.on, about]);

  // Said once, at the start: with the first line of a transcript the work goes on, and the card is out of its way.
  // Reading the sound leaves a line with no words in it: that is not yet one.
  const working = hasTranscript(job?.segments ?? []) || Boolean(job?.syncEpoch);
  useEffect(() => {
    if (working) setStarted(null);
  }, [working]);

  /* ----- the work watched ----- */
  const [asked, setAsked] = useState<Asked | null>(null);
  const askedOf = useRef<string | undefined>(undefined);
  // Asked about one project: gone with it.
  useEffect(() => {
    if (askedOf.current !== job?.id) setAsked(null);
  }, [job?.id]);
  const ask = (what: Asked | null) => {
    if (!what || !memoryNow().on) return;
    askedOf.current = live.current.job?.id;
    setAsked((now) => now ?? what);
  };
  /** Words the learned lines settle already, by language or own style. */
  const taught = useRef<{ language: string; words: Set<string> } | null>(null);
  const book = bookOf(style, language);
  useEffect(() => {
    if (!job || !memory.on || !memoryLoaded() || asked) return;
    const timer = window.setTimeout(async () => {
      const found = wordHabits(job.segments ?? [], job);
      if (!found.length) return;
      if (taught.current?.language !== book) {
        const kept = await fetchLearned(language, { book }).catch(() => null);
        taught.current = { language: book, words: new Set(kept?.words.map((w) => w.word) ?? []) };
      }
      if (live.current.job?.id !== job.id) return;
      for (const word of found) {
        const what = askWord(memoryNow(), language, word, taught.current!.words, live.current.about);
        if (what) return ask(what);
      }
    }, 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.segments, job?.id, language, book, memory.on, memory.rev, asked]);

  const note = (found: Noted[]) => {
    const now = live.current;
    if (!now.job || !found.length || !memoryNow().on || !memoryLoaded()) return;
    const project = now.job.id;
    void changeMemory((m) => ({ ...m, log: noted(m.log, project, found, Date.now()) }))
      .then(() => ask(askHabit(memoryNow(), found, live.current.about, isUsual)))
      .catch(() => {});
  };
  // A dub made: another Sync of the same project, not another project opened.
  const epoch = useRef<{ id?: string; epoch?: string | null }>({});
  useEffect(() => {
    const was = epoch.current;
    epoch.current = { id: job?.id, epoch: job?.syncEpoch };
    if (!job || was.id !== job.id || !job.syncEpoch || was.epoch === job.syncEpoch || isEditOnly(job) || !job.syncReport?.units?.length) return;
    const options = readOptions(job.syncOptions);
    const preset = options.lengthAuto === false && options.preset && options.preset !== 'custom' ? options.preset : null;
    note(notedInDub({
      cast: Object.entries(job.cast ?? {}).map(([speaker, c]) => ({ speaker, voiceId: c?.voiceId ?? '', voice: voiceOf(c?.voiceId)?.name ?? '', picked: !c?.auto })),
      expression,
      preset,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.syncEpoch, job?.syncReport]);
  useEffect(() => {
    const exported = (e: Event) => {
      const { ticks, files } = (e as CustomEvent<{ ticks: Ticks; files: string[] }>).detail;
      const now = live.current.job;
      if (!now) return;
      const tall = now.videoFrame?.ratio === '9:16';
      const aspect = tall ? 9 / 16 : 16 / 9;
      const style = now.captionStyle ? normalizeCaptionStyle(now.captionStyle) : null;
      const look = style && CAPTION_PRESETS.find((p) => Object.entries(p.style).every(([k, v]) => same(style[k as keyof CaptionStyle], v)))?.label;
      const making = (kind: (typeof LIST_KINDS)[number]) => ticks.on.includes(kind);
      note(notedInExport({
        srt: making('srt') ? srtPart(loadSrtOptions()) : null,
        captions: style && making('video') ? { style: { ...now.captionStyle }, name: look ?? 'your own' } : null,
        ticks: { on: ticks.on, picks: Object.fromEntries(ticks.on.flatMap((k) => (ticks.picks[k] ? [[k, ticks.picks[k]]] : []))) },
        files,
        // Story's own texts are My style's to learn from.
        texts: making('video') && !openStory(now)
          ? (now.videoTexts ?? []).filter((t) => t.text.trim() && t.title === 'none' && !t.comp && !t.lottie && !t.icon && !t.screen && !t.sub2 && !t.copy && !t.kinetic).map((item) => {
              const { w, h } = measureText(item, aspect);
              return { item, box: { x: item.x - w / 2, y: item.y - h / 2, w, h } };
            })
          : [],
        aspect,
      }));
    };
    window.addEventListener(EXPORTED_EVENT, exported);
    return () => window.removeEventListener(EXPORTED_EVENT, exported);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----- saying yes, no, and not here ----- */
  const fail = (err: unknown) => reportError(err, { title: 'The memory could not be saved', safe: 'What it knew before is unchanged.' });
  /** An item kept, and used in the open project at once. */
  const keep = (item: Omit<MemoryItem, 'id' | 'on' | 'at'>, replaces: string[] = []) => {
    const fresh: MemoryItem = { ...item, id: crypto.randomUUID(), on: true, at: Date.now() };
    return changeMemory((m) => addItems(m, [fresh], replaces)).then(() => {
      const now = live.current;
      if (!now.job || !itemFits(fresh, now.about)) return fresh;
      // Said now, it is meant for what is open too, new or not.
      if (startKindOf(fresh)) settle(now.job.id, memoryNow().items, now.about, now.job.memory ?? { off: [], done: memoryNow().items.filter((it) => it.id !== fresh.id && startKindOf(it)).map((it) => it.id) });
      const { set } = fresh;
      if (set?.kind === 'voice') {
        const speaker = [...new Set((now.job.segments ?? []).map(speakerOf))].find((s) => s.trim().toLowerCase() === set.speaker.trim().toLowerCase());
        if (speaker) now.updateJobWith(now.job.id, (j) => ({ cast: { ...j.cast, [speaker]: { ...(j.cast?.[speaker] as SpeakerVoice | undefined), voiceId: set.voiceId, auto: undefined } } }), { label: `Voice of ${speaker}` });
      }
      return fresh;
    });
  };
  const answer = (scope: string | null) => {
    if (!asked) return;
    const { key, area, text, seen, set } = asked;
    setAsked(null);
    if (scope === null) return void changeMemory((m) => ({ ...m, refused: [...m.refused, key] })).catch(fail);
    // What it was seen in has it already: nothing to put on here.
    void changeMemory((m) => addItems(m, [{ id: crypto.randomUUID(), area, text, how: 'seen', seen, scope, on: true, at: Date.now(), set }], givesWay(m.items, set, scope, about))).catch(fail);
  };
  /** On or off in the open project alone. */
  const useHere = (id: string, on: boolean) => {
    const now = live.current.job;
    if (!now) return;
    const own: ProjectMemory = now.memory ?? { off: [], done: [] };
    const next = { ...own, off: on ? own.off.filter((x) => x !== id) : [...own.off, id] };
    const plan = startKindOf(memory.items.find((it) => it.id === id) ?? {}) ? startPlan(memory.items, { ...about, off: next.off }, next, readSetting, usualSetting) : null;
    if (plan) putSettings(now.id, plan);
    else updateJob(now.id, { memory: next });
  };

  /* ----- Sadhguru's voice: the last one the user picked for him in a dub language is his in every project ----- */
  /** Lines in the dub language: from then on the project's language is settled. */
  const worded = Boolean(job && job.targetSource !== 'pending' && job.segments?.some((s) => (s.textTarget ?? s.targetText ?? '').trim()));
  live.current.worded = worded;
  const keepSadhguruVoice = (project: BatchJob | null, voiceId: string) => {
    const now = live.current;
    if (!memoryNow().on || !memoryLoaded()) return;
    const his = project?.language || now.selectedLanguage;
    const engine = isCartesiaVoice(voiceId) ? 'cartesia' : 'elevenlabs';
    // Picked twice in a row: what stood there before the first is what may come back.
    const was = project?.sadhguruPick?.language === his ? project.sadhguruPick.was : keptForSadhguru(memoryNow().items, his, engine);
    void changeMemory((m) => keepForSadhguru(m, his, engine, { id: voiceId, name: now.voiceOf(voiceId)?.name ?? '' })).catch(fail);
    if (project && !(project.id === now.job?.id && now.worded)) now.updateJob(project.id, { sadhguruPick: { voiceId, language: his, was } });
  };
  const pick = job?.sadhguruPick;
  useEffect(() => {
    if (!job || !pick || !memoryLoaded()) return;
    if (pick.language === language) {
      if (worded) updateJob(job.id, { sadhguruPick: undefined });
      return;
    }
    // Picked first, the dub language set after: the voice was for this one, unless it was made for another.
    const voice = voiceOf(pick.voiceId);
    if (!voice || madeForOtherLanguage(voice, language)) return updateJob(job.id, { sadhguruPick: undefined });
    const engine = isCartesiaVoice(pick.voiceId) ? 'cartesia' : 'elevenlabs';
    const { items, on } = memoryNow();
    if (on && keptForSadhguru(items, pick.language, engine)?.id === pick.voiceId) {
      void changeMemory((m) => keepForSadhguru(keepForSadhguru(m, pick.language, engine, pick.was), language, engine, { id: pick.voiceId, name: voice.name })).catch(fail);
    }
    updateJob(job.id, { sadhguruPick: worded ? undefined : { voiceId: pick.voiceId, language, was: keptForSadhguru(items, language, engine) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, pick, language, worded]);

  /** Everything that is for the open project, on or off in it, by the order of the work. */
  const here = useMemo(() => (job && memory.on ? inOrder(memory.items.filter((it) => itemFits(it, { ...about, off: [] }))) : []), [job?.id, memory, about]);
  const engine = isCartesiaVoice(mainVoice) ? 'cartesia' : 'elevenlabs';
  const voicesByName = useMemo(() => (memory.on ? rememberedVoices(memory.items, about, engine) : {}), [memory, about, engine]);
  /** The same for a dub in `language`, whatever is open. */
  const voicesFor = useCallback(
    (inLanguage: string) => (memoryNow().on ? rememberedVoices(memoryNow().items, { ...live.current.about, language: inLanguage }, isCartesiaVoice(live.current.mainVoice) ? 'cartesia' : 'elevenlabs') : {}),
    []
  );
  const styleFor = useCallback((tall: boolean) => (memoryNow().on ? rememberedStyle(memoryNow().items, { ...live.current.about, reels: tall }) : {}), []);
  return {
    memory,
    about,
    project: job ? projectName(job) : null,
    here,
    useHere,
    keep,
    asked,
    answer,
    started: started && started.project === job?.id ? started : null,
    seenStart: () => setStarted(null),
    voices: voicesByName,
    voicesFor,
    keepSadhguruVoice,
    styleFor,
  };
};
