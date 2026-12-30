// Sync settings bench: the real Sync settings window (SyncPanel,
// SyncSettingsPages) on made-up speakers, to look at it without a project.
// Open bench/sync-settings.html on the "bench" server. Nothing syncs.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { defaultSyncOptions, SyncSettingsDialog } from '../components/SyncPanel';

const Bench = () => {
  const [options, setOptions] = useState(defaultSyncOptions);
  (window as unknown as { options: unknown }).options = options;
  return <SyncSettingsDialog options={options} onOptionsChange={setOptions} speakers={new URLSearchParams(location.search).has('one') ? undefined : ['Speaker 1', 'Speaker 2']} onClose={() => {}} />;
};

createRoot(document.getElementById('root')!).render(<Bench />);
