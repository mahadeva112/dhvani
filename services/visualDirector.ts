import { MIN_BOX_SECONDS, dynamicZoomKeys, openStretchAt, type DynamicZoom, type HeldSpan, type VideoInsert } from './videoEdit.ts';
import { freeTextRow, newTextItem, type TextIn, type TextItem, type TextOut } from './textOverlay.ts';

/*
 * Visual Director (Video edit): the model picks spots for pictures from what
 * is said, as suggested Generate boxes; the reference board's pictures steer
 * their look (style), what they show (content), or go on screen as they are.
 */

export type Placement = 'full' | 'pip' | 'overlay';
export type RefRole = 'style' | 'content' | 'asis';
export type Density = 'low' | 'medium' | 'high';

export interface VisualSpot {
  start: number;
  end: number;
  kind: 'image' | 'video';
  placement: Placement;
  prompt: string;
  reason: string;
  ref?: string;
  /** An image's slow move while it shows. */
  motion?: DynamicZoom;
}

/** A key line the Visual Director would show as an animated title: its words copied from the dub as they are. */
export interface TitleSpot {
  line: number;
  start: number;
  end: number;
  text: string;
  anim: TextIn;
  out: TextOut;
  reason: string;
}

/** What Suggest visuals adds: pictures, titles on key lines, a slow move on each picture. */
export interface DirectorWant {
  pictures: boolean;
  titles: boolean;
  motion: boolean;
}
export const WANT_ALL: DirectorWant = { pictures: true, titles: true, motion: true };

export interface ReferenceScreen {
  id: string;
  file: File;
  url: string;
  role: RefRole;
  /** What the model saw in it, for its role; '' until read. */
  note: string;
}

export interface ReferenceBoard {
  refs: ReferenceScreen[];
  /** The look every prompt carries; the user may edit it. */
  bible: string;
  palette: string[];
}

export const EMPTY_BOARD: ReferenceBoard = { refs: [], bible: '', palette: [] };
export const MAX_REFS = 12;
export const MAX_REF_BYTES = 4 * 1024 * 1024;

/** The timeline's shape as "w:h" in small numbers, for the prompt. */
export const aspectOf = (size: { width: number; height: number } | null) => {
  if (!size || !(size.width > 0 && size.height > 0)) return '16:9';
  const r = size.width / size.height;
  const known: [number, string][] = [[16 / 9, '16:9'], [9 / 16, '9:16'], [1, '1:1'], [4 / 5, '4:5'], [4 / 3, '4:3'], [21 / 9, '21:9']];
  return known.reduce((best, k) => (Math.abs(k[0] - r) < Math.abs(best[0] - r) ? k : best))[1];
};

/**
 * The prompt that goes to the gateway: the spot's own words, the board's
 * look, and for a "content" reference what the thing looks like (the image
 * gateway takes no picture, so its words stand in).
 */
export const fullPrompt = (prompt: string, board: ReferenceBoard, ref: ReferenceScreen | null) => {
  const parts = [prompt.trim()];
  if (ref?.role === 'content' && ref.note) parts.push(`Show this: ${ref.note}`);
  if (board.bible.trim() && !prompt.includes(board.bible.trim())) parts.push(`Look: ${board.bible.trim()}`);
  return parts.join('\n');
};

/** Where a placed clip sits in the picture: a corner window, a card in the middle, or the whole picture. */
export const placementLook = (placement: Placement | undefined): Pick<VideoInsert, 'transform'> => {
  if (placement === 'pip') return { transform: { zoom: 0.36, x: 0.27, y: -0.27, rotation: 0 } };
  if (placement === 'overlay') return { transform: { zoom: 0.62, x: 0, y: -0.04, rotation: 0 } };
  return {};
};

/** A slow push in over a still that is used as it is (a screen shot), so it does not sit dead. */
export const pushInKeys = (seconds: number, zoom = 1): Pick<VideoInsert, 'keys'> => ({
  keys: { zoom: [{ t: 0, v: zoom }, { t: Math.max(0.1, seconds), v: Math.round(zoom * 1.08 * 1000) / 1000 }] },
});

export const PLACEMENT_LABEL: Record<Placement, string> = { full: 'Full', pip: 'PiP', overlay: 'Overlay' };
export const ROLE_LABEL: Record<RefRole, string> = { style: 'Style', content: 'Content', asis: 'Use as is' };
export const ROLE_HINT: Record<RefRole, string> = {
  style: 'Take its look: colour, light, mood',
  content: 'Show the thing in it, made new',
  asis: 'Put this very picture on screen (a software screen, a chart)',
};

