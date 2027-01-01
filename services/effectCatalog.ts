import { apiGet } from './apiClient';
import { DISTANCES, KNOWN_EFFECTS, type EffectCatalog, type EffectOption } from './audioEffects';

interface LiveItem {
  name?: string;
  description?: string | null;
  filter_preset_id?: string;
  environment_id?: string;
  background_noise_id?: string;
}

let live: Promise<EffectCatalog> | null = null;

/** ElevenLabs' own list of effects, asked for once; the known one when it can't be had. */
export const getEffectCatalog = (apiKey?: string): Promise<EffectCatalog> => {
  live ??= apiGet<{ filter_presets?: LiveItem[]; environments?: LiveItem[]; background_noises?: LiveItem[] }>('/elevenlabs/audio-effects', {
    keys: { elevenLabsKey: apiKey },
  })
    .then((list) => {
      const options = (items: LiveItem[] | undefined, key: 'filter_preset_id' | 'environment_id' | 'background_noise_id', known: EffectOption[]) => {
        const found = (items || []).flatMap((item) => (item[key] ? [{ id: item[key]!, name: item.name || item[key]!, description: item.description || undefined }] : []));
        return found.length ? found : known;
      };
      return {
        distance: DISTANCES,
        filter: options(list.filter_presets, 'filter_preset_id', KNOWN_EFFECTS.filter),
        space: options(list.environments, 'environment_id', KNOWN_EFFECTS.space),
        noise: options(list.background_noises, 'background_noise_id', KNOWN_EFFECTS.noise),
      };
    })
    .catch(() => {
      live = null; // asked again next time
      return KNOWN_EFFECTS;
    });
  return live;
};
