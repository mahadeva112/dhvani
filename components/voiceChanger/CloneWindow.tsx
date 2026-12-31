import React, { useEffect, useState } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import { cloneVoiceFromAudio } from '../../services/elevenLabsService';
import { cloneCartesiaVoice } from '../../services/cartesiaService';
import { reportError } from '../../services/errorPopup';
import { CenteredPanel } from '../CenteredPanel';
import { Select } from '../Select';
import { toolPrimaryButton, toolSecondaryButton } from '../ToolWindow';
import { StableLabel } from '../StableLabel';

const field = 'w-full h-9 bg-slate-950/60 border border-slate-700 focus:border-indigo-500 rounded-lg px-3 text-[13px] text-slate-100 placeholder-slate-500 focus:outline-none';

/** "2:05" */
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const secondsOf = (file: File) =>
  new Promise<number>((resolve) => {
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    const done = (seconds: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) ? seconds : 0);
    };
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => done(probe.duration);
    probe.onerror = () => done(0);
    probe.src = url;
  });

/** A new voice from recordings of one person, for whoever it is being picked for. */
export const CloneWindow: React.FC<{
  open: boolean;
  onClose: () => void;
  elApiKey: string;
  cartesiaAvailable: boolean;
  targetLanguage: string;
  originalFile: File | null;
  originalSeconds: number | null;
  onRefreshVoices?: () => Promise<void>;
  /** The new voice's id, when the voice changer can change into it. */
  onMade: (voiceId: string) => void;
}> = (props) => (
  <CenteredPanel open={props.open} onClose={props.onClose} label="New voice from a recording" className="max-w-[34rem]" layerClassName="z-[70]">
    <CloneForm {...props} />
  </CenteredPanel>
);

const CloneForm: React.FC<React.ComponentProps<typeof CloneWindow>> = ({ onClose, elApiKey, cartesiaAvailable, targetLanguage, originalFile, originalSeconds, onRefreshVoices, onMade }) => {
  const [name, setName] = useState('');
  const [gender, setGender] = useState('');
  const [accent, setAccent] = useState('Indian');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [useOriginal, setUseOriginal] = useState(false);
  const [engine, setEngine] = useState('elevenlabs');
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const onCartesia = cartesiaAvailable && engine === 'cartesia';
  useEffect(() => {
    let gone = false;
    void Promise.all(files.map(secondsOf)).then((all) => !gone && setSeconds(all.reduce((a, b) => a + b, 0)));
    return () => {
      gone = true;
    };
  }, [files]);
  const samples = [...files, ...(useOriginal && originalFile ? [originalFile] : [])];
  const total = seconds + (useOriginal ? originalSeconds ?? 0 : 0);

  const make = async () => {
    if (busy || !name.trim() || samples.length === 0) return;
    setBusy(true);
    try {
      const about = description.trim() || 'Made in Dhvani';
      const made = onCartesia
        ? await cloneCartesiaVoice(name.trim(), samples, { description: about, language: targetLanguage })
        : await cloneVoiceFromAudio(elApiKey, name.trim(), samples, about, { ...(gender && { gender }), ...(accent.trim() && { accent: accent.trim() }) });
      await onRefreshVoices?.();
      if (!onCartesia) onMade(made.voice_id);
      onClose();
    } catch (err) {
      reportError(err, { title: 'The voice could not be made' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="flex items-center justify-between gap-3 pl-5 pr-3 h-[52px] shrink-0 border-b border-edge">
        <h2 className="text-[14px] font-semibold">New voice from a recording</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-lg grid place-items-center text-slate-400 hover:bg-white/5 hover:text-slate-100 cursor-default">
          <X className="w-4 h-4" />
        </button>
      </header>
      <div className="p-5 flex flex-col gap-4">
        {cartesiaAvailable && (
          <Select
            ariaLabel="Made with"
            segmented
            value={engine}
            onChange={setEngine}
            options={[
              { value: 'elevenlabs', label: 'ElevenLabs' },
              { value: 'cartesia', label: 'Cartesia' },
            ]}
          />
        )}
        {onCartesia && <p className="text-[12px] text-amber-300/90">A Cartesia voice can read a dub, but the voice changer cannot change into it.</p>}
        <div className="grid grid-cols-2 gap-3 text-[12px] text-slate-400">
          <label className="flex flex-col gap-1.5">
            Name
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={field} />
          </label>
          <div className="flex flex-col gap-1.5">
            <span>Gender</span>
            <Select
              ariaLabel="Gender"
              value={gender}
              onChange={setGender}
              className="w-full"
              options={[
                { value: '', label: 'Not set' },
                { value: 'female', label: 'Woman' },
                { value: 'male', label: 'Man' },
              ]}
            />
          </div>
          <label className="flex flex-col gap-1.5">
            Accent
            <input value={accent} onChange={(e) => setAccent(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1.5">
            Description
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={field} />
          </label>
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="h-12 px-3.5 flex items-center gap-3 rounded-lg border border-dashed border-slate-700 hover:bg-white/5 text-[13px] text-slate-200 focus-within:border-indigo-500">
            <Upload className="w-4 h-4 text-slate-400" />
            Add recordings
            <span className="ml-auto text-[12px] text-slate-500">One person, no music</span>
            <input
              type="file"
              accept="audio/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                const added = Array.from(e.target.files ?? []);
                setFiles((now) => [...now, ...added].slice(0, 25));
                e.target.value = '';
              }}
            />
          </label>
          {originalFile && (
            <label className="h-9 px-1 flex items-center gap-2.5 text-[12.5px] text-slate-300">
              <input type="checkbox" checked={useOriginal} onChange={(e) => setUseOriginal(e.target.checked)} className="accent-indigo-500" />
              <span className="truncate">The original's sound, when only one person speaks in it</span>
            </label>
          )}
          {files.map((file, n) => (
            <div key={`${file.name}-${n}`} className="h-8 pl-3 pr-1 flex items-center gap-2 rounded-lg bg-slate-950/60 text-[12.5px]">
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((now) => now.filter((_, i) => i !== n))} className="w-6 h-6 rounded grid place-items-center text-slate-500 hover:text-slate-100 cursor-default">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {total > 0 && (
            <span className={`text-[12px] ${total < 60 ? 'text-amber-300/90' : 'text-slate-400'}`}>
              {clock(total)} of sound{total < 60 ? '; a minute or more sounds closer' : ''}
            </span>
          )}
        </div>
      </div>
      <footer className="px-5 py-3 border-t border-edge flex items-center gap-3">
        <span className="flex-1 text-[12px] text-slate-500">Only make a voice you have permission to use.</span>
        <button type="button" onClick={onClose} className={toolSecondaryButton}>
          Cancel
        </button>
        <button type="button" onClick={() => void make()} disabled={busy || !name.trim() || samples.length === 0} className={toolPrimaryButton}>
          <StableLabel at={busy ? 1 : 0} className="gap-2">
            <>Make voice</>
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Making it…
            </>
          </StableLabel>
        </button>
      </footer>
    </>
  );
};
