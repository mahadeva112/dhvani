import { useSyncExternalStore } from 'react';

/**
 * Whether ElevenLabs' own translation (the Dubbing card in Pro, "Translated by
 * ElevenLabs" in Simple) is offered at all. Off by default; turned on in
 * API settings → Translate. Kept on this computer only.
 */
const KEY = 'dhvani_eleven_translation_enabled';
const EVENT = 'dhvani-eleven-translation-pref';

export function isElevenTranslationEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function setElevenTranslationEnabled(on: boolean): void {
  try {
    localStorage.setItem(KEY, String(on));
  } catch {
    // Storage blocked: the switch still flips for this session below.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function useElevenTranslationEnabled(): boolean {
  return useSyncExternalStore(subscribe, isElevenTranslationEnabled, () => false);
}
