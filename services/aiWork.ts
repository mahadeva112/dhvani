/*
 * An AI app at work in this window, as the app shows it (Mock A, 2026-12-25):
 * what it is doing now and why, the steps it said it will do, what it changed
 * so far, a question it waits on, and the long work still running. One work
 * per project, kept for as long as the window is open: the changes themselves
 * are in the project and its history, so nothing is lost with it.
 */
import { withChanges, type AiChange } from './aiChanges.ts';

export type AiStepState = 'todo' | 'now' | 'done' | 'skipped';
export interface AiStep {
  id: number;
  what: string;
  why?: string;
  at: number | null;
  end: number | null;
  state: AiStepState;
  /** When it was begun. */
  since?: number;
}

export interface AiQuestion {
  id: string;
  text: string;
  /** The first is what the AI app would do. */
  choices: string[];
  at: number | null;
  answer: string | null;
  askedAt: number;
}

/** Long work that goes on after the call that started it: a retake, a dub, an MP4. */
export interface AiTask {
  kind: string;
  state: 'running' | 'done' | 'failed';
  startedAt: number;
  endedAt?: number;
  /** 0–1 when it is known. */
  share: number | null;
  error?: string;
  /** The file it made. */
  path?: string;
}

export interface AiWork {
  projectId: string;
  projectName: string;
  client: string;
  goal: string;
  since: number;
  /** The last sign of the AI app. */
  at: number;
  steps: AiStep[];
  /** What the call now running does, in words; null between calls. */
  doing: string | null;
  /** What it last looked at, while it only looks. */
  looking: string | null;
  /** The step it said it is on, said its own way. */
  saying: string | null;
  why: string | null;
  question: AiQuestion | null;
  changes: AiChange[];
  task: AiTask | null;
  /** The AI app said it is done, in its words. */
  finished: string | null;
  /** The last call that failed, until the next one. */
  failed: string | null;
  /** Things the user changed while it worked, not told to the AI app yet. */
  userDid: string[];
}

export interface AiWorkState {
  works: Record<string, AiWork>;
  /** The project last worked on. */
  latest: string | null;
  /** The user pressed Stop: nothing runs until it is allowed again. */
  stopped: boolean;
  paused: boolean;
  /** The picture goes where the AI app works, until the user takes it. */
  follow: boolean;
  /** The change or step picked on its track. */
  picked: string | null;
  /** The user holds the button that shows the picture as it was. */
  before: boolean;
  /** When the user last put a change back. */
  undoneAt: number | null;
  /** The project whose Video edit shows the line over its timeline. */
  bar: string | null;
}

