import React, { useState } from 'react';
import { ChevronDown, Rows3 } from 'lucide-react';
import { AnchoredPopover } from './AnchoredPopover';
import { speakersSaid, type SpeakerMonitor } from '../services/speakerLevels';

const toggle = (on: boolean, onClass: string) =>
  `w-[22px] h-5 rounded-[5px] border text-[10.5px] font-semibold flex items-center justify-center cursor-default transition-colors ${
    on ? onClass : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-100 hover:border-slate-500'
  }`;

/**
 * The one Dub track's foot line, "280 Clips · 5 speakers", and the speakers in a
 * list that opens from it. Nothing of them is on the track itself, and nothing
 * comes out under the pointer (the user's pick, 2027-01-01): only a muted or
 * soloed speaker is told there, as their silence would have no reason otherwise.
 */
export const DubSpeakers: React.FC<{
  names: string[];
  colors: Record<string, string>;
  monitor: Record<string, SpeakerMonitor>;
  /** Speakers not heard now: muted, or left out by a solo. */
  silenced: Set<string>;
  /** Lines of each speaker on the track. */
  lines: Map<string, number>;
  clips: number;
  onMonitor: (speaker: string, patch: Partial<SpeakerMonitor>) => void;
  onTrackEach: () => void;
  /** What else belongs to the speakers, at the list's foot: the clips' colours. */
  foot?: React.ReactNode;
}> = ({ names, colors, monitor, silenced, lines, clips, onMonitor, onTrackEach, foot }) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const said = speakersSaid(names, monitor);
  /*
   * React hands what happens in the list on to the track's head and the timeline around it, wherever the list is
   * drawn: Esc there would let the picked line go, and a click on a name would pick the track.
   */
  const closeOnEsc = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || !anchor) return;
    e.preventDefault();
    e.stopPropagation();
    setAnchor(null);
    anchor.focus({ preventScroll: true });
  };
  const stay = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <>
      <button
        type="button"
        data-clip-count
        data-dub-speakers
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        title="Who speaks on this track: hear or mute each"
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        onKeyDown={closeOnEsc}
        className="flex items-center gap-1 text-[10px] text-slate-400 tabular-nums whitespace-nowrap hover:text-slate-100 aria-expanded:text-slate-100 cursor-default"
      >
        <span className="truncate">
          {clips} {clips === 1 ? 'Clip' : 'Clips'} · <span className={said.changed ? 'text-rose-300' : undefined}>{said.text}</span>
        </span>
        <ChevronDown className="w-3 h-3 shrink-0 ml-auto" aria-hidden="true" />
      </button>
      <AnchoredPopover anchor={anchor} onClose={() => setAnchor(null)} width={288} height={420} fitContent label="Speakers on the dub track">
        <div className="contents" onClick={stay} onContextMenu={stay} onKeyDown={closeOnEsc}>
          <div className="p-1.5 min-h-0 overflow-y-auto custom-scrollbar text-[12px]">
            {names.map((name) => {
              const { muted = false, solo = false } = monitor[name] ?? {};
              const count = lines.get(name) ?? 0;
              const quiet = silenced.has(name);
              return (
                <div key={name} data-speaker-row className="h-[30px] px-2 grid grid-cols-[8px_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-md hover:bg-slate-800">
                  <span className="w-2 h-2 rounded-sm" style={{ background: colors[name] ?? '#818cf8', opacity: quiet ? 0.35 : 1 }} />
                  <span className={`truncate ${quiet ? 'text-slate-500' : 'text-slate-200'}`} title={name}>{name}</span>
                  <span className="text-[11px] text-slate-500 tabular-nums" title={`${count} ${count === 1 ? 'line' : 'lines'}`}>{count}</span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      aria-pressed={solo}
                      aria-label={`Solo ${name}`}
                      title={`Solo: hear only ${name}, and what else is soloed. The file keeps everyone.`}
                      onClick={() => onMonitor(name, { solo: !solo })}
                      className={toggle(solo, 'border-slate-200 bg-slate-200 text-slate-950')}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      aria-pressed={muted}
                      aria-label={`Mute ${name}`}
                      title={`Mute: don't hear ${name}. The file keeps them.`}
                      onClick={() => onMonitor(name, { muted: !muted })}
                      className={toggle(muted, 'border-rose-500 bg-rose-500 text-white')}
                    >
                      M
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="shrink-0 border-t border-edge p-1.5 text-[12px]">
            {foot && <div className="h-[30px] px-2 flex items-center">{foot}</div>}
            <button
              type="button"
              onClick={() => {
                setAnchor(null);
                onTrackEach();
              }}
              title="A track for each speaker, each with its own level, mute and solo"
              className="w-full h-[30px] px-2 flex items-center gap-2 rounded-md text-left text-slate-300 hover:bg-slate-800 hover:text-white cursor-default"
            >
              <Rows3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              A track for each speaker
            </button>
          </div>
        </div>
      </AnchoredPopover>
    </>
  );
};
