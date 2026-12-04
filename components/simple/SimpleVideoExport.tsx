import React, { useEffect, useState } from 'react';
import { VideoExportWindow } from '../VideoExportWindow';
import type { ReviewVideo } from '../ReviewVideoPanel';
import type { CaptionStyle } from '../../services/captionStyle';
import type { VideoMix } from '../../services/videoEdit';
import { useVideoSize } from './useVideoSize';

/**
 * Simple Mode's MP4: Pro's export window on the whole video (or the part
 * dubbed) with the dub,
 * no captions drawn on it (the SRT is its own download) and nothing added.
 */
export const SimpleVideoExport: React.FC<{
  video: ReviewVideo;
  dub: Blob | null;
  /** Keep background: makes the dub with its background under it, used in place of `dub`. */
  mixDub?: () => Promise<Blob>;
  audioReady: boolean;
  length: number;
  style: CaptionStyle;
  mix: VideoMix;
  name: string;
  /** Dub only part: the stretch the MP4 is cut to; null for the whole video. */
  trim?: { start: number; end: number } | null;
  onClose: () => void;
  onError: (err: unknown) => void;
}> = ({ video, dub, mixDub, audioReady, length, style, mix, name, trim = null, onClose, onError }) => {
  const videoSize = useVideoSize(video.url);
  // With the background, its mix is made once when the window opens; the window waits for it.
  const [mixed, setMixed] = useState<Blob | null>(null);
  useEffect(() => {
    if (!mixDub || !audioReady) return;
    let live = true;
    mixDub()
      .then((blob) => live && setMixed(blob))
      .catch((err) => live && onError(err));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mixDub ? 'mix' : '', audioReady, dub]);
  return (
    <VideoExportWindow
      onClose={onClose}
      loadVideo={async () => (await fetch(video.url)).blob()}
      videoName={video.name}
      insertLimit={length}
      dub={mixDub ? mixed : dub}
      audioReady={audioReady && (!mixDub || Boolean(mixed))}
      captions={[]}
      words={[]}
      style={style}
      trim={trim}
      length={length}
      videoSize={videoSize}
      defaultName={name}
      mix={mix}
      onError={onError}
    />
  );
};
