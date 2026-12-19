/**
 * Lottie animations on the picture (After Effects exports, LottieFiles): a
 * text item carrying a Lottie's JSON is drawn as that animation, frame by
 * frame on the text's clock, at the text's place and size. The player
 * (lottie-web, its canvas renderer) is loaded the first time one is shown;
 * the preview and the MP4 draw through the same function, so they match.
 * Only vector Lotties: pictures inside one are not drawn.
 */

export interface TextLottie {
  /** The animation, as its JSON. */
  data: Record<string, unknown>;
  /** Its own frame size and rate, and frames from in-point to out-point. */
  w: number;
  h: number;
  fps: number;
  frames: number;
  /** Plays again from its start when it reaches its end (else holds the last frame). */
  loop: boolean;
  name?: string;
}

/**
 * A Lottie without its expressions: a property's `x` holding text is
 * After Effects script, which a player could run; the animation keeps its
 * keyframes and plays without it. (Number and list `x`s are curve handles.)
 */
export const withoutExpressions = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(withoutExpressions);
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k === 'x' && typeof x === 'string') continue;
    out[k] = withoutExpressions(x);
  }
  return out;
};

/** A Lottie file read and checked: its size, rate and length; null when it is not one. Its expressions are taken out. */
export const readLottie = (raw: unknown, name?: string): TextLottie | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = withoutExpressions(raw) as Record<string, unknown>;
  const w = Number(r.w);
  const h = Number(r.h);
  const fps = Number(r.fr);
  const ip = Number(r.ip);
  const op = Number(r.op);
  if (!(w > 0 && h > 0 && fps > 0 && op > ip) || !Array.isArray(r.layers)) return null;
  return { data: r, w, h, fps, frames: op - ip, loop: true, ...(name ? { name } : {}) };
};

export const normalizeLottie = (raw: unknown): TextLottie | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<TextLottie>;
  const read = readLottie(r.data, typeof r.name === 'string' ? r.name : undefined);
  return read ? { ...read, loop: r.loop !== false } : undefined;
};

type Player = {
  goToAndStop: (value: number, isFrame?: boolean) => void;
  destroy: () => void;
};
type LottieLib = {
  loadAnimation: (p: { renderer: 'canvas'; loop: boolean; autoplay: boolean; animationData: unknown; rendererSettings: Record<string, unknown> }) => Player;
};

let lib: LottieLib | null = null;
let loading: Promise<LottieLib | null> | null = null;
/** Loads the player once; resolves when it can draw (null where it cannot, as in tests). */
export const loadLottiePlayer = (): Promise<LottieLib | null> => {
  if (lib) return Promise.resolve(lib);
  if (typeof document === 'undefined') return Promise.resolve(null);
  // The light canvas build: no expressions, so nothing in a Lottie file can run as code (the full build evals them).
  loading ??= import('lottie-web/build/player/lottie_light_canvas.js')
    .then((m) => {
      lib = ((m as { default?: unknown }).default ?? m) as LottieLib;
      // The preview draws again now it can (the same event a loaded backdrop picture sends: textOverlay's PLATE_LOADED).
      window.dispatchEvent(new Event('dhvani:plate-loaded'));
      return lib;
    })
    .catch(() => null);
  return loading;
};

/** Every Lottie the player needs ready, before an MP4 draws its frames. */
export const lottieReady = (items: { lottie?: TextLottie }[]) => (items.some((t) => t.lottie) ? loadLottiePlayer().then(() => undefined) : Promise.resolve());

/** One player per animation and drawing size, each on its own canvas, kept for reuse. */
const players = new Map<string, { canvas: HTMLCanvasElement; player: Player }>();
const keyOf = (id: string, w: number, h: number) => `${id}:${w}x${h}`;

/** The frame of `l` at `ms` from its start (looping or held at its end). */
export const lottieFrame = (l: Pick<TextLottie, 'fps' | 'frames' | 'loop'>, ms: number) => {
  const f = (Math.max(0, ms) / 1000) * l.fps;
  return l.loop ? f % l.frames : Math.min(l.frames - 0.001, f);
};

/**
 * Draws the Lottie of text `id` with its middle at (cx, cy), `height` pixels
 * tall, at `ms` from the text's start. Returns false when the player is not
 * loaded yet (it starts loading; the next frame draws it).
 */
export const drawLottie = (ctx: CanvasRenderingContext2D, id: string, l: TextLottie, cx: number, cy: number, height: number, ms: number): boolean => {
  if (!lib) {
    void loadLottiePlayer();
    return false;
  }
  const h = Math.max(2, Math.round(height));
  const w = Math.max(2, Math.round((height * l.w) / l.h));
  const key = keyOf(id, w, h);
  let entry = players.get(key);
  if (!entry) {
    // Sizes change as the preview resizes: keep a few, drop the oldest.
    if (players.size > 24) {
      const [first] = players.keys();
      players.get(first)?.player.destroy();
      players.delete(first);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const own = canvas.getContext('2d');
    if (!own) return false;
    const player = lib.loadAnimation({
      renderer: 'canvas',
      loop: false,
      autoplay: false,
      animationData: JSON.parse(JSON.stringify(l.data)),
      rendererSettings: { context: own, clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' },
    });
    entry = { canvas, player };
    players.set(key, entry);
  }
  entry.player.goToAndStop(lottieFrame(l, ms), true);
  ctx.drawImage(entry.canvas, cx - w / 2, cy - h / 2, w, h);
  return true;
};
