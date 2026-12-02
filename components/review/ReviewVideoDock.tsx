import React from 'react';
import { Film, RefreshCw, X } from 'lucide-react';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from '../ReviewVideoPanel';

/**
 * Review's video, docked to the right of the line list: the silent picture on
 * the original's clock, so the lines can be read against it while they play.
 * The picture is always whole, with black bars where its shape differs.
 */
export const ReviewVideoDock: React.FC<
  ReviewClock & {
    video: ReviewVideo;
    /** Puts it away; Show video in the player brings it back. */
    onHide: () => void;
    /** Picks another video file in its place. */
    onReplace: () => void;
  }
> = ({ video, onHide, onReplace, ...clock }) => (
  <aside aria-label="Video" className="flex flex-col min-h-[16rem] lg:min-h-0 bg-black border border-edge rounded-2xl overflow-hidden">
    <div className="flex items-center gap-1.5 h-9 px-2.5 bg-slate-900/90 border-b border-edge shrink-0">
      <Film className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-[12px] text-slate-400" title={video.name}>
        {video.name}
      </span>
      <button
        type="button"
        onClick={onReplace}
        className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
        aria-label="Replace the video"
        title={video.fromUpload ? 'Show another video in place of the one you uploaded' : 'Replace the video'}
      >
        <RefreshCw className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onHide}
        className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
        aria-label="Hide the video"
        title="Hide the video (Show video, by the play button, brings it back)"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
    <ReviewPicture video={video} {...clock} className="flex-1 min-h-0" />
  </aside>
);
