import React, { useSyncExternalStore } from 'react';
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
