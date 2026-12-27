import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { AnchoredPopover } from './AnchoredPopover';
import { HEARD, placeClock, placeDay, type PlayedPlace, type PlayedState } from '../services/playedPlaces';

/** The way back to where the user was listening, from the app: the places kept, and going to one. */
export interface PlayedControl {
  subscribe: (fn: () => void) => () => void;
  get: () => PlayedState;
  /** `landing` says where in the timeline a place is gone back to. Null when there is nowhere to go. */
  go: (way: 'back' | 'forward' | number, landing: (place: PlayedPlace) => number) => PlayedPlace | null;
}

const NONE: PlayedState = { last: null, places: [], ahead: false, jumps: 0 };
const none = () => NONE;
const noListen = () => () => {};
export const usePlayedState = (control?: PlayedControl) => useSyncExternalStore(control?.subscribe ?? noListen, control?.get ?? none);

/** How long "Back to 12:29" stays beside the timecode after the playhead was moved away. */
const SHOWN_MS = 12_000;
const AFTER_HOVER_MS = 3000;

/** Whether the playhead was moved away just now, and the pointer isn't on what says so. */
export const useJustLeft = (jumps: number) => {
  const [on, setOn] = useState(false);
  const known = useRef(jumps);
  const timer = useRef(0);
  const wait = (ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOn(false), ms);
  };
  useEffect(() => {
    if (jumps === known.current) return;
    known.current = jumps;
    setOn(true);
    wait(SHOWN_MS);
  }, [jumps]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    on,
    close: () => {
      window.clearTimeout(timer.current);
      setOn(false);
    },
    // It never goes from under the pointer.
    hover: { onPointerEnter: () => window.clearTimeout(timer.current), onPointerLeave: () => on && wait(AFTER_HOVER_MS) },
  };
};

const ACCENT = 'bg-indigo-500! hover:bg-indigo-400!';
/** The heads colour every button in them, hovered too; on the accent it is white. */
const WHITE = { color: '#fff' };

interface BackProps {
  state: PlayedState;
  /** The list's button that was pressed, while it is open. */
  listOpen: boolean;
  onBack: () => void;
  onList: () => void;
  /** Where a place is on the timeline's clock, from its start. */
  timeOf: (place: PlayedPlace) => number;
  wordsOf: (place: PlayedPlace) => string;
  hover: ReturnType<typeof useJustLeft>['hover'];
}

const backTip = ({ state, timeOf, wordsOf }: Pick<BackProps, 'state' | 'timeOf' | 'wordsOf'>) =>
  state.last
    ? [`Back to ${placeClock(timeOf(state.last))} (Alt + ←)`, wordsOf(state.last)].filter(Boolean).join('\n')
    : 'Back to where you were listening (Alt + ←): nowhere to go back to yet';

/**
 * ← and ▾ beside the large timecode (Mock 1, 2026-12-27, docs/playhead-back-mocks.html): back to where the user was
 * listening, and the list of the places before it. `joined`: the arrow is the start of the label over the ruler.
 */
export const BackButtons = React.forwardRef<HTMLButtonElement, BackProps & { joined: boolean }>(({ joined, ...p }, ref) => (
  <span className={`ml-auto flex items-center self-stretch ${joined ? '-mr-2' : '-mr-1.5'}`}>
    <button
      ref={ref}
      type="button"
      onClick={p.onBack}
      onContextMenu={(e) => {
        e.preventDefault();
        if (p.state.places.length) p.onList();
      }}
      {...p.hover}
      disabled={!p.state.last}
      title={backTip(p)}
      aria-label="Back to where you were listening"
      style={joined ? WHITE : undefined}
      className={`h-6 grid place-items-center cursor-default disabled:opacity-35 ${joined ? `w-7 rounded-l-[5px] ${ACCENT}` : 'w-6 rounded-[5px] hover:bg-slate-800'}`}
    >
      <ArrowLeft className="w-4 h-4" />
    </button>
    {!joined && <ListButton {...p} className="w-[18px] rounded-[5px] hover:bg-slate-800" />}
  </span>
));
BackButtons.displayName = 'BackButtons';

const ListButton: React.FC<BackProps & { className: string; style?: React.CSSProperties }> = ({ state, listOpen, onList, className, style }) => (
  <button
    type="button"
    onClick={onList}
    disabled={state.places.length === 0}
    aria-expanded={listOpen}
    title="The places you listened at"
    aria-label="The places you listened at"
    style={style}
    className={`h-6 grid place-items-center cursor-default disabled:opacity-35 ${className}`}
  >
    <ChevronDown className="w-3 h-3" />
  </button>
);

/** "Back to 12:29", out over the ruler's start just after the playhead was moved away. It scrubs nothing. */
export const BackLabel: React.FC<BackProps> = (p) =>
  p.state.last && (
    <span
      data-back-label
      {...p.hover}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        p.onList();
      }}
      className="absolute left-0 top-1 z-20 flex h-6 rounded-r-[5px] overflow-hidden text-[12px] font-medium whitespace-nowrap animate-in fade-in duration-150"
    >
      <button type="button" onClick={p.onBack} title={backTip(p)} style={WHITE} className={`h-6 pl-1 pr-2 flex items-center gap-1.5 cursor-default ${ACCENT}`}>
        Back to <span className="font-mono tabular-nums">{placeClock(p.timeOf(p.state.last))}</span>
      </button>
      <ListButton {...p} style={WHITE} className={`w-[22px] border-l border-white/20 ${ACCENT}`} />
    </span>
  );

/** Every place kept, by day, the newest first: its time, what is said there and how long it was listened at. */
export const PlacesList: React.FC<{
  anchor: HTMLElement | null;
  places: PlayedPlace[];
  timeOf: (place: PlayedPlace) => number;
  wordsOf: (place: PlayedPlace) => string;
  onPick: (id: number) => void;
  onClose: () => void;
}> = ({ anchor, places, timeOf, wordsOf, onPick, onClose }) => {
  let day = '';
  return (
    <AnchoredPopover anchor={anchor} onClose={onClose} width={400} height={440} fitContent label="The places you listened at">
      <div className="p-1.5 overflow-y-auto custom-scrollbar text-[12px]">
        {places.map((place) => {
          const on = placeDay(place.on);
          const head = on !== day && (day = on);
          return (
            <React.Fragment key={place.id}>
              {head && <p className="px-2 pt-1.5 pb-1 text-[11px] text-slate-500">{head === 'Today' ? 'Where you listened today' : head}</p>}
              <button
                type="button"
                onClick={() => onPick(place.id)}
                className="w-full h-[30px] px-2 grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-md text-left text-slate-200 hover:bg-slate-800 hover:text-white focus-visible:bg-slate-800 outline-none cursor-default"
              >
                <span className="font-mono tabular-nums">{placeClock(timeOf(place))}</span>
                <span className="truncate">{wordsOf(place)}</span>
                {place.heard >= HEARD && <span className="text-[11px] text-slate-500 tabular-nums">heard {placeClock(place.heard)}</span>}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </AnchoredPopover>
  );
};
