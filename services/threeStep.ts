/**
 * 3-Step Script (2026-12-14): the team's three prompts as a translation mode.
 * This holds what the app keeps of a run (each part's Step 1, 2 and 3, for
 * the Steps window), the team's notes per language that go into the prompts'
 * LANGUAGE NOTES, and the call that runs one part again from a step.
 */
import type { AudioSegment, ThreeStepPart, ThreeStepRun, TranslationDoubt } from '../types';
import { apiGet, apiJson, type RequestOptions } from './apiClient.ts';

export type { ThreeStepPart, ThreeStepRun };

/** The team's notes for one language, one entry a line, by the prompts' LANGUAGE NOTES lists. */
export interface ThreeStepNotes {
  /** Sadhguru's terms: English term - sense - rendering (- never use). All three steps. */
  terms: string;
  /** Written form -> spoken form. All three steps. */
  spoken: string;
  /** Heavy word -> lighter everyday word. Step 2. */
  heavy: string;
  /** English - wrong - right: words reviewers often fix. Step 3. */
  wrongSense: string;
}

export const EMPTY_NOTES: ThreeStepNotes = { terms: '', spoken: '', heavy: '', wrongSense: '' };

/** The kinds of note, as the Language notes tab shows them. */
export const NOTE_KINDS: { key: keyof ThreeStepNotes; label: string; hint: string; example: string; steps: string }[] = [
  { key: 'terms', label: "Sadhguru's terms", hint: 'English term - sense - rendering - never use', example: 'awareness - being conscious of everything - जागरूकता - सजगता', steps: 'Steps 1, 2, 3' },
  { key: 'spoken', label: 'Written form → spoken form', hint: 'written -> spoken', example: 'आपको पता है -> पता है', steps: 'Steps 1, 2, 3' },
  { key: 'heavy', label: 'Heavy word → everyday word', hint: 'heavy word -> lighter word or phrase', example: 'निष्कर्ष -> नतीजा', steps: 'Step 2' },
  { key: 'wrongSense', label: 'Words often in the wrong sense', hint: 'English - wrong - right', example: 'dumb mind - बेवकूफ़ मन - जड़ मन', steps: 'Step 3' },
];

const NOTES_KEY = 'dhvani_three_step_notes';

const readAll = (): Record<string, Partial<ThreeStepNotes>> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

/** The notes kept for this language on this computer; app updates never touch them. */
export const loadNotes = (language: string): ThreeStepNotes => ({ ...EMPTY_NOTES, ...(readAll()[language] || {}) });

export const saveNotes = (language: string, notes: ThreeStepNotes) => {
  const all = readAll();
  const kept = Object.fromEntries(Object.entries(notes).filter(([, v]) => String(v).trim())) as Partial<ThreeStepNotes>;
  if (Object.keys(kept).length) all[language] = kept;
  else delete all[language];
  localStorage.setItem(NOTES_KEY, JSON.stringify(all));
};

/** How many entries the notes hold, for a count beside the tab. */
export const noteCount = (notes: ThreeStepNotes) =>
  Object.values(notes).reduce((sum, text) => sum + String(text).split('\n').filter((line) => line.trim()).length, 0);

/** The notes to send with a translation: none when every list is empty. */
export const notesToSend = (language: string): ThreeStepNotes | null => {
  const notes = loadNotes(language);
  return noteCount(notes) ? notes : null;
};

/** The model picked for each step and for placing the script on the lines; '' is the app's own. */
export interface StepModels {
  step1: string;
  step2: string;
  step3: string;
  place: string;
}

export const DEFAULT_STEP_MODELS: StepModels = { step1: '', step2: '', step3: '', place: '' };

export const STEP_MODEL_ROWS: { key: keyof StepModels; label: string; note: string }[] = [
  { key: 'step1', label: 'Step 1 · Translate', note: 'Writes the first script from the timed English.' },
  { key: 'step2', label: 'Step 2 · Review', note: 'Reviews meaning, heavy words and flow.' },
  { key: 'step3', label: 'Step 3 · Proof & shorten', note: 'Proofs and fits each line to its time.' },
  { key: 'place', label: 'Placing on the lines', note: 'Only cuts the finished script onto the lines; a fast model is enough.' },
];

const MODELS_KEY = 'dhvani_three_step_models';

/** The models picked on this computer, the same for every language. */
export const loadStepModels = (): StepModels => {
  try {
    const parsed = JSON.parse(localStorage.getItem(MODELS_KEY) || '{}');
    return { ...DEFAULT_STEP_MODELS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_STEP_MODELS };
  }
};

