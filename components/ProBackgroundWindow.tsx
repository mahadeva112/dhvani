import React, { useEffect, useState } from 'react';
import { BackgroundWindow, type BackgroundState } from './BackgroundWindow';

/**
 * Pro's Keep background: the Background window, opened from Save the
 * dub or a track's menu in Edit timing. It reads the ElevenLabs credits
 * left when it opens and again after a run, so the cost line is current.
 * Once kept, the background is the Pro track `background`: Edit timing's
 * lanes and Dub + tracks already have it.
 */
export const ProBackgroundWindow: React.FC<{
  background: BackgroundState | null;
  seconds: number;
  loadCredits?: () => Promise<{ used: number; limit: number } | null>;
  onKeep: (signal: AbortSignal) => Promise<{ credits: number | null; format: string }>;
  onChange: (patch: { gainDb?: number; muted?: boolean }) => void;
  onRemove: () => void;
  onDownload: () => void;
  onClose: () => void;
}> = ({ loadCredits, onKeep, onRemove, onClose, ...rest }) => {
  const [credits, setCredits] = useState<{ used: number; limit: number } | null>(null);
  useEffect(() => {
    if (!loadCredits) return;
    let live = true;
    loadCredits()
      .then((c) => live && setCredits(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [loadCredits]);
  return (
    <BackgroundWindow
      {...rest}
      credits={credits}
      onKeep={async (signal) => {
        const done = await onKeep(signal);
        if (loadCredits) void loadCredits().then(setCredits).catch(() => {});
        return done;
      }}
      onRemove={() => {
        onRemove();
        onClose();
      }}
      onClose={onClose}
    />
  );
};
