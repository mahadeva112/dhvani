import { useEffect, useState } from 'react';

/** A video's picture size, read from its metadata; null until known, or for no video. */
export const useVideoSize = (url: string | null | undefined) => {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    setSize(null);
    if (!url) return;
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const done = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) setSize({ width: video.videoWidth, height: video.videoHeight });
    };
    video.addEventListener('loadedmetadata', done);
    video.src = url;
    return () => {
      video.removeEventListener('loadedmetadata', done);
      video.removeAttribute('src');
      video.load();
    };
  }, [url]);
  return size;
};
