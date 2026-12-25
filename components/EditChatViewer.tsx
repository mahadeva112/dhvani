import React, { useRef, useState } from 'react';
import { beforeOf, clipOf, cleanMark, type Mark, type PictureDraft } from '../services/editChat';
import type { VideoInsert } from '../services/videoEdit';

/*
 * What Video edit's Chat puts on the Viewer: the place marked by hand, and a
 * picture before and after its last change, either side of a line.
 */

/** A place dragged on the frame. While `marking`, the picture takes no other clicks. */
export const MarkPlace: React.FC<{ aspect: number; mark: Mark | null; marking: boolean; onMark: (mark: Mark | null) => void; onEnd: () => void }> = ({ aspect, mark, marking, onMark, onEnd }) => {
  const from = useRef<{ x: number; y: number } | null>(null);
  const [draw, setDraw] = useState<Mark | null>(null);
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };
  const shown = draw ?? mark;
  if (!marking && !mark) return null;
  return (
    // A box of the picture's own shape: a share of it is a share of the picture, whatever is round it.
    <div className="absolute inset-0 z-20 grid place-items-center [container-type:size] pointer-events-none">
    <div
      data-chat-mark=""
      className={`relative overflow-hidden ${marking ? 'cursor-crosshair touch-none pointer-events-auto' : ''}`}
      style={{ width: `min(100cqw, ${aspect * 100}cqh)`, aspectRatio: String(aspect) }}
      onPointerDown={(e) => {
        if (!marking || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = at(e);
      }}
      onPointerMove={(e) => from.current && setDraw(cleanMark(from.current, at(e)))}
      onPointerUp={(e) => {
        if (!from.current) return;
        const made = cleanMark(from.current, at(e));
        from.current = null;
        setDraw(null);
        // A click without a drag marks nothing, and the marking goes on.
        if (!made) return;
        onMark(made);
        onEnd();
      }}
      onPointerCancel={() => {
        from.current = null;
        setDraw(null);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {shown && (
        <span
          className="absolute rounded-[3px] border-2 border-dashed border-amber-300 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]"
          style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` }}
        />
      )}
    </div>
    </div>
  );
};

/** The picture as it was, left of a line that is dragged; the draft itself shows to the right of it. */
export const ChatCompare: React.FC<{ d: PictureDraft; limit: number; draw: (clip: VideoInsert) => React.ReactNode }> = ({ d, limit, draw }) => {
  const [x, setX] = useState(0.5);
  const box = useRef<HTMLDivElement>(null);
  const before = beforeOf(d);
  if (!before) return null;
  const to = (clientX: number) => {
    const b = box.current?.getBoundingClientRect();
    if (b) setX(Math.min(1, Math.max(0, (clientX - b.left) / b.width)));
  };
  return (
    <div ref={box} data-chat-compare="" className="absolute inset-0 z-10 pointer-events-none">
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${(1 - x) * 100}% 0 0)` }}>
        {draw({ ...clipOf(d, limit), id: `${d.id}-before`, file: before })}
      </div>
      <span className="absolute left-2 bottom-2 px-1.5 h-5 leading-5 rounded-[3px] bg-black/60 text-[10px] text-white" style={{ opacity: x > 0.12 ? 1 : 0 }}>
        Before
      </span>
      <span className="absolute right-2 bottom-2 px-1.5 h-5 leading-5 rounded-[3px] bg-black/60 text-[10px] text-white" style={{ opacity: x < 0.88 ? 1 : 0 }}>
        After
      </span>
      <div
        role="slider"
        aria-label="Before and after"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(x * 100)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && to(e.clientX)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          e.stopPropagation();
          setX((v) => Math.min(1, Math.max(0, v + (e.key === 'ArrowRight' ? 0.05 : -0.05))));
        }}
        className="absolute inset-y-0 w-6 -ml-3 cursor-ew-resize pointer-events-auto touch-none outline-none group"
        style={{ left: `${x * 100}%` }}
      >
        <span className="absolute inset-y-0 left-1/2 -ml-px w-0.5 bg-white shadow-[0_0_3px_rgba(0,0,0,.8)] group-focus-visible:bg-indigo-300" />
        <span className="absolute left-1/2 top-1/2 w-5 h-5 -ml-2.5 -mt-2.5 rounded-full bg-white shadow-md" />
      </div>
    </div>
  );
};
