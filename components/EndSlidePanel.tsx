import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Film, Loader2, MoreHorizontal, PencilLine, Plus, Trash2, X } from 'lucide-react';
import type { BatchJob } from '../types';
import { changeEndSlide, endSlideOn, endingOnTimeline, freshNow, lengthFrom, movedByHand, putEndSlide, slideByHand, soundsUnder, takeOffEndSlide, withLengthOf, type EndSlideOn, type EndingFound, type SlideKind, type SlideShape, type SlideSound } from '../services/endSlide';
import { SHAPES, SLIDE_ACCEPT, deleteSlide, endSlidesNow, findEnding, giveSlideFiles, loadEndSlides, makeEndSlide, pickSlide, renameSlide, setSlideLength, slideLanguage, slideSound, switchEndSlides, useEndSlides, withSlideId } from '../services/endSlideStore';
import { AFTER_SECONDS, aspectOfShape, lengthForAll, shapeOf, slideKind } from '../server/lib/endSlidePlan.js';
import { insertSpeed, type VideoInsert } from '../services/videoEdit';
import { videoInsertClipKey } from '../services/videoInsertAudio';
import { reportError } from '../services/errorPopup';
import { InspectorCard, InspectorToggle } from './InspectorCard';
import { Select } from './Select';
import { PopupMenu } from './VideoInsertLane';

/*
 * Video edit's End slide (2027-01-02, docs/end-slide-mock.html): the user's
 * own slides, given once, over Media; and its card in the Inspector. Where
 * one goes and how long it is comes from the original's own ending, found in
 * the video's last seconds. After a dub it goes on by itself (App.tsx).
 *
 * The user may want every slide as long as they say instead: one length for
 * reels, one for wide videos (docs/end-slide-length-mock.html, A).
 */

export interface EndSlideDesk {
  project: BatchJob;
  /** The project's own video, V1. */
  video: () => Promise<Blob | null>;
  /** The timeline picture's shape, width / height. */
  aspect: () => number;
  apply: (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string) => void;
  onSeek: (t: number) => void;
}

