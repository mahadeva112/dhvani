import { loadTimelineAudio } from './originalAudio';
import { readUnder } from './pictureRead';
import {
  aspectOf, fileLetter, hookOf, makeStory, stillsFor, withPlaces,
  type MadeStory, type SeenFile, type SpokenWord, type StoryDraft, type StoryOptions, type StoryPlan, type StorySource, type VideoStory,
} from './story';
import { hearFootage, measureText, planStory, seeFootage, tellFootage } from './storyApi';
import type { Style } from './myStyle';
import type { AudioFileRecord } from './syncEditModel';
import type { VideoMix } from './videoEdit';

/*
 * A story made from raw footage, from looking through it to its clips and
 * texts (services/story.ts has the sums). The Story page runs it
 * (components/StoryPanel.tsx), and so does an AI app (dhvani_app_story).
 * It changes nothing itself: what comes back is put on a timeline by addStory.
 */

export interface Footage {
  key: string;
  name: string;
  duration: number;
  thumb?: string | null;
  file: File;
}
export type Phase = 'see' | 'hear' | 'tell' | 'plan' | 'sound' | 'place';

/** What a film of this footage still costs: stills for the AI to see, seconds for ElevenLabs to hear. */
export const storyCost = (chosen: Pick<Footage, 'key' | 'duration'>[], seen: SeenFile[] | undefined, /** The project's own video, whose words are known already. */ known: string | null) => {
  const shares = stillsFor(chosen.map((f) => f.duration));
  let stills = 0;
  let hear = 0;
  chosen.forEach((f, i) => {
    const was = seen?.find((x) => x.key === f.key);
    if (!was?.told) stills += was?.looks.length ?? shares[i];
    if (was?.words == null && was?.sound !== false && known !== f.key) hear += f.duration;
  });
  return { stills, hear };
};

/** The files seen, as the timeline takes them: A, B, C… */
export const storySources = (files: SeenFile[], footage: Footage[]): Record<string, StorySource> =>
  Object.fromEntries(
    files.flatMap((f, i) => {
      const it = footage.find((x) => x.key === f.key);
      return it ? [[fileLetter(i), { file: it.file, duration: f.duration, width: f.width, height: f.height, looks: f.looks, sound: f.sound ? { id: `story:${f.key}`, duration: f.duration } : null }]] : [];
    })
  );

/** Each text where the picture has room for it. A place the user has told or taught is theirs, and nothing is looked for. */
export const roomForTexts = async (made: MadeStory, look: Style, files: SeenFile[], frame: number, signal: AbortSignal, onProgress?: (share: number) => void): Promise<MadeStory> => {
  const texts = made.fields.videoTexts ?? [];
  if (look.place || !texts.length) return made;
  return withPlaces(made, await readUnder(texts, made.fields.videoInserts ?? [], files, frame, { signal, onProgress }), frame, measureText, look.size !== undefined);
};

export interface StoryRun {
  made: MadeStory;
  plan: StoryPlan;
  files: SeenFile[];
  shape: StoryOptions['shape'];
  group: string;
  version: number;
  name: string;
  sounds: AudioFileRecord[];
  buffers: Record<string, AudioBuffer>;
}

