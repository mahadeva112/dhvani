import React, { useEffect, useRef, useState } from 'react';
import { Ear, House } from 'lucide-react';
import { roomName } from '../server/lib/soundRoom.js';
import type { RoomHeard } from '../services/roomListen';
import type { RoomMatch } from '../services/videoEdit';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { Select } from './Select';

export type RoomPlace = 'all' | 'here';

/**
 * Match the room (2026-12-30): the dub made to sound as if said where the
 * original was. A press hears both; what it finds comes as three amounts, each
 * the user's to change, heard while it plays and in the MP4 alike.
 */
export const RoomCard: React.FC<{
  room: RoomMatch | undefined;
  onChange: (room: RoomMatch | undefined) => void;
  onHear: (place: RoomPlace) => Promise<RoomHeard | null>;
  /** The original plays under the dub: it brings its own hush. */
  originalOn: boolean;
  /** The strip this is of: another one starts clean. */
  of: string;
}> = ({ room, onChange, onHear, originalOn, of }) => {
  const [place, setPlace] = useState<RoomPlace>('all');
  const [hearing, setHearing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const latest = useRef({ onChange, of });
  latest.current = { onChange, of };
  useEffect(() => setNote(null), [of]);
  const hear = async () => {
    setHearing(true);
    setNote(null);
    const heard = await onHear(place).catch(() => null);
    setHearing(false);
    if (latest.current.of !== of) return;
    if (!heard) return setNote('There is too little speech to go by, in the original or here.');
    if (!heard.room) return setNote('They sound alike already: nothing was set.');
    latest.current.onChange({ ...heard.room, heard: place === 'all' ? 'The whole video' : 'Round the playhead', ...((originalOn || heard.sure < 0.4) && heard.room.air && { airBy: 0 }) });
    if (heard.sure < 0.4) setNote('There is music or noise under the original voice, so the room is a guess: go by ear.');
  };
  const by = (key: 'toneBy' | 'roomBy' | 'airBy', label: string, there: boolean, title: string) => (
    <InspectorRange label={label} title={title} value={there ? (room?.[key] ?? 100) : 0} min={0} max={150} step={1} shown={there ? `${room?.[key] ?? 100} %` : 'None'} disabled={!there} onChange={(v) => onChange({ ...room, [key]: v })} def={there ? 100 : undefined} />
  );
  const ring = room?.wet ? (room.decay?.[1] ?? 0) : 0;
  return (
    <InspectorCard
      icon={House}
      title="Match the room"
      on={room ? !room.off : undefined}
      onToggle={room ? (on) => onChange({ ...room, off: on ? undefined : true }) : undefined}
      onReset={() => {
        setNote(null);
        onChange(undefined);
      }}
      resetDisabled={!room}
      resetTip="No match: as it was voiced"
    >
      <div className="flex items-center gap-1.5 pb-1">
        <button
          type="button"
          onClick={() => void hear()}
          disabled={hearing}
          title="Hears the original's voice and this one, and sets what the place adds. Nothing is sent anywhere. Change anything after."
          className="h-7 px-2.5 rounded-md bg-slate-800 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-default inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Ear className="w-3.5 h-3.5" /> {hearing ? 'Listening…' : room ? 'Match again' : 'Match the original'}
        </button>
        <Select
          size="sm"
          ariaLabel="Where to hear the original"
          className="flex-1 min-w-0"
          value={place}
          onChange={(v) => setPlace(v as RoomPlace)}
          options={[
            { value: 'all', label: 'Whole video' },
            { value: 'here', label: 'Round the playhead', description: 'The lines within half a minute, when the place changes in the video' },
          ]}
        />
      </div>
      {note && <p role="status" className="text-[11px] text-slate-400 pb-1">{note}</p>}
      {room && (
        <>
          {by('toneBy', 'Tone', Boolean(room.tone), 'How bright or dull the original voice is against this one')}
          {by('roomBy', 'Room', Boolean(room.wet), 'How long the place rings, and how much of it is heard')}
          {by('airBy', 'Air', Boolean(room.air), 'The place\'s own hush, when nobody speaks')}
          <p className="text-[11px] text-slate-500 pt-0.5">
            {ring ? `${roomName(ring)}, rings ${ring.toFixed(1)} s` : 'A dry place'}
            {room.heard ? ` · ${room.heard}` : ''}
            {originalOn && room.air && room.airBy === 0 ? ' · the original brings its own air' : ''}
          </p>
        </>
      )}
    </InspectorCard>
  );
};
