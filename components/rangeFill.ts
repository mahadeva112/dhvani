import type React from 'react';

/** How far a slider is along, for its track to be filled to there: from the middle when it goes both ways. */
export const filled = (v: number, lo: number, hi: number): React.CSSProperties => {
  const share = (x: number) => `${(Math.min(1, Math.max(0, (x - lo) / (hi - lo || 1))) * 100).toFixed(1)}%`;
  const zero = lo < 0 && hi > 0 ? 0 : lo;
  return { ['--a' as string]: share(Math.min(v, zero)), ['--b' as string]: share(Math.max(v, zero)) };
};