/**
 * Each spot on the lowest video track (V2 up, one above the top at most) that
 * has room at its start, cut short where the room ends; spots already placed
 * hold their room for the next. A spot with no room anywhere is left out.
 */
export const placeSpots = <T extends { start: number; end: number }>(
  spots: T[],
  { clips, held, limit, top, locked }: { clips: VideoInsert[]; held: HeldSpan[]; limit: number; top: number; locked: ReadonlySet<number> }
): (T & HeldSpan)[] => {
  const taken: HeldSpan[] = [...held];
  const out: (T & HeldSpan)[] = [];
  for (const spot of spots) {
    if (!(spot.start >= 0 && spot.start < limit)) continue;
    for (let track = 2; track <= top + 1; track++) {
      if (locked.has(track)) continue;
      const room = openStretchAt(clips, taken, spot.start, limit, track);
      if (!room) continue;
      const end = Math.min(room.end, spot.end, limit);
      if (end - spot.start < MIN_BOX_SECONDS - 1e-6) continue;
      const placed = { ...spot, track, end: Math.round(end * 1000) / 1000 };
      taken.push(placed);
      out.push(placed);
      break;
    }
  }
  return out;
};

/**
 * How a clip from a box sits: its placement; a slow push in when it is the
 * user's picture as it is; and a picture's own move (`motion`) over its time.
 */
export const boxLook = (placement: Placement | undefined, asIs: boolean, seconds: number, motion?: DynamicZoom): Pick<VideoInsert, 'transform' | 'keys' | 'fadeIn' | 'fadeOut'> => {
  const look = placementLook(placement);
  if (asIs) return { ...look, ...pushInKeys(seconds, look.transform?.zoom ?? 1) };
  if (!motion) return look;
  const base = { zoom: 1, x: 0, y: 0, rotation: 0, ...look.transform };
  const keys = dynamicZoomKeys(null, base, 0, Math.max(0.5, seconds), motion);
  // A moving picture also comes in and goes out softly, never in a hard cut.
  const fade = Math.round(Math.min(0.4, seconds / 4) * 100) / 100;
  return { ...look, ...(keys && { keys }), ...(fade > 0 && { fadeIn: fade, fadeOut: fade }) };
};

/** The moves pictures take in turn when the model gave none, so no two in a row move alike. */
export const MOTION_CYCLE: DynamicZoom[] = ['in', 'panRight', 'out', 'panLeft'];
export const MOTION_LABEL: Record<DynamicZoom, string> = { in: 'Slow push in', out: 'Slow pull out', panLeft: 'Pan left', panRight: 'Pan right' };
/** Each image spot's move: its own, else the next in the cycle that isn't the one before's. */
export const withMotion = <T extends Pick<VisualSpot, 'kind' | 'motion'>>(spots: T[]): T[] => {
  let n = 0;
  let before: DynamicZoom | undefined;
  return spots.map((spot) => {
    if (spot.kind !== 'image') return spot;
    let motion = spot.motion;
    if (!motion || motion === before) {
      do motion = MOTION_CYCLE[n++ % MOTION_CYCLE.length];
      while (motion === before);
    }
    before = motion;
    return { ...spot, motion };
  });
};

export const TITLE_ANIM_LABEL: Partial<Record<TextIn, string>> = { fade: 'Fade', blurrise: 'Rise', pop: 'Pop', words: 'Word by word', wide: 'Opens out', longfade: 'Slow fade', drop: 'Drop' };

/**
 * A suggested title as a text on the timeline: the dub's words as they are,
 * shown while the line is said, with its animation, on the first row from
 * the top no other text holds then (captions sit at the foot).
 */
export const titleItem = (spot: TitleSpot, texts: Pick<TextItem, 'start' | 'end' | 'y' | 'behind'>[], total: number, id?: string): TextItem => {
  const base = newTextItem(spot.start, total, id);
  const end = Math.min(total > spot.start ? total : spot.end, spot.end);
  return {
    ...base,
    text: spot.text,
    start: base.start,
    end: Math.max(base.start + 0.5, end),
    y: freeTextRow(texts, base.start, end),
    size: 9,
    effect: 'shadow',
    animIn: spot.anim,
    animOut: spot.out,
    animSeconds: spot.anim === 'longfade' ? 1 : spot.anim === 'words' ? 0.8 : 0.5,
    outSeconds: 0.4,
  };
};
