/*
 * Canvases drawn together, before the frame they are for is painted.
 *
 * A canvas is drawn at the size it has on screen. Reading that size right
 * after another canvas was given a new one makes the browser lay the page out
 * again, so a timeline zoomed out over an hour of dub laid it out once for
 * each of its 1400 clips on every step of a zoom, up to 300 ms a step
 * (2026-12-27). Here every size is read first, and only then is anything drawn.
 */
type Draw = (width: number, height: number) => void;

const waiting = new Map<HTMLCanvasElement, Draw>();
const drawnAt = new WeakMap<HTMLCanvasElement, { width: number; height: number }>();

const drawAll = () => {
  const all = [...waiting];
  waiting.clear();
  const sizes = all.map(([canvas]) => ({ width: canvas.clientWidth, height: canvas.clientHeight }));
  all.forEach(([canvas, draw], i) => {
    drawnAt.set(canvas, sizes[i]);
    // One that cannot be drawn does not keep the others from being.
    try {
      draw(sizes[i].width, sizes[i].height);
    } catch (err) {
      console.warn('A wave could not be drawn:', err);
    }
  });
};

/** Draws `canvas` once this turn's changes are on the page, at the size it then has. The last asked for wins; the way out takes it back. */
export const drawTogether = (canvas: HTMLCanvasElement, draw: Draw): (() => void) => {
  if (waiting.size === 0) queueMicrotask(drawAll);
  waiting.set(canvas, draw);
  return () => {
    if (waiting.get(canvas) === draw) waiting.delete(canvas);
  };
};

/** Whether `canvas` has another size now than it was last drawn at: only then is it to be drawn again for its size. */
export const sizeChanged = (canvas: HTMLCanvasElement) => {
  const last = drawnAt.get(canvas);
  return !last || last.width !== canvas.clientWidth || last.height !== canvas.clientHeight;
};
