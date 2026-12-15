import { useEffect, useRef, useState } from 'react';
import {
  checkMediaGenerationSettings,
  getMediaGenerationSettings,
  saveMediaGenerationSettings,
  type GenerationProfile,
  type MediaGatewayCheck,
  type MediaGenerationSettings,
} from '../services/mediaGeneration';

export const mediaErrorMessage = (error: unknown) => error instanceof Error ? error.message : 'The request failed.';

const draftFrom = (settings?: MediaGenerationSettings) => ({
  url: settings?.url || '',
  imageModel: settings?.imageModel || '',
  videoModel: settings?.videoModel || '',
  animationModel: settings?.animationModel || '',
});

const gatewayAddress = (profile: GenerationProfile, value: string) => {
  const url = value.trim().replace(/\/+$/, '');
  return profile === 'video' ? url.replace(/\/videos$/i, '') : url;
};

type ConnectionCheck =
  | { state: 'checking' }
  | { state: 'connected'; result: MediaGatewayCheck; checkedAt: string }
  | { state: 'error'; message: string; checkedAt: string };

/**
 * `active`: this gateway's page is showing, so it checks the connection.
 * `preload`: read the saved settings already, so the page opens complete instead of
 * "Loading…" and then the full layout a moment later.
 */
export const useMediaGatewaySettings = (profile: GenerationProfile, active: boolean, preload = false) => {
  const [saved, setSaved] = useState<MediaGenerationSettings | null>(null);
  const [draft, setDraft] = useState(draftFrom);
  const [key, setKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [check, setCheck] = useState<ConnectionCheck | null>(null);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [times, setTimes] = useState<number[]>([]);
  /** What the last finished check was for; coming back to the page does not check the same thing again. */
  const checkedFor = useRef<{ saved: MediaGenerationSettings; url: string; apiKey: string | null; attempt: number } | null>(null);
  const url = gatewayAddress(profile, draft.url);
  const savedKeyAvailable = Boolean(saved?.hasKey && gatewayAddress(profile, saved.url) === url);
  const apiKey = clearKey ? null : key.trim();

  const applySaved = (settings: MediaGenerationSettings) => {
    setSaved(settings);
    setDraft(draftFrom(settings));
    setKey('');
    setClearKey(false);
  };

  useEffect(() => {
    if (!(active || preload) || saved) return;
    const controller = new AbortController();
    getMediaGenerationSettings(profile, controller.signal).then((settings) => {
      // A load that failed before and works now leaves no old error behind.
      setSettingsError('');
      applySaved(settings);
    }, (error) => {
      if (!controller.signal.aborted) setSettingsError(mediaErrorMessage(error));
    });
    return () => controller.abort();
  }, [active, preload, loadAttempt, profile, saved]);

  useEffect(() => {
    if (!active || !saved || !url) return;
    const last = checkedFor.current;
    if (last && last.saved === saved && last.url === url && last.apiKey === apiKey && last.attempt === checkAttempt) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const { signal } = controller;
      setCheck({ state: 'checking' });
      try {
        const result = await checkMediaGenerationSettings(profile, url, apiKey, signal);
        if (signal.aborted) return;
        checkedFor.current = { saved, url, apiKey, attempt: checkAttempt };
        setCheck({ state: 'connected', result, checkedAt: new Date().toISOString() });
        setTimes((previous) => [...previous, result.latencyMs].slice(-12));
      } catch (error) {
        // A failed check is not remembered: coming back to the page tries again.
        if (signal.aborted) return;
        setCheck({ state: 'error', message: mediaErrorMessage(error), checkedAt: new Date().toISOString() });
      }
    }, 650);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, apiKey, checkAttempt, profile, saved, url]);

  const pristine = draftFrom(saved ?? undefined);
  const changed = Boolean(saved && (
    draft.url.trim() !== pristine.url ||
    (profile === 'image'
      ? draft.imageModel.trim() !== pristine.imageModel
      : draft.videoModel.trim() !== pristine.videoModel || draft.animationModel.trim() !== pristine.animationModel) ||
    apiKey || clearKey
  ));

  const editAddress = (value: string) => {
    if (gatewayAddress(profile, value) !== url) {
      if (url) setKey('');
      setClearKey(false);
      setCheck(null);
      setTimes([]);
    }
    setSettingsError('');
    setDraft((previous) => ({ ...previous, url: value }));
  };

  const editKey = (value: string) => {
    if (value.trim() !== apiKey) setCheck(null);
    setSettingsError('');
    setKey(value);
  };

  const editClearKey = (value: boolean) => {
    setCheck(null);
    setSettingsError('');
    setClearKey(value);
  };

  const editModel = (field: 'imageModel' | 'videoModel' | 'animationModel', value: string) => {
    setSettingsError('');
    setDraft((previous) => ({ ...previous, [field]: value }));
  };

  /** Saves the draft; true when nothing is left unsaved. */
  const save = async (): Promise<boolean> => {
    if (!changed) return true;
    if (saving) return false;
    setSaving(true);
    setSettingsError('');
    try {
      applySaved(await saveMediaGenerationSettings(profile, draft, apiKey));
      setCheck(null);
      return true;
    } catch (error) {
      setSettingsError(mediaErrorMessage(error));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    profile, saved, draft, url, key, clearKey, savedKeyAvailable, check, times, changed, saving, settingsError,
    editAddress, editKey, editClearKey, editModel, save,
    checkAgain: () => { setCheck(null); setCheckAttempt((attempt) => attempt + 1); },
    reload: () => { setSettingsError(''); setLoadAttempt((attempt) => attempt + 1); },
  };
};

export type MediaGatewaySettings = ReturnType<typeof useMediaGatewaySettings>;
