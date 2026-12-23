import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ErrorPopup } from '../components/ErrorPopup';
import { VoiceChangerModal } from '../components/VoiceChangerModal';
import type { Voice } from '../services/elevenLabsService';
import { effectOnLines, keepCheckedLines, putChangedLines, putLinesBack, samplesToWav, voiceChangeLines, voiceLines, type ChangedLine } from '../services/voiceChangeService';
import { applyVoiceEffect } from '../services/voiceEffects';
import type { SyncBank } from '../services/syncEditModel';
import type { SyncReport } from '../services/syncService';
import type { SyncTakes } from '../services/syncTakes';

/**
 * The voice changer on a made-up dub, with ElevenLabs played by this page:
 * nothing is sent or paid. ?lines=1200 for a long dub, ?one for one speaker,
 * ?whole for a dub without synced lines, ?empty for no dub.
 */
const ask = new URLSearchParams(location.search);
const COUNT = Number(ask.get('lines')) || 14;
const RATE = 24000;
const TEXTS = ['নমস্কার, আজকের আলোচনায় আপনাদের স্বাগত।', 'আজ আমরা কথা বলব ঘুম আর বিশ্রাম নিয়ে।', 'ধন্যবাদ, এখানে এসে ভালো লাগছে।', 'শুরুতেই একটা সহজ প্রশ্ন, দিনে কতক্ষণ ঘুমানো দরকার?', 'সবার জন্য একই হিসাব খাটে না।', 'কাজ, খাওয়া আর বয়সের সঙ্গে এটা বদলে যায়।', 'তাহলে নিজের দরকারটা বুঝব কী করে?', 'আচ্ছা।'];
const LONG = [3.4, 3.1, 2.6, 4.2, 2.5, 3.6, 2.7, 0.8];
/** A buzz with syllables, so the lines have a shape and a pitch. */
const say = (seconds: number, pitch: number) => {
  const out = new Float32Array(Math.round(seconds * RATE));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    phase += (pitch * (1 + 0.12 * Math.sin(t * 2.1))) / RATE;
    const syllable = Math.max(0, Math.sin(t * 13)) ** 0.6 * Math.min(1, t * 20, (seconds - t) * 12);
    out[i] = Math.round((((phase % 1) * 2 - 1) * 0.22 * syllable + 0.0004) * 32768) / 32768;
  }
  return out;
};
const speakerAt = (n: number) => (ask.has('one') || [0, 1, 3, 6].includes(n % 8) ? 'Host' : 'Guest');
const sounds = Array.from({ length: COUNT }, (_, n) => say(LONG[n % 8], speakerAt(n) === 'Host' ? 190 : 120));
const starts = sounds.reduce<number[]>((all, s, n) => [...all, n ? all[n - 1] + sounds[n - 1].length : 0], []);
const wavOf = (list: Float32Array[]) => {
  const all = new Float32Array(list.reduce((n, s) => n + s.length, 0));
  let at = 0;
  for (const s of list) {
    all.set(s, at);
    at += s.length;
  }
  return samplesToWav(all, RATE, false);
};
const FIRST: { bank: SyncBank; bankBlob: Blob; takes: SyncTakes | null } = {
  bank: {
    bankId: 'bench',
    sampleRate: RATE,
    float: false,
    speakerGains: {},
    lines: sounds.map((s, n) => ({ key: `k${n}`, speaker: speakerAt(n), bankStart: starts[n], length: s.length, startSample: starts[n] + n * 12000, lead: 0, speech: s.length / RATE, gain: 1, hash: `h${n}`, cuts: [], crossfade: 0, dropped: 0, locked: false })),
  },
  bankBlob: wavOf(sounds),
  takes: null,
};
const report = {
  units: sounds.map((s, n) => {
    const text = TEXTS[n % 8];
    const words = text.split(' ');
    const each = s.length / RATE / words.length;
    return { key: `k${n}`, index: n, text, silent: false, readWords: words.map((w, i) => [w, i * each, (i + 0.9) * each]) };
  }),
} as unknown as SyncReport;

