import React from 'react';
import { VideoExportWindow } from '../VideoExportWindow';
import type { ReviewVideo } from '../ReviewVideoPanel';
import type { CaptionStyle } from '../../services/captionStyle';
import type { VideoMix } from '../../services/videoEdit';
import { useVideoSize } from './useVideoSize';

/**
 * Simple Mode's MP4: Pro's export window on the whole video with the dub,
 * no captions drawn on it (the SRT is its own download) and nothing added.
 */
export const SimpleVideoExport: React.FC<{
  video: ReviewVideo;
  dub: Blob | null;
  audioReady: boolean;
  length: number;
  style: CaptionStyle;
  mix: VideoMix;
  name: string;
  onClose: () => void;
  onError: (err: unknown) => void;
}> = ({ video, dub, audioReady, length, style, mix, name, onClose, onError }) => {
  const videoSize = useVideoSize(video.url);
  return (
    <VideoExportWindow
      onClose={onClose}
      loadVideo={async () => (await fetch(video.url)).blob()}
      videoName={video.name}
      insertLimit={length}
      dub={dub}
      audioReady={audioReady}
      captions={[]}
      words={[]}
      style={style}
      trim={null}
      length={length}
      videoSize={videoSize}
      defaultName={name}
      mix={mix}
      onError={onError}
    />
  );
};
