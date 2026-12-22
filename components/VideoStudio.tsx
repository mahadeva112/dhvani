import type { MixerLevels, MixerTrack, TrackLevel } from './useTrackMixer';
import './video-studio.css';

/** The player's listening levels and which track it plays, for Video edit's mixer (SoundPanel.tsx). */
export interface StudioMonitor {
  levels: MixerLevels;
  set: (track: MixerTrack, patch: Partial<TrackLevel>) => void;
  solo: 'source' | 'synth' | 'both';
  hear: (mode: 'source' | 'synth' | 'both') => void;
}
