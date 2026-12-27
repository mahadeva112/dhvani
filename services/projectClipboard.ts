import type { BatchJob } from '../types';
import { styleForCue, type CaptionLookPatch, type CaptionStyle } from './captionStyle.ts';
import { withSpeakerLevels } from './speakerLevels.ts';
import { AUDIO_CLIP_PREFIX, isAudioClip, isOriginalClip, partLine, trackLane, type AudioFileRecord, type AudioTrack, type SyncEditPart, type SyncEdits, type SyncLineEdit } from './syncEditModel.ts';
import { takeWav } from './syncTakes.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';
import { mediaKey, pasteVideoInserts, type VideoInsert } from './videoEdit.ts';
import { updateVideoInserts, type VideoInsertChange } from './videoInsertAudio.ts';
import type { VideoLook } from './videoLooks.ts';

/*
 * What Ctrl + C or X took in Video edit or Audio edit, kept for the whole app
 * and not by the window it was taken in: the window is made anew for another
 * project, or another timeline, and Ctrl + V there puts it on as DaVinci does
 * with two projects open.
 *
 * In the project it came from it is pasted as it always was. In another one
 * (`pasteInto`) everything it needs goes along: a clip's sound and its file, a
 * sound's own file. A line of the dub is a sound there, its take as it was
 * voiced: its words and voice stay in the project it was made in, so that is
 * where it can be retaken. A caption goes with the dub's words, so anywhere it
 * is pasted it is a text that looks like it.
 */

/** What a paste elsewhere takes from the project copied from, as it was then. Files and samples are held, not read. */
export type CopySource = Pick<
  BatchJob,
  'syncBank' | 'syncBankBlob' | 'syncBaseReport' | 'syncSpeakerLevels' | 'syncAudioTracks' | 'syncAudioFiles' | 'videoMedia'
>;
export interface CopiedFrom {
  id: string;
  name: string;
  job: CopySource;
}
export const copySourceOf = (job: BatchJob): CopySource => ({
  syncBank: job.syncBank,
  syncBankBlob: job.syncBankBlob,
  syncBaseReport: job.syncBaseReport,
  syncSpeakerLevels: job.syncSpeakerLevels,
  syncAudioTracks: job.syncAudioTracks,
  syncAudioFiles: job.syncAudioFiles,
  videoMedia: job.videoMedia,
});

/** A copied part: its line's or clip's key, and a clip's own file and track, to make the clip again once it is off the timeline. */
export interface CopiedPart {
  key: string;
  part: SyncEditPart;
  clip?: Pick<SyncLineEdit, 'audio'>;
  /** A clip's track as it was, for a timeline that has no such track. */
  track?: AudioTrack;
}
export interface CopiedCaption {
  start: number;
  end: number;
  text: string;
  look?: CaptionLookPatch;
}
/** A stretch of the original, read when it was copied: its project may be closed by the time it is pasted. */
export interface CopiedStretch {
  blob: Blob;
  duration: number;
  sampleRate: number;
  channels: number;
}

export interface CopiedPicture {
  kind: 'picture';
  from: CopiedFrom | null;
  clips: VideoInsert[];
  texts: TextItem[];
  looks: VideoLook[];
  captions: CopiedCaption[];
  captionStyle?: CaptionStyle;
  /** The clips' own sound, by clip. */
  sounds: NonNullable<VideoInsertChange['sounds']>;
}
export interface CopiedSound {
  kind: 'sound';
  from: CopiedFrom | null;
  items: CopiedPart[];
  /** Cut, so pasted the first time in its own project it is the line itself, not a copy. */
  cut?: boolean;
  /** Its stretches of the original, by part. */
  stretches?: Promise<Record<string, CopiedStretch>>;
}
export interface CopiedOriginal {
  kind: 'original';
  from: CopiedFrom | null;
  start: number;
  end: number;
  stretch?: Promise<CopiedStretch>;
}
export type Copied = CopiedPicture | CopiedSound | CopiedOriginal;

let held: Copied | null = null;
/** Copied last, in whichever window and project: one thing, as the clipboard has one thing. */
export const copiedNow = (): Copied | null => held;
export const setCopied = (next: Copied | null) => {
  held = next;
};
/** Copied in a project that is not the one open. */
export const fromElsewhere = (copied: Copied | null, projectId: string | undefined): boolean => Boolean(copied?.from && projectId && copied.from.id !== projectId);

const ms = (v: number) => Math.round(v * 1000) / 1000;

