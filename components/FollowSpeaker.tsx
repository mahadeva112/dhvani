import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ear, X } from 'lucide-react';
import { SWITCH_START, camerasBySound, planSwitches, turnsOf, type Guess, type Switch, type SwitchRules } from '../services/smartSwitch';
import { soundOutline } from '../services/videoAnalyse';
import { InspectorRange } from './InspectorCard';
import { Select } from './Select';

/** V1 as one of the cameras. */
export const V1_CAMERA = 'v1';

interface Camera {
  id: string;
  name: string;
  file: (() => Promise<File | null>) | null;
  offset: number;
}

/**
 * Multicam › Follow who speaks: whose camera is whose, and how it cuts; the
 * shots are made anew at every change, over the pictures above. The cameras'
 * own microphones are asked first, then the mouths; the user has the last word.
 */
export const FollowSpeaker: React.FC<{
  lines: { who: string; start: number; end: number }[];
  limit: number;
  cameras: Camera[];
  onCuts: (cuts: Switch[]) => void;
  onClose: () => void;
}> = ({ lines, limit, cameras, onCuts, onClose }) => {
  const turns = useMemo(() => turnsOf(lines), [lines]);
  const people = useMemo(() => {
    const long = new Map<string, number>();
    for (const t of turns) long.set(t.who, (long.get(t.who) ?? 0) + t.end - t.start);
    return [...long].sort((a, b) => b[1] - a[1]).map(([who]) => who);
  }, [turns]);
  const [cameraOf, setCameraOf] = useState<Record<string, string>>({});
  const [rules, setRules] = useState<SwitchRules>(SWITCH_START);
  const [note, setNote] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const task = useRef<AbortController | null>(null);
  const latest = useRef(cameras);
  latest.current = cameras;

  const find = async () => {
    const signal = (task.current = new AbortController()).signal;
    setLooking(true);
    setNote('Listening to the cameras…');
    try {
      const files = await Promise.all(latest.current.map(async (c) => ({ ...c, got: await c.file?.().catch(() => null) })));
      const there = files.filter((c) => c.got) as (Camera & { got: File })[];
      const heard: { camera: string; outline: Uint8Array; offset: number }[] = [];
      for (const c of there) {
        const outline = await soundOutline(c.got, { signal }).catch(() => null);
        if (signal.aborted) return;
        if (outline) heard.push({ camera: c.id, outline, offset: c.offset });
      }
      let guess: Guess & { wide?: string | null } = heard.length > 1 ? camerasBySound(turns, heard) : { cameraOf: {}, sure: false };
      let how = 'by their microphones';
      if (!guess.sure) {
        setNote('Looking at who moves their mouth…');
        const { camerasByFace } = await import('../services/smartSwitchLook');
        const seen = await camerasByFace(turns, there.map((c) => ({ camera: c.id, file: c.got, offset: c.offset })), { signal, onStep: (n, of) => setNote(`Looking at who moves their mouth… ${n} of ${of}`) });
        if (signal.aborted) return;
        if (seen.sure || Object.keys(guess.cameraOf).length === 0) guess = seen;
        else guess = { ...guess, wide: seen.wide };
        how = 'by who moves their mouth';
      }
      setCameraOf(guess.cameraOf);
      if (guess.wide) setRules((r) => ({ ...r, wide: guess.wide! }));
      setNote(guess.sure ? `Told apart ${how}. Change any that is wrong.` : Object.keys(guess.cameraOf).length ? 'This is a guess: check whose camera is whose.' : 'It could not be told: choose whose camera is whose.');
    } catch (err) {
      if (!signal.aborted) setNote(err instanceof Error ? err.message : 'The cameras could not be read: choose whose camera is whose.');
    } finally {
      if (!signal.aborted) setLooking(false);
    }
  };
  useEffect(() => {
    void find();
    return () => task.current?.abort();
    // Once, as it opens; again by its button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const breaks = useMemo(() => lines.map((l) => l.start), [lines]);
  const cuts = useMemo(() => planSwitches(turns, cameraOf, rules, { start: 0, end: limit, breaks }), [turns, cameraOf, rules, limit, breaks]);
  const give = useRef(onCuts);
  give.current = onCuts;
  useEffect(() => {
    if (!looking) give.current(cuts);
  }, [cuts, looking]);

  const names = cameras.map((c) => ({ value: c.id, label: c.name }));
  const row = 'grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] items-center gap-2 min-h-[26px]';
  return (
    <div className="shrink-0 max-h-[46%] overflow-y-auto custom-scrollbar border-t border-black bg-[#18191d] px-2.5 py-2 flex flex-col gap-1.5 text-[11px]">
      <div className="flex items-center gap-2">
        <b className="font-semibold text-slate-100">Whose camera is whose</b>
        <span className="flex-1" />
        <button type="button" onClick={() => void find()} disabled={looking} title="Hears and looks at the cameras again" className="h-6 px-2 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap cursor-default">
          <Ear className="w-3 h-3" /> Find out
        </button>
        <button type="button" onClick={onClose} aria-label="Close" className="w-6 h-6 grid place-items-center rounded text-slate-400 hover:text-white cursor-default">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {note && <p role="status" className="text-slate-400">{note}</p>}
      {people.map((who) => (
        <div key={who} className={row}>
          <span className="truncate text-slate-200" title={who}>{who}</span>
          <Select size="sm" ariaLabel={`${who}'s camera`} value={cameraOf[who] ?? ''} onChange={(v) => setCameraOf((was) => ({ ...was, [who]: v }))} options={[{ value: '', label: 'Stay on the one before' }, ...names]} />
        </div>
      ))}
      <div className={row}>
        <span className="truncate text-slate-400">Everybody in sight</span>
        <Select size="sm" ariaLabel="The camera that sees everybody" value={rules.wide ?? ''} onChange={(v) => setRules((r) => ({ ...r, wide: v || null }))} options={[{ value: '', label: 'None' }, ...names]} />
      </div>
      <div data-inspector-section="">
      <InspectorRange label="Shortest shot" value={rules.shortest} min={0.5} max={8} step={0.5} shown={`${rules.shortest} s`} onChange={(shortest) => setRules((r) => ({ ...r, shortest }))} def={SWITCH_START.shortest} />
      <InspectorRange label="Away after" title="In a long speech, away for three seconds to another camera" value={rules.away} min={0} max={60} step={5} shown={rules.away ? `${rules.away} s` : 'Never'} onChange={(away) => setRules((r) => ({ ...r, away }))} def={SWITCH_START.away} />
      </div>
    </div>
  );
};
