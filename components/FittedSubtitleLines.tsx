import React, { useLayoutEffect, useRef } from 'react';

/** Shows the cue's line breaks at any width, including in a narrow list cell. */
export function FittedSubtitleLines({ lines, className = '', pictureAspect }: {
  lines: readonly string[];
  className?: string;
  pictureAspect?: number;
}) {
  const textRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const text = textRef.current;
    const box = text?.parentElement;
    if (!text || !box) return;

    const fit = () => {
      const room = box.clientWidth * (pictureAspect ? 0.9 : 1);
      const width = text.offsetWidth;
      text.style.setProperty('--subtitle-fit', String(width > room ? room / width : 1));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(text);
    observer.observe(box);
    return () => observer.disconnect();
  }, [pictureAspect]);

  return (
    <span
      ref={textRef}
      className={`block w-max whitespace-nowrap ${pictureAspect ? 'origin-bottom [scale:var(--subtitle-fit,1)]' : ''} ${className}`}
      style={pictureAspect ? {
        fontSize: `max(10px, min(calc(0.036 * min(100cqh, 100cqw / ${pictureAspect})), calc(0.05 * min(100cqw, ${pictureAspect * 100}cqh))))`,
      } : undefined}
    >
      {lines.map((line, i) => (
        <span key={i} className={`block ${pictureAspect ? '' : 'origin-left [scale:var(--subtitle-fit,1)]'}`}>{line}</span>
      ))}
    </span>
  );
}
