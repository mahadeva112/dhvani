import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Gauge, Layers, Replace, ReplaceAll } from 'lucide-react';
import { draggedMedia } from '../services/timelineMedia';
import type { MediaItem } from '../services/videoEdit';
import type { PlaceMode } from './SourceViewer';

/*
 * A clip dragged from the Media bin over the Viewer: Resolve's edit overlay.
 * Each row puts it on the timeline its own way; the timeline shows where it
 * would go while the pointer is on the row.
 */
const WAYS: { mode: PlaceMode; name: string; key: string; icon: typeof Layers; what: string }[] = [
  { mode: 'insert', name: 'Insert', key: 'F9', icon: ArrowDownToLine, what: 'at the playhead, the rest moves later' },
  { mode: 'overwrite', name: 'Overwrite', key: 'F10', icon: Replace, what: 'at the playhead, over what is there' },
  { mode: 'replace', name: 'Replace', key: 'F11', icon: ReplaceAll, what: 'the picked clip, same place and length' },
  { mode: 'fit', name: 'Fit to Fill', key: 'Shift F11', icon: Gauge, what: 'its speed set to fill the gap' },
  { mode: 'top', name: 'Place on top', key: 'F12', icon: Layers, what: 'on the first track with room' },
];

export const ViewerDrop: React.FC<{
  onPlace: (mode: PlaceMode, item: MediaItem) => void;
  onPreview: (mode: PlaceMode | null, item: MediaItem | null) => void;
}> = ({ onPlace, onPreview }) => {
  const [item, setItem] = useState<MediaItem | null>(null);
  const [hot, setHot] = useState<PlaceMode | null>(null);
  const tell = useRef(onPreview);
  tell.current = onPreview;
  useEffect(() => {
    // The bin says what is dragged as its own dragstart ends, so it is read a moment later.
    const start = () => window.setTimeout(() => setItem(draggedMedia.current?.kind === 'video' ? draggedMedia.current : null));
    const end = () => {
      setItem(null);
      setHot(null);
      tell.current(null, null);
    };
    window.addEventListener('dragstart', start);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragstart', start);
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, []);
  if (!item) return null;
  const over = (mode: PlaceMode | null) => {
    if (mode === hot) return;
    setHot(mode);
    onPreview(mode, item);
  };
  return (
    <div
      data-viewer-drop=""
      className="absolute inset-y-0 right-0 z-40 w-[min(250px,52%)] flex flex-col gap-1 p-2 bg-[#0b0c0d]/90"
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) over(null);
      }}
    >
      {WAYS.map(({ mode, name, key, icon: Icon, what }) => (
        <div
          key={mode}
          data-way={mode}
          title={what}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
            over(mode);
          }}
          onDrop={(e) => {
            e.preventDefault();
            const dropped = item;
            onPlace(mode, dropped);
          }}
          className={`flex-1 min-h-0 flex items-center gap-2 px-2.5 rounded-md border text-[12px] whitespace-nowrap overflow-hidden ${hot === mode ? 'bg-[#5866e0] border-indigo-300 text-white' : 'bg-[#17181b] border-[#33353d] text-slate-200'}`}
        >
          <Icon className="w-4 h-4 shrink-0" />
          <span className="font-medium">{name}</span>
          <kbd className={`ml-auto font-mono text-[10.5px] ${hot === mode ? 'text-white/80' : 'text-slate-500'}`}>{key}</kbd>
        </div>
      ))}
    </div>
  );
};
