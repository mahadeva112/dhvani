/**
 * ElevenLabs' Audio effects: a distance from the microphone, a filter, a space
 * and a background noise, put on the voice as it is read and free of charge.
 * One of each kind at most. What they become in a request, and why a dub takes
 * only distance and filter, is in server/lib/audioEffects.js.
 */
export type EffectKind = 'distance' | 'filter' | 'space' | 'noise';

/** The effects that are on, each by its id; a kind that is off is left out. */
export type AudioEffects = Partial<Record<EffectKind, string>>;

export interface EffectOption {
  id: string;
  name: string;
  description?: string;
}

/** In the order Add effect lists them. */
export const EFFECT_KINDS: { id: EffectKind; label: string; hint: string; start: string }[] = [
  { id: 'distance', label: 'Distance', hint: 'How far the speaker is from the microphone', start: 'medium' },
  { id: 'filter', label: 'Filter', hint: 'Colours the voice: a phone line, an old radio', start: 'phone' },
  { id: 'space', label: 'Space', hint: 'Puts the voice in a room or outdoors, with its echo', start: 'small_room' },
  { id: 'noise', label: 'Noise', hint: 'A café, a city or a keyboard behind the voice', start: 'cafe' },
];

/** What a dub can have: these keep a line's length, so it can still be cut, moved and retaken. */
export const DUB_EFFECT_KINDS: EffectKind[] = ['distance', 'filter'];
export const ALL_EFFECT_KINDS: EffectKind[] = EFFECT_KINDS.map((kind) => kind.id);

export type EffectCatalog = Record<EffectKind, EffectOption[]>;

export const DISTANCES: EffectOption[] = [
  { id: 'near', name: 'Near' },
  { id: 'medium', name: 'Medium' },
  { id: 'far', name: 'Far' },
];

/** ElevenLabs' list as it was on 2027-01-01, shown until the live one is here. */
export const KNOWN_EFFECTS: EffectCatalog = {
  distance: DISTANCES,
  filter: [
    { id: 'old_radio', name: 'Old Radio' },
    { id: 'robot', name: 'Robot' },
    { id: 'cheap_microphone', name: 'Cheap Microphone' },
    { id: 'phone', name: 'Phone' },
    { id: 'low_quality_phone', name: 'Low Quality Phone' },
    { id: 'bright_phone', name: 'Bright Phone' },
  ],
  space: [
    { id: 'small_room', name: 'Small Room' },
    { id: 'big_room', name: 'Big Room' },
    { id: 'hall', name: 'Hall' },
    { id: 'tunnel', name: 'Tunnel' },
    { id: 'street', name: 'Street' },
    { id: 'valley', name: 'Valley' },
    { id: 'forest', name: 'Forest' },
  ],
  noise: [
    { id: 'call_center', name: 'Call center' },
    { id: 'cafe', name: 'Café' },
    { id: 'city', name: 'City' },
    { id: 'keyboard', name: 'Keyboard' },
  ],
};

/** Saved or received effects with only what `kinds` allows; null with none on. */
export const cleanEffects = (value: unknown, kinds: EffectKind[] = ALL_EFFECT_KINDS): AudioEffects | null => {
  if (!value || typeof value !== 'object') return null;
  const given = value as Record<string, unknown>;
  const kept = Object.fromEntries(kinds.flatMap((kind) => (typeof given[kind] === 'string' && given[kind] ? [[kind, given[kind]]] : [])));
  return Object.keys(kept).length ? (kept as AudioEffects) : null;
};

/** The effects in a few words, for a take or a chip: "Distance Medium · Phone". Empty with none on. */
export const effectsLabel = (effects: AudioEffects | null | undefined, catalog: EffectCatalog = KNOWN_EFFECTS): string =>
  EFFECT_KINDS.flatMap(({ id, label }) => {
    const picked = effects?.[id];
    if (!picked) return [];
    const name = catalog[id].find((option) => option.id === picked)?.name ?? picked.replace(/_/g, ' ');
    return [id === 'distance' ? `${label} ${name}` : name];
  }).join(' · ');