/** A caption as a text: its words, letters and colours, a little higher than captions are, so the project's own stay clear under it. */
export const textOfCaption = (cue: CopiedCaption, all: CaptionStyle, id: string): TextItem => {
  const style = styleForCue(all, cue.look);
  const lines = Math.max(1, cue.text.split('\n').length);
  const line = (style.size * 1.3) / 100;
  const edge = style.margin / 100 + (line * lines) / 2;
  const effect = style.box ? 'box' : style.outline > 0 ? 'outline' : style.shadow !== 'none' ? 'shadow' : 'plain';
  return {
    ...newTextItem(cue.start, cue.end + 1, id),
    text: cue.text,
    start: cue.start,
    end: cue.end,
    x: Math.min(1, Math.max(0, 0.5 + (style.offsetX ?? 0))),
    y: ms(Math.min(0.95, Math.max(0.05, style.place === 'top' ? edge : style.place === 'middle' ? 0.5 : 1 - edge - 2 * line))),
    size: style.size,
    font: style.font,
    bold: style.weight !== 'regular',
    color: style.color,
    accent: style.box ? style.boxColor : style.outline > 0 ? style.outlineColor : '#000000',
    effect,
    animIn: style.animIn === 'words' ? 'fade' : style.animIn,
    animOut: style.animOut,
    animSeconds: style.animSeconds,
    outSeconds: style.animSeconds,
    frame: { w: 0.86 },
    ...(style.shade && { shade: style.shade }),
  };
};

export type PasteJob = Pick<
  BatchJob,
  'videoInserts' | 'videoTracks' | 'videoTexts' | 'videoLooks' | 'videoMedia' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes'
>;
export interface Pasted {
  updates: Partial<BatchJob>;
  /** What was made, as Video edit's picks name it (`c:` a clip, `t:` a text, `l:` a look). */
  picks: string[];
  /** The sounds made, as Audio edit's picks name them. */
  parts: string[];
  /** Lines of the dub that are sounds here, and captions that are texts. */
  lines: number;
  captions: number;
}

const TRACK_COLORS = ['#34d399', '#a3e635', '#fbbf24', '#fb7185', '#f472b6', '#2dd4bf', '#facc15', '#c084fc'];
const partSeconds = (p: Pick<SyncEditPart, 'from' | 'to' | 'rate'>) => (p.to - p.from) / (p.rate || 1);
const firstOf = (starts: number[]) => (starts.length ? Math.min(...starts) : 0);

const pasteText = (t: TextItem, start: number, elsewhere: boolean, id: string): TextItem => {
  const made: TextItem = { ...t, id, start: ms(Math.max(0, start)), end: ms(Math.max(0, start) + t.end - t.start) };
  if (!elsewhere) return made;
  // Words that stood over the other video's own: here there is nothing under them to hide, nor that script's line.
  // Nor is the thing it was stuck to there.
  const { screen: _screen, cover: _cover, follow: _follow, ...own } = made;
  return own;
};

const pastePicture = (job: PasteJob, c: CopiedPicture, at: number, makeId: () => string): Pasted => {
  const first = firstOf([...c.clips, ...c.texts, ...c.looks, ...c.captions].map((x) => x.start));
  const to = (start: number) => at + start - first;
  const before = job.videoInserts ?? [];
  const made = c.clips.length ? pasteVideoInserts(c.clips, to(firstOf(c.clips.map((x) => x.start))), before, Infinity, makeId, job.videoTracks?.locked) : [];
  const sounds: CopiedPicture['sounds'] = {};
  for (const { clip, from } of made) if (!clip.detached && c.sounds[from]) sounds[clip.id] = c.sounds[from];
  const have = new Set((job.syncAudioFiles ?? []).map((f) => f.id));
  const wanted = new Set(Object.values(sounds).map((s) => s.edit.audio?.file));
  const files = (c.from?.job.syncAudioFiles ?? []).filter((f) => wanted.has(f.id) && !have.has(f.id));
  // The timeline a nested clip plays stays in its project: here it is the clip made of it.
  const clips = made.map(({ clip: { nest: _nest, ...clip } }) => clip as VideoInsert);
  const texts = [
    ...c.texts.map((t) => pasteText(t, to(t.start), true, makeId())),
    ...(c.captionStyle ? c.captions.map((cue) => pasteText(textOfCaption(cue, c.captionStyle!, ''), to(cue.start), true, makeId())) : []),
  ];
  const looks = c.looks.map((l) => ({ ...l, id: makeId(), start: ms(Math.max(0, to(l.start))), end: ms(Math.max(0, to(l.start)) + l.end - l.start) }));
  // Its file is in Media there, so it is in Media here.
  const binned = new Set((job.videoMedia ?? []).map((m) => mediaKey(m.file)));
  const media = (c.from?.job.videoMedia ?? []).filter((m) => {
    const key = mediaKey(m.file);
    if (m.sub || binned.has(key) || !clips.some((clip) => mediaKey(clip.file) === key)) return false;
    binned.add(key);
    return true;
  });
  return {
    updates: {
      ...(clips.length > 0 && updateVideoInserts(job, [...before, ...clips], Infinity, files, { sounds })),
      ...(texts.length > 0 && { videoTexts: [...(job.videoTexts ?? []), ...texts].sort((a, b) => a.start - b.start) }),
      ...(looks.length > 0 && { videoLooks: [...(job.videoLooks ?? []), ...looks] }),
      ...(media.length > 0 && { videoMedia: [...(job.videoMedia ?? []), ...media.map(({ bin: _bin, ...m }) => ({ ...m, id: makeId() }))] }),
    },
    picks: [...clips.map((x) => `c:${x.id}`), ...texts.map((x) => `t:${x.id}`), ...looks.map((x) => `l:${x.id}`)],
    parts: [],
    lines: 0,
    captions: c.captionStyle ? c.captions.length : 0,
  };
};

