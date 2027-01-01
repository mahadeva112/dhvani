/**
 * Which translation style a project is written in. The app-wide choice (a
 * style that comes with the app, or a saved prompt) is for every language; an
 * own style is of one language, so the one last used for a language is kept
 * beside it and never takes its place for the others.
 */
import { isOwnStyle, ownStyleName } from './ownStyles.ts';
import { currentPromptChoice } from './translationPromptPresets.ts';

const KEY = 'dhvani_own_style_by_language';
export interface StyleChoice {
  presetId: string;
  prompt: string;
}

const read = (): Record<string, string> => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '{}');
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
};

/** The style just put in use for `language`: an own one is the language's from now on, any other leaves it with the app-wide choice. */
export const keepStyleChoice = (language: string, presetId: string) => {
  try {
    const { [language]: _before, ...rest } = read();
    localStorage.setItem(KEY, JSON.stringify(isOwnStyle(presetId) ? { ...rest, [language]: presetId } : rest));
  } catch {
    // The project itself still has its style.
  }
};

/** What a new project in `language` starts with: the own style last used for it, else the app-wide choice. */
export const styleChoiceFor = (language: string, appWide: StyleChoice): StyleChoice => {
  const own = read()[language];
  if (ownStyleName(own, language) !== null) return currentPromptChoice(own, null);
  return currentPromptChoice(isOwnStyle(appWide.presetId) ? null : appWide.presetId, appWide.prompt);
};

/**
 * The words sent with a translation. The rules of an own style are the
 * backend's to read, so beside one goes only what was asked for on top of it:
 * `asked`, when it is not simply the text kept with the project.
 */
export const wordsToSend = (presetId: string, language: string, kept: string, asked: string = kept): string =>
  ownStyleName(presetId, language) === null ? asked : asked === kept ? '' : asked;
