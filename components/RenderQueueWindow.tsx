import React from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Check, FolderOpen, ListVideo, Loader2, Play, RotateCcw, Square, TriangleAlert, X } from 'lucide-react';
import { useExportSide } from './ExportNav';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { clearFinished, moveInQueue, queueLeft, removeFromQueue, retryFailed, useRenderQueue, type QueueItem } from '../services/renderQueue';
import { codecExt, describeSettings } from '../services/exportPresets';
import { revealExportedVideo } from '../services/videoExport';

/*
 * The render queue's window (pack 3, 2026-12-17): every video waiting to be
 * made, from any project, in its preset. Render all makes them one after
 * another (App.tsx opens each project and its Video edit export); Stop ends
 * the one being made and leaves the rest waiting.
 */

const PHASE: Record<string, string> = { captions: 'Drawing the captions', upload: 'Reading the video and the dub', encode: 'Making the file' };

const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`);

const StateCell: React.FC<{ item: QueueItem }> = ({ item }) => {
  if (item.state === 'running')
    return (
      <span className="flex items-center gap-2 text-[11.5px] text-violet-200">
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        <span className="truncate">{PHASE[item.phase ?? ''] ?? 'Opening the project'}</span>
        <span className="ml-auto font-mono tabular-nums">{Math.round((item.share ?? 0) * 100)} %</span>
      </span>
    );
  if (item.state === 'done')
    return (
      <span className="flex items-center gap-1.5 text-[11.5px] text-emerald-300">
        <Check className="w-3.5 h-3.5 shrink-0" /> Made{item.bytes ? ` · ${megabytes(item.bytes)}` : ''}
      </span>
    );
  if (item.state === 'failed')
    return (
      <span className="flex items-start gap-1.5 text-[11.5px] text-rose-300" title={item.error}>
        <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" /> <span className="line-clamp-2">{item.error || 'Not made'}</span>
      </span>
    );
  if (item.state === 'stopped') return <span className="text-[11.5px] text-amber-300">Stopped</span>;
  return <span className="text-[11.5px] text-slate-500">Waiting</span>;
};

export const RenderQueueWindow: React.FC<{
  onClose: () => void;
  onRenderAll: () => void;
  onStop: () => void;
  onError: (err: unknown) => void;
}> = ({ onClose, onRenderAll, onStop, onError }) => {
  const { items, running } = useRenderQueue();
  const side = useExportSide('queue');
  const left = queueLeft(items);
  const finished = items.some((i) => i.state === 'done' || i.state === 'failed' || i.state === 'stopped');
  const failed = items.some((i) => i.state === 'failed' || i.state === 'stopped');
  const iconBtn = 'w-6 h-6 rounded-md flex items-center justify-center text-slate-500 hover:text-white hover:bg-white/10 disabled:opacity-30 cursor-default';
  return createPortal(
    <ToolWindow
      side={side}
      onClose={onClose}
      title="Render queue"
      subtitle={running ? `Making ${left} video${left === 1 ? '' : 's'}, one after another` : left > 0 ? `${left} video${left === 1 ? '' : 's'} waiting` : 'Videos to make later, from any project'}
      icon={ListVideo}
      tone="violet"
      widthClassName="max-w-[46rem]"
      layerClassName="z-[60]"
      footer={
        <>
          {finished && !running && (
            <button type="button" onClick={clearFinished} className={toolSecondaryButton} title="Take the made, failed and stopped ones off the list">
              Clear finished
            </button>
          )}
          {failed && !running && (
            <button type="button" onClick={retryFailed} className={toolSecondaryButton}>
              <RotateCcw className="w-4 h-4" /> Try failed again
            </button>
          )}
          {running ? (
            <button type="button" onClick={onStop} className={toolSecondaryButton} title="Stops the one being made; the rest keep waiting">
              <Square className="w-4 h-4" /> Stop
            </button>
          ) : (
            <button type="button" onClick={onRenderAll} disabled={left === 0} className={toolPrimaryButton} title="Makes every waiting video, one after another; each project opens in turn">
              <Play className="w-4 h-4" /> Render all{left > 0 ? ` (${left})` : ''}
            </button>
          )}
        </>
      }
    >
      <div className="px-5 py-4 flex flex-col gap-3">
        {items.length === 0 ? (
          <p className="text-[12.5px] text-slate-400 leading-relaxed">
            Nothing waiting. In a project’s Video edit, open Export, pick a preset and press <b className="text-slate-200">Add to queue</b>; do the same in other projects or with other presets, then Render all here.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-edge rounded-xl border border-edge overflow-hidden">
            {items.map((item, n) => (
              <li key={item.id} className={`grid grid-cols-[minmax(0,1fr)_12rem_auto] items-center gap-3 px-3 py-2.5 ${item.state === 'running' ? 'bg-violet-500/[0.07]' : 'bg-slate-950/40'}`}>
                <span className="min-w-0 flex flex-col gap-0.5">
                  <span className="text-[12.5px] text-slate-100 truncate">
                    {item.project} <span className="text-slate-500">·</span> <span className="text-violet-200">{item.presetName}</span>
                  </span>
                  <span className="text-[11px] text-slate-500 truncate" title={item.path ?? `${item.folder || 'Documents\\DHVANI\\Videos'}\\${item.name}.${codecExt(item.settings.codec)}`}>
                    {item.path ?? `${item.name}.${codecExt(item.settings.codec)}`} · {describeSettings(item.settings)}
                  </span>
                </span>
                <StateCell item={item} />
                <span className="flex items-center gap-0.5">
                  {item.state === 'done' && item.path ? (
                    <button type="button" onClick={() => revealExportedVideo(item.path!).catch(onError)} className={iconBtn} title="Show in folder" aria-label="Show in folder">
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <>
                      <button type="button" onClick={() => moveInQueue(item.id, -1)} disabled={n === 0 || item.state === 'running'} className={iconBtn} title="Earlier" aria-label="Move earlier">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => moveInQueue(item.id, 1)} disabled={n === items.length - 1 || item.state === 'running'} className={iconBtn} title="Later" aria-label="Move later">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => removeFromQueue(item.id)} disabled={item.state === 'running'} className={iconBtn} title="Take off the list (a made file stays where it is)" aria-label="Take off the list">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11.5px] text-slate-500">
          Each project opens in turn and its Video edit makes the file, as Export does; nothing already there is replaced. Closing Dhvani while it runs asks first.
        </p>
      </div>
    </ToolWindow>,
    document.getElementById('root') ?? document.body
  );
};
