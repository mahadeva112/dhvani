#!/usr/bin/env node
/**
 * v4 audio-tag bench: voices each tag on short lines in all 12 dub languages
 * (plus English as the control), measures length and pauses against the
 * plain read, transcribes to catch tags read aloud, and writes a listening
 * report.
 *
 * Without --run nothing is sent that costs credits: it prints what a run
 * would voice, how many characters that is, and the account's remaining
 * characters. Clips already voiced are kept in tmp/tag-bench/cache and never
 * voiced again, so a run that stops can be started again.
 *
 *   node bench/tag-bench/run.mjs --list-voices
 *   node bench/tag-bench/run.mjs --voice <id>[,<id>] [--set p1|p2|all] [--langs Hindi,Tamil] [--run]
 *
 * Other flags: --model eleven_v4, --stability 0.5, --seed 1234, --no-stt, --concurrency 3.
 * Uses the ElevenLabs key and endpoint the app has saved (or .env).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config, ROOT_DIR } from '../../server/env.js';
import { elevenLabsBinary, elevenLabsMultipart, elevenLabsJson } from '../../server/providers/elevenlabs/client.js';
import { getVoices } from '../../server/providers/elevenlabs/speech.js';
import { decodeAudio } from '../../server/lib/media.js';
import { toIsoCode } from '../../server/lib/languages.js';
import { testsOf, BASE_OF } from './tests.mjs';
import { measureSpeech, readAloud, floatToWav } from './measure.mjs';
import { writeReport } from './report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(ROOT_DIR, 'tmp', 'tag-bench');
const CACHE_DIR = path.join(OUT_DIR, 'cache');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback;
};

const MODEL = value('model', 'eleven_v4');
const SET = value('set', 'p1');
const SEED = Number(value('seed', '1234'));
const CONCURRENCY = Math.max(1, Number(value('concurrency', '3')));
const SETTINGS = {
  stability: Number(value('stability', '0.5')),
  similarity_boost: 0.75,
  style: 0,
  use_speaker_boost: true,
  speed: 1,
};
const STT = !flag('no-stt');

const main = async () => {
  if (flag('list-voices')) {
    const voices = await getVoices();
    for (const v of voices) {
      console.log(`${v.voice_id}  ${v.name}  [${v.category || ''}]  ${Object.values(v.labels || {}).join(', ')}`);
    }
    return;
  }

  const { languages } = JSON.parse(fs.readFileSync(path.join(here, 'lines.json'), 'utf8'));
  const wantedLangs = value('langs', '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const langs = wantedLangs.length ? languages.filter((l) => wantedLangs.includes(l.name.toLowerCase())) : languages;
  const voices = value('voice', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!voices.length) {
    console.error('Name at least one voice: --voice <id>[,<id>]  (list them with --list-voices)');
    process.exitCode = 1;
    return;
  }
  for (const lang of langs) {
    if (!lang.stress.includes(lang.stressWord)) throw new Error(`${lang.name}: stressWord is not in the stress line.`);
  }

  const tests = testsOf(SET);
  const jobs = [];
  for (const voice of voices) {
    for (const lang of langs) {
      for (const test of tests) {
        const text = test.build(lang);
        const key = createHash('sha1')
          .update(JSON.stringify([MODEL, voice, SETTINGS, SEED, text]))
          .digest('hex')
          .slice(0, 16);
        jobs.push({ voice, lang, test, text, key });
      }
    }
  }

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cached = (job) => fs.existsSync(path.join(CACHE_DIR, `${job.key}.json`));
  const todo = jobs.filter((job) => !cached(job));
  const chars = todo.reduce((sum, job) => sum + job.text.length, 0);

  console.log(`Model ${MODEL}, set ${SET}, ${tests.length} tests x ${langs.length} languages x ${voices.length} voice(s) = ${jobs.length} clips.`);
  console.log(`Already voiced: ${jobs.length - todo.length}. To voice: ${todo.length} clips, ${chars} characters${STT ? ' (each also transcribed)' : ''}.`);
  for (const lang of langs) {
    const mine = todo.filter((job) => job.lang === lang);
    console.log(`  ${lang.name.padEnd(10)} ${String(mine.length).padStart(3)} clips  ${String(mine.reduce((s, j) => s + j.text.length, 0)).padStart(6)} chars`);
  }
  try {
    const user = await elevenLabsJson('/user', { timeoutMs: 20000 });
    const sub = user?.subscription;
    if (sub) console.log(`Account: ${sub.character_count} of ${sub.character_limit} characters used this period (${sub.tier}).`);
  } catch (err) {
    console.log(`Could not read the account's characters: ${err.message}`);
  }

  if (!flag('run')) {
    console.log('\nDry run: nothing voiced. Add --run to voice the clips above.');
    if (jobs.length > todo.length) writeReport(OUT_DIR, collect(jobs), { model: MODEL, set: SET, settings: SETTINGS, seed: SEED });
    return;
  }

  let format = 'pcm_44100';
  let done = 0;
  const voiceOne = async (job) => {
    const body = { text: job.text, model_id: MODEL, voice_settings: SETTINGS, seed: SEED };
    let samples;
    let rate = 44100;
    try {
      const response = await elevenLabsBinary(`/text-to-speech/${encodeURIComponent(job.voice)}?output_format=${format}`, body);
      const buffer = Buffer.from(await response.arrayBuffer());
      samples = await decodeAudio(buffer, format);
    } catch (err) {
      // Plans without raw PCM get MP3 at the same sample rate.
      if (format === 'pcm_44100' && err?.status >= 400 && err?.status < 500 && err?.status !== 401 && err?.status !== 429) {
        format = 'mp3_44100_128';
        console.log(`PCM refused (${err.status}); voicing as ${format}.`);
        return voiceOne(job);
      }
      throw err;
    }
    const wav = floatToWav(samples, rate);
    fs.writeFileSync(path.join(CACHE_DIR, `${job.key}.wav`), wav);
    const measured = measureSpeech(samples, rate);
    let transcript = null;
    if (STT) {
      const form = new FormData();
      form.append('file', new Blob([wav], { type: 'audio/wav' }), `${job.key}.wav`);
      form.append('model_id', config.elevenlabs.sttModel);
      const iso = toIsoCode(job.lang.name);
      if (iso) form.append('language_code', iso);
      form.append('tag_audio_events', 'true');
      try {
        const response = await elevenLabsMultipart('/speech-to-text', form, { timeoutMs: 120000 });
        transcript = String((await response.json()).text || '').trim();
      } catch (err) {
        transcript = null;
        console.log(`  transcription failed for ${job.lang.name} ${job.test.id}: ${err.message}`);
      }
    }
    const record = { ...measured, transcript, text: job.text, voice: job.voice, model: MODEL, format };
    fs.writeFileSync(path.join(CACHE_DIR, `${job.key}.json`), JSON.stringify(record, null, 1));
    done += 1;
    console.log(`[${done}/${todo.length}] ${job.lang.name} ${job.test.id}: ${measured.seconds}s, gap ${measured.longestGap}s`);
  };

  const queue = [...todo];
  const failures = [];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length) {
        const job = queue.shift();
        try {
          await voiceOne(job);
        } catch (err) {
          failures.push(job);
          console.log(`  FAILED ${job.lang.name} ${job.test.id}: ${err.message}`);
          if (err?.status === 401 || err?.status === 402) queue.length = 0; // No key or no credits: stop.
        }
      }
    })
  );

  const file = writeReport(OUT_DIR, collect(jobs), { model: MODEL, set: SET, settings: SETTINGS, seed: SEED });
  console.log(`\n${done} voiced, ${failures.length} failed. Report: ${file}`);
};

/** Each job's measurements, compared with its carrier's plain read in the same language and voice. */
const collect = (jobs) => {
  const load = (job) => {
    const file = path.join(CACHE_DIR, `${job.key}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  };
  const rows = jobs.map((job) => ({ job, result: load(job) }));
  const plainOf = (job) =>
    rows.find((r) => r.job.voice === job.voice && r.job.lang === job.lang && r.job.test.id === BASE_OF[job.test.carrier]);
  return rows.map(({ job, result }) => {
    const plain = plainOf(job);
    const base = plain?.result;
    const isPlain = job.test.id === plain?.job.test.id;
    return {
      voice: job.voice,
      language: job.lang.name,
      test: job.test.id,
      group: job.test.group,
      label: job.test.label,
      text: job.text,
      audio: result ? `cache/${job.key}.wav` : null,
      plainAudio: !isPlain && base ? `cache/${plain.job.key}.wav` : null,
      seconds: result?.seconds ?? null,
      longestGap: result?.longestGap ?? null,
      lengthChange: result && base && !isPlain && base.seconds ? Math.round((result.seconds / base.seconds - 1) * 100) : null,
      gapChange: result && base && !isPlain ? Math.round((result.longestGap - base.longestGap) * 100) / 100 : null,
      transcript: result?.transcript ?? null,
      readAloud:
        result?.transcript != null && base?.transcript != null && !isPlain
          ? readAloud(result.transcript, base.transcript, { latinScript: job.lang.name === 'English' })
          : null,
    };
  });
};

main().catch((err) => {
  console.error(err?.message || err);
  process.exitCode = 1;
});