let state: AiWorkState = { works: {}, latest: null, stopped: false, paused: false, follow: true, picked: null, before: false, undoneAt: null, bar: null };
const listeners = new Set<() => void>();
const set = (next: Partial<AiWorkState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const patch = (projectId: string, change: (work: AiWork) => Partial<AiWork>) => {
  const work = state.works[projectId];
  if (!work) return;
  set({ works: { ...state.works, [projectId]: { ...work, ...change(work) } } });
};

/** Quiet this long with nothing running, it counts as resting; what it did stays to look through. */
export const REST_MS = 20_000;
/** A new call after this long quiet starts a new work: what was shown before counts as kept. */
const NEW_WORK_MS = 15 * 60_000;

const fresh = (projectId: string, projectName: string, client: string): AiWork => ({
  projectId, projectName, client, goal: '', since: Date.now(), at: Date.now(), steps: [], doing: null, looking: null, saying: null, why: null,
  question: null, changes: [], task: null, finished: null, failed: null, userDid: [],
});

const taskRunning = (work: AiWork | undefined) => work?.task?.state === 'running';

export type AiPhase = 'working' | 'making' | 'asking' | 'paused' | 'resting' | 'done';
/** Where a work stands: never "done" while something it started still runs. */
export const phaseOf = (work: AiWork, now = Date.now(), paused = state.paused): AiPhase => {
  if (work.question && work.question.answer === null) return 'asking';
  if (work.doing) return 'working';
  if (taskRunning(work)) return 'making';
  if (work.finished !== null) return 'done';
  if (paused) return 'paused';
  return now - work.at < REST_MS ? 'working' : 'resting';
};

/** Whether there is anything of a work to show: one that only looked goes by itself. */
export const worthShowing = (work: AiWork, now = Date.now()) => work.changes.length > 0 || work.steps.length > 0 || work.finished !== null || phaseOf(work, now) !== 'resting';

const TASK: Record<string, string> = {
  'making the MP4': 'Making the MP4', 'retaking lines': 'Reading the lines again', 'auto-fix retakes': 'Reading the lines that do not fit again', 'Dub & sync': 'Voicing the dub',
  transcribing: 'Transcribing', translating: 'Translating', 'saving the project file': 'Saving the project file',
};
export const taskWords = (task: AiTask) => TASK[task.kind] ?? task.kind[0].toUpperCase() + task.kind.slice(1);

/** What it is doing, in one line, and why. */
export const sentenceOf = (work: AiWork, phase: AiPhase): { say: string; why: string | null } => {
  switch (phase) {
    case 'asking': return { say: work.question!.text, why: work.doing ? `Meanwhile: ${work.doing}` : work.task?.state === 'running' ? `Meanwhile: ${taskWords(work.task)}` : null };
    case 'making': return { say: taskWords(work.task!), why: work.saying && work.saying !== taskWords(work.task!) ? work.why : null };
    case 'paused': return { say: 'Paused', why: `${work.client} waits until you go on` };
    case 'done': return { say: work.finished || `Done · ${changeCount(work)}`, why: null };
    case 'resting': return {
      say: work.failed ? `Did not work: ${work.failed}` : changeCount(work),
      why: work.steps.some((s) => s.state === 'todo' || s.state === 'now') ? `${work.client} has been quiet for a while; its plan is not finished` : null,
    };
    default: return { say: work.saying ?? work.doing ?? work.looking ?? (work.goal || 'Thinking'), why: work.failed ? `Did not work: ${work.failed}` : work.saying ? work.why : null };
  }
};
const changeCount = (work: AiWork) => (work.changes.length === 0 ? 'Nothing changed' : `${work.changes.length} change${work.changes.length === 1 ? '' : 's'}`);

/** How far an MP4 is as a whole: drawing the captions, sending the parts and making the file each start from nothing. */
export const wholeShare = (phase: string, share: number): number => {
  const [from, to] = phase === 'person' ? [0, 0.1] : phase === 'captions' ? [0.1, 0.4] : phase === 'upload' ? [0.4, 0.45] : phase === 'effects' ? [0.45, 0.78] : [0.45, 1];
  return from + (to - from) * Math.max(0, Math.min(1, share));
};

/** Seconds left of a task, once enough of it is done to tell; null before. */
export const secondsLeft = (task: AiTask, now = Date.now()): number | null => {
  if (task.state !== 'running' || task.share === null || task.share < 0.05 || task.share >= 1) return null;
  const spent = (now - task.startedAt) / 1000;
  return spent < 4 ? null : (spent / task.share) * (1 - task.share);
};

/** "1 min 20 s", "40 s". */
export const inWords = (seconds: number) => {
  const s = Math.max(1, Math.round(seconds));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
};

/** An MP4 made before the user put a change back does not have that. */
export const madeBeforeUndo = (work: AiWork, undoneAt: number | null) =>
  Boolean(undoneAt && work.task?.kind === 'making the MP4' && work.task.state === 'done' && work.task.endedAt && undoneAt > work.task.endedAt);

const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);
const words = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');

