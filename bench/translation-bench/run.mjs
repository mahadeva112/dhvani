#!/usr/bin/env node
/**
 * Translation bench (2026-12-13): runs Fast, Natural and Full over the user's
 * own clips, has an independent strict judge read every sentence against the
 * English, and scores each clip and mode: meaning words lost, "not" lost,
 * length against the voice's time, English-shaped sentences, time taken and
 * lines left marked "Check meaning". With --compare it lays the scores beside
 * an earlier run and fails (exit 1) when anything got worse (score.mjs GATE).
 *
 * A clip is a project exported from the app (Export → project JSON,
 * *.dhvani.json) put in bench/translation-bench/clips/. Its own translation
 * (the user's hand translation) is kept as the reference and shown beside
 * the modes in the report, for reading.
 *
 * Without --run nothing is sent: it prints the clips, sentences and model
 * calls a run would make. A run costs real money on the LLM gateway.
 *
 *   node bench/translation-bench/run.mjs [--modes fast,natural,flow,full] [--clips name1,name2]
 *   node bench/translation-bench/run.mjs --run --label before
 *   node bench/translation-bench/run.mjs --run --label after --compare before
 *
 * Other flags: --voice-rate 5.8 (syllables a second, when the clip has none).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT_DIR } from '../../server/env.js';
import { translateNatural } from '../../server/providers/gemini/naturalTranslation.js';
import { generateText } from '../../server/providers/textModel.js';
import { buildMeaningReviewPrompt, lostNegation } from '../../server/lib/translationChecks.js';
import { parseJsonResponse } from '../../server/providers/gemini/client.js';
import { scoreRun, gate, table } from './score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const CLIPS_DIR = path.join(here, 'clips');
const OUT_DIR = path.join(ROOT_DIR, 'tmp', 'translation-bench');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback;
};

const MODES = { fast: { quick: true }, natural: {}, flow: { pausesAfter: true }, full: { thorough: true } };
const modes = value('modes', 'fast,natural,full').split(',').map((m) => m.trim()).filter((m) => MODES[m]);
const pick = value('clips', '');
const voiceRate = Number(value('voice-rate', '5.8'));

/** A clip from an exported project: its cues, language, style and the user's own translation. */
const readClip = (file) => {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const data = json.project ?? json.data ?? json;
  const segments = Array.isArray(data.segments) ? data.segments : [];
  const cues = segments
    .map((s, i) => ({
      id: String(s.id ?? `cue-${i + 1}`),
      startTime: Number(s.startTime) || 0,
      endTime: Number(s.endTime) || 0,
      speaker: s.speaker || 'Speaker',
      text: String(s.textSource || s.originalText || '').trim(),
      words: Array.isArray(s.words) ? s.words : [],
    }))
    .filter((c) => c.text);
  const reference = Object.fromEntries(segments.map((s, i) => [String(s.id ?? `cue-${i + 1}`), String(s.textTarget || s.targetText || '').trim()]).filter(([, t]) => t));
  return { name: path.basename(file).replace(/\.dhvani\.json$|\.json$/i, ''), targetLanguage: data.language, customPrompt: data.customPrompt || '', cues, reference };
};

const clips = fs.existsSync(CLIPS_DIR)
  ? fs.readdirSync(CLIPS_DIR).filter((f) => f.endsWith('.json')).map((f) => readClip(path.join(CLIPS_DIR, f))).filter((c) => !pick || pick.split(',').includes(c.name))
  : [];
if (!clips.length) {
  console.log(`No clips in ${CLIPS_DIR}. Export a project with your own translation from the app (project JSON) and put it there.`);
  process.exit(0);
}

console.log(`Clips: ${clips.map((c) => `${c.name} (${c.targetLanguage}, ${c.cues.length} cues, ${Object.keys(c.reference).length} reference lines)`).join('; ')}`);
console.log(`Modes: ${modes.join(', ')}. Each clip and mode is translated once and read once by the judge.`);
if (!flag('run')) {
  console.log('Nothing sent. Add --run to translate and judge (costs money on the gateway).');
  process.exit(0);
}

/** The judge: a strict meaning review at high effort, separate from the translation's own checks. */
const judge = async (units, lines, targetLanguage) => {
  const cues = units.map((u) => ({ id: u.id, text: u.english }));
  const translations = new Map(units.map((u) => [u.id, lines.get(u.id) ?? '']));
  const { response } = await generateText({
    contents: { role: 'user', parts: [{ text: buildMeaningReviewPrompt({ cues, translations, targetLanguage, spoken: true }) }] },
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    effort: 'high',
  });
  return parseJsonResponse(response.text, 'Translation bench judge');
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const label = value('label', new Date().toISOString().replace(/[:.]/g, '-'));
const scores = {};
const report = [];
for (const clip of clips) {
  const rows = new Map();
  for (const mode of modes) {
    const key = `${clip.name} · ${mode}`;
    process.stdout.write(`${key}... `);
    const started = Date.now();
    const out = await translateNatural(clip.cues, { targetLanguage: clip.targetLanguage, customPrompt: clip.customPrompt, voiceRate, ...MODES[mode] });
    const seconds = (Date.now() - started) / 1000;
    const lines = new Map(out.units.map((u) => [u.id, u.line]));
    const judged = await judge(out.units, lines, clip.targetLanguage);
    const negationLost = out.units.filter((u) => lostNegation(u.english, u.line, clip.targetLanguage)).length;
    scores[key] = scoreRun({ units: out.units, seconds, judged, negationLost, doubts: out.doubts?.length ?? 0 });
    console.log(`${seconds.toFixed(1)} s, ${scores[key].meaningLost} word(s) lost`);
    for (const u of out.units) {
      const row = rows.get(u.id) ?? { english: u.english, reference: u.cueIds.map((id) => clip.reference[id]).filter(Boolean).join(' '), modes: {} };
      row.modes[mode] = u.line.replace(/\s*[‖¦]\s*/g, ' ');
      rows.set(u.id, row);
    }
  }
  report.push(`## ${clip.name} (${clip.targetLanguage})\n\n| English | Yours | ${modes.join(' | ')} |\n|---|---|${modes.map(() => '---').join('|')}|\n${[...rows.values()].map((r) => `| ${r.english} | ${r.reference || ''} | ${modes.map((m) => r.modes[m] ?? '').join(' | ')} |`).join('\n')}\n`);
}

fs.writeFileSync(path.join(OUT_DIR, `${label}.json`), JSON.stringify(scores, null, 2));
const compareTo = value('compare', '');
const before = compareTo ? JSON.parse(fs.readFileSync(path.join(OUT_DIR, `${compareTo}.json`), 'utf8')) : null;
const summary = table(scores, before);
fs.writeFileSync(path.join(OUT_DIR, `${label}.md`), `# Translation bench: ${label}\n\n${summary}\n\n${report.join('\n')}`);
console.log(`\n${summary}\n\nScores: tmp/translation-bench/${label}.json · report: tmp/translation-bench/${label}.md`);
if (before) {
  const worse = gate(before, scores);
  if (worse.length) {
    console.log(`\nWORSE than "${compareTo}" — do not ship:\n- ${worse.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`\nNothing worse than "${compareTo}".`);
}
