import type { AudioSegment } from '../types';
import type { SyncReport } from './syncService.ts';
import type { VoiceNow } from './realLengths.ts';
import { MAX_PAUSE_SECONDS, PAUSE_MARK, stripPauses } from '../server/lib/linePauses.js';
import { TRANSLATION_PAUSE_SECONDS } from '../server/lib/translationPauses.js';
import { endsSentence } from '../server/lib/ttsText.js';

/**
 * The original's measured pauses in lines voiced with delivery tags.
 *
 * A line without tags is voiced with the pauses its translation kept
 * (`pausedTarget`). A line with tags (Expression Natural, or tags placed by
 * hand) is voiced from its tagged text, which has the words and the tags but
 * not those pauses: the voice read on where the speaker stopped, unless the
 * model happened to hear a pause there, and Sync had to open the line
 * afterwards. Here the measured pauses go into the tagged text, each after
 * the same word. A place the voice stops at already (a pause tag, a "…") is
 * left as it is. No word and no tag changes.
 */

const dubText = (seg: AudioSegment) => String(seg.textTarget || seg.targetText || '').trim();
const lettersIn = (text: string) => text.normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').length;
/** A tag or pause mark, whole; else a word, up to a space or a tag. */
const TOKEN = /\[[^\]\n]*\]|[^\s[]+|\[/gu;
const isTag = (token: string) => token.length > 1 && token.startsWith('[');
const isPauseTag = (token: string) => isTag(token) && /\bpause\b/i.test(token);
const TRAILS = /(?:\.{2,}|…)["'”’»)\]]*$/u;

/** The cue's line with its pause marks, while it still says that line; null when it has none for it. */
const pausedLine = (seg: AudioSegment) => {
  const paused = String(seg.pausedTarget || '').trim();
  return paused && stripPauses(paused) === dubText(seg) ? paused : null;
};

/** `tagged` with the pause marks of `paused` (the same words, without the tags), each after the word it follows there. */
export const withMeasuredPauses = (tagged: string, paused: string): string => {
  const marks = [...paused.matchAll(PAUSE_MARK)].map((mark) => ({ letters: lettersIn(stripPauses(paused.slice(0, mark.index))), mark: mark[0] }));
  if (!marks.length) return tagged;
  const tokens = [...tagged.matchAll(TOKEN)].map((m) => ({ text: m[0], end: m.index + m[0].length, letters: isTag(m[0]) ? 0 : lettersIn(m[0]) }));
  const total = tokens.reduce((sum, token) => sum + token.letters, 0);
  // Not the same words: a mark's place in one is no place in the other.
  if (total !== lettersIn(stripPauses(paused))) return tagged;
  const puts: { at: number; mark: string }[] = [];
  for (const { letters, mark } of marks) {
    let said = 0;
    const word = tokens.findIndex((token) => (said += token.letters) >= letters);
    if (letters <= 0 || letters >= total || word < 0 || said !== letters) continue;
    // Up to the next word: a dash or quote standing alone stays with the words before, the tags go with those after.
    let next = word + 1;
    while (next < tokens.length && tokens[next].letters === 0) next++;
    const between = tokens.slice(word, next);
    if (between.some((token) => isPauseTag(token.text) || (!isTag(token.text) && TRAILS.test(token.text)))) continue;
    const tag = between.findIndex((token) => isTag(token.text));
    puts.push({ at: between[tag < 0 ? between.length - 1 : tag - 1].end, mark });
  }
  return puts.reduceRight((text, { at, mark }) => `${text.slice(0, at)} ${mark}${text.slice(at)}`, tagged);
};

/**
 * Voice texts (by cue id, with their delivery tags) with the measured pauses
 * in them. With `between`, a cue also ends in the pause the speaker made
 * before the same speaker's next one, as Sync puts it between two untagged
 * cues of a line (pauseBetween in server/lib/syncUnits.js); after a line's
 * last cue Sync takes it off. `keep` are cues left as they were voiced.
 */
export const pausedVoiceTexts = (
  segments: AudioSegment[],
  texts: Record<string, string>,
  { between = true, keep }: { between?: boolean; keep?: ReadonlySet<string> } = {}
): Record<string, string> => {
  const out = { ...texts };
  const spoken = segments.filter((seg) => dubText(seg)).sort((a, b) => a.startTime - b.startTime);
  spoken.forEach((seg, i) => {
    const id = String(seg.id);
    const paused = pausedLine(seg);
    if (!texts[id] || !paused || keep?.has(id)) return;
    out[id] = withMeasuredPauses(texts[id], paused);
    const next = spoken[i + 1];
    if (!between || !next || !pausedLine(next) || (next.speaker || '') !== (seg.speaker || '') || endsSentence(dubText(seg))) return;
    const gap = next.startTime - seg.endTime;
    const last = out[id].match(/\[[^\]\n]*\]\s*$/)?.[0] ?? '';
    const first = (texts[String(next.id)] || '').match(/^\s*(?:\[[^\]\n]*\]\s*)+/)?.[0] ?? '';
    if (!(gap >= TRANSLATION_PAUSE_SECONDS) || isPauseTag(last) || /\bpause\b/i.test(first) || TRAILS.test(out[id])) return;
    out[id] = `${out[id]} [pause ${Math.min(MAX_PAUSE_SECONDS, gap).toFixed(1)}s]`;
  });
  return out;
};

/**
 * The cues the last Sync voiced from tagged text without these pauses, in
 * lines that still say the same in the same voice: they keep that read, so
 * Sync again voices (and charges for) no line the user didn't change. A
 * retake, new words, another voice or Sync from scratch gets the pauses.
 * `report.measuredPauses` names the cues voiced with them.
 */
export const voicedWithoutPauses = (
  segments: AudioSegment[],
  report: Pick<SyncReport, 'units' | 'readAs' | 'measuredPauses'> | null | undefined,
  voiceOf?: (speaker?: string | null) => VoiceNow
): Set<string> => {
  const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
  const had = new Set(report?.measuredPauses ?? []);
  const out = new Set<string>();
  for (const unit of report?.units ?? []) {
    if (unit.silent) continue;
    // Voiced untagged, with its pauses: a tagged read of it is another read anyway.
    if (unit.pausedText) continue;
    const ids = unit.cueIds.map(String);
    const now = voiceOf?.(unit.speaker);
    const readAs = unit.voiceId ? report?.readAs?.[unit.voiceId] : undefined;
    if (now && ((unit.voiceId && now.voiceId && unit.voiceId !== now.voiceId) || (readAs && now.readAs && readAs !== now.readAs))) continue;
    const says = ids.map((id) => byId.get(id)).map((seg) => (seg ? dubText(seg) : '')).filter(Boolean).join(' ');
    if (says === unit.text.trim()) ids.filter((id) => !had.has(id)).forEach((id) => out.add(id));
  }
  return out;
};