export const saveStepModels = (models: StepModels) => localStorage.setItem(MODELS_KEY, JSON.stringify(models));

/** The picks to send: none when every step uses the app's own model. */
export const stepModelsToSend = (): StepModels | null => {
  const models = loadStepModels();
  return Object.values(models).some((m) => String(m).trim()) ? models : null;
};

/** "vertex_ai/gemini-2.5-pro" → "gemini-2.5-pro", for small labels. */
export const shortModel = (name: string | null | undefined) => String(name ?? '').replace(/^[a-z_]+\//i, '');

/** The models a step can use: the app's defaults and what the gateway lists. */
export const fetchStepModelChoices = (options: RequestOptions = {}) =>
  apiGet<{ backend: string; defaults: string[]; available: string[] }>('/translation/three-step/models', options);

/* ---- Own prompts (Prompts tab) ---- */

/**
 * A set of the user's own three prompts, under a name. The team's prompts
 * ship with the app and are never changed; a set is a copy the user edits.
 * Sets are shared through Tools → Presets (.dhvanipreset).
 */
export interface ThreeStepPromptSet {
  id: string;
  name: string;
  step1: string;
  step2: string;
  step3: string;
  savedAt?: number;
}

export type PromptStep = 'step1' | 'step2' | 'step3';
export const PROMPT_STEPS: { key: PromptStep; label: string }[] = [
  { key: 'step1', label: 'Step 1 · Translate' },
  { key: 'step2', label: 'Step 2 · Review' },
  { key: 'step3', label: 'Step 3 · Proof & shorten' },
];

export const PROMPT_SETS_KEY = 'dhvani_three_step_prompt_sets';
const ACTIVE_SET_KEY = 'dhvani_three_step_prompt_active';
export const PROMPT_SETS_EVENT = 'dhvani:three-step-prompts-changed';

export const isPromptSet = (value: unknown): value is ThreeStepPromptSet => {
  const v = value as ThreeStepPromptSet;
  return !!v && typeof v === 'object' && typeof v.id === 'string' && !!v.id.trim() && typeof v.name === 'string' && !!v.name.trim() &&
    typeof v.step1 === 'string' && typeof v.step2 === 'string' && typeof v.step3 === 'string';
};

export const loadPromptSets = (): ThreeStepPromptSet[] => {
  try {
    const list = JSON.parse(localStorage.getItem(PROMPT_SETS_KEY) || '[]');
    return Array.isArray(list) ? list.filter(isPromptSet) : [];
  } catch {
    return [];
  }
};

export const savePromptSets = (sets: ThreeStepPromptSet[]) => {
  localStorage.setItem(PROMPT_SETS_KEY, JSON.stringify(sets));
  try {
    window.dispatchEvent(new Event(PROMPT_SETS_EVENT));
  } catch {
    /* no window in tests */
  }
};

/** The set 3-Step Script runs with, or null for the team's prompts. */
export const activePromptSet = (): ThreeStepPromptSet | null => {
  let id = '';
  try {
    id = localStorage.getItem(ACTIVE_SET_KEY) || '';
  } catch {
    return null;
  }
  return id ? loadPromptSets().find((set) => set.id === id) ?? null : null;
};

/** '' goes back to the team's prompts; own sets stay kept. */
export const setActivePromptSet = (id: string) => {
  if (id) localStorage.setItem(ACTIVE_SET_KEY, id);
  else localStorage.removeItem(ACTIVE_SET_KEY);
};

export const newPromptSetId = () => `tsp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The prompts to send: none while the team's are in use. An empty step means the team's. */
export const promptsToSend = (): Record<PromptStep, string> | null => {
  const set = activePromptSet();
  return set ? { step1: set.step1, step2: set.step2, step3: set.step3 } : null;
};

export interface TeamPrompts extends Record<PromptStep, string> {
  /** The LANGUAGE NOTES headings the app writes notes under, by kind of note. */
  noteHeadings: Record<keyof ThreeStepNotes, string[]>;
}

/** The team's prompts, their examples in the language being dubbed. */
export const fetchTeamPrompts = (targetLanguage: string, options: RequestOptions = {}) =>
  apiGet<TeamPrompts>(`/translation/three-step/prompts?targetLanguage=${encodeURIComponent(targetLanguage)}`, options);

/**
 * What an edited prompt lost that the app relies on: the "TARGET LANGUAGE:"
 * line (where the dub language is written in), the LANGUAGE NOTES lists the
 * notes go into, and in Steps 1 and 2 the heading before the script, which the
 * Steps tab shows on its own. An empty prompt uses the team's, so it lost nothing.
 */
export const promptWarnings = (text: string, step: PromptStep, team: TeamPrompts | null): string[] => {
  if (!text.trim() || !team) return [];
  const out: string[] = [];
  if (!/^TARGET LANGUAGE:/m.test(text)) out.push('No "TARGET LANGUAGE:" line, so the language you dub into is never written into this prompt.');
  for (const kind of NOTE_KINDS) {
    const gone = (team.noteHeadings[kind.key] || []).filter((heading) => team[step].includes(heading) && !text.includes(heading));
    for (const heading of gone) out.push(`The list "${heading}" is gone, so "${kind.label}" notes no longer go into this step.`);
  }
  if (step === 'step1' && /Script for Tuning/.test(team.step1) && !/Script for Tuning/.test(text)) {
    out.push('No "Script for Tuning" heading, so the Steps tab shows Step 1\'s whole reply, English included.');
  }
  if (step === 'step2' && /dubbing script/i.test(team.step2) && !/dubbing script/i.test(text)) {
    out.push('No "=== … dubbing script ===" heading, so the Steps tab shows Step 2\'s whole reply.');
  }
  return out;
};

/*
 * Step 1 and Step 2 answer with the English first and the script after a
 * heading ("Hindi Script for Tuning", "=== Hindi dubbing script ==="). The
 * window shows and edits the script only; the English stays as it came.
 */
const SCRIPT_HEADING: Record<1 | 2, RegExp> = {
  1: /^[^\n]*Script for Tuning[ \t]*$/im,
  2: /^[ \t]*===[^\n]*dubbing script[ \t]*===[ \t]*$/im,
};

/** The script part of a Step 1 or Step 2 reply (everything after its heading), or the whole reply. */
export const scriptPart = (reply: string, step: 1 | 2): string => {
  const match = SCRIPT_HEADING[step].exec(reply);
  return (match ? reply.slice(match.index + match[0].length) : reply).trim();
};

/** The reply with its script part replaced, the English and heading kept as they are. */
export const withScriptPart = (reply: string, step: 1 | 2, script: string): string => {
  const match = SCRIPT_HEADING[step].exec(reply);
  return match ? `${reply.slice(0, match.index + match[0].length)}\n${script.trim()}` : script.trim();
};

/** The text a step shows: Steps 1 and 2 their script part, Step 3 its script. */
export const stepText = (part: ThreeStepPart, step: 1 | 2 | 3) => (step === 3 ? part.step3 : scriptPart(step === 1 ? part.step1 : part.step2, step));

/** Lines 12–40 of 118: where a part sits in the script, for its name. */
export const partRange = (part: ThreeStepPart, segments: AudioSegment[]) => {
  const at = new Map(segments.map((s, i) => [String(s.id), i + 1]));
  const lines = part.cueIds.map((id) => at.get(String(id))).filter((n): n is number => typeof n === 'number');
  return lines.length ? { first: Math.min(...lines), last: Math.max(...lines) } : null;
};

export interface ContinueResult {
  translations: Record<string, string>;
  steps: ThreeStepPart;
  modelUsed: string | null;
  doubts: TranslationDoubt[];
}

/**
 * One part run again from a step: 2 and 3 run that step and the ones after
 * it on the edited text before it; 4 only places the edited Step 3 on the
 * lines. Nothing is applied: the caller puts the lines in.
 */
export const continueThreeStep = (
  segments: AudioSegment[],
  part: ThreeStepPart,
  { targetLanguage, from, texts, talkRate, keys, signal }: RequestOptions & { targetLanguage: string; from: 2 | 3 | 4; texts: Pick<ThreeStepPart, 'step1' | 'step2' | 'step3'>; talkRate?: number | null }
) => {
  const ids = new Set(part.cueIds.map(String));
  const cues = segments
    .filter((s) => ids.has(String(s.id)))
    .map((s) => ({ id: String(s.id), startTime: s.startTime, endTime: s.endTime, speaker: s.speaker || 'Speaker', text: s.textSource || (s as any).originalText || '' }));
  return apiJson<ContinueResult>('/translation/three-step/continue', {
    body: {
      cues,
      targetLanguage,
      from,
      ...texts,
      ...(part.models && { stepModelsUsed: part.models }),
      gapAfter: part.gapAfter ?? 0,
      ...(talkRate && { talkRate }),
      languageNotes: notesToSend(targetLanguage),
      stepModels: stepModelsToSend(),
      prompts: promptsToSend(),
    },
    keys,
    signal,
  });
};
