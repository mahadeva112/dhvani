/**
 * Simple Mode: one path through the app (Upload, Setup, Script, Dubbing,
 * Check, Download) on the same projects as Pro. What page shows and which step of
 * the one-button run comes next follow from the project alone, so a run
 * stopped by closing the app carries on where it was when it is opened.
 */

export type UiMode = 'simple' | 'pro';
export const UI_MODE_KEY = 'dhvani_ui_mode';

export type SimplePage = 'upload' | 'setup' | 'script' | 'dubbing' | 'check' | 'download';
export const SIMPLE_PAGES: { page: SimplePage; label: string }[] = [
  { page: 'upload', label: 'Upload' },
  { page: 'setup', label: 'Setup' },
  { page: 'script', label: 'Script' },
  { page: 'dubbing', label: 'Dubbing' },
  { page: 'check', label: 'Check' },
  { page: 'download', label: 'Download' },
];

export type SimpleScript = 'translate' | 'own';
export interface SimpleRun {
  script: SimpleScript;
  startedAt: number;
  /** With several speakers: the user said which voice each speaker gets, so the dub may start. */
  voicesOk?: boolean;
  /** Speakers without a voice were given different ones (once, so a speaker put back on the main voice stays there). */
  voicesAuto?: boolean;
  /** 'eleven': the script is ElevenLabs' translation (their Dubbing), paid with ElevenLabs credits. */
  translator?: 'eleven';
  /** The user read the script and pressed Dub it: the dub may start. */
  scriptOk?: boolean;
}

/** Where the open project stands, as far as Simple Mode cares. */
export interface SimpleState {
  hasProject: boolean;
  transcribed: boolean;
  /** The transcript waits for a script (no translation, no pasted script yet). */
  scriptPending: boolean;
  /** A synced dub is made. */
  hasDub: boolean;
  /** Transcribing, translating or dubbing right now. */
  working: boolean;
  run: SimpleRun | null;
}

/**
 * The page for the project: `download` only when asked for and there is a dub
 * to download. While a run makes the script (listening, translating, placing a
 * pasted script) and waits for the user to read it, the page is Script; once
 * the dub is being made, Dubbing.
 */
export const simplePage = (state: SimpleState, wantsDownload = false): SimplePage => {
  if (!state.hasProject) return 'upload';
  if (state.run) {
    const step = nextRunStep({ ...state, needsRead: !state.run.scriptOk }, state.run.script);
    return step === 'transcribe' || step === 'translate' || step === 'paste' || step === 'read' ? 'script' : 'dubbing';
  }
  if (state.working && !state.hasDub) return 'dubbing';
  if (state.hasDub) return wantsDownload ? 'download' : 'check';
  return 'setup';
};

export type RunStep = 'transcribe' | 'translate' | 'paste' | 'read' | 'voices' | 'dub' | 'done';

/**
 * What the run does next. `paste` waits for the user's script: an own-script
 * run never translates. `read` waits for the user to read the script and
 * press Dub it. `voices` waits for the user to give each speaker a voice; it
 * is asked as soon as the speakers are known, while the script is still being
 * made, and only holds the dub back.
 */
export const nextRunStep = (
  state: Pick<SimpleState, 'transcribed' | 'scriptPending' | 'hasDub'> & { needsVoices?: boolean; needsRead?: boolean },
  script: SimpleScript
): RunStep => {
  if (!state.transcribed) return 'transcribe';
  if (state.scriptPending) return script === 'translate' ? 'translate' : 'paste';
  if (state.hasDub) return 'done';
  if (state.needsRead) return 'read';
  return state.needsVoices ? 'voices' : 'dub';
};

/** The run's steps as the progress page lists them, in order; `voices` only with several speakers. */
export const runStepsFor = (script: SimpleScript, severalSpeakers = false): { step: Exclude<RunStep, 'done'>; label: string }[] => [
  { step: 'transcribe', label: 'Listening to the video' },
  script === 'translate' ? { step: 'translate', label: 'Translating' } : { step: 'paste', label: 'Placing your script on the lines' },
  { step: 'read', label: 'You read the script' },
  ...(severalSpeakers ? [{ step: 'voices' as const, label: 'Voices' }] : []),
  { step: 'dub', label: 'Voicing the lines and fitting them to the video' },
];

/** How far along the run is, 0 to 1: each step a third, the dub's share from its voiced lines. */
export const runShare = (step: RunStep, dubShare: number): number => {
  const order: RunStep[] = ['transcribe', 'translate', 'dub', 'done'];
  const at = order.indexOf(step === 'paste' ? 'translate' : step === 'voices' || step === 'read' ? 'dub' : step);
  if (step === 'done') return 1;
  const part = step === 'dub' ? Math.min(1, Math.max(0, dubShare)) : 0;
  return Math.min(1, (at + part) / 3);
};

/** A dub line worth a look: it runs on past its room, or Sync could not meet its timing. */
export interface LookLine {
  key: string;
  reason: 'long' | 'timing';
}
export const LONG_BY = 0.3;
export const linesToLook = (
  units: { key: string; srcEnd: number; placedEnd: number | null; timingConflict?: string | null }[],
  nextStart: (key: string) => number | null
): LookLine[] =>
  units.flatMap((unit): LookLine[] => {
    if (unit.placedEnd === null) return [];
    const room = nextStart(unit.key) ?? unit.srcEnd;
    if (unit.placedEnd > Math.max(unit.srcEnd, room) + LONG_BY) return [{ key: unit.key, reason: 'long' }];
    if (unit.timingConflict) return [{ key: unit.key, reason: 'timing' }];
    return [];
  });

/** "1:04.50" */
export const clockLabel = (t: number) => {
  const s = Math.max(0, t);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
};
