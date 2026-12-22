#!/usr/bin/env node
/**
 * Twelve-language bench (2026-12-22): Natural and Full on a short made-up
 * talk (talks.mjs) in every dub language, by the code as it was and as it is,
 * then read side by side by a judge that is not the model that wrote them and
 * is not told which is which.
 *
 *   node bench/translation-bench/twelve.mjs write --code <dir> --label before --talk held
 *   node bench/translation-bench/twelve.mjs write --label after --talk held
 *   node bench/translation-bench/twelve.mjs judge --a before --b after --talk held [--judge vertex_ai/claude-opus-4-6]
 *
 * `--code` is another checkout of the app's server (git archive HEAD server).
 * `--model <name>` writes with that gateway model instead of the app's own.
 * `--drafts` writes every sentence twice and keeps the better one (secondDraft).
 * `--pick 1,2,6` keeps only those sentences of the talk, for a cheap run.
 * It stops by itself when the gateway says its budget is spent.
 * --langs and --modes narrow it. Files go to tmp/translation-bench/twelve/.
 * It costs money on the gateway: write is about 8 calls a language and mode.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT_DIR, config } from '../../server/env.js';
import { generateText } from '../../server/providers/textModel.js';
import { parseJsonResponse } from '../../server/providers/gemini/client.js';
import { getPresetById, DEFAULT_PROMPT_PRESET_ID } from '../../services/translationPromptPresets.ts';
import { TALKS, cuesOf } from './talks.mjs';

const [command, ...args] = process.argv.slice(2);
const value = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const LANGS = value('langs', 'Assamese,Bengali,Gujarati,Hindi,Kannada,Malayalam,Marathi,Nepali,Odia,Punjabi,Tamil,Telugu').split(',');
const MODES = value('modes', 'natural,full').split(',');
const talk = value('talk', 'dev');
const picked = value('pick', '').split(',').filter(Boolean).map(Number);
const sentences = picked.length ? picked.map((n) => TALKS[talk][n - 1]) : TALKS[talk];
const OUT = path.join(ROOT_DIR, 'tmp', 'translation-bench', 'twelve');
fs.mkdirSync(OUT, { recursive: true });
const fileOf = (label) => path.join(OUT, `${talk}-${label}.json`);
const read = (label) => JSON.parse(fs.readFileSync(fileOf(label), 'utf8'));
const pool = async (jobs, width) => {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: width }, async () => { while (queue.length) await queue.shift()(); }));
};
let calls = 0;
let spent = false;
const counted = async (options) => {
  if (spent) throw new Error('Stopped: the gateway budget is spent.');
  calls += 1;
  try {
    return await generateText(options);
  } catch (err) {
    if (/budget/i.test(String(err?.message))) {
      spent = true;
      console.log(`STOPPED, no more calls: ${String(err.message).replace(/\(?sk-\S*/g, '').slice(0, 260)}`);
    }
    throw err;
  }
};
const plain = (line) => String(line ?? '').replace(/\s*[‖¦]\s*/g, ' ').trim();

if (command === 'write') {
  const code = value('code', ROOT_DIR);
  // Another checkout reads its own settings: it must think as hard as this one.
  process.env.TRANSLATION_EFFORT = config.translationEffort;
  process.env.TRANSLATION_PARALLEL = String(config.translationParallel);
  const { translateNatural } = await import(pathToFileURL(path.join(code, 'server/providers/gemini/naturalTranslation.js')).href);
  const customPrompt = getPresetById(DEFAULT_PROMPT_PRESET_ID).prompt;
  const model = value('model', '');
  const write = model ? (options) => counted({ ...options, models: [model] }) : counted;
  const label = value('label', 'run');
  const out = fs.existsSync(fileOf(label)) ? read(label) : {};
  await pool(LANGS.flatMap((lang) => MODES.map((mode) => async () => {
    const started = Date.now();
    try {
      const done = await translateNatural(cuesOf(sentences), { sourceLanguage: 'English', targetLanguage: lang, customPrompt, voiceRate: 5.8, thorough: mode === 'full', secondDraft: args.includes('--drafts'), generate: write });
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      out[`${lang} · ${mode}`] = { seconds, units: done.units, found: done.found, fixed: done.fixed, reverted: done.reverted, chosen: done.chosen ?? 0, doubts: done.doubts?.length ?? 0 };
      fs.writeFileSync(fileOf(label), JSON.stringify(out, null, 1));
      console.log(`${lang} ${mode} ${seconds} s, ${done.fixed}/${done.found} fixed, ${done.chosen ?? 0} chosen again, ${done.doubts?.length ?? 0} doubted`);
    } catch (err) {
      console.log(`${lang} ${mode} FAILED ${err?.message || err}`);
    }
  })), Number(value('width', '6')));
  const all = Object.values(out);
  const said = all.flatMap((r) => r.units).reduce((s, u) => s + u.said, 0);
  const room = all.flatMap((r) => r.units).reduce((s, u) => s + (u.syllables || 0), 0);
  console.log(`${calls} calls; mean ${(all.reduce((s, r) => s + r.seconds, 0) / all.length).toFixed(1)} s; length ${(((said - room) / room) * 100).toFixed(1)}% against the time`);
}

if (command === 'judge') {
  const [aLabel, bLabel] = [value('a', 'before'), value('b', 'after')];
  const [a, b] = [read(aLabel), read(bLabel)];
  const model = value('judge', 'vertex_ai/claude-opus-4-6');
  const keys = Object.keys(b).filter((k) => a[k] && LANGS.some((l) => k.startsWith(l)) && MODES.some((m) => k.endsWith(m)));
  const results = {};
  await pool(keys.map((key, n) => async () => {
    const lang = key.split(' · ')[0];
    const pairs = b[key].units.map((u, i) => {
      const [va, vb] = [plain(a[key].units.find((x) => x.id === u.id)?.line), plain(u.line)];
      // Which side the old code is on changes from line to line, and the judge is not told.
      return { id: u.id, swap: (n * 7 + i * 5) % 3 === 0 || (n + i) % 4 === 1, english: u.english, va, vb };
    });
    const open = pairs.filter((p) => p.va && p.va !== p.vb);
    const prompt = `You are a native ${lang} speaker who writes dubbing scripts for films and talks. A spiritual teacher speaks to an audience in English; below are his sentences in order and two ${lang} versions of each, X and Y, written by two different people. The voice says them aloud.

