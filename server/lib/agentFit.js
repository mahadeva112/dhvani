/**
 * What the app does before Dub & sync, for a dub an AI app runs (agentDub.js):
 * each voice reads the language's sample passage so its pace is known, the
 * translation is sized for that pace, and the join settings are fitted to the
 * video (services/syncAutoFit.ts, with the app's defaults: Auto length,
 * nothing on screen, Fit on Sync on). Without these an AI app's dub would come
 * out worse than the same dub made in the app.
 */
import { fitJoinSettings } from './syncFit.js';
import { previewSync } from './syncPreview.js';
import { lengthBandFor } from './lengthBands.js';
import { syncJoinPreset } from './joinPresets.js';
import { lineSyllables } from './syllables.js';
import { samplePassage } from './samplePassages.js';

/** As services/speechTiming.ts counts a sample read. */
const PAUSES = { comma: 0.25, stop: 0.35, gap: 0.03 };
const MIN_RATE = 2.5;
const MAX_RATE = 9;
const TYPICAL_SYLLABLES_PER_SECOND = 4.5;
/** services/syncService.ts TYPICAL_CHARS_PER_SECOND. */
export const TYPICAL_CHARS_PER_SECOND = 14;

const pauseAfter = (word) => {
  const end = word.replace(/["'”’)\]]+$/, '');
  return /(?:[,;:—–…]|\.\.)$/.test(end) ? PAUSES.comma : /[.!?।॥]$/.test(end) ? PAUSES.stop : PAUSES.gap;
};
const bare = (word) => word.replace(/[,;:.!?।॥—–"'“”‘’()]+/g, '');

/** services/speechTiming.ts syllableRate: syllables a second from characters a second, less the pauses. */
export const syllableRate = (texts, charsPerSecond) => {
  const lines = texts.map((t) => String(t).trim()).filter(Boolean);
  const characters = lines.reduce((sum, t) => sum + t.length, 0);
  const syllables = lines.reduce((sum, t) => sum + lineSyllables(t), 0);
  if (!characters || !syllables || !(charsPerSecond > 0)) return TYPICAL_SYLLABLES_PER_SECOND;
  const speech = characters / charsPerSecond;
  const pauses = lines.reduce((sum, t) => {
    const parts = t.split(/\s+/).filter((p) => bare(p));
    return sum + parts.slice(0, -1).reduce((s, part) => s + pauseAfter(part), 0);
  }, 0);
  const rate = syllables / Math.max(speech * 0.6, speech - pauses);
  return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
};

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Each voice's pace in the dub language, from one short read of the sample
 * passage (as services/voiceRate.ts measures it when a voice is picked). A
 * voice two speakers share is read once. Answers `{ [voiceId]: { charsPerSecond,
 * syllablesPerSecond } }`, empty when the language has no sample passage; a
 * voice whose read failed is left out, as the app goes on without it.
 */
export const measureVoiceRates = async ({ voiceIds, language, modelId }, { api, log = () => {} }) => {
  const text = samplePassage(language);
  if (!text) return {};
  const rates = {};
  for (const voiceId of new Set(voiceIds)) {
    try {
      const { characters, speech } = await api.json('/sync/voice-rate', { method: 'POST', json: { text, voiceId, language, modelId } });
      const charsPerSecond = characters / speech;
      if (!(charsPerSecond > 0)) continue;
      rates[voiceId] = { charsPerSecond: round1(charsPerSecond), syllablesPerSecond: round1(syllableRate([text], charsPerSecond)) };
    } catch (err) {
      log(`The pace of voice ${voiceId} could not be read: ${err.message}`);
    }
  }
  return rates;
};

/** The rates the translation is sized with: the main voice's, and each speaker's own (the app's translationRates). */
export const translationRates = ({ rates, voices, mainVoice, several }) => ({
  voiceRate: rates[mainVoice]?.syllablesPerSecond ?? null,
  speakerRates: several
    ? Object.fromEntries(Object.entries(voices).flatMap(([speaker, voiceId]) => (rates[voiceId] ? [[speaker, rates[voiceId].syllablesPerSecond]] : [])))
    : null,
});

const REVOICE_KEYS = ['speedFit', 'maxVoiceSpeed', 'bestTakes', 'maxRevoice'];
const BANDS = ['short', 'natural', 'long', 'vlong'];
const keysOf = (join) => Object.keys(join);
const sameJoin = (a, b) => keysOf(a).length === keysOf(b).length && keysOf(a).every((key) => a[key] === b[key]);
const cuesInSync = (preview) => preview.units.reduce((sum, unit) => sum + (unit.status === 'long' ? 0 : unit.cueIds.length), 0);

/**
 * The join settings Sync runs with and its refit request, as the app's Auto
 * length picks them before a first Sync (autoFitForSync + refitRequestFor):
 * the length band the measured pace puts the dub in (Short held back to
 * Natural on a sample read), Fit's measured gaps on that band's preset, kept
 * only if the preview has no fewer lines in sync than Natural.
 */
export const fitJoin = ({ segments, rates, voices, mainVoice, several, sourceDuration }) => {
  const natural = syncJoinPreset('natural');
  const main = rates[mainVoice];
  const speakerSample = Object.fromEntries(
    Object.entries(voices).flatMap(([speaker, voiceId]) => (rates[voiceId] ? [[speaker, { charsPerSecond: rates[voiceId].charsPerSecond, lines: 0, sample: true }]] : []))
  );
  const source = several
    ? { charsPerSecond: TYPICAL_CHARS_PER_SECOND, rateMeasured: false, rateSample: false, speakerRates: speakerSample }
    : { charsPerSecond: main?.charsPerSecond ?? TYPICAL_CHARS_PER_SECOND, rateMeasured: Boolean(main), rateSample: Boolean(main), speakerRates: {} };
  const fit = (join, charsPerSecond = source.charsPerSecond) => fitJoinSettings({ segments, ...source, charsPerSecond, join });

  let preset = 'natural';
  let join = natural;
  let kept = null;
  try {
    const measured = fit(natural);
    const ratio = measured.measured.lengthRatio;
    const trusted = ratio !== null && Number.isFinite(ratio) && measured.measured.rateBasis !== 'estimated';
    const band = trusted ? lengthBandFor(ratio) : 'natural';
    // A sample read says too little to make a dub Short before it is voiced; Sync may still pick it after.
    preset = band === 'short' ? 'natural' : band;
    const fitted = { ...fit(syncJoinPreset(preset), trusted ? source.charsPerSecond : 0).join };
    for (const key of REVOICE_KEYS) fitted[key] = natural[key];
    if (!sameJoin(fitted, natural)) {
      const previewRate = main?.charsPerSecond ?? TYPICAL_CHARS_PER_SECOND;
      const speakerRates = several ? Object.fromEntries(Object.entries(speakerSample).map(([name, rate]) => [name, rate.charsPerSecond])) : {};
      const preview = (j) => previewSync({ segments, precision: 'phrase', join: j, charsPerSecond: previewRate, speakerRates, sourceDuration });
      const before = cuesInSync(preview(natural));
      const after = cuesInSync(preview(fitted));
      if (after >= before) join = fitted;
      else {
        kept = `The preview had ${after} lines in sync with the fit, against ${before} without.`;
        preset = 'natural';
      }
    }
  } catch (err) {
    kept = `The video could not be measured: ${err.message}`;
    preset = 'natural';
    join = natural;
  }

  let refit = null;
  try {
    refit = { from: preset, candidates: Object.fromEntries(BANDS.map((band) => [band, fit(syncJoinPreset(band), 0).join])) };
  } catch {
    refit = null;
  }
  return { preset, join, refit, kept };
};
