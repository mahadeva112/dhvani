import React from 'react';
import { ClipboardPaste, Contrast, Copy, FileVideo, FolderOpen, RotateCcw } from 'lucide-react';
import { ChangedNote, InspectorCard } from './InspectorCard';
import { lookDef, type VideoLook } from '../services/videoLooks';
import { shiftMasks, stickMask } from '../services/clipMasks';
import { insertFrom, insertSpeed, keyBase, shiftKeys, videoInsertEnd, type MediaItem, type VideoInsert } from '../services/videoEdit';

/*
 * The Clip inspector's Effects and File tabs, and the bar under it (Copy and
 * Paste attributes, Reset all), as Resolve's Inspector has them. All of it
 * reads or changes the clip's own settings only: nothing new is drawn, so
 * the preview, the MP4 and DaVinci stay as they are.
 */

/** 62.5 -> "1:02.50" */
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(2).padStart(5, '0')}`;
const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** What Copy attributes takes from a clip: how it looks in the frame, and its fades. Not its speed, place or length. */
export type ClipAttributes = Pick<VideoInsert, 'transform' | 'crop' | 'opacity' | 'fadeIn' | 'fadeOut' | 'keys' | 'look' | 'mask' | 'masks'> & {
  /** Where the clip's keyframes' clock starts, less where the clip starts: so keyframes land as far into the clip they are pasted on. */
  keyLead: number;
};

export const copyClipAttributes = (clip: VideoInsert): ClipAttributes => ({
  transform: clip.transform,
  crop: clip.crop,
  opacity: clip.opacity,
  fadeIn: clip.fadeIn,
  fadeOut: clip.fadeOut,
  keys: clip.keys,
  look: clip.look,
  mask: clip.mask,
  masks: clip.masks,
  keyLead: keyBase(clip) - clip.start,
});

export const pasteClipAttributes = (clip: VideoInsert, from: ClipAttributes): VideoInsert => ({
  ...clip,
  transform: from.transform,
  crop: from.crop,
  opacity: from.opacity,
  fadeIn: from.fadeIn,
  fadeOut: from.fadeOut,
  look: from.look,
  // Each keyframe as far into this clip as it was into the one copied.
  keys: from.keys ? shiftKeys(from.keys, from.keyLead - (keyBase(clip) - clip.start)) : undefined,
  mask: from.mask,
  // The thing a mask was stuck to is not in this clip.
  masks: shiftMasks(from.masks, from.keyLead - (keyBase(clip) - clip.start))?.map((m) => (m.follow ? stickMask(m, undefined, clip.start - keyBase(clip)) : m)),
});

/** Reset all: as a clip starts (fitted, uncropped, fully seen, no fades or keyframes); its speed, place and transition stay. */
export const resetClipAttributes = (clip: VideoInsert): VideoInsert => ({ ...clip, transform: undefined, crop: undefined, opacity: undefined, fadeIn: undefined, fadeOut: undefined, keys: undefined, look: undefined, mask: undefined, masks: undefined });

export const clipIsPlain = (clip: VideoInsert) => !clip.transform && !clip.crop && (clip.opacity ?? 1) >= 0.999 && !clip.fadeIn && !clip.fadeOut && !clip.keys && !clip.look && !clip.mask && !clip.masks;

/** The bar under the Clip inspector. */
export const ClipAttributeBar: React.FC<{ clip: VideoInsert; copied: ClipAttributes | null; onCopy: () => void; onChange: (clip: VideoInsert) => void; locked: boolean; /** Settings that differ from how they start. */ changed?: number }> = ({
  changed = 0,
  clip,
  copied,
  onCopy,
  onChange,
  locked,
}) => {
  const button =
    'h-7 px-2 rounded-md text-[11.5px] text-slate-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-300 flex items-center gap-1.5 cursor-default';
  return (
    <div className="shrink-0 h-10 border-t border-edge flex items-center gap-0.5 px-2">
      <button type="button" onClick={onCopy} className={button} title="Copy attributes: its transform, crop, opacity, keyframes and fades">
        <Copy className="w-3.5 h-3.5" /> Copy
      </button>
      <button
        type="button"
        onClick={() => copied && onChange(pasteClipAttributes(clip, copied))}
        disabled={!copied || locked}
        className={button}
        title={copied ? 'Paste attributes: the copied transform, crop, opacity, keyframes and fades on this clip' : 'Copy a clip’s attributes first'}
      >
        <ClipboardPaste className="w-3.5 h-3.5" /> Paste
      </button>
      <span className="flex-1" />
      <ChangedNote count={changed} className="mr-1" />
      <button
        type="button"
        onClick={() => onChange(resetClipAttributes(clip))}
        disabled={clipIsPlain(clip) || locked}
        className={button}
        title="Reset all: fitted, uncropped, fully seen, no keyframes or fades. Its speed, place and transition stay."
      >
        <RotateCcw className="w-3.5 h-3.5" /> Reset all
      </button>
    </div>
  );
};

/** Effects: the looks over this clip's time (looks colour every track under them, from the Look lane). */
export const ClipLooksPanel: React.FC<{ clip: VideoInsert; limit: number; looks: VideoLook[]; onGo: (look: VideoLook) => void; onOpenLooks: () => void }> = ({ clip, limit, looks, onGo, onOpenLooks }) => {
  const end = videoInsertEnd(clip, limit);
  const over = looks.filter((l) => l.start < end && l.end > clip.start).sort((a, b) => a.start - b.start);
  return (
    <>
      <InspectorCard icon={Contrast} title="Looks over this clip" value={over.length ? String(over.length) : 'none'} foldable={false}>
        {over.length === 0 ? (
          <p className="text-[11.5px] text-slate-500">No look colours this clip. A look lies on the Look lane and colours every track under it.</p>
        ) : (
          over.map((l) => (
            <div key={l.id} className="flex items-center gap-2 text-[12px]">
              <span className="flex-1 min-w-0 truncate text-slate-200">
                {lookDef(l.look).label} · {Math.round(l.strength * 100)} %
              </span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {clock(l.start)} – {clock(l.end)}
              </span>
              <button type="button" onClick={() => onGo(l)} title="Go to this look and set it" className="h-6 px-2 rounded-md bg-white/5 hover:bg-white/10 text-[11px] text-violet-200 cursor-default">
                Set
              </button>
            </div>
          ))
        )}
        <button type="button" onClick={onOpenLooks} className="self-start h-7 px-2.5 rounded-md border border-edge text-[11.5px] text-slate-300 hover:text-white hover:bg-white/5 cursor-default">
          Open Color
        </button>
      </InspectorCard>
    </>
  );
};

/** File: what the clip plays, and how much of it. */
export const ClipFilePanel: React.FC<{ clip: VideoInsert; limit: number; media: MediaItem | null; onShowInMedia: () => void; onReplace: () => void; locked: boolean }> = ({
  clip,
  limit,
  media,
  onShowInMedia,
  onReplace,
  locked,
}) => {
  const from = insertFrom(clip);
  const used = (videoInsertEnd(clip, limit) - clip.start) * insertSpeed(clip);
  const rows: [string, string][] = [
    ['Name', clip.file.name],
    ['Kind', clip.file.type || 'Video'],
    ...(media?.width && media.height ? ([['Picture', `${media.width} × ${media.height}`]] as [string, string][]) : []),
    ['Size', megabytes(clip.file.size)],
    ['In the file', clock(clip.duration)],
    ['Used', clip.freeze ? `one frame at ${clock(from)}` : `${clock(from)} – ${clock(Math.min(clip.duration, from + used))}`],
  ];
  return (
    <InspectorCard icon={FileVideo} title="File" value={clip.file.name} foldable={false}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center gap-2 text-[12px] min-w-0">
          <span className="w-[84px] shrink-0 text-slate-400">{label}</span>
          <span className="flex-1 min-w-0 truncate font-mono text-[11.5px] text-slate-100" title={value}>
            {value}
          </span>
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        <button type="button" onClick={onShowInMedia} className="h-7 px-2.5 rounded-md bg-white/5 hover:bg-white/10 text-[11.5px] text-slate-200 flex items-center gap-1.5 cursor-default">
          <FolderOpen className="w-3.5 h-3.5" /> Show in Media
        </button>
        <button
          type="button"
          onClick={onReplace}
          disabled={locked}
          title="Another file plays in its place, keeping its length, look and fades"
          className="h-7 px-2.5 rounded-md bg-white/5 hover:bg-white/10 disabled:opacity-40 text-[11.5px] text-slate-200 flex items-center gap-1.5 cursor-default"
        >
          <FileVideo className="w-3.5 h-3.5" /> Replace…
        </button>
      </div>
    </InspectorCard>
  );
};

/**
 * The bar under the Inspector for a text or a caption (2026-12-19, docs/library-inspector-polish-mock.html),
 * as a clip's: Copy and Paste its look, how many settings differ from how they start, Reset all.
 */
export const AttributeBar: React.FC<{
  what: string;
  copyTip: string;
  onCopy: () => void;
  onPaste: (() => void) | null;
  onReset: (() => void) | null;
  resetTip: string;
  changed?: number;
}> = ({ what, copyTip, onCopy, onPaste, onReset, resetTip, changed = 0 }) => {
  const button =
    'h-7 px-2 rounded-md text-[11.5px] text-slate-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-300 flex items-center gap-1.5 cursor-default';
  return (
    <div className="shrink-0 h-10 border-t border-edge flex items-center gap-0.5 px-2">
      <button type="button" onClick={onCopy} className={button} title={copyTip}>
        <Copy className="w-3.5 h-3.5" /> Copy
      </button>
      <button type="button" onClick={onPaste ?? undefined} disabled={!onPaste} className={button} title={onPaste ? `Paste the copied look on this ${what}` : `Copy a ${what}’s look first`}>
        <ClipboardPaste className="w-3.5 h-3.5" /> Paste
      </button>
      <span className="flex-1" />
      <ChangedNote count={changed} className="mr-1" />
      <button type="button" onClick={onReset ?? undefined} disabled={!onReset} className={button} title={resetTip}>
        <RotateCcw className="w-3.5 h-3.5" /> Reset all
      </button>
    </div>
  );
};
