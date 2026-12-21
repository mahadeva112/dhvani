import React from 'react';
import { Film, Clapperboard, Workflow, Palette, AudioLines, Mic2, Rocket, Volume2, VolumeX } from 'lucide-react';
import type { MixerLevels, MixerTrack, TrackLevel } from './useTrackMixer';
import type { VideoMix } from '../services/videoEdit';
import './video-studio.css';

export type Workspace = 'Media' | 'Edit' | 'Fusion' | 'Color' | 'Audio' | 'AI Dub' | 'Deliver';
export interface StudioMonitor {
  levels: MixerLevels;
  set: (track: MixerTrack, patch: Partial<TrackLevel>) => void;
  solo: 'source' | 'synth' | 'both';
  hear: (mode: 'source' | 'synth' | 'both') => void;
}
export function StudioBar({ active, open }: { active: Workspace; open: (m: Workspace) => void }) {
  return (
    <nav aria-label="Video workspaces" className="vs-pages">
      {(['Media', 'Edit', 'Fusion', 'Color', 'Audio', 'AI Dub', 'Deliver'] as const).map((name, i) => {
        const Icon = [Film, Clapperboard, Workflow, Palette, AudioLines, Mic2, Rocket][i];
        return (
          <button type="button" aria-pressed={active === name} key={name} onClick={() => open(name)}>
            <Icon />
            {name}
          </button>
        );
      })}
    </nav>
  );
}
export function StudioMixer({
  monitor,
  mix,
  setMix,
  children,
}: {
  monitor?: StudioMonitor;
  mix: VideoMix;
  setMix: (mix: VideoMix) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="vs-mixer">
      {monitor &&
        (['source', 'synth'] as const).map((track) => {
          const { db, muted } = monitor.levels[track];
          const label = track === 'source' ? 'Source' : 'Dub';
          return (
            <section key={track} title={label + ' monitor · listening level only'}>
              <b>{label}</b>
              <input
                type="range"
                aria-label={label + ' monitor level'}
                min={-40}
                max={6}
                value={db}
                step={0.5}
                onChange={(e) => monitor.set(track, { db: +e.target.value })}
                onDoubleClick={() => monitor.set(track, { db: 0 })}
              />
              <output>{db <= -40 ? '−∞' : db.toFixed(1)}</output>
              <div>
                <button type="button" aria-label={'Mute ' + label} aria-pressed={muted} onClick={() => monitor.set(track, { muted: !muted })}>
                  M
                </button>
                <button
                  type="button"
                  aria-label={'Solo ' + label}
                  aria-pressed={monitor.solo === track}
                  onClick={() => monitor.hear(monitor.solo === track ? 'both' : track)}
                >
                  S
                </button>
              </div>
            </section>
          );
        })}
      <section title="Original soundtrack in the exported mix">
        <b>Bed</b>
        <input
          type="range"
          aria-label="Original export level"
          min={-40}
          max={0}
          value={mix.originalDb}
          onChange={(e) => setMix({ ...mix, original: true, originalDb: +e.target.value })}
        />
        <output>{mix.original ? mix.originalDb : 'Off'}</output>
        <button
          type="button"
          title="Include original in export"
          aria-pressed={mix.original}
          onClick={() => setMix({ ...mix, original: !mix.original })}
        >
          {mix.original ? <Volume2 /> : <VolumeX />}
        </button>
      </section>
      {children}
    </div>
  );
}
