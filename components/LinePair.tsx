import React from 'react';

/**
 * A line as the player shows it: the original's words above, the dub's below,
 * in small type so the whole sentence fits, wrapping when it does not.
 * No language tags: the two sentences alone.
 */
export const LinePair: React.FC<{
  source?: string;
  dub?: string;
  className?: string;
  /** Larger type, where the line is what the row is for. */
  large?: boolean;
  /**
   * Always the same height (two lines of each, centred), so the row under a player
   * does not jump as short and long lines go by. Longer text ends in … and shows whole on hover.
   */
  fixed?: boolean;
}> = ({ source, dub, className = '', large = false, fixed = false }) => {
  const row = (text: string, textClass: string) => (
    <span className={`min-w-0 break-words ${fixed ? 'line-clamp-2' : 'leading-snug'} ${textClass}`}>{text || '—'}</span>
  );
  if (fixed) {
    // Large: 2 × 18 px original + 2 × 21 px dub + the 2 px gap = 80 px. Small: 2 × 16 + 2 × 18 + 2 = 70 px.
    return (
      <span
        className={`flex-1 min-w-0 ${large ? 'h-20' : 'h-[70px]'} flex flex-col justify-center gap-0.5 overflow-hidden ${className}`}
        title={[source, dub].filter(Boolean).join('\n')}
      >
        {row(source || '', large ? 'text-[12.5px] leading-[18px] text-slate-400' : 'text-[11px] leading-[16px] text-slate-400')}
        {row(dub || '', large ? 'text-[15px] leading-[21px] text-slate-50' : 'text-[12px] leading-[18px] text-slate-100')}
      </span>
    );
  }
  return (
    <span className={`flex-1 min-w-0 flex flex-col gap-0.5 ${className}`}>
      {row(source || '', large ? 'text-[12.5px] text-slate-400' : 'text-[11px] text-slate-400')}
      {row(dub || '', large ? 'text-[15px] text-slate-50' : 'text-[12px] text-slate-100')}
    </span>
  );
};