export const aiWork = {
  get: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },

  /** A call on a project begins; `doing` null for one that only looks. */
  begin(projectId: string, projectName: string, client: string, doing: string | null, looking: string | null = null) {
    const have = state.works[projectId];
    const old = have && !taskRunning(have) && Date.now() - have.at > NEW_WORK_MS;
    const base = have && !old ? have : fresh(projectId, projectName, client);
    set({
      works: { ...state.works, [projectId]: { ...base, client, projectName, at: Date.now(), doing: doing ?? base.doing, looking: doing ? null : looking ?? base.looking, failed: null, ...(doing && { finished: null }) } },
      latest: projectId,
      ...(!have || old ? { follow: true, picked: null } : {}),
    });
  },
  end(projectId: string, failed: string | null = null) {
    patch(projectId, () => ({ doing: null, at: Date.now(), failed }));
  },

  /** What it changed; a step that said it would do this is done. */
  changed(projectId: string, projectName: string, client: string, changes: AiChange[]) {
    if (changes.length === 0) return;
    if (!state.works[projectId]) this.begin(projectId, projectName, client, null);
    patch(projectId, (w) => ({
      changes: withChanges(w.changes, changes),
      steps: w.steps.map((s) =>
        s.state === 'todo' && s.at !== null && changes.some((c) => c.at !== null && Math.abs(c.at - s.at!) < 1 && Math.abs((c.end ?? c.at) - (s.end ?? s.at!)) < 3) ? { ...s, state: 'done' } : s
      ),
      at: Date.now(),
    }));
  },
  /** The user changed these while it worked: the AI app is told with its next answer. */
  userChanged(projectId: string, titles: string[]) {
    const work = state.works[projectId];
    if (!work || work.finished !== null || Date.now() - work.at > NEW_WORK_MS) return;
    const next = [...new Set([...work.userDid, ...titles])].slice(-12);
    if (next.length !== work.userDid.length) patch(projectId, () => ({ userDid: next }));
  },
  takeUserDid(projectId: string): string[] {
    const did = state.works[projectId]?.userDid ?? [];
    if (did.length) patch(projectId, () => ({ userDid: [] }));
    return did;
  },

  taskStarted(projectId: string, kind: string) {
    patch(projectId, () => ({ task: { kind, state: 'running', startedAt: Date.now(), share: null }, at: Date.now() }));
  },
  taskShare(projectId: string, share: number | null) {
    patch(projectId, (w) => (w.task?.state === 'running' ? { task: { ...w.task, share: share === null ? null : Math.max(w.task.share ?? 0, Math.min(1, share)) } } : {}));
  },
  taskEnded(projectId: string, { error, result }: { error?: string; result?: unknown } = {}) {
    const path = (result as { path?: unknown } | undefined)?.path;
    patch(projectId, (w) =>
      w.task ? { task: { ...w.task, state: error ? 'failed' : 'done', endedAt: Date.now(), share: null, ...(error && { error }), ...(typeof path === 'string' && { path }) }, at: Date.now() } : {}
    );
  },

  /** What it will do, before it does it. `lineAt` gives a line's place. */
  plan(projectId: string, goal: unknown, steps: unknown, lineAt: (step: { line?: unknown; dubLine?: unknown }) => { start: number; end: number } | null) {
    const given = (Array.isArray(steps) ? steps : []).slice(0, 40);
    const made = given.flatMap((raw, i): AiStep[] => {
      const what = words(raw?.what, 120);
      if (!what) return [];
      const line = lineAt(raw);
      const at = number(raw.at) ?? line?.start ?? null;
      const end = number(raw.end) ?? line?.end ?? at;
      return [{ id: i + 1, what, why: words(raw.why, 160) || undefined, at, end: at === null ? null : Math.max(at, end ?? at), state: 'todo' }];
    });
    if (made.length === 0) throw new Error('Give steps: [{what, why?, line? or dubLine? or at?, end?}], each what in a few plain words.');
    patch(projectId, () => ({ goal: words(goal, 160), steps: made.map((s, i) => ({ ...s, id: i + 1 })), finished: null, doing: null, looking: null, saying: null, why: null, at: Date.now() }));
    return this.stepsOf(projectId);
  },
  /** The step it is on now; the one before is done. A step the user skipped stays skipped. */
  step(projectId: string, id: number, why: unknown): AiStep {
    const work = state.works[projectId];
    const step = work?.steps.find((s) => s.id === id);
    if (!work || !step) throw new Error(work?.steps.length ? `No step ${id}: the plan has steps 1 to ${work.steps.length}.` : 'There is no plan yet: action set first.');
    if (step.state === 'skipped') return step;
    const said = words(why, 160);
    patch(projectId, (w) => ({
      steps: w.steps.map((s) => (s.id === id ? { ...s, state: 'now', since: Date.now() } : s.state === 'now' ? { ...s, state: 'done' } : s)),
      saying: step.what,
      why: said || step.why || null,
      finished: null,
      at: Date.now(),
    }));
    return { ...step, state: 'now' };
  },
  finish(projectId: string, summary: unknown) {
    patch(projectId, (w) => ({ finished: words(summary, 200), saying: null, why: null, steps: w.steps.map((s) => (s.state === 'now' ? { ...s, state: 'done' } : s)), at: Date.now() }));
  },
  stepsOf: (projectId: string) => (state.works[projectId]?.steps ?? []).map(({ id, what, state: at }) => ({ step: id, what, state: at })),
  /** The user leaves a step out, or wants it after all. */
  skip(projectId: string, id: number) {
    patch(projectId, (w) => ({ steps: w.steps.map((s) => (s.id === id && s.state === 'todo' ? { ...s, state: 'skipped' } : s.id === id && s.state === 'skipped' ? { ...s, state: 'todo' } : s)) }));
  },

  ask(projectId: string, { text, choices, at }: { text: unknown; choices: unknown; at?: unknown }): AiQuestion {
    const asked = words(text, 240);
    const given = (Array.isArray(choices) ? choices : []).map((c) => words(c, 28)).filter(Boolean).slice(0, 3);
    if (!asked) throw new Error('Give the question.');
    if (given.length < 2) throw new Error('Give two or three short choices, the one you would do first.');
    const question: AiQuestion = { id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, text: asked, choices: given, at: number(at), answer: null, askedAt: Date.now() };
    patch(projectId, () => ({ question, at: Date.now() }));
    return question;
  },
  answer(projectId: string, answer: string) {
    patch(projectId, (w) => ({ question: w.question && { ...w.question, answer }, at: Date.now() }));
  },
  answerTo(projectId: string, id: string): { state: 'waiting' | 'answered' | 'gone'; answer?: string } {
    const q = state.works[projectId]?.question;
    if (!q || q.id !== id) return { state: 'gone' };
    return q.answer === null ? { state: 'waiting' } : { state: 'answered', answer: q.answer };
  },

  /** The user looked and is content: the track and the bar go. */
  keep(projectId: string) {
    const { [projectId]: work, ...works } = state.works;
    if (!work) return;
    // What still runs keeps its line until it is done.
    if (taskRunning(work)) set({ works: { ...works, [projectId]: { ...work, changes: [], steps: [], finished: null } }, picked: null });
    else set({ works, latest: state.latest === projectId ? null : state.latest, picked: null });
  },
  stop() {
    set({ stopped: true, paused: false, works: Object.fromEntries(Object.entries(state.works).map(([id, w]) => [id, { ...w, doing: null, question: null, steps: w.steps.filter((s) => s.state === 'done'), saying: null }])) });
  },
  allow: () => set({ stopped: false }),
  pause: (paused: boolean) => set({ paused }),
  follow: (follow: boolean) => {
    if (state.follow !== follow) set({ follow });
  },
  pick: (picked: string | null) => set({ picked }),
  before: (before: boolean) => {
    if (state.before !== before) set({ before });
  },
  bar: (bar: string | null) => {
    if (state.bar !== bar) set({ bar });
  },
  undone: () => set({ undoneAt: Date.now() }),
  /** For tests. */
  clear: () => set({ works: {}, latest: null, stopped: false, paused: false, follow: true, picked: null, before: false, undoneAt: null, bar: null }),
};

