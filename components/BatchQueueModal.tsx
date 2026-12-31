import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FlowArrow } from './FlowArrow';
import {
  X,
  FileAudio,
  Film,
  Trash2,
  Plus,
  Check,
  AlertCircle,
  Download,
  Loader2,
  Upload,
  FolderOpen,
  Pencil,
  FileDown,
  FileUp,
  Minimize2,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
} from 'lucide-react';
import { BatchJob } from '../types';
import { jobStage, projectName, projectWhen, StageKind } from '../services/projects';
import { projectsByDate } from '../services/projectOrder';
import { ProjectNameField } from './ProjectNameField';
import { PROJECT_FILE_EXTENSION } from '../services/projectArchive';
import JSZip from 'jszip';
import { audioBufferToWav, audioFileExtension } from '../services/audioService';
import { decodedBuffer } from '../services/waveform';
import { generateSrtContent, DEFAULT_SRT_OPTIONS } from '../services/srtService';
import { PageScrollLock } from './usePageScrollLock';
import { formatBytes, isVideoFile } from '../services/smallerVideo';
import { StableLabel } from './StableLabel';

/** A project's video at least this big gets a Make video smaller button. */
const SHRINK_BUTTON_BYTES = 200 * 1024 * 1024;

/** 125 -> "2:05", 3725 -> "1:02:05" */
const formatLength = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

const pill = 'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap';

interface BatchQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  queue: BatchJob[];
  activeJobId: string | null;
  onSelectJob: (id: string) => void;
  onRemoveJob: (id: string) => void;
  onRenameJob: (id: string, name: string) => void;
  /** Saves a project as a .dhvani file: its media, edits and takes; `light` leaves out the original and the takes not playing. */
  onExportJob?: (id: string, options?: { light?: boolean }) => Promise<void>;
  /** Opens the window that makes a project's video smaller (only the picture; the sound is kept as it is). */
  onMakeSmaller?: (id: string) => void;
  /** Opens a .dhvani file or a Dhvani JSON as a new project. */
  onImportProject?: (file: File) => Promise<void>;
  onClearQueue: () => void;
  /** Starts a new project beside these; shown while one is open. */
  onNewDub?: () => void;
  onAddFiles: (files: FileList | File[]) => void;
  onProcessJob?: (job: BatchJob) => void;
  isProcessing?: boolean;
}