const fileName = (words: string) => `${words.replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 40).trim() || 'Dub line'}.wav`;

/** A copied part as a sound of its own: its file, the part cut from it, and the track it asks for. */
const soundOf = (item: CopiedPart, from: CopiedFrom, stretches: Record<string, CopiedStretch>): { file: AudioFileRecord; part: SyncEditPart; track: Pick<AudioTrack, 'name' | 'gainDb'> & { color?: string }; line: boolean } | null => {
  const { copy: _copy, audio: _audio, offWith: _off, ...part } = item.part;
  const { job } = from;
  if (isAudioClip(item.key)) {
    const file = job.syncAudioFiles?.find((f) => f.id === item.clip?.audio?.file);
    const track = item.track ?? job.syncAudioTracks?.find((t) => t.id === item.clip?.audio?.track);
    return file ? { file, part, track: { name: track?.name ?? 'Sound', gainDb: track?.gainDb ?? 0, color: track?.color }, line: false } : null;
  }
  if (isOriginalClip(item.key)) {
    const s = stretches[item.part.id];
    if (!s) return null;
    const vol = part.vol?.map((k) => ({ ...k, t: k.t - part.from }));
    return {
      file: { id: `original-${from.id}-${Math.round(part.from * 1000)}-${Math.round(part.to * 1000)}`, name: fileName(`Original, ${from.name}`), ...s },
      part: { ...part, from: 0, to: Math.min(s.duration, part.to - part.from), ...(vol && { vol }) },
      track: { name: from.name, gainDb: 0 },
      line: false,
    };
  }
  const bank = job.syncBank && withSpeakerLevels(job.syncBank, job.syncSpeakerLevels);
  const base = bank?.lines.find((l) => l.key === item.key);
  if (!bank || !base || !job.syncBankBlob) return null;
  const line = partLine(base, item.part);
  // As loud as the dub has it: the line's and its speaker's levels go on the sound, its samples stay as voiced.
  const speaker = job.syncBaseReport?.mix ? bank.speakerGains?.[base.speaker] : 1;
  const gain = (Number.isFinite(line.gain) ? line.gain : 1) * (Number.isFinite(speaker) ? (speaker as number) : 1);
  const words = job.syncBaseReport?.units.find((u) => u.key === item.key)?.text ?? '';
  return {
    file: {
      id: `line-${bank.bankId}-${line.bankStart}-${line.length}`,
      name: fileName(words),
      blob: takeWav(job.syncBankBlob, line, bank),
      duration: line.length / bank.sampleRate,
      sampleRate: bank.sampleRate,
      channels: 1,
      lineOf: { project: from.id, name: from.name },
    },
    part: { ...part, gainDb: part.gainDb + (gain > 0 ? 20 * Math.log10(gain) : 0) },
    track: { name: from.name, gainDb: 0 },
    line: true,
  };
};