const FOLD_KEY = 'dhvani.videoEdit.endSlideFolded';
const readFold = () => {
  try {
    return localStorage.getItem(FOLD_KEY) === '1';
  } catch {
    return false;
  }
};
const clock = (t: number) => {
  const hundredths = Math.round(t * 100);
  const [h, m, s] = [Math.floor(hundredths / 360000), Math.floor(hundredths / 6000) % 60, (hundredths % 6000) / 100];
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${s.toFixed(2).padStart(5, '0')}`;
};
const seconds = (t: number) => `${t.toFixed(2)} s`;
/** "7", "6.3": a length as it is typed. */
const bare = (t: number) => String(Math.round(t * 100) / 100);
/** What a video with a slide lasts on it, its last picture held and all. */
const lengthOn = (project: BatchJob, on: EndSlideOn) => (project.videoInserts ?? []).reduce((sum, c) => sum + (c.id === on.clips.slide || c.id === on.clips.held ? c.length ?? 0 : 0), 0);
/** The next half second up or down. */
const halfStep = (t: number, by: 1 | -1) => Math.min(60, Math.max(1, by > 0 ? (Math.floor(t * 2 + 0.001) + 1) / 2 : (Math.ceil(t * 2 - 0.001) - 1) / 2));
/** A length typed: 1 to 60 seconds, to a hundredth; Bangla and Hindi digits and a comma read too. Null for anything else. */
const readSeconds = (typed: string) => {
  const t = typed.trim().replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x9e6)).replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(',', '.').replace(/\s*(s|sec|seconds?)\.?$/i, '');
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Math.min(60, Math.max(1, Math.round(Number(t) * 100) / 100)) : null;
};
const button = 'h-6 px-2.5 rounded-[3px] text-[11px] whitespace-nowrap cursor-default disabled:opacity-40';
const quiet = `${button} bg-white/[0.08] text-slate-200 hover:bg-white/[0.14]`;
const lit = `${button} bg-indigo-500/35 text-white`;
const fail = (err: unknown, title: string) => reportError(err, { title, safe: 'Your video is unchanged.' });

/** What is done to the open project's slide, from the panel and the Inspector: one at a time. */
const useEndSlideWork = (desk: EndSlideDesk) => {
  const now = useRef(desk);
  now.current = desk;
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<EndingFound | null>(desk.project.endingFound ?? null);
  const [problem, setProblem] = useState(false);
  const id = desk.project.id;
  const sameOpen = () => now.current.project.id === id;
  const find = async (signal?: AbortSignal) => {
    const video = await now.current.video();
    if (!video) return null;
    const got = await findEnding(video, now.current.project, signal);
    if (sameOpen() && now.current.project.endingFound?.of !== got.of) now.current.apply(() => ({ updates: { endingFound: got } }), 'End slide');
    setFound(got);
    return { video, got };
  };
  /** The slide in use put on: over the original's, or after the end. */
  const put = async (after = false) => {
    if (busy) return;
    setBusy(true);
    const timeline = now.current.project.videoTimelines?.current;
    try {
      const seen = await find();
      if (!seen) throw new Error('This project has no video to put a slide on.');
      const was = endSlideOn(now.current.project);
      const made = await makeEndSlide(now.current.project, { video: seen.video, found: seen.got, aspect: now.current.aspect() }, { after, sound: was?.sound });
      if (!made || !sameOpen()) return;
      now.current.apply((job) => {
        // Another timeline was opened meanwhile, or V1 was cut where it was to go.
        const fresh = job.videoTimelines?.current === timeline && freshNow(made.fresh, seen.got, job);
        return { updates: fresh ? putEndSlide(job, withLengthOf(fresh, was), withSlideId(made.sound, fresh.clips.slide)) : {} };
      }, `End slide: ${made.fresh.name}`);
    } catch (err) {
      fail(err, 'The end slide could not be put on');
    } finally {
      setBusy(false);
    }
  };
  const takeOff = () => now.current.apply((job) => ({ updates: takeOffEndSlide(job) }), 'End slide taken off');
  const change = async (next: { own?: number | null; every?: boolean; sound?: SlideSound }) => {
    const on = endSlideOn(now.current.project);
    if (!on) return;
    setBusy(true);
    try {
      const { syncEdits, syncAudioFiles } = now.current.project;
      // Its file stays with the project when an undo takes its clip away: it is put there again, not read again.
      const has = Boolean(syncEdits?.[videoInsertClipKey(on.clips.slide)]?.parts.length);
      const file = syncAudioFiles?.find((f) => f.id === on.clips.slide);
      const sound = next.sound !== 'own' || has ? [] : file ? [file] : withSlideId(await slideSound(on.files.slide, on.duration ?? 0), on.clips.slide);
      if (next.sound === 'own' && !has && sound.length === 0) throw new Error(`${on.files.slide.name} has no sound of its own.`);
      if (sameOpen()) now.current.apply((job) => ({ updates: changeEndSlide(job, next, sound) }), next.sound ? 'End slide: sound' : 'End slide: length');
    } catch (err) {
      fail(err, 'The end slide could not be changed');
    } finally {
      setBusy(false);
    }
  };
  /**
   * The length of every slide on such a video from now on (null: as the original's). The open video takes it at once;
   * one that was moved by hand stays, and so does one with a length of its own when this is emptied.
   */
  const changeAll = async (kind: SlideKind, next: number | null) => {
    const was = (endSlidesNow().lengths[kind] ?? null) as number | null;
    await setSlideLength(kind, next);
    const on = endSlideOn(now.current.project);
    if (!sameOpen() || !on || slideKind(on.aspect) !== kind || slideKind(now.current.aspect()) !== kind || movedByHand(now.current.project, on)) return;
    if (next === null ? lengthFrom(on, was) === 'all' : on.own !== next || !on.every) await change({ own: next, every: next !== null });
  };
  return { busy, found, problem, setProblem, find, put, takeOff, change, changeAll, now };
};

/** Seconds to type. Enter or leaving the box keeps them, Esc leaves it as it was, ↑ and ↓ go by half a second. */
const SecondsBox: React.FC<{
  label: string;
  /** Before the number, in the box. */
  says?: string;
  value: number | null;
  show: (t: number) => string;
  /** Said where there is no number. With it the box can be emptied. */
  none?: string;
  /** Where ↑ and ↓ start from in an empty box. */
  from: number;
  title?: string;
  /** It is the one for the video that is open. */
  lit?: boolean;
  low?: boolean;
  disabled?: boolean;
  onSave: (t: number | null) => Promise<unknown>;
}> = ({ label, says, value, show, none, from, title, lit: inUse, low, disabled, onSave }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const drop = useRef(false);
  // A new box each time it is left: Ctrl + Z on the timeline is the browser's too, which takes back what was last typed in one.
  const [times, setTimes] = useState(0);
  const keep = async () => {
    setTyping(false);
    setTimes((n) => n + 1);
    const typed = draft;
    if (drop.current || typed === null) {
      drop.current = false;
      return setDraft(null);
    }
    const empty = typed.trim() === '';
    const next = empty ? null : readSeconds(typed);
    if ((empty && none === undefined) || (!empty && next === null) || next === value || (next !== null && value !== null && show(next) === show(value))) return setDraft(null);
    // What was typed stays in the box while it is kept.
    const kept = next === null ? '' : show(next);
    setDraft(kept);
    await onSave(next).finally(() => setDraft((d) => (d === kept ? null : d)));
  };
  return (
    <label
      title={title}
      className={`group/box relative flex-1 min-w-0 h-7 px-2 flex items-center gap-1 rounded-lg border bg-slate-950 text-[11px] cursor-text transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20 ${inUse ? 'border-indigo-400/60' : 'border-edge hover:border-slate-600'} ${disabled ? 'opacity-50' : ''}`}
    >
      {says && <span className={`shrink-0 ${inUse ? 'text-slate-100' : 'text-slate-400'}`}>{says}</span>}
      <input
        key={times}
        aria-label={label}
        inputMode="decimal"
        spellCheck={false}
        autoComplete="off"
        disabled={disabled}
        placeholder={none}
        value={draft ?? (value === null ? '' : show(value))}
        onFocus={(e) => {
          setTyping(true);
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void keep()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') {
            e.stopPropagation();
            drop.current = true;
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            setDraft(show(halfStep(readSeconds(draft ?? '') ?? value ?? from, e.key === 'ArrowUp' ? 1 : -1)));
          }
        }}
        className={`flex-1 w-0 min-w-0 h-full bg-transparent text-right tabular-nums placeholder:text-slate-500 focus:outline-none ${low ? 'text-amber-300' : 'text-slate-100'}`}
      />
      {(value !== null || draft) && (
        <span aria-hidden="true" className="shrink-0 w-2.5 text-right text-slate-500">
          s
        </span>
      )}
      {none !== undefined && value !== null && !typing && (
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.preventDefault();
            void onSave(null);
          }}
          aria-label={`${label}: as the original again`}
          title="As long as the original’s again"
          className="absolute right-0.5 inset-y-0.5 w-[14px] hidden group-hover/box:grid place-items-center rounded-md bg-slate-950 text-slate-400 hover:text-white cursor-default"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </label>
  );
};
const KINDS: { kind: SlideKind; says: string; whole: string; which: string }[] = [
  { kind: 'tall', says: 'Reels', whole: 'reels', which: '9:16, 3:4, 4:5 and 1:1 videos' },
  { kind: 'wide', says: 'Wide', whole: 'wide videos', which: '16:9 videos' },
];
/** YouTube's end screen needs this much of a wide video. */
const tooShort = (kind: SlideKind, t: number | null) => kind === 'wide' && t !== null && t < 4.995;
const TOO_SHORT = 'Under 5 s: no room for YouTube’s end screen';

/** The card over Media: the slides of this dub language, and what this video has. */
export const EndSlidePanel: React.FC<{ desk: EndSlideDesk }> = ({ desk }) => {
  const { project } = desk;
  const slides = useEndSlides();
  const work = useEndSlideWork(desk);
  const language = slideLanguage(project);
  const own = slides.sets.filter((s) => s.language === language);
  const set = own.find((s) => s.id === slides.picked[language]) ?? own[0] ?? null;
  const [fresh, setFresh] = useState(false);
  const [folded, setFolded] = useState(readFold);
  const [giving, setGiving] = useState(false);
  const [over, setOver] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void loadEndSlides().catch((err) => reportError(err, { title: 'The end slides could not be read', safe: 'Your video is unchanged.' }));
  }, []);
  // How this video ends is looked at once there is a slide to put on it.
  const ready = Boolean(set);
  useEffect(() => {
    if (!ready || folded) return;
    const stop = new AbortController();
    work.setProblem(false);
    work.find(stop.signal).catch((err) => {
      if (!stop.signal.aborted) {
        console.warn('How the video ends could not be read:', err);
        work.setProblem(true);
      }
    });
    return () => stop.abort();
    // Once for a project: what is found is kept with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, ready, folded]);

  const on = endSlideOn(project);
  const { found } = work;
  const ending = found ? endingOnTimeline(found, project) : null;
  const byHand = ending ? slideByHand(project, ending) : null;
  const shape = shapeOf(desk.aspect()) as SlideShape;
  const kind = slideKind(desk.aspect()) as SlideKind;
  const all = lengthForAll(slides, desk.aspect()) as number | null;
  const addTip = `Your slide for ${bare(all ?? AFTER_SECONDS)} seconds after the video’s end`;
  const empty = fresh || !set;
  const give = async (files: File[]) => {
    if (!files.length || giving) return;
    setGiving(true);
    try {
      await giveSlideFiles(files, language, empty ? null : set!.id);
      setFresh(false);
      // Given while this video is open, it goes on it as well, where that is sure.
      if (on || (endSlidesNow().on && !project.endSlide?.off && !byHand && (await work.find())?.got.kind === 'slide')) await work.put(Boolean(on && !on.ending));
    } catch (err) {
      reportError(err, { title: 'The end slide could not be kept', safe: 'The slides you had are as they were.' });
    } finally {
      setGiving(false);
    }
  };
  const fold = () => {
    setFolded(!folded);
    try {
      localStorage.setItem(FOLD_KEY, folded ? '0' : '1');
    } catch {
      // It stays as it is for this session.
    }
  };
  const changeKept = (change: Promise<unknown>) => void change.catch((err) => reportError(err, { title: 'The end slides could not be changed', safe: 'They are as they were.' }));
  const choose = (id: string) => {
    if (id === 'new') return setFresh(true);
    setFresh(false);
    void pickSlide(language, id)
      .then(() => (on ? work.put(!on.ending) : undefined))
      .catch((err) => reportError(err, { title: 'The end slides could not be changed', safe: 'They are as they were.' }));
  };

  /** What this video has, and the one thing to do about it. Always as high: nothing under it moves. */
  const state = (): { says: string; more?: React.ReactNode; acts: React.ReactNode } => {
    const go = (t: number, text: string) => (
      <button type="button" onClick={() => desk.onSeek(t)} title="Go there" className="min-w-0 truncate text-left text-[10.5px] text-slate-500 hover:text-slate-200 tabular-nums cursor-default">
        {text}
      </button>
    );
    if (on) {
      const hand = movedByHand(project, on);
      // The Frame was changed since: a reel's slide on a square picture.
      if (Math.abs(Math.log(desk.aspect() / on.aspect)) > 0.02)
        return {
          says: 'Put on for another shape of picture',
          acts: (
            <button type="button" onClick={() => void work.put(!on.ending)} disabled={work.busy} className={lit}>
              Fit to this one
            </button>
          ),
        };
      const clip = project.videoInserts!.find((c) => c.id === on.clips.slide)!;
      const from = lengthFrom(on, all);
      // Longer than it was to be: something is said over it.
      const held = !hand && from !== 'own' && lengthOn(project, on) > (on.own ?? Math.max(5, on.ending ? on.ending.end - clip.start : 0)) + 0.02;
      return {
        says: hand ? 'Moved by hand' : held ? 'Until the last word' : from === 'own' ? 'Only this video’s length' : from === 'all' ? `Your length for ${KINDS.find((k) => k.kind === kind)!.whole}` : on.ending === null ? 'After the video’s end' : on.put.start > on.ending.start + 0.02 ? 'After the last word' : 'As long as the original’s',
        more: go(clip.start, `${clock(clip.start)} to ${clock(clip.start + lengthOn(project, on))}`),
        acts: (
          <button type="button" onClick={work.takeOff} disabled={work.busy} className={quiet}>
            Take it off
          </button>
        ),
      };
    }
    if (work.busy || giving) return { says: 'Putting it on…', acts: <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" /> };
    if (work.problem)
      return {
        says: 'How the video ends could not be read',
        acts: (
          <button type="button" onClick={() => void work.put(true)} title={addTip} className={quiet}>
            Add after it
          </button>
        ),
      };
    if (!found) return { says: 'Looking at how the original ends…', acts: <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" /> };
    const long = found.start === null ? 0 : found.end! - found.start;
    if (found.kind !== 'none' && !ending)
      return {
        says: 'V1 is cut where the original’s was',
        acts: (
          <button type="button" onClick={() => void work.put(true)} title={addTip} className={quiet}>
            Add after it
          </button>
        ),
      };
    if (found.kind === 'none')
      return {
        says: 'The original has no end slide',
        acts: (
          <button type="button" onClick={() => void work.put(true)} title={addTip} className={quiet}>
            Add after it
          </button>
        ),
      };
    return {
      says: byHand ? 'You put one there by hand' : found.kind === 'moving' ? (found.said ? 'It is talked over to the end' : 'Ends with a moving picture') : 'The original has one',
      more: go(ending!.start, `${clock(ending!.start)}, ${seconds(long)} long`),
      acts: (
        <button type="button" onClick={() => void work.put()} className={found.kind === 'slide' && !byHand ? lit : quiet}>
          {byHand ? 'Cover it' : found.kind === 'moving' ? 'Cover it' : 'Put it on'}
        </button>
      ),
    };
  };
  const shown = set && !fresh ? state() : null;

  return (
    <section
      aria-label="End slide"
      className={`shrink-0 mb-2.5 rounded-[3px] border bg-white/[0.025] ${over ? 'border-indigo-400' : 'border-white/[0.07]'}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        void give([...e.dataTransfer.files]);
      }}
    >
      <input
        ref={input}
        type="file"
        multiple
        accept={SLIDE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const chosen = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void give(chosen);
        }}
      />
      <div className="h-7 pl-1.5 pr-2 flex items-center gap-1.5">
        <button type="button" onClick={fold} aria-expanded={!folded} className="flex-1 min-w-0 h-full flex items-center gap-1 text-left text-[11px] font-semibold text-slate-200 cursor-default">
          <ChevronDown className={`w-3.5 h-3.5 shrink-0 text-slate-500 ${folded ? '-rotate-90' : ''}`} />
          <span className="truncate">End slide</span>
        </button>
        <span title={slides.on ? 'On: it goes on by itself after a dub, over the original’s own' : 'Off: it goes on only when you put it on'} className="flex">
          <InspectorToggle on={slides.on} label="Put the end slide on by itself after a dub" onChange={(next) => changeKept(switchEndSlides(next))} />
        </span>
      </div>
      {!folded && (
        <div className="px-2 pb-2 flex flex-col gap-2">
          <div className="h-7 flex items-center gap-1.5">
            <span className="shrink-0 max-w-[38%] truncate text-[11px] text-slate-400">{language === 'Any' ? 'Slide' : language}</span>
            {naming !== null && set ? (
              <input
                autoFocus
                value={naming}
                maxLength={60}
                aria-label="Name of the slide"
                onChange={(e) => setNaming(e.target.value)}
                onBlur={() => {
                  if (naming.trim() && naming.trim() !== set.name) changeKept(renameSlide(set.id, naming));
                  setNaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setNaming(null);
                  }
                }}
                className="flex-1 min-w-0 h-7 rounded-[3px] border border-indigo-400 bg-[#0b0c0e] px-2 text-[12px] text-slate-100 focus:outline-none"
              />
            ) : (
              <Select
                size="sm"
                className="flex-1 min-w-0"
                ariaLabel="End slide to use"
                value={empty ? 'new' : set!.id}
                onChange={choose}
                searchable={false}
                options={[...own.map((s) => ({ value: s.id, label: s.name })), { value: 'new', label: 'New slide…' }]}
              />
            )}
            <button
              type="button"
              disabled={empty}
              onClick={(e) => {
                const at = e.currentTarget.getBoundingClientRect();
                setMenu({ x: at.left, y: at.bottom + 4 });
              }}
              aria-haspopup="menu"
              aria-label="More for this slide"
              title="Rename or delete this slide"
              className="w-6 h-7 shrink-0 rounded-[3px] grid place-items-center text-slate-400 hover:text-white hover:bg-white/[0.08] disabled:opacity-30 cursor-default"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
          {empty ? (
            <button
              type="button"
              onClick={() => input.current?.click()}
              disabled={giving}
              className="h-[68px] rounded-[3px] border border-dashed border-slate-600 hover:border-indigo-400 text-[11px] leading-relaxed text-slate-400 hover:text-slate-200 grid place-items-center text-center cursor-default"
            >
              <span>
                {giving ? 'Reading…' : 'Drop your end slide here, or click'}
                <br />
                <span className="text-slate-500">9:16, 3:4, 1:1 and 16:9 together</span>
              </span>
            </button>
          ) : (
            <div className="h-[68px] flex items-end gap-1.5">
              {SHAPES.map((s) => {
                const file = set!.files[s];
                const use = s === shape;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => input.current?.click()}
                    disabled={giving}
                    title={file ? `${file.name}, ${file.w}×${file.h}${file.duration ? `, ${seconds(file.duration)}` : ''}${use ? ': for this video' : ''}. Click to give another.` : `None for ${s}${use ? ', this video’s shape' : ''}. Click to give one.`}
                    className={`flex flex-col items-center gap-1 text-[10px] tabular-nums cursor-default ${use ? 'text-white' : 'text-slate-500'}`}
                  >
                    <span
                      style={{ width: Math.round(46 * aspectOfShape(s)), height: 46, ...(file?.data && { backgroundImage: `url(${file.data})` }) }}
                      className={`rounded-[2px] bg-cover bg-center grid place-items-center ${file ? 'bg-black' : 'border border-dashed border-slate-600 text-slate-500'} ${use ? 'outline outline-1 outline-offset-1 outline-indigo-400' : ''}`}
                    >
                      {!file && <Plus className="w-3.5 h-3.5" />}
                    </span>
                    {s}
                  </button>
                );
              })}
            </div>
          )}
          <div className="@container h-7 flex items-center gap-1.5">
            {/* In the narrowest panel the two boxes have its room: their tips say what they are. */}
            <span className="hidden @min-[215px]:block shrink-0 text-[11px] text-slate-400">Length</span>
            {KINDS.map((k) => {
              const value = (slides.lengths[k.kind] ?? null) as number | null;
              const low = tooShort(k.kind, value);
              return (
                <SecondsBox
                  key={k.kind}
                  label={`${k.says}: seconds of every end slide`}
                  says={k.says}
                  value={value}
                  show={bare}
                  none="Original"
                  from={k.kind === kind && on ? lengthOn(project, on) : AFTER_SECONDS}
                  lit={k.kind === kind}
                  low={low}
                  title={low ? TOO_SHORT : `${k.which}: the seconds of every end slide. Empty: as long as the original’s.`}
                  onSave={(t) => work.changeAll(k.kind, t).catch((err) => fail(err, 'The length could not be kept'))}
                />
              );
            })}
          </div>
          <div role="status" className="h-[52px] px-2 rounded-[3px] bg-black/25 flex items-center gap-2">
            {shown ? (
              <>
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className={`text-[11px] text-slate-200 ${shown.more ? 'truncate' : 'leading-[15px] line-clamp-2'}`} title={shown.says}>
                    {shown.says}
                  </span>
                  {shown.more}
                </span>
                {shown.acts}
              </>
            ) : (
              <span className="text-[11px] leading-snug text-slate-500">Given once, it goes on every {language === 'Any' ? '' : `${language} `}dub over the original’s own slide.</span>
            )}
          </div>
        </div>
      )}
      {menu && set && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          title={set.name}
          label="This end slide"
          onClose={() => setMenu(null)}
          groups={[
            [{ label: 'Rename', icon: PencilLine, on: () => setNaming(set.name) }],
            [{ label: 'Delete this slide', icon: Trash2, danger: true, on: () => changeKept(deleteSlide(set.id)) }],
          ]}
        />
      )}
    </section>
  );
};