export const BatchQueueModal: React.FC<BatchQueueModalProps> = ({
  isOpen,
  onClose,
  queue,
  activeJobId,
  onSelectJob,
  onRemoveJob,
  onRenameJob,
  onExportJob,
  onMakeSmaller,
  onImportProject,
  onClearQueue,
  onNewDub,
  onAddFiles,
  onProcessJob,
  isProcessing = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  // Deleting loses a project's file, translation and dub, so both deletions ask first.
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  // Packing a project with its video takes a moment; its row shows it.
  const [exportingId, setExportingId] = useState<string | null>(null);
  // Export asks which file first: the whole project, or Light (no original).
  const [exportChoiceId, setExportChoiceId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  // The newest is on top each time the window opens; the other way round lasts until it closes.
  const [order, setOrder] = useState<'newest' | 'oldest'>('newest');
  useEffect(() => {
    if (!isOpen) setOrder('newest');
  }, [isOpen]);
  const listed = useMemo(() => projectsByDate(queue, order), [queue, order]);

  const completedJobs = queue.filter((j) => jobStage(j).kind === 'dubbed');

  const handleBatchExportZip = async () => {
    if (completedJobs.length === 0) return;

    setIsExporting(true);
    setExportMessage('Preparing files…');

    try {
      const zip = new JSZip();
      
      const manifest: any = {
        exportedAt: new Date().toISOString(),
        totalJobs: completedJobs.length,
        jobs: []
      };

      const usedNames = new Set<string>();
      for (const job of completedJobs) {
        const rawFileName = job.file?.name || `job_${job.id}`;
        // One folder per project, named as the project is; two of the same name get a number.
        const baseName = projectName(job).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim() || `job_${job.id}`;
        let safeBaseName = baseName;
        for (let n = 2; usedNames.has(safeBaseName.toLowerCase()); n++) safeBaseName = `${baseName} (${n})`;
        usedNames.add(safeBaseName.toLowerCase());
        
        const jobFolder = zip.folder(safeBaseName) || zip;
        
        // 1. Generate & Add Subtitles (.srt)
        const srtContent = generateSrtContent(job.segments, DEFAULT_SRT_OPTIONS);
        jobFolder.file(`${safeBaseName}_subtitles.srt`, srtContent);
        
        // 2. Generate & Add Side-by-Side Dialogue Script (.txt)
        let scriptText = `Dhvani Batch Script Export - ${rawFileName}\n`;
        scriptText += `Target Language: ${job.language || 'Unknown'}\n`;
        scriptText += `Date: ${new Date().toLocaleDateString()}\n`;
        scriptText += `========================================================================\n\n`;
        
        job.segments.forEach((seg, index) => {
          const srcText = seg.textSource || seg.originalText || '';
          const tgtText = seg.textTarget || seg.targetText || '';
          scriptText += `[Cue #${index + 1}] (${seg.startTime.toFixed(2)}s - ${seg.endTime.toFixed(2)}s) [${seg.speaker || 'Speaker'}]:\n`;
          scriptText += `  Source Text: ${srcText}\n`;
          scriptText += `  Translation: ${tgtText}\n\n`;
        });
        
        jobFolder.file(`${safeBaseName}_script.txt`, scriptText);
        
        // 3. Extract & Add Dubbed Audio, named for what it is
        let audioBlob: Blob | null = job.synthesizedBlob;
        
        if (!audioBlob && job.synthAudioBuffer) {
          try {
            audioBlob = audioBufferToWav(job.synthAudioBuffer);
          } catch (err) {
            console.error(`Failed to encode AudioBuffer for ${rawFileName}:`, err);
          }
        }
        
        if (audioBlob) {
          jobFolder.file(`${safeBaseName}_dubbed.${audioFileExtension(audioBlob)}`, audioBlob);
        }

        // The synced dub is its own file beside the dub, so it goes in as well.
        let syncedBlob: Blob | null = job.syncedBlob || null;
        const syncedDecoded = decodedBuffer(job.syncedAudioBuffer);
        if (!syncedBlob && syncedDecoded) {
          try {
            syncedBlob = audioBufferToWav(syncedDecoded);
          } catch (err) {
            console.error(`Failed to encode the synced AudioBuffer for ${rawFileName}:`, err);
          }
        }
        if (syncedBlob) {
          jobFolder.file(`${safeBaseName}_synced.${audioFileExtension(syncedBlob)}`, syncedBlob);
        }

        manifest.jobs.push({
          jobId: job.id,
          fileName: rawFileName,
          language: job.language,
          cueCount: job.segments.length,
          durationSeconds: job.audioMetadata?.duration || (job.audioBuffer?.duration || 0),
          hasAudio: !!audioBlob,
          hasSyncedAudio: !!syncedBlob
        });
      }

      // Add Manifest report
      zip.file('manifest.json', JSON.stringify(manifest, null, 2));

      setExportMessage('Making the .zip…');
      const content = await zip.generateAsync({ type: 'blob' });
      
      const link = document.createElement('a');
      link.href = URL.createObjectURL(content);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      link.download = `dhvani_batch_export_${timestamp}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      setExportMessage('Saved the .zip');
      setTimeout(() => {
        setExportMessage(null);
      }, 3500);
    } catch (err) {
      console.error('Failed to export batch zip:', err);
      setExportMessage('The .zip could not be made. Try again.');
      setTimeout(() => {
        setExportMessage(null);
      }, 4000);
    } finally {
      setIsExporting(false);
    }
  };

  if (!isOpen) return null;

  const counts = queue.reduce(
    (acc, job) => {
      acc[jobStage(job).kind]++;
      return acc;
    },
    { dubbed: 0, review: 0, working: 0, waiting: 0, error: 0 } as Record<StageKind, number>
  );
  const segments: { kind: StageKind; label: string; bar: string; dot: string }[] = [
    { kind: 'dubbed', label: 'dubbed', bar: 'bg-emerald-400', dot: 'bg-emerald-400' },
    { kind: 'review', label: 'in review', bar: 'bg-indigo-400', dot: 'bg-indigo-400' },
    { kind: 'working', label: 'working', bar: 'bg-cyan-400', dot: 'bg-cyan-400' },
    { kind: 'waiting', label: 'not started', bar: 'bg-slate-600', dot: 'bg-slate-600' },
    { kind: 'error', label: 'failed', bar: 'bg-rose-400', dot: 'bg-rose-400' },
  ];

  const dropHandlers = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(true);
    },
    onDragLeave: () => setIsDragOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      if (e.dataTransfer.files?.length) onAddFiles(e.dataTransfer.files);
    },
  };

  const addButton = (primary = false) => (
    <button
      type="button"
      onClick={() => fileInputRef.current?.click()}
      className={
        primary
          ? 'h-[38px] px-4 flex items-center gap-2 rounded-[10px] bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold cursor-default'
          : 'h-[34px] px-3 flex items-center gap-1.5 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-[12.5px] font-medium text-slate-200 shrink-0 cursor-default'
      }
    >
      <Plus className="w-3.5 h-3.5" /> Add files
    </button>
  );

  const importButton = (large = false) =>
    onImportProject && (
      <button
        type="button"
        disabled={importing}
        onClick={() => importInputRef.current?.click()}
        className={`${
          large ? 'h-[38px] px-4 rounded-[10px] text-[13px]' : 'h-[34px] px-3 rounded-[9px] text-[12.5px]'
        } flex items-center gap-1.5 border border-edge bg-slate-900 hover:bg-slate-800 font-medium text-slate-200 shrink-0 disabled:opacity-60 cursor-default`}
        title={`Open a ${PROJECT_FILE_EXTENSION} project or a Dhvani JSON as a new project`}
      >
        {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
        <StableLabel at={importing ? 1 : 0} align="start">{['Import project', 'Opening…']}</StableLabel>
      </button>
    );

  // Use the same overlay layer as the other windows opened from the header.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center sm:p-6 bg-slate-950/80 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <PageScrollLock />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="queue-title"
        {...dropHandlers}
        className={`relative w-full max-w-[51.25rem] min-h-full sm:min-h-0 sm:my-auto sm:max-h-[calc(100vh-3rem)] flex flex-col sm:rounded-[18px] bg-slate-900 border shadow-2xl text-slate-100 overflow-hidden ${
          isDragOver ? 'border-indigo-400' : 'border-slate-700/80'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="audio/*,video/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onAddFiles(e.target.files);
            e.target.value = '';
          }}
        />
        {onImportProject && (
          <input
            ref={importInputRef}
            type="file"
            accept={`${PROJECT_FILE_EXTENSION},application/zip,.json,application/json`}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setImporting(true);
              // A failed import shows the error popup; either way the project (or what it asks for) is behind this window.
              onImportProject(file).finally(() => {
                setImporting(false);
                onClose();
              });
            }}
          />
        )}

        {/* Header */}
        <div className="flex items-center gap-3.5 px-5 sm:px-6 py-4 border-b border-edge shrink-0">
          <div className="w-[38px] h-[38px] rounded-[10px] bg-slate-100 text-slate-950 flex items-center justify-center shrink-0" aria-hidden="true">
            <FolderOpen className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="queue-title" className="text-lg font-semibold text-slate-100 leading-tight">
              Your projects
            </h2>
            <p className="text-[12.5px] text-slate-400 mt-0.5">
              {queue.length === 0
                ? 'Every dub you start is kept here until you delete it.'
                : `${queue.length} ${queue.length === 1 ? 'project' : 'projects'}. Open one to work on it; the rest wait where you left them.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors shrink-0 cursor-default"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {queue.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
            <span className="w-[52px] h-[52px] rounded-[14px] bg-slate-950/60 border border-edge text-slate-400 flex items-center justify-center">
              <FolderOpen className="w-6 h-6" />
            </span>
            <h3 className="mt-1 text-base font-semibold text-slate-100">Start your first project</h3>
            <p className="text-[13px] text-slate-400 max-w-[44ch]">
              Add several talks at once. Each becomes its own dub, and you can switch between them from here. You can also drop files onto this window.
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {addButton(true)}
              {importButton(true)}
            </div>
          </div>
        ) : (
          <>
            {/* Summary */}
            <div className="flex flex-wrap items-center gap-3.5 px-5 sm:px-6 py-3 border-b border-edge bg-slate-950/40 shrink-0">
              <div className="flex-1 min-w-[12.5rem] flex flex-col gap-2">
                <div className="flex h-[7px] rounded-full overflow-hidden gap-0.5 bg-slate-800" aria-hidden="true">
                  {segments.map((s) =>
                    counts[s.kind] > 0 ? (
                      <span key={s.kind} className={s.bar} style={{ width: `${(counts[s.kind] / queue.length) * 100}%` }} />
                    ) : null
                  )}
                </div>
                <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-slate-400">
                  {segments
                    .filter((s) => counts[s.kind] > 0)
                    .map((s) => (
                      <span key={s.kind} className="flex items-center gap-1.5">
                        <span className={`w-[7px] h-[7px] rounded-full ${s.dot}`} />
                        <span className="font-semibold text-slate-100 tabular-nums">{counts[s.kind]}</span> {s.label}
                      </span>
                    ))}
                </div>
              </div>
              {queue.length > 1 && (
                <button
                  type="button"
                  onClick={() => setOrder(order === 'newest' ? 'oldest' : 'newest')}
                  className="h-[34px] px-3 flex items-center gap-1.5 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-[12.5px] font-medium text-slate-200 shrink-0 cursor-default"
                  title={`By the date last worked on. Click for ${order === 'newest' ? 'oldest' : 'newest'} first`}
                >
                  {order === 'newest' ? <ArrowDownWideNarrow className="w-3.5 h-3.5" /> : <ArrowUpNarrowWide className="w-3.5 h-3.5" />}
                  {order === 'newest' ? 'Newest first' : 'Oldest first'}
                </button>
              )}
              {importButton()}
              {addButton()}
            </div>

            {/* Files */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 py-2.5 flex flex-col gap-1.5">
              {listed.map((job) => {
                const stage = jobStage(job);
                const isOpenJob = job.id === activeJobId;
                const name = projectName(job);
                const when = projectWhen(job);
                const length = job.audioMetadata?.duration || job.audioBuffer?.duration || 0;
                const isVideo = job.file ? job.file.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi)$/i.test(job.file.name) : false;
                const dots: ('done' | 'now' | 'run' | '')[] =
                  stage.kind === 'dubbed'
                    ? ['done', 'done', 'done']
                    : stage.kind === 'review'
                      ? ['done', 'now', '']
                      : stage.kind === 'working'
                        ? stage.dubbing
                          ? ['done', 'done', 'run']
                          : ['run', '', '']
                        : ['', '', ''];

                return (
                  <div
                    key={job.id}
                    className={`grid grid-cols-[2.25rem_minmax(0,1fr)_auto] sm:grid-cols-[2.25rem_minmax(0,1fr)_auto_auto] gap-x-3 gap-y-2 items-center p-3 rounded-xl border transition-colors ${
                      isOpenJob ? 'border-indigo-500 ring-4 ring-indigo-500/10 bg-slate-900' : 'border-edge bg-slate-900 hover:bg-slate-800/40'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-[9px] bg-slate-950/60 border border-edge flex items-center justify-center ${
                        isOpenJob ? 'text-indigo-300' : 'text-slate-400'
                      }`}
                    >
                      {isVideo ? <Film className="w-4 h-4" /> : <FileAudio className="w-4 h-4" />}
                    </span>

                    <span className="min-w-0">
                      {editingId === job.id ? (
                        <ProjectNameField
                          initial={name}
                          onSave={(next) => {
                            onRenameJob(job.id, next);
                            setEditingId(null);
                          }}
                          onCancel={() => setEditingId(null)}
                        />
                      ) : (
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="text-[13.5px] font-semibold text-slate-100 truncate" title={job.file?.name ? `${name} (${job.file.name})` : name}>
                            {name}
                          </span>
                          {isOpenJob && (
                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 rounded-md bg-indigo-500/15 text-indigo-300">
                              Open
                            </span>
                          )}
                        </span>
                      )}
                      <span className="flex flex-wrap gap-1.5 mt-0.5 text-[11.5px] text-slate-400">
                        {length > 0 && <span className="font-mono tabular-nums">{formatLength(length)}</span>}
                        {length > 0 && <span className="text-slate-600">·</span>}
                        <span>
                          {job.detectedLanguage || job.sourceLanguage || 'Auto'} <FlowArrow className="mx-0.5" /> {job.language}
                        </span>
                        {when && <span className="text-slate-600">·</span>}
                        {when && <span>{when}</span>}
                        {isVideo && job.file && <span className="text-slate-600">·</span>}
                        {isVideo && job.file && (
                          <span className={`font-mono tabular-nums ${job.file.size >= SHRINK_BUTTON_BYTES ? 'text-amber-300/90' : ''}`}>{formatBytes(job.file.size)}</span>
                        )}
                      </span>
                    </span>

                    {/* Stage: a pill and three steps (source, review, dub) */}
                    <span className="order-last sm:order-none col-start-2 sm:col-start-auto flex sm:flex-col items-center sm:items-end gap-2">
                      {stage.kind === 'dubbed' ? (
                        <span className={`${pill} bg-emerald-500/15 text-emerald-300`}>
                          <Check className="w-3 h-3" /> Dubbed
                        </span>
                      ) : stage.kind === 'review' ? (
                        <span className={`${pill} bg-indigo-500/15 text-indigo-300`}>In review · {job.segments.length} cues</span>
                      ) : stage.kind === 'working' ? (
                        <span className={`${pill} bg-cyan-500/15 text-cyan-300`}>
                          <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-current border-r-transparent animate-spin" />
                          {stage.label}…
                        </span>
                      ) : stage.kind === 'error' ? (
                        <span className={`${pill} bg-rose-500/15 text-rose-300`} title={job.errorMsg || undefined}>
                          <AlertCircle className="w-3 h-3" /> Failed
                        </span>
                      ) : (
                        <span className={`${pill} border border-slate-700 text-slate-400`}>Not started</span>
                      )}
                      <span className="flex gap-[3px]" title="Source · Review · Dub" aria-hidden="true">
                        {dots.map((d, i) => (
                          <span
                            key={i}
                            className={`w-[22px] h-[5px] rounded-full ${
                              d === 'done' ? 'bg-emerald-400' : d === 'now' ? 'bg-indigo-400' : d === 'run' ? 'bg-cyan-400 animate-pulse' : 'bg-slate-700'
                            }`}
                          />
                        ))}
                      </span>
                    </span>

                    <span className="row-span-2 sm:row-span-1 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (isOpenJob) return;
                          onSelectJob(job.id);
                          onClose();
                        }}
                        disabled={isOpenJob}
                        className={`h-8 px-3 rounded-[9px] text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                          isOpenJob
                            ? 'text-slate-500 cursor-default'
                            : 'border border-edge bg-slate-950/60 hover:bg-slate-800 text-slate-200 cursor-default'
                        }`}
                      >
                        {isOpenJob ? 'Open now' : 'Open'}
                      </button>
                      {onExportJob && (
                        <button
                          type="button"
                          disabled={exportingId !== null}
                          onClick={() => {
                            setConfirmRemoveId(null);
                            setExportChoiceId(exportChoiceId === job.id ? null : job.id);
                          }}
                          aria-expanded={exportChoiceId === job.id}
                          className="w-8 h-8 flex items-center justify-center rounded-[9px] text-slate-500 hover:text-slate-100 hover:bg-slate-800 disabled:hover:bg-transparent disabled:hover:text-slate-500 cursor-default"
                          aria-label={`Export ${name}`}
                          title={`Export project (${PROJECT_FILE_EXTENSION}), whole or light, to open again later or on another computer`}
                        >
                          {exportingId === job.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FileDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      {onMakeSmaller && job.file && isVideoFile(job.file) && (job.file.size >= SHRINK_BUTTON_BYTES || job.smallerVideo?.state === 'running') && (
                        <button
                          type="button"
                          disabled={job.smallerVideo?.state === 'running'}
                          onClick={() => onMakeSmaller(job.id)}
                          className="w-8 h-8 flex items-center justify-center rounded-[9px] text-slate-500 hover:text-slate-100 hover:bg-slate-800 disabled:hover:bg-transparent cursor-default"
                          aria-label={`Make the video of ${name} smaller`}
                          title={job.smallerVideo?.state === 'running' ? 'Making a smaller copy…' : `Make video smaller (${formatBytes(job.file.size)} now): only the picture, the sound stays as it is`}
                        >
                          {job.smallerVideo?.state === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Minimize2 className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {/* Made smaller, the button is not needed: its place stays, so the row's other buttons do */}
                      {onMakeSmaller && job.file && isVideoFile(job.file) && job.file.size < SHRINK_BUTTON_BYTES && job.smallerVideo && job.smallerVideo.state !== 'running' && <span className="w-8 h-8" aria-hidden="true" />}
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmRemoveId(null);
                          setExportChoiceId(null);
                          setEditingId(job.id);
                        }}
                        className="w-8 h-8 flex items-center justify-center rounded-[9px] text-slate-500 hover:text-slate-100 hover:bg-slate-800 cursor-default"
                        aria-label={`Rename ${name}`}
                        title="Rename"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setExportChoiceId(null);
                          setConfirmRemoveId(job.id);
                        }}
                        className="w-8 h-8 flex items-center justify-center rounded-[9px] text-slate-500 hover:text-rose-300 hover:bg-slate-800 cursor-default"
                        aria-label={`Delete ${name}`}
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </span>

                    {stage.kind === 'error' && job.errorMsg && (
                      <span className="col-start-2 col-span-2 sm:col-span-3 text-[11.5px] text-rose-300 leading-snug">{job.errorMsg}</span>
                    )}

                    {exportChoiceId === job.id && onExportJob && (
                      <div className="col-span-3 sm:col-span-4 flex flex-col gap-1 p-1.5 rounded-[10px] bg-slate-800/60 text-[12.5px] text-slate-200">
                        {(
                          [
                            { light: false, label: 'Whole project', detail: 'Original, edits, every take. To open again later or on another computer.' },
                            { light: true, label: 'Light', detail: 'The dub without the original, only the takes that play. Smaller, for the script person.' },
                          ] as const
                        ).map((choice) => (
                          <button
                            key={choice.label}
                            type="button"
                            disabled={exportingId !== null}
                            onClick={() => {
                              setExportChoiceId(null);
                              setExportingId(job.id);
                              onExportJob(job.id, { light: choice.light }).finally(() => setExportingId(null));
                            }}
                            className="text-left px-2.5 py-1.5 rounded-[7px] hover:bg-slate-700/70 cursor-default disabled:opacity-50"
                          >
                            <span className="block font-semibold text-slate-100">{choice.label}</span>
                            <span className="block text-[11.5px] text-slate-400">{choice.detail}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Deleting loses the project's file, translation and dub, so it asks first. */}
                    {confirmRemoveId === job.id && (
                      <div className="col-span-3 sm:col-span-4 flex flex-wrap items-center gap-2.5 px-2.5 py-2 rounded-[9px] bg-rose-500/10 text-[12.5px] text-slate-200">
                        <span className="min-w-0 flex-1">
                          Delete <span className="font-semibold">{name}</span>? Its file, translation and dub are gone for good.
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(null)}
                          className="h-7 px-2.5 rounded-md text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-default"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveJob(job.id);
                            setConfirmRemoveId(null);
                          }}
                          className="h-7 px-2.5 rounded-md bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white cursor-default"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`mt-1 flex items-center gap-3 px-3.5 py-3 rounded-xl border-[1.5px] border-dashed text-left text-[12.5px] text-slate-400 transition-colors cursor-default ${
                  isDragOver ? 'border-indigo-400 bg-indigo-950/30' : 'border-slate-700 hover:border-indigo-500/70'
                }`}
              >
                <span className="w-[34px] h-[34px] rounded-[9px] bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </span>
                <span>
                  <span className="block text-[13px] font-semibold text-slate-100">Drop more audio or video here</span>
                  Each file becomes its own project.
                </span>
              </button>
            </div>
          </>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center gap-2.5 px-5 sm:px-6 py-3.5 border-t border-edge shrink-0">
          {queue.length > 0 &&
            (confirmClear ? (
              <span className="flex items-center gap-2 text-[12.5px] text-slate-300">
                {queue.length === 1
                  ? 'Delete the project? Its file and dub are gone for good.'
                  : `Delete all ${queue.length} projects? Their files and dubs are gone for good.`}
                <button type="button" onClick={() => setConfirmClear(false)} className="px-2 py-1 text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-default">
                  Keep
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearQueue();
                    setConfirmClear(false);
                  }}
                  className="px-2.5 py-1 rounded-md bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white cursor-default"
                >
                  Clear all
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmClear(true)} className="text-[12.5px] text-slate-400 hover:text-rose-300 px-1 cursor-default">
                Clear all history
              </button>
            ))}
          <span className="flex-1" />
          <span className="text-[11.5px] text-slate-500" role="status" aria-live="polite">
            {exportMessage}
          </span>
          {queue.length > 0 && (
            <button
              type="button"
              onClick={handleBatchExportZip}
              title="One folder per dub: audio .wav, subtitles .srt, script .txt"
              disabled={completedJobs.length === 0 || isExporting}
              className="h-[38px] px-4 flex items-center gap-2 rounded-[10px] bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold whitespace-nowrap disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed cursor-default"
            >
              {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {completedJobs.length === 0
                ? 'No dubs to download yet'
                : `Download ${completedJobs.length} ${completedJobs.length === 1 ? 'dub' : 'dubs'} as .zip`}
            </button>
          )}
          {onNewDub && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNewDub();
              }}
              className="h-[38px] px-3.5 flex items-center gap-1.5 rounded-[10px] border border-edge bg-slate-950/60 hover:bg-slate-800 text-[13px] font-medium text-slate-200 cursor-default"
              title="Start a new dub"
            >
              <Plus className="w-3.5 h-3.5" /> New
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-[38px] px-3.5 rounded-[10px] border border-edge bg-slate-950/60 hover:bg-slate-800 text-[13px] font-medium text-slate-200 cursor-default"
          >
            Done
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
};
