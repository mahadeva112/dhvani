import { useCallback, useEffect, useState } from 'react';
import { apiJson } from './apiClient';

/*
 * Desktop builds download lip sync's tools (Python, MediaPipe, the face model)
 * once, on request, instead of shipping them in every installer
 * (server/lib/videoTools.js). Source and Docker runs report 'unmanaged'.
 */
export interface VideoToolsStatus {
  state: 'unmanaged' | 'missing' | 'downloading' | 'installing' | 'ready' | 'failed';
  size?: number;
  progress?: number;
  error?: string;
}

const busy = (s: VideoToolsStatus | null) => s?.state === 'downloading' || s?.state === 'installing';

export function useVideoTools() {
  const [status, setStatus] = useState<VideoToolsStatus | null>(null);

  const refresh = useCallback(() =>
    apiJson<VideoToolsStatus>('/video-tools', { method: 'GET' }).then(setStatus, () => setStatus(null)), []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!busy(status)) return;
    const timer = setTimeout(() => void refresh(), 1000);
    return () => clearTimeout(timer);
  }, [status, refresh]);

  const install = useCallback(() =>
    apiJson<VideoToolsStatus>('/video-tools/install', { method: 'POST' }).then(setStatus, (error: Error) =>
      setStatus({ state: 'failed', error: error.message })), []);

  return { status, install };
}

export const videoToolsMb = (status: VideoToolsStatus) => Math.max(1, Math.round((status.size ?? 0) / 1e6));
