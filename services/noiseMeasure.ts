import type { NoiseClean } from './videoLooks.ts';

/*
 * How noisy a frame is (2026-12-31), so that Noise can be set by a press. In
 * each small square of it, how much a pixel differs from what those round it
 * say it should be; the calm squares (a wall, a sky, skin) have nothing but
 * noise in that, the rest have the picture's own detail too.
 */

/** The spread of the noise in brightness and in colour, as shares of the full scale. */
export interface NoiseLevel {
  light: number;
  colour: number;
}
const SQUARE = 16;
/** `px`: red, green, blue and see-through, 0–255. */
export const noiseLevel = (px: Uint8ClampedArray, w: number, h: number): NoiseLevel => {
  const plane = (of: (r: number, g: number, b: number) => number, step: number) => {
    const at = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      return of(px[i], px[i + 1], px[i + 2]);
    };
    const found: number[] = [];
    const span = SQUARE * step;
    for (let y0 = step; y0 + span + step < h; y0 += span)
      for (let x0 = step; x0 + span + step < w; x0 += span) {
        let sum = 0;
        let mean = 0;
        for (let y = y0; y < y0 + span; y += step)
          for (let x = x0; x < x0 + span; x += step) {
            const here = at(x, y);
            mean += here;
            // Immerkaer's sum: a straight slope either way is nothing in it.
            const d = 4 * here - 2 * (at(x - step, y) + at(x + step, y) + at(x, y - step) + at(x, y + step)) + at(x - step, y - step) + at(x + step, y - step) + at(x - step, y + step) + at(x + step, y + step);
            sum += d * d;
          }
        mean /= SQUARE * SQUARE;
        // Black and white squares are cut off at the end of the scale, their noise with them.
        if (mean > 12 && mean < 243) found.push(Math.sqrt(sum / (SQUARE * SQUARE * 36)));
      }
    if (found.length === 0) return 0;
    found.sort((a, b) => a - b);
    return found[Math.floor(found.length * 0.2)] / 255;
  };
  const light = plane((r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b, 1);
  // Colour's specks are two or more pixels wide: a video keeps half as many of them.
  const colour = Math.max(plane((r, g, b) => 128 + (b - (0.2126 * r + 0.7152 * g + 0.0722 * b)) / 1.8556, 3), plane((r, g, b) => 128 + (r - (0.2126 * r + 0.7152 * g + 0.0722 * b)) / 1.5748, 3));
  return { light, colour };
};

/** Settings for a frame that noisy; null when there is next to none. */
export const noiseSetFor = ({ light, colour }: NoiseLevel): NoiseClean | null => {
  if (light < 0.004 && colour < 0.004) return null;
  const part = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
  // Two frames differ by the noise of both; nearly all of it is within three spreads of that.
  return { time: part((4.4 * Math.max(light, colour) - 0.02) / 0.13), space: part(light * 12), colour: part(colour * 18), frames: 9 };
};
