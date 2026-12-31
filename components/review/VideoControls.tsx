import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat1,
  Maximize,
  Volume2,
  VolumeX,
  Captions,
  MoveHorizontal,
  Ellipsis,
  type LucideIcon,
} from 'lucide-react';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from '../ReviewVideoPanel';
import { useLiveFrame } from '../useLiveTime';
import type { ReviewDockLine } from './ReviewVideoDock';
import { reportError } from '../../services/errorPopup';
import { LINE_ROOM, PLAYER_MIN, playerWidth } from './playerWidth';
import './VideoControls.css';

type Props = ReviewClock & {
  video: ReviewVideo;
  duration: number;
  line: ReviewDockLine | null;
  inside: boolean;
  compact: boolean;
  loop: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onReplay: () => void;
  onLoopChange: (value: boolean) => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onReviewMute?: (value: boolean) => void;
  onPlaybackRateChange?: (rate: number) => void;
  track?: { dub: boolean; onChange: (dub: boolean) => void } | null;
  onHide?: () => void;
  onReplace?: () => void;
};
const rates = [0.75, 1, 1.25, 1.5, 2];
const fmt = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

// The picture follows the app's source clock. All transport actions go back through
// the wizard so a retimed dub and the original keep their respective positions.
export function VideoControls(p: Props) {
  const { line, onReviewMute } = p;
  const [cc, setCaptions] = useState(p.compact ? 1 : 2);
  const [muted, setMuted] = useState(false);
  const [menu, showMenu] = useState(false);
  const box = useRef<HTMLElement>(null);
  const [hidden, hide] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const progress = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const touch = useRef(false);
  const scrubbing = useRef(false);
  const reveal = React.useCallback(() => {
    window.clearTimeout(timer.current);
    hide(false);
    if (p.isPlaying && !menu)
      timer.current = window.setTimeout(() => {
        if (!drag.current && !scrubbing.current && !box.current?.querySelector(':focus-visible')) hide(true);
      }, 2100);
  }, [p.isPlaying, menu]);
  useEffect(() => {
    reveal();
    return () => window.clearTimeout(timer.current);
  }, [reveal]);
  useEffect(() => () => onReviewMute?.(false), [onReviewMute]);
  useLiveFrame(p.currentTime, p.isPlaying, p.getLiveTime, (t) => {
    const el = progress.current;
    if (!el || scrubbing.current) return;
    el.value = String(t);
    el.style.setProperty('--elapsed', Math.min(100, (100 * t) / p.duration) + '%');
  });
  /** The picture's width over its height: 16:9, as most are, until the file says, so the column need not change when it does. */
  const [aspect, setAspect] = useState<number | null>(16 / 9);
  const linesOff = cc === 0;
  // Beside the script, the column is as wide as the picture is at its full height.
  useLayoutEffect(() => {
    const player = box.current;
    const grid = player?.closest<HTMLElement>('[data-player-grid]');
    if (p.compact || !aspect || !player || !grid) return;
    const fit = () => {
      // Full screen has a size of its own; the column keeps the one it had.
      if (document.fullscreenElement === player) return;
      const { width, max } = playerWidth({
        aspect,
        height: player.clientHeight,
        room: grid.clientWidth,
        lineRoom: linesOff ? 0 : LINE_ROOM,
      });
      grid.style.setProperty('--review-fit', width + 'px');
      grid.style.setProperty('--review-max', max + 'px');
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(player);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [p.compact, aspect, linesOff]);
  function resize(w?: number) {
    const grid = box.current?.closest<HTMLElement>('[data-player-grid]');
    const key = p.compact ? '--transcript-width' : '--review-width';
    if (!grid) return;
    if (w === undefined) {
      grid.style.removeProperty(key);
      return;
    }
    const max = p.compact
      ? Math.min(480, innerWidth - 780)
      : parseFloat(grid.style.getPropertyValue('--review-max')) || innerWidth * 0.56;
    grid.style.setProperty(key, Math.round(Math.max(p.compact ? 224 : PLAYER_MIN, Math.min(w, max))) + 'px');
  }
  const btn = (label: string, Icon: LucideIcon, fn: () => void, cls = '') => (
    <button type="button" title={label} aria-label={label} onClick={fn} className={cls}>
      <Icon size={17} />
    </button>
  );
  return (
    <section
      ref={box}
      aria-label="Video"
      onKeyDownCapture={(e) => {
        if (e.key === 'Escape') showMenu(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          showMenu(false);
          reveal();
        }
      }}
      className={
        'review-video-player ' +
        (p.compact ? 'small ' : linesOff ? 'beside no-line ' : 'beside ') +
        (hidden && p.isPlaying ? 'quiet ' : '')
      }
      style={{ '--video-shape': aspect ?? undefined, '--line-room': LINE_ROOM + 'px' } as React.CSSProperties}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') reveal();
      }}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') reveal();
      }}
      onPointerDown={(e) => {
        touch.current = e.pointerType !== 'mouse' && hidden;
        reveal();
      }}
      onPointerUp={reveal}
      onFocus={reveal}
      onKeyDown={reveal}
    >
      <div className="film-frame">
        <div
          className="live-screen"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (menu) showMenu(false);
            else if (!touch.current) p.onTogglePlay();
            touch.current = false;
          }}
        >
          <ReviewPicture
            video={p.video}
            currentTime={p.currentTime}
            playbackRate={p.playbackRate}
            getLiveTime={p.getLiveTime}
            isPlaying={p.isPlaying}
            onAspect={setAspect}
            className="w-full h-full"
          />
        </div>
        <div className="shade" />

        <div className="float-top">
          <div className="clock">
            {fmt(p.currentTime)} <em>/ {fmt(p.duration)}</em>
          </div>
          <button
            type="button"
            className="grip"
            aria-label="Resize player"
            title="Drag horizontally to resize · Double-click to reset"
            onDoubleClick={() => resize()}
            onKeyDown={(e) => {
              if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                e.stopPropagation();
                resize(box.current!.offsetWidth + (e.key === 'ArrowRight' ? 24 : -24));
              }
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, w: box.current!.offsetWidth };
            }}
            onPointerMove={(e) => {
              if (drag.current) resize(drag.current.w + (e.clientX - drag.current.x) * (p.compact ? 1 : -1));
            }}
            onLostPointerCapture={() => {
              drag.current = null;
              reveal();
            }}
          >
            <MoveHorizontal size={16} />
          </button>
          <div className="options">
            {p.onPlaybackRateChange && (
              <button
                type="button"
                title="Playback speed"
                onClick={() => p.onPlaybackRateChange?.(rates[(rates.indexOf(p.playbackRate) + 1) % rates.length])}
              >
                {p.playbackRate}×
              </button>
            )}
            {btn('Repeat cue', Repeat1, () => p.onLoopChange(!p.loop), p.loop ? 'lit' : '')}
            {btn(
              p.compact ? 'Toggle captions' : 'Script · Both / Translation / Off',
              Captions,
              () => setCaptions(cc ? cc - 1 : p.compact ? 1 : 2),
              cc ? 'lit' : '',
            )}
          </div>
        </div>
        <div className="live-actions">
          <div>
            {onReviewMute &&
              btn(muted ? 'Unmute audio' : 'Mute audio', muted ? VolumeX : Volume2, () => {
                setMuted(!muted);
                onReviewMute(!muted);
              })}
          </div>
          <div>
            {btn('Previous cue', SkipBack, p.onPrevious)}
            {btn('Play or pause', p.isPlaying ? Pause : Play, p.onTogglePlay, 'live-play')}
            {btn('Next cue', SkipForward, p.onNext)}
          </div>
          <div>
            {btn('Player options', Ellipsis, () => showMenu(!menu))}
            {btn('Full screen', Maximize, () => {
              void (document.fullscreenElement ? document.exitFullscreen() : box.current!.requestFullscreen()).catch(
                (error) =>
                  reportError(error, {
                    title: 'Could not switch full screen',
                    safe: 'The video can still play in the panel.',
                  }),
              );
            })}
          </div>
        </div>
        <input
          className="seek"
          aria-label="Seek"
          ref={progress}
          type="range"
          min="0"
          step=".01"
          max={p.duration}
          defaultValue={p.currentTime}
          onPointerDown={() => {
            scrubbing.current = true;
          }}
          onPointerUp={() => {
            scrubbing.current = false;
            reveal();
          }}
          onPointerCancel={() => {
            scrubbing.current = false;
          }}
          onLostPointerCapture={() => {
            scrubbing.current = false;
          }}
          onInput={(e) => {
            reveal();
            const t = e.currentTarget.valueAsNumber;
            e.currentTarget.style.setProperty('--elapsed', (100 * t) / p.duration + '%');
            p.onSeek(t);
          }}
        />
        {menu && (
          <div className="player-options" onClick={() => showMenu(false)}>
            {p.track && (
              <button type="button" onClick={() => p.track?.onChange(!p.track.dub)}>
                {p.track.dub ? 'Hear original' : 'Hear dub'}
              </button>
            )}
            {line && (
              <button type="button" onClick={p.onReplay}>
                Replay line
              </button>
            )}
            {p.onReplace && (
              <button type="button" onClick={p.onReplace}>
                Replace video
              </button>
            )}
            {p.onHide && (
              <button type="button" onClick={p.onHide}>
                Hide video
              </button>
            )}
          </div>
        )}
      </div>
      {cc > 0 && line && (
        <div key={line.id} className="live-sub" aria-live="polite">
          <div className="said" style={{ opacity: p.inside ? 1 : 0.65 }}>
            <span>{line.text || '—'}</span>
            {cc === 2 && line.source && <small>{line.source}</small>}
          </div>
        </div>
      )}
    </section>
  );
}