/* ElevenLabs and the server, played here: line 4 comes back longer, 12 without a word, 7 fails once. */
const made = new Map<string, Blob>();
const log: { path: string; body: any }[] = ((window as any).benchLog = []);
let failures = 0;
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const path = String(input instanceof Request ? input.url : input);
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (path.includes('/sync/voice-change')) {
    const body = JSON.parse(String(init?.body));
    log.push({ path: 'voice-change', body });
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (init?.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const n = starts.indexOf(body.line.bankStart);
    if (n === 6 && failures++ === 0) return reply({ error: { message: 'ElevenLabs could not read this line.', code: 'provider_error' } }, 422);
    const out = applyVoiceEffect(sounds[n], RATE, 'high');
    const id = `a${made.size}`;
    made.set(id, samplesToWav(out, RATE, false));
    const each = sounds[n].length / RATE / TEXTS[n % 8].split(' ').length;
    return reply({ audioId: id, length: out.length, change: n === 3 ? 0.07 : 0.01, missing: n === 11 ? { start: each * 2, end: each * 2.8 } : null, gain: 1, hash: `n${n}-${made.size}` });
  }
  if (path.includes('/sync/audio/')) return new Response(made.get(path.split('/').pop()!));
  if (path.includes('/sync/edit/banks/')) return reply({ ok: true });
  if (path.includes('/elevenlabs/speech-to-speech')) {
    const form = init?.body as FormData;
    log.push({ path: 'whole', body: Object.fromEntries([...form].map(([k, v]) => [k, v instanceof File ? v.name : v])) });
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (form.get('outputFormat') === 'wav_48000') return reply({ error: { message: 'Your plan does not include this output format.', code: 'output_format_not_allowed' } }, 403);
    return new Response(wavOf([applyVoiceEffect(sounds[0], RATE, 'high')]), { headers: { 'Content-Type': 'audio/mpeg' } });
  }
  if (path.startsWith('/api') || path.includes('/api/')) return reply({ voices: [], hasMore: false }, 200);
  return realFetch(input, init);
};

const VOICES: Voice[] = [['meera', 'Meera - Calm'], ['ananya', 'Ananya'], ['rohan', 'Rohan'], ['kabir', 'Kabir']].map(([voice_id, name], n) => ({ voice_id, name, category: 'premade', labels: { gender: n < 2 ? 'female' : 'male', language: 'bn' } }) as Voice);
if (!localStorage.getItem('dhvani_recent_voices')) localStorage.setItem('dhvani_recent_voices', JSON.stringify(['meera', 'kabir', 'ananya', 'rohan']));

const App = () => {
  const [state, setState] = useState(FIRST);
  const now = React.useRef(state);
  now.current = state;
  const [open, setOpen] = useState(true);
  const [project, setProject] = useState('one');
  const [version, setVersion] = useState(0);
  const lines = useMemo(() => voiceLines(state.bank, null, state.takes, report), [state]);
  const dubFile = useMemo(() => new File([wavOf(sounds.slice(0, 3))], `dub-${project}-${version}.wav`, { type: 'audio/wav' }), [project, version]);
  Object.assign(window as any, { bench: { state, setOpen, setProject, setVersion, lines, log } });
  const commit = async (changed: ChangedLine[]) => {
    const put = await putChangedLines({ ...now.current, report, changed });
    setState({ bank: put.bank, bankBlob: put.bankBlob, takes: put.takes });
    await new Promise((resolve) => setTimeout(resolve, 50));
    return put.lost;
  };
  return (
    <>
      <VoiceChangerModal
        isOpen={open}
        onClose={() => setOpen(false)}
        dubbedAudioFile={ask.has('empty') ? null : dubFile}
        dubLines={ask.has('whole') || ask.has('empty') ? null : { projectId: project, lines, dubVoices: { Host: 'ananya', Guest: 'rohan' }, bankBlob: state.bankBlob, sampleRate: RATE, float: false }}
        onChangeLines={async (what, { keys, onLine, signal }) => {
          const input = { ...now.current, report, lines: now.current.bank.lines.filter((l) => keys.includes(l.key)) };
          const run = { commit, onLine, signal, commitEvery: 1500 };
          const { changed, error } = 'effect' in what ? await effectOnLines({ ...input, effect: what.effect }, run) : await voiceChangeLines({ ...input, ...what }, run);
          return { changed, error: error?.message ?? null };
        }}
        onLinesBack={(keys) => setState((s) => ({ ...s, ...putLinesBack(s.bank, s.takes, keys) }))}
        onKeepLines={(keys) => setState((s) => ({ ...s, takes: keepCheckedLines(s.takes, keys) }))}
        onReplaceDub={(blob) => log.push({ path: 'replace', body: blob.size })}
        onNewProject={(file) => void log.push({ path: 'new project', body: file.name })}
        availableVoices={VOICES}
        dubVoiceId="ananya"
        elApiKey="bench"
        targetLanguage="Bengali"
      />
      <ErrorPopup />
    </>
  );
};
createRoot(document.getElementById('root')!).render(<App />);