/** A chip on its track is given at least this share of the lane, so a short change still has room for its name. */
export const CHIP_LEAST = 0.07;
/** The chips laid in as few rows as keep them apart, three at the most. */
export const chipRows = <T extends { start: number; end: number }>(items: T[], seconds: number): (T & { row: number })[] => {
  const ends: number[] = [];
  return [...items].sort((a, b) => a.start - b.start).map((item) => {
    let row = ends.findIndex((end) => end <= item.start + 1e-6);
    if (row < 0) row = ends.length < 3 ? ends.length : ends.indexOf(Math.min(...ends));
    ends[row] = Math.max(ends[row] ?? 0, item.end, item.start + seconds * CHIP_LEAST);
    return { ...item, row };
  });
};

/* ----------------------------------------------- what a call is, in words -- */

const DOING: Record<string, string> = {
  list_projects: 'Looking at the projects', project_status: 'Looking at the project', open_project: 'Opening the project', read_lines: 'Reading the lines', edit_lines: 'Changing the words',
  import_media: 'Opening a file', new_project: 'Starting an empty project', comp_picture: 'Reading a picture', transcribe: 'Starting a transcription', set_voices: 'Setting the voices', mark_pauses: 'Marking the pauses', check_script: 'Checking meaning and flow',
  paste_script: 'Placing the script', dub_sync: 'Starting Dub & sync', retake_lines: 'Reading lines again', auto_fix: 'Fitting the lines that do not fit', auto_fix_report: 'Reading what Auto-fix did',
  auto_retake: 'Reading the lines that do not fit again', add_music: 'Adding music', add_video: 'Adding the video', set_caption_style: 'Styling the captions', add_text: 'Adding a text',
  edit_text: 'Changing a text', kinetic_text: 'Adding moving text', remove_text: 'Removing a text', text_options: 'Looking at the text looks', video_timeline: 'Looking at the timeline',
  edit_video_timeline: 'Changing the timeline', clips: 'Changing the clips', add_media: 'Adding to the Media bin', add_clip: 'Adding a clip', v1_cut: 'Cutting V1', v1_pieces: 'Moving pieces of V1',
  v1_effects: 'Setting effects on V1', video_tracks: 'Changing the video tracks', lead_in: 'Setting the lead-in', edit_only: 'Opening Edit only', cut_effects: 'Setting the cut effects',
  looks: 'Colouring', generate_clip: 'Making a clip', screen_text: 'Replacing the text on screen', copy_animation: 'Copying the animation', dub_lines: 'Changing the dub lines', track_clips: 'Changing the clips on the sound tracks',
  audio_levels: 'Setting the levels', sound: 'Setting the sound', captions: 'Changing the captions', caption_looks: 'Setting a caption look', markers: 'Setting markers', fill_clip: 'Fitting a clip into its place',
  clip_takes: 'Choosing a take of a clip', reverse_clip: 'Turning a clip round', render_in_place: 'Making a clip play smoothly', timelines: 'Changing the timelines', script_cuts: 'Cutting by the words', find_moments: 'Looking for a moment', shots: 'Looking at the shots', reactions: 'Listening for laughter and applause',
  story: 'Making the story', my_style: 'Reading your style', memory: 'Looking at the memory', formats: 'Working with a format', say_it: 'Making an animation', comp_sound: 'Listening to the words and the beat', voice_changer: 'Changing the voice', grammar: 'Checking the grammar',
  learned: 'Looking at what was learned', clickup: 'Working in ClickUp', archive: 'Working in the archive', import_link: 'Opening a link', rename_project: 'Renaming the project',
  export_davinci: 'Exporting for DaVinci', make_smaller: 'Making the video smaller', export_project: 'Saving the project file', export_video: 'Starting the MP4', export_srt: 'Saving the subtitles', frames: 'Looking at the picture', effects: 'Making an effect', my_animations: 'Looking in My animations',
  export_transcript: 'Saving the transcript', sync_report: 'Checking the dub', sync_settings: 'Setting how lines are synced', tune_sync: 'Finding the best sync', balance_lines: 'Dividing the script over the lines', qa_report: 'Checking the lines', undo: 'Taking its change back', translate: 'Translating', glossary: 'Reading the glossary',
  glossary_add: 'Adding to the glossary', glossary_remove: 'Removing from the glossary', read_line_tags: 'Reading the tags', set_line_tags: 'Tagging the lines', list_takes: 'Looking at the takes', use_take: 'Choosing a take',
  plan: 'Planning', ask: 'Asking you', ask_state: 'Waiting for you',
};

