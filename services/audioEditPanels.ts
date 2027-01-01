/**
 * Audio edit's panels (components/AudioEditPanels.tsx) without the drawing: what is kept of them, how the
 * height is shared, which line plays, how full a meter stands.
 */
export interface AudioEditPanelsState {
  lines: boolean;
  meters: boolean;
  video: boolean;
  mixer: boolean;
  /** The dub's line written on the picture. */
  words: boolean;
  /** The top's share of the page's height, 0 to 1, once dragged; null: as tall as leaves the tracks their own heights. */
  share: number | null;
}
/** The lines' list starts put away (user, 2027-01-01): the tracks get its room, and the line at the playhead is under them. */
export const START_PANELS: AudioEditPanelsState = { lines: false, meters: true, video: true, mixer: false, words: true, share: null };

/** What was kept, with anything missing or broken at its start value. */
export const readPanels = (text: string | null): AudioEditPanelsState => {
  try {
    const kept = JSON.parse(text ?? '{}') ?? {};
    const on = (key: 'lines' | 'meters' | 'video' | 'mixer' | 'words') => (typeof kept[key] === 'boolean' ? kept[key] : START_PANELS[key]);
    return {
      lines: on('lines'),
      meters: on('meters'),
      video: on('video'),
      mixer: on('mixer'),
      words: on('words'),
      share: typeof kept.share === 'number' && kept.share > 0 && kept.share < 1 ? kept.share : START_PANELS.share,
    };
  } catch {
    return { ...START_PANELS };
  }
};

/**
 * The panels as this computer has them: `now` is what is kept since the list of lines starts put away, `before`
 * what was kept until then. The first time after the update that list and the Mixer are put away once (user,
 * 2027-01-01); the rest stays as it was, and what the user picks from then on stays.
 */
export const openingPanels = (now: string | null, before: string | null): AudioEditPanelsState =>
  now !== null ? readPanels(now) : { ...readPanels(before), lines: START_PANELS.lines, mixer: START_PANELS.mixer };

/** What is on the page besides the top part and the tracks: the two bars, the scroll bar, the line row, the foot and the dock. */
const REST_PX = 226;
/** The least the tracks keep: the ruler and two of them. */
const TRACKS_KEEP_PX = 158;
const MIN_TOP_PX = 140;
/** The top part before anyone drags it: this much of the page, down to LEAST_SHARE of it when the tracks need the room. */
const MOST_SHARE = 0.42;
const LEAST_SHARE = 0.28;

/** The top part's height: the share it was dragged to, or what is left once every track has its own height; the tracks never lose their least. */
export const topHeight = (page: number, share: number | null, tracks = TRACKS_KEEP_PX) => {
  const wanted = share !== null ? page * share : Math.max(page * LEAST_SHARE, Math.min(page * MOST_SHARE, page - REST_PX - tracks));
  return Math.round(Math.max(MIN_TOP_PX, Math.min(wanted, page - REST_PX - TRACKS_KEEP_PX)));
};

export interface AudioEditLine {
  key: string;
  /** Its number, from 1. */
  number: number;
  /** Its clips' colour with a colour per line; null while every clip is green. */
  hue: string | null;
  /** Where the dub says it (null: nowhere), and where the original does. */
  start: number | null;
  end: number | null;
  srcStart: number;
  srcEnd: number;
  source: string;
  dub: string;
  speaker?: string;
  speakerColor?: string;
}

/** The line the dub is saying at `t`, by position; -1 between lines. */
export const lineSaid = (lines: Pick<AudioEditLine, 'start' | 'end'>[], t: number) =>
  lines.findIndex((line) => line.start !== null && line.end !== null && t >= line.start && t <= line.end);

/** The last line begun by `t`, so a pause between lines while playing stays with the line just said; -1 before the first. */
export const lineBegun = (lines: Pick<AudioEditLine, 'start'>[], t: number) => {
  let found = -1;
  lines.forEach((line, i) => {
    if (line.start !== null && line.start <= t && (found < 0 || line.start >= lines[found].start!)) found = i;
  });
  return found;
};

/** The foot of a meter, dBFS. */
export const FLOOR_DB = -48;
/** How much of a meter a peak fills: −48 dBFS none of it, 0 dBFS all. */
export const meterFill = (peak: number) => (peak > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(peak) - FLOOR_DB) / -FLOOR_DB)) : 0);