export const runStory = async (
  {
    footage, seen, known, listen, options, sourceAspect, style, versions, group, haveSounds, mix, dubbed,
  }: {
    footage: Footage[];
    /** What was seen and heard already. */
    seen: SeenFile[] | undefined;
    known: { key: string; words: SpokenWord[]; language: string } | null;
    /** Hear what is said in the footage (ElevenLabs, paid). */
    listen: boolean;
    options: StoryOptions;
    sourceAspect: number;
    style: Style;
    /** Films made of the same footage before: this one is another way to tell it. */
    versions: StoryDraft[];
    group: string;
    /** The project's sounds now: footage in them is not read again. */
    haveSounds: () => AudioFileRecord[] | null | undefined;
    mix: () => Partial<VideoMix> | null | undefined;
    dubbed: boolean;
  },
  { signal, onWork, keep }: { signal: AbortSignal; onWork: (work: { phase: Phase; share: number; seen: SeenFile[] }) => void; /** Files seen or heard, to be kept for the next film. */ keep: (files: SeenFile[]) => void }
): Promise<StoryRun> => {
  const shares = stillsFor(footage.map((f) => f.duration));
  const total = footage.reduce((n, f) => n + f.duration, 0) || 1;
  let files: SeenFile[] = [];
  let done = 0;
  for (const [i, f] of footage.entries()) {
    const before = seen?.find((x) => x.key === f.key);
    if (before) files = [...files, before];
    else {
      onWork({ phase: 'see', share: done / total, seen: files });
      const now = await seeFootage(f.file, f.key, shares[i], { signal, onProgress: (share) => onWork({ phase: 'see', share: (done + share * f.duration) / total, seen: files }) });
      files = [...files, now];
      keep([now]);
    }
    done += f.duration;
    onWork({ phase: 'see', share: done / total, seen: files });
  }
  if (known) files = files.map((f) => (f.key === known.key && !f.words ? { ...f, words: known.words, language: known.language } : f));
  const quiet = files.filter((f) => f.sound && !f.words);
  if (listen)
    for (const [n, f] of quiet.entries()) {
      onWork({ phase: 'hear', share: n / quiet.length, seen: files });
      const heard = await hearFootage(footage.find((p) => p.key === f.key)!.file, signal);
      files = files.map((x) => (x.key === f.key ? { ...x, ...heard } : x));
      keep(files);
    }
  if (files.some((f) => !f.told)) {
    onWork({ phase: 'tell', share: 0, seen: files });
    files = await tellFootage(files, { signal, onFile: (now) => onWork({ phase: 'tell', share: now.flatMap((f) => f.looks).filter((l) => l.what).length / Math.max(1, now.flatMap((f) => f.looks).length), seen: now }) });
    keep(files);
  }
  onWork({ phase: 'plan', share: 0, seen: files });
  const { shape } = options;
  const aspect = aspectOf(shape, sourceAspect);
  const plan = await planStory(
    files,
    { ...options, tall: aspect < 1 },
    { signal, letters: files.map((_, i) => fileLetter(i)), pace: typeof style.pace === 'number' ? style.pace : undefined, before: versions.map((v) => hookOf(v.parts)).filter(Boolean) }
  );
  const sources = storySources(files, footage);
  // Only the footage that is heard is read for its sound, and only once for the project.
  onWork({ phase: 'sound', share: 0, seen: files });
  const heardIn = [...new Set(plan.parts.flatMap((p) => (p.voice ? [p.voice.file] : p.pictures.map((x) => x.file))))].filter((id) => sources[id]?.sound);
  const sounds: AudioFileRecord[] = [];
  const buffers: Record<string, AudioBuffer> = {};
  for (const [n, id] of heardIn.entries()) {
    const src = sources[id];
    onWork({ phase: 'sound', share: n / heardIn.length, seen: files });
    const there = haveSounds()?.find((s) => s.id === src.sound!.id);
    if (there) {
      src.sound = { id: there.id, duration: there.duration };
      continue;
    }
    const read = await loadTimelineAudio(src.file, src.duration, signal);
    if (!read) {
      src.sound = null;
      continue;
    }
    const { buffer, blob } = read;
    src.sound = { id: src.sound!.id, duration: buffer.duration };
    sounds.push({ id: src.sound.id, name: src.file.name, blob, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels });
    buffers[src.sound.id] = buffer;
  }
  signal.throwIfAborted();
  const version = Math.max(0, ...versions.map((v) => v.version)) + 1;
  const drawn = makeStory(plan, sources, { group, shape, aspect, style: { ...style, ...(options.words !== 'ai' && { noAi: true }) }, look: options.look, measure: measureText, dubbed, mix: mix(), newId: () => crypto.randomUUID() });
  if (!drawn.parts.length) throw new Error('No picture of the plan could be put on the timeline.');
  onWork({ phase: 'place', share: 0, seen: files });
  const made = await roomForTexts(drawn, style, files, aspect, signal, (share) => onWork({ phase: 'place', share, seen: files }));
  signal.throwIfAborted();
  return { made, plan, files, shape, group, version, name: plan.title ? `Story: ${plan.title}${version > 1 ? ` ${version}` : ''}` : `Story ${version}`, sounds, buffers };
};

/** What was seen and heard kept with what was there. */
export const withSeen = (story: VideoStory | null | undefined, files: SeenFile[]): VideoStory => {
  const keys = new Set(files.map((f) => f.key));
  return { ...story, seen: [...(story?.seen ?? []).filter((f) => !keys.has(f.key)), ...files] };
};
