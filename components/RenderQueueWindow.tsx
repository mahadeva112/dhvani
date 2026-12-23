import React from 'react';
import { ArrowDown, ArrowUp, Check, Film, FolderOpen, Play, RotateCcw, Square, TriangleAlert, X } from 'lucide-react';
import { ExportPage } from './ExportNav';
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
      <span className="flex flex-col gap-1.5 text-[12px] text-slate-300">
        <span className="flex gap-2">
          <span className="truncate">{PHASE[item.phase ?? ''] ?? 'Opening the project'}</span>
          <span className="ml-auto font-mono tabular-nums">{Math.round((item.share ?? 0) * 100)} %</span>
        </span>
        <span className="xw-track">
          <i style={{ width: `${Math.round((item.share ?? 0) * 100)}%` }} />
        </span>
      </span>
    );
  if (item.state === 'done')
    return (
      <span className="flex items-center gap-1.5 text-[12px] text-emerald-300">
        <Check className="w-3.5 h-3.5 shrink-0" /> Made{item.bytes ? ` · ${megabytes(item.bytes)}` : ''}
      </span>
    );
  if (item.state === 'failed')
    return (
      <span className="flex items-start gap-1.5 text-[12px] text-rose-300" title={item.error}>
        <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" /> <span className="line-clamp-2">{item.error || 'Not made'}</span>
      </span>
    );
  if (item.state === 'stopped') return <span className="text-[12px] text-amber-300">Stopped</span>;
  return <span className="text-[12px] text-slate-500">Waiting</span>;
};

export const RenderQueueWindow: React.FC<{
  onRenderAll: () => void;
  onStop: () => void;
  onError: (err: unknown) => void;
}> = ({ onRenderAll, onStop, onError }) => {
  const { items, running } = useRenderQueue();
  const left = queueLeft(items);
  const finished = items.some((i) => i.state === 'done' || i.state === 'failed' || i.state === 'stopped');
  const failed = items.some((i) => i.state === 'failed' || i.state === 'stopped');
  return (
    <ExportPage
      kind="queue"
      footer={
        <>
          {finished && !running && (
            <button type="button" onClick={clearFinished} className="xw-b" title="Take the made, failed and stopped ones off the list">
              Clear finished
            </button>
          )}
          {failed && !running && (
            <button type="button" onClick={retryFailed} className="xw-b">
              <RotateCcw className="w-4 h-4" /> Try failed again
            </button>
          )}
          <span className="xw-quiet xw-hide" title="Each project opens in turn and its Video edit makes the file, as Export does. Closing Dhvani while it runs asks first.">
            {running ? `Making ${left} video${left === 1 ? '' : 's'}, one after another` : 'Nothing already there is replaced.'}
          </span>
          <span className="flex-1" />
          {running ? (
            <button type="button" onClick={onStop} className="xw-b" title="Stops the one being made; the rest keep waiting">
              <Square className="w-4 h-4" /> Stop
            </button>
          ) : (
            <button type="button" onClick={onRenderAll} disabled={left === 0} className="xw-b main" title="Makes every waiting video, one after another; each project opens in turn">
              <Play className="w-4 h-4" /> Render all{left > 0 ? ` (${left})` : ''}
            </button>
          )}
        </>
      }
    >
      <div className="xw-one min-h-[200px]">
        {items.length === 0 ? (
          <p className="text-[13px] text-slate-400 leading-relaxed max-w-[36rem]">
            Nothing waiting. In Video, pick a preset and press <b className="font-semibold text-slate-200">Add to queue</b>; do the same in other projects or with other presets, then Render all here.
          </p>
        ) : (
          <ul className="xw-box">
            {items.map((item, n) => {
              const file = item.path ?? `${item.folder || 'Documents\\DHVANI\\Videos'}\\${item.name}.${codecExt(item.settings.codec)}`;
              return (
                <li key={item.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)_13rem_84px] items-center gap-3.5 pl-3 pr-2 py-2.5">
                  <span className="w-10 h-8 rounded-lg bg-white/7 grid place-items-center text-slate-400" aria-hidden="true">
                    <Film className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-100">{item.project}</span>
                    <span className="block truncate text-[12px] text-slate-500" title={file}>
                      {item.presetName} · {file.split(/[\\/]/).pop()} · {describeSettings(item.settings)}
                    </span>
                  </span>
                  <StateCell item={item} />
                  <span className="flex items-center justify-end">
                    {item.state === 'done' && item.path ? (
                      <button type="button" onClick={() => revealExportedVideo(item.path!).catch(onError)} className="xw-i" title="Show in folder" aria-label="Show in folder">
                        <FolderOpen className="w-4 h-4" />
                      </button>
                    ) : (
                      <>
                        <button type="button" onClick={() => moveInQueue(item.id, -1)} disabled={n === 0 || item.state === 'running'} className="xw-i" title="Earlier" aria-label="Move earlier">
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => moveInQueue(item.id, 1)} disabled={n === items.length - 1 || item.state === 'running'} className="xw-i" title="Later" aria-label="Move later">
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    <button type="button" onClick={() => removeFromQueue(item.id)} disabled={item.state === 'running'} className="xw-i" title="Take off the list (a made file stays where it is)" aria-label="Take off the list">
                      <X className="w-4 h-4" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ExportPage>
  );
};