const pasteSounds = (job: PasteJob, items: CopiedPart[], from: CopiedFrom, stretches: Record<string, CopiedStretch>, at: number, makeId: () => string): Pasted => {
  const found = items.flatMap((item) => soundOf(item, from, stretches) ?? []);
  const none: Pasted = { updates: {}, picks: [], parts: [], lines: 0, captions: 0 };
  if (found.length === 0) return none;
  const first = firstOf(found.map((s) => s.part.start));
  const placed = found.map((s) => ({ ...s, part: { ...s.part, start: Math.max(0, at) + s.part.start - first } }));
  const edits: SyncEdits = { ...job.syncEdits };
  let tracks = job.syncAudioTracks ?? [];
  const locked = new Set(job.syncLockedLanes ?? []);
  const files: AudioFileRecord[] = [];
  const have = new Set((job.syncAudioFiles ?? []).map((f) => f.id));
  const parts: string[] = [];
  // What was on one track goes on one track: the one of that name with room for all of it, else a new one.
  for (const name of new Set(placed.map((s) => s.track.name))) {
    const group = placed.filter((s) => s.track.name === name);
    const free = (id: string) =>
      Object.values(edits).every((e) => e.audio?.track !== id || e.parts.every((p) => group.every((s) => p.start >= s.part.start + partSeconds(s.part) - 1e-3 || p.start + partSeconds(p) <= s.part.start + 1e-3)));
    const named = tracks.filter((t) => t.name === name || (t.name.startsWith(`${name} `) && /^\d+$/.test(t.name.slice(name.length + 1))));
    let track = named.find((t) => !t.videoInsertId && !locked.has(trackLane(t.id)) && free(t.id));
    if (!track) {
      const { color, gainDb } = group[0].track;
      track = {
        id: makeId(),
        name: named.length ? `${name} ${named.length + 1}` : name,
        color: color && !tracks.some((t) => t.color === color) ? color : TRACK_COLORS.find((c) => !tracks.some((t) => t.color === c)) ?? TRACK_COLORS[tracks.length % TRACK_COLORS.length],
        gainDb,
      };
      tracks = [...tracks, track];
    }
    for (const { file, part } of group) {
      const key = `${AUDIO_CLIP_PREFIX}${makeId()}`;
      const id = `${key}#0`;
      edits[key] = { audio: { file: file.id, track: track.id }, parts: [{ ...part, id }], locked: true };
      parts.push(id);
      if (!have.has(file.id)) files.push(file);
      have.add(file.id);
    }
  }
  return {
    ...none,
    updates: { syncEdits: edits, syncAudioTracks: tracks, ...(files.length > 0 && { syncAudioFiles: [...(job.syncAudioFiles ?? []), ...files] }) },
    parts,
    lines: found.filter((s) => s.line).length,
  };
};

/** What was copied in another project, put on `job`'s timeline with its first thing at `at`: one change, one Undo. */
export const pasteInto = (job: PasteJob, copied: Copied, at: number, stretches: Record<string, CopiedStretch> = {}, makeId: () => string = () => crypto.randomUUID()): Pasted => {
  if (copied.kind === 'picture') return pastePicture(job, copied, at, makeId);
  const nothing: Pasted = { updates: {}, picks: [], parts: [], lines: 0, captions: 0 };
  if (!copied.from) return nothing;
  if (copied.kind === 'sound') return pasteSounds(job, copied.items, copied.from, stretches, at, makeId);
  const key = 'original:copied';
  const part: SyncEditPart = { id: key, start: 0, from: copied.start, to: copied.end, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false };
  return pasteSounds(job, [{ key, part }], copied.from, stretches, at, makeId);
};

/** The copied stretches of the original, by part, once they are read; one that could not be is left out. */
export const stretchesOf = async (copied: Copied): Promise<Record<string, CopiedStretch>> => {
  if (copied.kind === 'sound') return (await copied.stretches) ?? {};
  if (copied.kind !== 'original') return {};
  const stretch = await copied.stretch;
  return stretch ? { 'original:copied': stretch } : {};
};

const things = (n: number) => (n === 1 ? '1 thing' : `${n} things`);
/** What a paste from another project says. */
export const pastedNote = (made: Pasted, name: string): string => {
  const n = made.picks.length + made.parts.length;
  if (n === 0) return `Nothing copied in “${name}” could be pasted here.`;
  return [
    `Pasted ${things(n)} from “${name}”.`,
    made.captions > 0 && (made.captions === 1 ? 'The caption is a text here.' : 'The captions are texts here.'),
    made.lines > 0 && (made.lines === 1 ? 'The dub line is a sound here.' : 'The dub lines are sounds here.'),
  ]
    .filter(Boolean)
    .join(' ');
};