const row = 'flex items-center gap-2 h-[26px] min-w-0';
const name = 've-small w-[84px] shrink min-w-[52px] text-right text-[11px] text-slate-400 truncate';
const value = 'flex-1 min-w-0 truncate text-[11px] text-slate-200 tabular-nums';
/** In the Inspector, over the clip's own settings, when the clip picked is the end slide's. */
export const EndSlideCard: React.FC<{ desk: EndSlideDesk; clip: VideoInsert }> = ({ desk, clip }) => {
  const { project } = desk;
  const work = useEndSlideWork(desk);
  const slides = useEndSlides();
  useEffect(() => {
    void loadEndSlides().catch((err) => console.warn('The end slides could not be read:', err));
  }, []);
  const on = endSlideOn(project);
  if (!on || !Object.values(on.clips).includes(clip.id)) return null;
  const main = project.videoInserts!.find((c) => c.id === on.clips.slide)!;
  const hand = movedByHand(project, on);
  const held = project.videoInserts!.find((c) => c.id === on.clips.held);
  const long = lengthOn(project, on);
  const kind = slideKind(on.aspect) as SlideKind;
  const all = lengthForAll(slides, on.aspect) as number | null;
  const own = (t: number) => work.change({ own: t });
  const speed = insertSpeed(main);
  const sounds: { value: SlideSound; label: string }[] = [
    { value: 'music', label: 'The music goes on' },
    ...(on.kind === 'video' ? [{ value: 'own' as const, label: 'The slide’s own' }] : []),
    ...(on.sound === 'none' || soundsUnder(project, main.start) ? [{ value: 'none' as const, label: 'None' }] : []),
  ];
  return (
    <InspectorCard icon={Film} title="End slide" value={on.name}>
      <div className={row}>
        <span className={name}>Length</span>
        <Select
          size="sm"
          className="flex-1 min-w-0"
          ariaLabel="Length of the end slide"
          searchable={false}
          disabled={work.busy}
          value={hand ? 'own' : lengthFrom(on, all)}
          onChange={(v) => void (v === 'own' ? own(long) : work.change(v === 'all' ? { own: all, every: true } : { own: null }))}
          options={[
            { value: 'original', label: on.ending ? 'As the original' : `${AFTER_SECONDS} s` },
            ...(all !== null ? [{ value: 'all', label: `As all ${KINDS.find((k) => k.kind === kind)!.whole}`, hint: `${bare(all)} s` }] : []),
            { value: 'own', label: 'Only this video' },
          ]}
        />
      </div>
      <div className={row}>
        <span className={name}>Seconds</span>
        <button type="button" onClick={() => void own(halfStep(long, -1))} disabled={work.busy || long <= 1} aria-label="Half a second shorter" className={`${quiet} w-6 px-0`}>
          −
        </button>
        <SecondsBox label="Seconds of this video’s end slide" value={long} show={(t) => t.toFixed(2)} from={long} low={tooShort(kind, long)} title="Seconds, for this video only" onSave={(t) => own(t!)} />
        <button type="button" onClick={() => void own(halfStep(long, 1))} disabled={work.busy || long >= 60} aria-label="Half a second longer" className={`${quiet} w-6 px-0`}>
          +
        </button>
      </div>
      <div className={row}>
        <span className={name}>Starts</span>
        <span className={value}>
          {clock(main.start)}
          {!hand && on.ending && main.start > on.ending.start + 0.02 ? ', after the last word' : ''}
        </span>
      </div>
      {on.kind === 'video' && (
        <div className={row}>
          <span className={name}>Video</span>
          <span className={value}>
            {!held && Math.abs(speed - 1) < 0.001 && long < (on.duration ?? 0) - 0.02 ? `First ${seconds(long)} of ` : ''}
            {seconds(on.duration ?? 0)}
            {held ? `, then held ${seconds(held.length ?? 0)}` : Math.abs(speed - 1) > 0.001 ? ` at ${Math.round(speed * 100)}% speed` : ''}
          </span>
        </div>
      )}
      <div className={row}>
        <span className={name}>Sound</span>
        <Select size="sm" className="flex-1 min-w-0" ariaLabel="Sound with the end slide" searchable={false} disabled={work.busy || sounds.length < 2} value={on.sound} onChange={(v) => void work.change({ sound: v as SlideSound })} options={sounds} />
      </div>
      {/* On a wide video its line is always there, so nothing under it moves */}
      {kind === 'wide' && (
        <p className={`min-h-[16px] text-[11px] leading-4 ${tooShort(kind, long) ? 'text-amber-300' : 'text-transparent select-none'}`} aria-hidden={!tooShort(kind, long)}>
          {TOO_SHORT}
        </p>
      )}
    </InspectorCard>
  );
};