const short = (text: unknown) => {
  const one = words(text, 200);
  return one ? ` “${one.length > 30 ? `${one.slice(0, 29).trimEnd()}…` : one}”` : '';
};
const lineList = (lines: unknown) => {
  const all = (Array.isArray(lines) ? lines : lines === undefined ? [] : [lines]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return all.length === 0 ? '' : all.length === 1 ? ` · line ${all[0]}` : all.length <= 4 ? ` · lines ${all.join(', ')}` : ` · ${all.length} lines`;
};

/** What a call does, with what it does it to where the call says so. */
export const doingOf = (tool: string, args: Record<string, unknown> = {}, changing = true): string => {
  const named = DOING[tool] ?? 'Working';
  // The same command only reads when it is given nothing to change.
  const base = changing ? named : named.replace(/^(Changing|Setting|Moving|Choosing|Styling|Fitting|Cutting) /, 'Looking at ').replace('Colouring', 'Looking at the colours');
  if (tool === 'add_text' || tool === 'edit_text' || tool === 'kinetic_text') return base + short(args.text ?? (args.change as { text?: unknown } | undefined)?.text);
  if (tool === 'edit_lines') return base + lineList((args.edits as { line?: unknown }[] | undefined)?.map((e) => e?.line));
  if (tool === 'retake_lines') return base + lineList(args.lines);
  if (tool === 'dub_lines') return base + lineList((args.change as { line?: unknown } | undefined)?.line);
  if (tool === 'use_take') return base + lineList(args.line);
  return base;
};
/** For tests: every command has its own words. */
export const NAMED = new Set(Object.keys(DOING));
