import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { GenerationProfile } from '../services/mediaGeneration';
import { MediaGenerationPanel } from './MediaGenerationPanel';
import { ToolWindow } from './ToolWindow';
import { useMediaGatewaySettings } from './useMediaGatewaySettings';
import { formatTimecode } from './TimelineControls';

export const TimelineGenerationWindow = ({ at, check, onPlace, onClose }: {
  at: number;
  check: () => void;
  onPlace: (file: File, hasAudio: boolean, signal: AbortSignal) => Promise<void>;
  onClose: () => void;
}) => {
  const [profile, setProfile] = useState<GenerationProfile>('image');
  const [busy, setBusy] = useState(false);
  const imageGateway = useMediaGatewaySettings('image', profile === 'image');
  const videoGateway = useMediaGatewaySettings('video', profile === 'video');
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      if (!busy) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);

  const place = async (file: File, hasAudio: boolean, signal: AbortSignal) => {
    await onPlace(file, hasAudio, signal);
    if (!signal.aborted) onClose();
  };
  const timeline = { check, place, onBusyChange: setBusy };
  return (
    <ToolWindow onClose={onClose} closeOnBackdrop={false} title="Generate with AI" subtitle={`V2 at ${formatTimecode(at)}`} icon={Sparkles} tone="violet" widthClassName="max-w-[36rem]">
      <div role="group" aria-label="Media type" className="flex gap-2 px-5 pt-4">
        {(['image', 'video'] as const).map((value) => (
          <button key={value} type="button" aria-pressed={profile === value} disabled={busy} onClick={() => setProfile(value)}
            className={`h-8 px-3 rounded-md text-[13px] font-medium ${profile === value ? 'bg-violet-500/20 text-violet-100 ring-1 ring-violet-400/50' : 'text-slate-300 hover:bg-slate-800'} disabled:opacity-60`}>
            {value === 'image' ? 'Image' : 'Video'}
          </button>
        ))}
      </div>
      <div hidden={profile !== 'image'}><MediaGenerationPanel gateway={imageGateway} timeline={timeline} /></div>
      <div hidden={profile !== 'video'}><MediaGenerationPanel gateway={videoGateway} timeline={timeline} /></div>
    </ToolWindow>
  );
};
