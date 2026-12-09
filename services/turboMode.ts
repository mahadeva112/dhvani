/**
 * Turbo mode: the whole job, start to finish, laid out like DaVinci Resolve,
 * with six pages along the bottom (Media, Script, Voices, Dub, Edit, Deliver).
 * Pro stays as it is; Turbo is one setting, switched from the header's
 * Pro | Turbo, or from Tools and settings, and remembered across restarts.
 * Projects are the same in both: switching never changes a project.
 */

export const TURBO_KEY = 'dhvani_turbo';

export type TurboPage = 'media' | 'script' | 'voices' | 'dub' | 'edit' | 'deliver';

export const TURBO_PAGES: { page: TurboPage; label: string; hint: string }[] = [
  { page: 'media', label: 'Media', hint: 'The file, its language, and Transcribe' },
  { page: 'script', label: 'Script', hint: 'Read and fix the translation, line by line' },
  { page: 'voices', label: 'Voices', hint: 'Who speaks, and the voice each one gets' },
  { page: 'dub', label: 'Dub', hint: 'Dub & sync, then each line in the player' },
  { page: 'edit', label: 'Edit', hint: 'Video edit: the picture, captions, texts and the mix' },
  { page: 'deliver', label: 'Deliver', hint: 'Make the MP4' },
];

/** What the pages need to know about the open project. */
export interface TurboState {
  hasProject: boolean;
  transcribed: boolean;
  transcribing: boolean;
  /** Translated, or a script pasted: there is a script to dub. */
  scriptReady: boolean;
  /** A synced dub is made. */
  synced: boolean;
  /** Dubbing or syncing right now. */
  dubbing: boolean;
  /** The project has a video and its synced dub can be edited (Video edit can open). */
  canEditVideo: boolean;
  /** The last of Pro's three steps that may be opened (1 Source & voice, 2 Review, 3 Dub). */
  openUpTo: number;
}

/**
 * The page on screen, from the step and the windows open. Voices and Media
 * share Pro's first step; `picked` says which was asked for. Once there is a
 * dub to edit, Media and Script are panels of Video edit (`editorPane`).
 */
export const turboPageOf = (
  step: number,
  videoEditOpen: boolean,
  exportOpen: boolean,
  picked: TurboPage | null,
  editorPane: 'media' | 'effects' | 'script' | 'voices' | 'dub' | null = null
): TurboPage => {
  if (step === 3 && videoEditOpen) {
    if (exportOpen) return 'deliver';
    return editorPane === 'media' || editorPane === 'script' || editorPane === 'voices' || editorPane === 'dub' ? editorPane : 'edit';
  }
  if (step === 3) return 'dub';
  if (step === 2) return 'script';
  return picked === 'voices' ? 'voices' : 'media';
};

/** Whether a page shows inside Video edit: Edit and Deliver always, every other page once the dub can be edited there. */
export const turboInEditor = (page: TurboPage, canEditVideo: boolean): boolean => page === 'edit' || page === 'deliver' || canEditVideo;

/** The Pro step a page lives on. */
export const turboStepOf = (page: TurboPage): number =>
  page === 'media' || page === 'voices' ? 1 : page === 'script' ? 2 : 3;

/** Why a page can't be opened yet, or null when it can. */
export const turboLockedWhy = (page: TurboPage, state: TurboState): string | null => {
  if (page === 'media') return null;
  if (!state.hasProject) return 'Add a file on Media first';
  if (page === 'voices') return state.transcribed ? null : 'Transcribe on Media first';
  if (page === 'script') return state.openUpTo >= 2 ? null : 'Transcribe on Media first';
  if (page === 'dub') return state.openUpTo >= 3 ? null : 'Translate or paste the script first';
  if (!state.synced) return 'Dub & sync on the Dub page first';
  if (!state.canEditVideo) return 'Add the video on the Dub page first';
  return null;
};

/** The dot beside a page: done, running now, or nothing to say. */
export const turboDot = (page: TurboPage, state: TurboState): 'done' | 'run' | null => {
  if (page === 'media') return state.transcribing ? 'run' : state.transcribed ? 'done' : null;
  if (page === 'script') return state.scriptReady ? 'done' : null;
  if (page === 'dub') return state.dubbing ? 'run' : state.synced ? 'done' : null;
  return null;
};

/** The page after this one, for Next. */
export const turboNextPage = (page: TurboPage): TurboPage | null => {
  const at = TURBO_PAGES.findIndex((p) => p.page === page);
  return TURBO_PAGES[at + 1]?.page ?? null;
};

export const loadTurbo = (): boolean => {
  try {
    return localStorage.getItem(TURBO_KEY) === 'on';
  } catch {
    return false;
  }
};

export const saveTurbo = (on: boolean) => {
  try {
    localStorage.setItem(TURBO_KEY, on ? 'on' : 'off');
  } catch {
    /* Storage off: the choice lasts until the app closes. */
  }
};
