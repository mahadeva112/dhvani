import { piecesOf, runsOf, type V1Piece, type V1Runs } from './v1Runs.ts';

/*
 * V1 fading in from black and out to black, as Resolve's fade handles on the
 * main video's clip do. A fade belongs to an edge of a piece of V1 and is kept
 * by where that edge is (`videoTransform.fades`): one at a piece's start, one
 * at its end. It is on V1's own picture, so clips over it stay as they are.
 */
export interface V1Fade {
  side: 'in' | 'out';
  /** The edge of the piece it is on, on the timeline (seconds). */
  at: number;
  seconds: number;
}

/** A fade as it plays: `start` to `end`. One going out stays black to `until`. */
export interface PlacedFade {
  side: 'in' | 'out';
  start: number;
  end: number;
  until: number;
}

const ms = (v: number) => Math.round(v * 1000) / 1000;
/** Closer than this is the same edge: the video's length is not read to the same millisecond everywhere. */
const NEAR = 0.1;
/** Shorter is no fade. */
export const MIN_FADE = 0.04;

export const cleanFades = (raw: unknown): V1Fade[] => {
  if (!Array.isArray(raw)) return [];
  const out: V1Fade[] = [];
  for (const f of raw) {
    const at = Number(f?.at);
    const seconds = Number(f?.seconds);
    if ((f?.side !== 'in' && f?.side !== 'out') || !Number.isFinite(at) || at < 0 || !(seconds >= MIN_FADE) || !Number.isFinite(seconds)) continue;
    if (!out.some((o) => o.side === f.side && Math.abs(o.at - at) < NEAR)) out.push({ side: f.side, at: ms(at), seconds: ms(seconds) });
  }
  return out.sort((a, b) => a.at - b.at || (a.side === 'out' ? -1 : 1));
};

type Edges = Pick<V1Piece, 'start' | 'end'>;
const edgeOf = (piece: Edges, side: V1Fade['side']) => (side === 'in' ? piece.start : piece.end);

/** How long a piece fades in and out, seconds (0: it does not), never longer than it is. */
export const fadesOf = (fades: V1Fade[] | undefined, piece: Edges): { in: number; out: number } => {
  const one = (side: V1Fade['side']) => Math.min(piece.end - piece.start, (fades ?? []).find((f) => f.side === side && Math.abs(f.at - edgeOf(piece, side)) < NEAR)?.seconds ?? 0);
  return { in: one('in'), out: one('out') };
};

/** The fades with that edge of a piece set to `seconds`; 0 takes it off. */
export const setFade = (fades: V1Fade[] | undefined, piece: Edges, side: V1Fade['side'], seconds: number): V1Fade[] => {
  const at = edgeOf(piece, side);
  const rest = (fades ?? []).filter((f) => f.side !== side || Math.abs(f.at - at) >= NEAR);
  return cleanFades(seconds >= MIN_FADE ? [...rest, { side, at, seconds: Math.min(seconds, piece.end - piece.start) }] : rest);
};

/**
 * The fades as they play. A piece that In or Out cuts into fades where the MP4
 * starts or ends; one left on a cut since joined, or on a piece left out, does
 * not play. After a fade out V1 stays black until its next piece.
 */
export const placeFades = (fades: V1Fade[] | undefined, pieces: V1Piece[], { start = 0, end = Infinity }: { start?: number; end?: number } = {}): PlacedFade[] => {
  if (!fades?.length) return [];
  const kept = pieces.filter((p) => !p.removed);
  return kept.flatMap((piece, n) => {
    const from = piece.start < start && piece.end > start ? start : piece.start;
    const cut = piece.end > end + NEAR && piece.start < end;
    const to = cut ? end : piece.end;
    const set = fadesOf(fades, piece);
    const out: PlacedFade[] = [];
    if (set.in) out.push({ side: 'in', start: ms(from), end: ms(Math.min(to, from + set.in)), until: ms(Math.min(to, from + set.in)) });
    if (set.out) out.push({ side: 'out', start: ms(Math.max(from, to - set.out)), end: ms(to), until: cut ? ms(to) : ms(kept[n + 1]?.start ?? Infinity) });
    return out;
  });
};

/**
 * The fades of a whole project's V1 as they play, for an export that is not
 * made from Video edit's own screen. While V1 is whole its length may be read
 * a little off, so a fade out near its end says where that is.
 */
export const projectFades = (
  job: { videoTransform?: { fades?: V1Fade[] } | null; videoRuns?: V1Runs | null; videoTrim?: { start: number; end: number; splits?: number[]; removed?: { start: number; end: number }[] } | null },
  source: number
): PlacedFade[] => {
  const fades = cleanFades(job.videoTransform?.fades);
  if (fades.length === 0) return [];
  const last = Math.max(0, ...fades.filter((f) => f.side === 'out').map((f) => f.at));
  const length = Math.abs(last - source) < 1 ? last : source;
  return placeFades(fades, piecesOf(runsOf(job.videoRuns, length), job.videoTrim), job.videoTrim ?? {});
};

/** How much of V1's picture shows at `t`: 1 all of it, 0 black. */
export const fadeLevel = (placed: PlacedFade[], t: number): number => {
  let level = 1;
  for (const f of placed) {
    if (t < f.start - 1e-6 || t >= f.until - 1e-6) continue;
    const share = Math.min(1, Math.max(0, (t - f.start) / Math.max(1e-3, f.end - f.start)));
    level *= f.side === 'in' ? share : 1 - share;
  }
  return level;
};

/**
 * The fades after V1's pieces were moved, trimmed, cut or closed up: each goes
 * with its piece's start or end. A piece is known again by the stretch of the
 * video it plays; with `inOrder` (an edge dragged) they are the same pieces.
 */
export const moveFades = (fades: V1Fade[], before: V1Piece[], after: V1Piece[], inOrder = false): V1Fade[] => {
  const last = (p: V1Piece) => p.from + p.end - p.start;
  return cleanFades(
    fades.flatMap((fade) => {
      const n = before.findIndex((p) => Math.abs(edgeOf(p, fade.side) - fade.at) < NEAR);
      if (n < 0) return [];
      const was = before[n];
      const mine = (p: V1Piece) => (fade.side === 'in' ? Math.abs(p.from - was.from) : Math.abs(last(p) - last(was)));
      const now =
        inOrder && before.length === after.length
          ? after[n]
          : after.filter((p) => Math.min(last(p), last(was)) - Math.max(p.from, was.from) > 0.02).sort((a, b) => mine(a) - mine(b))[0];
      return now ? [{ side: fade.side, at: edgeOf(now, fade.side), seconds: Math.min(fade.seconds, now.end - now.start) }] : [];
    })
  );
};
