import React, { useEffect, useMemo, useReducer, useRef } from 'react';
import type { CutFx } from '../services/cutFx';
import { sideOf, smoothAt, smoothFor, watchSmooth } from '../services/smoothCuts';

/** The Smooth Cuts of V1 with their frames, made as they are needed; drawn again as they come in. */
export const useSmoothCuts = (url: string, cutFx: CutFx[], removed: readonly { start: number; end: number }[], source: (t: number) => number | null, key: string) => {
  const [round, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => watchSmooth(again), []);
  return useMemo(
    () =>
      cutFx
        .filter((fx) => fx.kind === 'smooth')
        .map((fx) => {
          const side = sideOf(fx, removed);
          return { fx, side, made: smoothFor(url, fx, side, source) };
        }),
    // `key` stands for how V1 is cut and for `source`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url, cutFx, key, round]
  );
};
export type SmoothCut = ReturnType<typeof useSmoothCuts>[number];

/** The frames between a cut's two sides, over V1's own picture while the cut plays. `drawn` is told what is up. */
export const SmoothCutLayer = React.forwardRef<{ draw: (t: number) => ImageBitmap | null }, { cuts: SmoothCut[] }>(({ cuts }, ref) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const up = useRef<ImageBitmap | null>(null);
  React.useImperativeHandle(ref, () => ({
    draw: (t) => {
      const c = canvas.current;
      const frame = smoothAt(cuts, t);
      if (!c || frame === up.current) return frame;
      up.current = frame;
      c.style.visibility = frame ? 'visible' : 'hidden';
      if (frame) {
        c.width = frame.width;
        c.height = frame.height;
        c.getContext('2d')?.drawImage(frame, 0, 0);
      }
      return frame;
    },
  }), [cuts]);
  return <canvas ref={canvas} data-smooth-cut="" aria-hidden="true" className="absolute inset-0 w-full h-full rounded-[inherit] pointer-events-none" style={{ visibility: 'hidden' }} />;
});

/** The frames made for a cut, side by side. */
export const SmoothStrip: React.FC<{ frames: ImageBitmap[] }> = ({ frames }) => (
  <div className="flex gap-0.5" title="The frames made between the cut's two sides">
    {frames.map((frame, n) => (
      <canvas
        key={n}
        width={64}
        height={64}
        aria-label={`Made frame ${n + 1}`}
        className="flex-1 min-w-0 aspect-square rounded-[2px] bg-black"
        ref={(el) => {
          // Its middle, square: where the person is.
          if (el && frame.width) el.getContext('2d')?.drawImage(frame, (frame.width - frame.height) / 2, 0, frame.height, frame.height, 0, 0, 64, 64);
        }}
      />
    ))}
  </div>
);
