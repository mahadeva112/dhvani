import React from 'react';

/**
 * What a panel has to say by itself (a reading under way, a fault): the last
 * thing in it, held at the foot of what shows of it. Coming or going it moves
 * nothing the user is at (user rule, 2026-12-31; see StableLabel).
 */
export const FootNote: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = 'text-slate-300' }) => (
  <div role="status" className={`sticky bottom-0 z-10 shrink-0 rounded-[3px] border border-edge bg-slate-800 px-2 py-1.5 text-[11px] leading-snug [overflow-wrap:anywhere] ${className}`}>
    {children}
  </div>
);
