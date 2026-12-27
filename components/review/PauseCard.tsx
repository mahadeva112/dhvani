import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { PauseChoice, PauseStop } from '../../services/linePlaces';

/** What the dub does at the pause, in a line. */
const SAYS: Record<PauseStop['state'], string> = {
  cut: 'Sync cuts the dub here, so it starts again when the speaker does.',
  maybe: 'No comma here: Sync cuts only if the voice pauses by itself.',
  later: 'Cut here, the line would run late into the next one, so it stays whole.',
  off: 'The dub reads on through it.',
  mine: 'Always cut here, so the dub starts again when the speaker does.',
  reads: 'Cutting at the original’s pauses is off, so the dub reads on.',
};
const CHOICES: { id: PauseChoice; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'cut', label: 'Cut' },
  { id: 'off', label: 'Don’t cut' },
];
const WIDTH = 236;

/**
 * One of the original's pauses in a dub line, pointed at: how long the speaker
 * stops, what the dub does there, and the choice. On the page over the lanes,
 * which would clip it. `anchor`: the pause's place in the dub, on the screen.
 */
export const PauseCard: React.FC<{
  stop: PauseStop;
  anchor: { x: number; top: number };
  onPick: (choice: PauseChoice) => void;
  onClose: () => void;
  /** The pointer came onto the card, or left it. */
  onPointed: (on: boolean) => void;
}> = ({ stop, anchor, onPick, onClose, onPointed }) => {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const away = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest('[data-pause-card],[data-pause-stop]'))) onClose();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  const chosen: PauseChoice = stop.state === 'off' ? 'off' : stop.state === 'mine' ? 'cut' : 'auto';
  // Its events are the lane's too in React's tree, where they would seek, zoom and drag.
  const keep = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div
      data-pause-card=""
      role="group"
      aria-label={`The original pauses ${stop.seconds.toFixed(1)} seconds`}
      className="fixed z-[80] select-none rounded-[10px] border border-slate-700 bg-[#1d1f23] px-2.5 pt-2 pb-2.5 shadow-2xl shadow-black/60 cursor-default"
      style={{ width: WIDTH, left: Math.max(8, Math.min(window.innerWidth - WIDTH - 8, anchor.x - WIDTH / 2)), bottom: window.innerHeight - anchor.top + 8 }}
      onPointerEnter={() => onPointed(true)}
      onPointerLeave={() => onPointed(false)}
      onPointerDown={keep}
      onPointerMove={keep}
      onClick={keep}
      onDoubleClick={keep}
      onWheel={keep}
    >
      <p className="text-[12.5px] font-semibold text-slate-50">The original pauses {stop.seconds.toFixed(1)} s</p>
      <p className="mt-0.5 mb-2 text-[11.5px] leading-snug text-slate-400">
        {SAYS[stop.state]}
        {stop.guessed && ' The place is an estimate: listen to it.'}
      </p>
      <div role="group" aria-label="At this pause" className="flex rounded-lg bg-[#0e0f11] p-0.5">
        {CHOICES.filter((c) => stop.state !== 'reads' || c.id !== 'off').map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={chosen === c.id}
            onClick={() => chosen !== c.id && onPick(c.id)}
            className={`flex-1 h-6 rounded-md text-[12px] whitespace-nowrap cursor-default transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 ${
              chosen === c.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>,
    document.body
  );
};
