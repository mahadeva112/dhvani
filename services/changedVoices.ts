import { syncTakeOf, takesOf, type SyncTake, type SyncTakes } from './syncTakes.ts';
import type { SyncBank } from './syncEditModel.ts';
import type { SyncReport } from './syncService';
import type { VoiceChangeSettings } from './voiceChangeService';

/**
 * Speakers changed into another voice by the voice changer, line by line,
 * and which lines are in it: what retakes and lines a Sync voices again are
 * changed into (voiceChangeService.ts does the changing).
 */

/**
 * A speaker's voice after the voice changer, line by line: what their lines
 * are changed into, how, and the voice the dub was voiced in for them then
 * (`over`). Retakes of their lines are changed into it too, and lines a Sync
 * voices again, while their dub voice is still `over`.
 */
export interface ChangedVoice {
  voiceId: string;
  name: string;
  settings: VoiceChangeSettings;
  over: string;
  /** Only some of the speaker's lines were changed: those keep the voice, the others stay in the dub's. */
  some?: boolean;
}

export type ChangedVoices = Record<string, ChangedVoice>;

/** Progress of a retake through its speaker's saved pair of voices. */
export interface RetakeVoiceProgress {
  key: string;
  bankId: string;
  targetId: string;
  stage: 'dubbing' | 'changing' | 'ready' | 'dubFailed' | 'changeIncomplete';
}

/** Whether a take is in `voice`: changed into it by the voice changer. */
export const takeIsIn = (take: SyncTake | undefined, voice: Pick<ChangedVoice, 'voiceId' | 'name'>) =>
  Boolean(take && (take.voiceId ? take.voiceId === voice.voiceId : take.voice === voice.name));

/** A take the voice changer made: another voice, or an effect. */
const isMade = (take: SyncTake) => Boolean(take.voiceId || take.voice || take.effect);

/**
 * The take `take` was changed from, by the voice changer: what "Old voice"
 * plays. A take changed before that was kept with it has the last unchanged
 * take of its length before it. Null for a take that is nobody's change.
 */
export const takeBefore = (takes: SyncTake[], take: SyncTake): SyncTake | null => {
  if (!isMade(take)) return null;
  const same = takes.filter((t) => t !== take && t.length === take.length);
  if (take.was) return same.find((t) => t.hash === take.was) ?? null;
  return takes.slice(0, takes.indexOf(take)).filter((t) => same.includes(t) && !isMade(t)).pop() ?? null;
};

/**
 * What a line is changed from: the take as it was voiced, never one already
 * changed, so changing it again loses nothing. `keepVoice` stops at a changed
 * voice without an effect: an effect goes on the voice the line has now.
 */
export const takeToChange = (takes: SyncTake[], take: SyncTake, keepVoice = false): SyncTake => {
  let from = take;
  for (let n = 0; n < takes.length && isMade(from) && !(keepVoice && !from.effect); n++) {
    const before = takeBefore(takes, from);
    if (!before) break;
    from = before;
  }
  return from;
};

/** The voice each line's take in the dub was changed into, by line key; lines playing a voiced take are left out. */
export const lineVoiceIds = (bank: SyncBank, takes: SyncTakes | null | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of bank.lines) {
    const kept = takes?.[line.key];
    const take = kept?.takes.find((t) => t.id === kept.active);
    if (take?.voiceId) out[line.key] = take.voiceId;
  }
  return out;
};

/**
 * After a Sync: the lines it kept as a voice-changed take (picked, so cut
 * from the old bank as they were), each with that take again, so the next
 * Sync keeps them too and the voice changer knows they are changed. Null
 * when there are none.
 */
export const keptVoiceTakes = (bank: SyncBank, report: SyncReport, priorTakes: SyncTakes | null | undefined): SyncTakes | null => {
  if (!priorTakes) return null;
  const out: SyncTakes = {};
  for (const line of bank.lines) {
    const unit = report.units.find((u) => u.key === line.key);
    const kept = priorTakes[line.key];
    const prior = kept?.takes.find((t) => t.id === kept.active);
    if (!unit?.picked || !prior?.voiceId) continue;
    const take: SyncTake = {
      ...syncTakeOf(line, unit.text),
      id: `voice-${line.bankStart.toString(36)}`,
      kind: 'line',
      voice: prior.voice,
      voiceId: prior.voiceId,
      ...(prior.was && { was: prior.was }),
      ...(prior.effect && { effect: prior.effect }),
      ...(prior.check && { check: prior.check }),
      ...(prior.spoken && { spoken: prior.spoken }),
    };
    out[line.key] = { takes: [take], active: take.id };
  }
  return Object.keys(out).length > 0 ? out : null;
};

/**
 * The lines to change into their speaker's voice: those of a speaker in
 * `voices` whose take in the dub isn't in it yet (voiced again by a Sync, or
 * picked from takes of the old voice). Silent lines are left out, a line the
 * user put back in its old voice, and, where only some of the speaker's lines
 * were changed, those that never were.
 */
export const linesOutOfVoice = (bank: SyncBank, report: SyncReport, takes: SyncTakes | null | undefined, voices: ChangedVoices) =>
  bank.lines.filter((line) => {
    const voice = voices[line.speaker];
    const unit = report.units.find((u) => u.key === line.key);
    if (!voice || !unit || unit.silent || !(line.length > 0)) return false;
    const kept = takesOf(takes, line, unit);
    const playing = kept.takes.find((t) => t.id === kept.active);
    if (takeIsIn(playing, voice)) return false;
    const inVoice = kept.takes.filter((t) => takeIsIn(t, voice));
    if (playing && inVoice.some((t) => t.was === playing.hash)) return false;
    return !voice.some || inVoice.length > 0;
  });

/** Whether `voices`' speakers have every line of theirs in it now: a speaker with some lines left out keeps the voice for the changed ones only. */
export const onlySomeIn = (bank: SyncBank, report: SyncReport, takes: SyncTakes | null | undefined, speaker: string, voice: Pick<ChangedVoice, 'voiceId' | 'name'>) =>
  bank.lines.some((line) => {
    const unit = report.units.find((u) => u.key === line.key);
    if (line.speaker !== speaker || line.original || !unit || unit.silent || !(line.length > 0)) return false;
    const kept = takesOf(takes, line, unit);
    return !takeIsIn(kept.takes.find((t) => t.id === kept.active), voice);
  });