Judge each version on its own, strictly:
- "meaning" 0-10: does it say exactly what he said (nothing lost, added, softened or changed)? 10 is exact.
- "spoken" 0-10: does it sound like a native ${lang} speaker talking to people, in everyday words and natural order? 10 is what a professional native dubbing writer would keep as it is; 7 is understandable but a little stiff, bookish or odd; 5 sounds translated.
Then "better": "X", "Y" or "same", the one you would send to the voice, meaning first. Be ready to say "same" when neither is really better. In "why", name in a few English words what decided it.

${JSON.stringify(open.map((p) => ({ id: p.id, english: p.english, X: p.swap ? p.vb : p.va, Y: p.swap ? p.va : p.vb })), null, 1)}

Respond with ONLY this JSON: {"lines":[{"id":"<id>","X":{"meaning":0,"spoken":0},"Y":{"meaning":0,"spoken":0},"better":"X|Y|same","why":"<few words>"}]}`;
    if (!open.length) return;
    try {
      const { response } = await counted({ contents: { role: 'user', parts: [{ text: prompt }] }, generationConfig: { responseMimeType: 'application/json' }, models: [model], model });
      const lines = parseJsonResponse(response.text, 'Judge').lines;
      results[key] = open.map((p) => {
        const j = lines.find((l) => l.id === p.id);
        if (!j) return null;
        const [ja, jb] = p.swap ? [j.Y, j.X] : [j.X, j.Y];
        const better = j.better === 'same' ? 'same' : (j.better === 'X') === p.swap ? bLabel : aLabel;
        return { english: p.english, [aLabel]: p.va, [bLabel]: p.vb, a: ja, b: jb, better, why: j.why };
      }).filter(Boolean);
      results[key].same = pairs.length - open.length;
    } catch (err) {
      console.log(`${key} judge FAILED ${err?.message || err}`);
    }
  }), 4);
  const mean = (list, f) => (list.length ? list.reduce((s, x) => s + f(x), 0) / list.length : 0);
  const row = (name, rows) => `${name.padEnd(20)} meaning ${mean(rows, (r) => r.a.meaning).toFixed(2)} → ${mean(rows, (r) => r.b.meaning).toFixed(2)}   spoken ${mean(rows, (r) => r.a.spoken).toFixed(2)} → ${mean(rows, (r) => r.b.spoken).toFixed(2)}   ${bLabel} better ${rows.filter((r) => r.better === bLabel).length}, ${aLabel} better ${rows.filter((r) => r.better === aLabel).length}, same ${rows.filter((r) => r.better === 'same').length}`;
  for (const key of keys) if (results[key]) console.log(row(key, results[key]));
  for (const mode of MODES) console.log(row(`ALL ${mode}`, Object.entries(results).filter(([k]) => k.endsWith(mode)).flatMap(([, r]) => r)));
  fs.writeFileSync(path.join(OUT, `${talk}-judge-${aLabel}-${bLabel}.json`), JSON.stringify(results, null, 1));
  console.log(`${calls} judge calls by ${model}`);
}
