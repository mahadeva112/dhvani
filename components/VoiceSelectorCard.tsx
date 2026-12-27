import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { endingVoice } from '../server/lib/endingVoices.js';
import { Voice } from '../services/elevenLabsService';

export interface VoiceItem {
  id: string;
  name: string;
  category: string;
  gender: string;
  accent: string;
  desc: string;
  previewUrl?: string;
  labels?: Record<string, string | undefined>;
  /** Which engine speaks the voice. Absent means ElevenLabs. */
  provider?: 'elevenlabs' | 'cartesia';
}

export const POPULAR_ELEVENLABS_VOICES: VoiceItem[] = [
  {
    id: 'CwhRBWXzGAHq8TQ4Fs17',
    name: 'Roger',
    category: 'premade',
    gender: 'male',
    accent: 'American',
    desc: 'Laid-Back, Casual, Resonant',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/CwhRBWXzGAHq8TQ4Fs17/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: '21m00Tcm4TlvDq8ikWAM',
    name: 'Rachel',
    category: 'premade',
    gender: 'female',
    accent: 'American',
    desc: 'Calm, Natural, Expressive',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/21m00Tcm4TlvDq8ikWAM/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'pNInz6obpgDQGcFmaJgB',
    name: 'Adam',
    category: 'premade',
    gender: 'male',
    accent: 'American',
    desc: 'Narrative, Deep & Dynamic',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/pNInz6obpgDQGcFmaJgB/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'AZnzlk1XvdvUeBnXmlld',
    name: 'Domi',
    category: 'premade',
    gender: 'female',
    accent: 'American',
    desc: 'Strong, Confident & Expressive',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/AZnzlk1XvdvUeBnXmlld/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'EXAVITQu4vr4xnSDxMaL',
    name: 'Bella',
    category: 'premade',
    gender: 'female',
    accent: 'American',
    desc: 'Soft, Gentle & Warm',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/EXAVITQu4vr4xnSDxMaL/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'ErXwobaYiN019PkySvjV',
    name: 'Antoni',
    category: 'premade',
    gender: 'male',
    accent: 'American',
    desc: 'Smooth, Clear & Engaging',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/ErXwobaYiN019PkySvjV/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'TxGEqnHWrfWFTfGW9XjX',
    name: 'Josh',
    category: 'premade',
    gender: 'male',
    accent: 'American',
    desc: 'Warm, Deep & Natural',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/TxGEqnHWrfWFTfGW9XjX/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'MF3mGyEYCl7XYWbV9V6O',
    name: 'Elli',
    category: 'premade',
    gender: 'female',
    accent: 'American',
    desc: 'Young, Lively & Conversational',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/MF3mGyEYCl7XYWbV9V6O/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'VR6AewLTigWG4xSOukaG',
    name: 'Arnold',
    category: 'premade',
    gender: 'male',
    accent: 'American',
    desc: 'Crisp, Authoritative & Formal',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/VR6AewLTigWG4xSOukaG/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'yoZ06a0pyUx65Gax4E0g',
    name: 'Sam',
    category: 'premade',
    gender: 'male',
    accent: 'American',
    desc: 'Direct, Conversational & Friendly',
    previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/yoZ06a0pyUx65Gax4E0g/df6788f9-5c96-470d-8312-aab3b3d8f503.mp3',
  },
  {
    id: 'JBFqnCBsd6RMkjVDRZzb',
    name: 'George',
    category: 'premade',
    gender: 'male',
    accent: 'British',
    desc: 'Warm, Storyteller & Classic British',
  },
  {
    id: 'Xb7hH8MSUJpSbSDYk0k2',
    name: 'Alice',
    category: 'premade',
    gender: 'female',
    accent: 'British',
    desc: 'Confident, Newsroom & Articulate',
  },
  {
    id: 'IKne3meq5aSn9XLyUdCD',
    name: 'Charlie',
    category: 'premade',
    gender: 'male',
    accent: 'Australian',
    desc: 'Natural, Casual & Friendly',
  },
  {
    id: 'pFZP5JQG7iQjIQuC4Bku',
    name: 'Lily',
    category: 'premade',
    gender: 'female',
    accent: 'British',
    desc: 'Warm, Soft Narration & Documentary',
  },
  {
    id: 'nPczCjzI2devNBz1zQrb',
    name: 'Brian',
    category: 'premade',
    gender: 'male',
    accent: 'American',
    desc: 'Deep, Resonant & Podcast Host',
  },
  {
    id: 'XRExE9yKIg1WjnnlVkGX',
    name: 'Matilda',
    category: 'premade',
    gender: 'female',
    accent: 'American',
    desc: 'Warm, Audiobooks & Storytelling',
  },
];

