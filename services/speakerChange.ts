/**
 * Lines given to another speaker after they were dubbed (Review: the speaker
 * chip, "+ New speaker", Set speaker to). Their dub is still in the voice they
 * were read in, so each needs a retake in the new speaker's voice; the words
 * and the line's place stay as they are.
 *
 * Who a line was voiced as is its bank line's speaker: Sync sets it, and a
 * take used in the dub sets it to the speaker the take was voiced as
 * (syncTakes.putTake). So nothing extra is kept: a line is changed while the
 * speaker of its cues now differs from its bank line's, and back in step once
 * a take in the new voice is used (or the change is undone).
 */

/** What Sync calls the speaker of a cue that names none (server/lib/syncDub.js speakerOf). */
export const UNNAMED_SPEAKER = 'Speaker';

interface Cue {
  id: string | number;
  speaker?: string;
}

interface Bank {
  lines: { key: string; speaker: string }[];
}

interface Report {
  units: { key: string; cueIds: (string | number)[]; speaker?: string | null }[];
}

const speakerOf = (cue: Cue) => cue.speaker || UNNAMED_SPEAKER;

/**
 * The one speaker who says a line's cues now, as Sync would name them; null
 * when they are now said by more than one (Sync again splits the line), and
 * undefined when none of its cues is left.
 */
export const lineSpeakerNow = (segments: Cue[], cueIds: (string | number)[]): string | null | undefined => {
  const ids = new Set(cueIds.map(String));
  const speakers = new Set(segments.filter((cue) => ids.has(String(cue.id))).map(speakerOf));
  if (speakers.size === 0) return undefined;
  return speakers.size === 1 ? [...speakers][0] : null;
};

export interface SpeakerChange {
  key: string;
  /** Who the line's dub is voiced as. */
  from: string;
  /** Who says it now; null when its cues are now said by different speakers, so only Sync again can voice it. */
  to: string | null;
}

/** The dubbed lines whose speaker changed since they were voiced, in the dub's order. */
export const speakerChangedLines = (segments: Cue[], bank: Bank | null | undefined, report: Report | null | undefined): SpeakerChange[] => {
  if (!bank || !report) return [];
  const voicedAs = new Map(bank.lines.map((line) => [line.key, line.speaker || UNNAMED_SPEAKER]));
  const changes: SpeakerChange[] = [];
  for (const unit of report.units) {
    const from = voicedAs.get(unit.key);
    if (from === undefined) continue;
    const to = lineSpeakerNow(segments, unit.cueIds);
    if (to === undefined || to === from) continue;
    changes.push({ key: unit.key, from, to });
  }
  return changes;
};

/**
 * Whether a retake can read a line as `speaker`: they have a voice of their
 * own, or are already in the dub (read by the main voice, as Sync read
 * them). A speaker new since the dub with neither would be read by the main
 * voice, likely someone else's in the dub, so a voice is picked first.
 */
export const canVoiceAs = (speaker: string, cast: Record<string, { voiceId?: string } | undefined> | null | undefined, bank: Bank | null | undefined): boolean =>
  Boolean(cast?.[speaker]?.voiceId) || Boolean(bank?.lines.some((line) => (line.speaker || UNNAMED_SPEAKER) === speaker));

interface VoicedFields {
  syncBank?: ({ lines: { speaker: string }[]; speakerGains?: Record<string, number> } & object) | null;
  syncBaseReport?: ({ units: { speaker?: string | null }[] } & object) | null;
  syncReport?: ({ units: { speaker?: string | null }[] } & object) | null;
  syncTakes?: Record<string, { takes: { speaker?: string }[]; active: string }> | null;
  syncedStems?: { speaker: string }[] | null;
}

/**
 * A speaker renamed (not merged into one who exists): the dub is renamed
 * with them, so its lines are not taken for lines given to another speaker,
 * and its stems carry the new name. Only the fields that changed are returned.
 */
export const renameVoicedSpeaker = <J extends VoicedFields>(job: J, from: string, to: string): Partial<J> => {
  const name = (speaker: string | null | undefined) => (speaker === from ? to : speaker);
  const out: Partial<J> = {};
  const bank = job.syncBank;
  if (bank?.lines.some((line) => line.speaker === from)) {
    const gains = bank.speakerGains && from in bank.speakerGains
      ? Object.fromEntries(Object.entries(bank.speakerGains).map(([speaker, gain]) => [speaker === from ? to : speaker, gain]))
      : bank.speakerGains;
    out.syncBank = { ...bank, lines: bank.lines.map((line) => (line.speaker === from ? { ...line, speaker: to } : line)), ...(gains && { speakerGains: gains }) } as J['syncBank'];
  }
  for (const field of ['syncBaseReport', 'syncReport'] as const) {
    const report = job[field];
    if (report?.units.some((unit) => unit.speaker === from)) {
      out[field] = { ...report, units: report.units.map((unit) => (unit.speaker === from ? { ...unit, speaker: name(unit.speaker) } : unit)) } as J[typeof field];
    }
  }
  const takes = job.syncTakes;
  if (takes && Object.values(takes).some((list) => list.takes.some((take) => take.speaker === from))) {
    out.syncTakes = Object.fromEntries(
      Object.entries(takes).map(([key, list]) => [key, { ...list, takes: list.takes.map((take) => (take.speaker === from ? { ...take, speaker: to } : take)) }])
    ) as J['syncTakes'];
  }
  if (job.syncedStems?.some((stem) => stem.speaker === from)) {
    out.syncedStems = job.syncedStems.map((stem) => (stem.speaker === from ? { ...stem, speaker: to } : stem)) as J['syncedStems'];
  }
  return out;
};
