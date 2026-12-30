// Sync settings bench: the real Sync settings window (SyncPanel,
// SyncSettingsPages) on made-up speakers, to look at it without a project.
// Open bench/sync-settings.html on the "bench" server. Nothing syncs.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { defaultSyncOptions, SyncSettingsWindow } from '../components/SyncPanel';

// Twelve cues half a second apart, for Fit to this video to measure (the app's backend on 8787 does the sums).
const CUES = Array.from({ length: 12 }, (_, n) => ({ id: `cue-${n + 1}`, startTime: n * 2, endTime: n * 2 + 1.5, speaker: n % 2 ? 'Speaker 2' : 'Speaker 1', textSource: 'made up', textTarget: 'x'.repeat(24) }));
const FIT = { segments: CUES as never, charsPerSecond: 14, rateMeasured: true };

const Bench = () => {
  const [options, setOptions] = useState(defaultSyncOptions);
  (window as unknown as { options: unknown }).options = options;
  return (
    <SyncSettingsWindow
      options={options}
      onOptionsChange={setOptions}
      speakers={new URLSearchParams(location.search).has('one') ? undefined : ['Speaker 1', 'Speaker 2']}
      fitSource={FIT}
      presetSuggestion={{ preset: 'short', change: -0.11 }}
      isSyncing={false}
      synced
      previewShown={false}
      lineCount={12}
      onSync={() => {}}
      onClose={() => {}}
    />
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