/** Voices picked lately, newest first, for the short set. */
const RECENT_VOICES_KEY = 'dhvani_recent_voices';
const RECENT_VOICES_MAX = 12;
export const readRecentVoices = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_VOICES_KEY) || '[]');
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
};
/** Puts a voice first among those picked lately; returns the list. */
export const rememberVoice = (id: string): string[] => {
  const next = [id, ...readRecentVoices().filter((x) => x !== id)].slice(0, RECENT_VOICES_MAX);
  try {
    localStorage.setItem(RECENT_VOICES_KEY, JSON.stringify(next));
  } catch {}
  return next;
};
/** The engine that speaks the dub. Only one is on at a time. */
export type VoiceEngine = 'elevenlabs' | 'cartesia';

export const VOICE_ENGINE_LABELS: Record<VoiceEngine, string> = {
  elevenlabs: 'ElevenLabs',
  cartesia: 'Cartesia',
};

const AVATAR_GRADIENTS = [
  'from-indigo-500 to-purple-600',
  'from-sky-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-rose-500 to-pink-600',
  'from-amber-500 to-orange-600',
  'from-fuchsia-500 to-purple-600',
  'from-cyan-500 to-blue-600',
];

/** "narrative_story" -> "narrative story" */
const prettify = (s?: string) => (s || '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** Stable per-voice avatar colour, so a voice is recognisable at a glance. */
const avatarGradient = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return AVATAR_GRADIENTS[Math.abs(h) % AVATAR_GRADIENTS.length];
};

/** The picked voice for the setup panel, from the live library or the built-in list. */
export const SelectedVoiceSummary: React.FC<{
  voiceId: string;
  availableVoices?: Voice[];
  /** One line with no box: a small avatar, the name, then what the voice is. */
  compact?: boolean;
}> = ({ voiceId, availableVoices = [], compact = false }) => {
  const live = availableVoices.find((v) => v.voice_id === voiceId);
  const fallback = POPULAR_ELEVENLABS_VOICES.find((v) => v.id === voiceId);
  // ElevenLabs is taking this voice away: said wherever it is shown, until another is picked.
  const ending = endingVoice(voiceId);
  const endingTitle = ending ? `ElevenLabs ${ending.ended ? 'took this voice away' : 'takes this voice away after 31 December 2026'}${ending.instead ? ` and suggests ${ending.instead.name}` : ''}. Pick another voice here.` : undefined;
  const missing = !voiceId
    ? 'No voice selected'
    : availableVoices.length === 0
      ? 'Loading voices…'
      : 'Voice not in your library';
  const fullName = (live?.name || fallback?.name || ending?.name || missing).trim();
  const [name, ...rest] = fullName.split(/\s+[-–—|]\s+/);
  const tagline = rest.join(' – ');
  const labels = live?.labels || {};
  const accent = titleCase(prettify((labels.accent || '').replace(/^[a-z]{2,3}-(?=[a-z])/i, ''))) || fallback?.accent;
  const gender = capitalize((labels.gender || fallback?.gender || '').toLowerCase());
  const meta = [
    live?.provider === 'cartesia' ? 'Cartesia' : '',
    gender,
    accent && accent !== 'Neutral' && accent !== 'Standard' ? accent : '',
    tagline || capitalize(prettify(labels.use_case || labels.description)),
  ]
    .filter(Boolean)
    .join(' · ');

  if (compact)
    return (
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`w-5 h-5 rounded-full bg-gradient-to-br ${avatarGradient(voiceId || name)} text-white flex items-center justify-center font-semibold text-[10px] shrink-0`}
        >
          {name.charAt(0).toUpperCase()}
        </span>
        {ending && <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-300" aria-hidden="true" />}
        <span className="min-w-0 truncate text-[12.5px] text-slate-100" title={endingTitle ?? [fullName, meta].filter(Boolean).join(' · ')}>
          {name}
          {ending && <span className="text-[11px] text-amber-300"> · {ending.note}</span>}
          {!ending && meta && <span className="text-[11px] text-slate-500"> · {meta}</span>}
        </span>
      </div>
    );

  return (
    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-950/70 border border-edge min-w-0">
      <span
        className={`w-9 h-9 rounded-full bg-gradient-to-br ${avatarGradient(voiceId || name)} text-white flex items-center justify-center font-semibold text-sm shrink-0`}
      >
        {name.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-slate-100 truncate" title={fullName}>
          {name}
        </span>
        {ending ? (
          <span className="flex items-center gap-1 text-xs text-amber-300" title={endingTitle}>
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" /> <span className="truncate">{ending.note}</span>
          </span>
        ) : (
          <span className="block text-xs text-slate-400 truncate" title={meta}>
            {meta || 'Pick a voice from the library'}
          </span>
        )}
      </span>
    </div>
  );
};
