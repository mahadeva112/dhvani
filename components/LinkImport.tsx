import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Download, ExternalLink, Film, Folder, Loader2, Lock, TriangleAlert, X } from 'lucide-react';
import { Select } from './Select';
import { parseMediaLink } from '../server/lib/mediaLink.js';
import { openOutside } from '../services/clickup';
import {
  clearLinkError,
  dropLink,
  linkFileHanded,
  resumeLinkDownload,
  setLinkAuto,
  setLinkQuality,
  startLinkDownload,
  takeLink,
  useLinkImport,
  type LinkItem,
} from '../services/linkImport';

/*
 * A dub from a YouTube or Google Drive link, inside the first page's drop
 * area (Mock A of docs/link-import-mocks.html, 2026-12-23): the link's field,
 * and in the drop area's place the card of what it holds, with its download.
 */

const button = 'h-9 px-3.5 rounded-lg text-[13px] inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-default';
const primary = `${button} bg-indigo-600 hover:bg-indigo-500 text-white font-semibold`;
const secondary = `${button} border border-edge bg-slate-950/70 hover:bg-slate-800 text-slate-200 font-medium`;
const ghost = `${button} text-slate-400 hover:text-slate-100 hover:bg-white/5 font-medium`;

export const YoutubeMark: React.FC<{ height: number }> = ({ height }) => (
  <svg width={height * 1.35} height={height} viewBox="0 0 27 20" role="img" aria-label="YouTube" className="shrink-0">
    <rect width="27" height="20" rx="5.5" fill="#ff0033" />
    <path d="M11 5.8v8.4l7-4.2z" fill="#fff" />
  </svg>
);
export const DriveMark: React.FC<{ height: number }> = ({ height }) => (
  <svg width={height * 1.125} height={height} viewBox="0 0 27 24" role="img" aria-label="Google Drive" className="shrink-0">
    <path d="M9 0h9l9 15.6h-9z" fill="#fbbc04" />
    <path d="M9 0l4.5 7.8L4.5 24 0 15.8z" fill="#34a853" />
    <path d="M9 15.6h18L22.5 24h-18z" fill="#4285f4" />
  </svg>
);
const Mark: React.FC<{ source: LinkItem['source'] }> = ({ source }) => (source === 'youtube' ? <YoutubeMark height={12} /> : <DriveMark height={13} />);

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), String(s % 60).padStart(2, '0')];
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** The link's field, in the drop area. A link pasted anywhere on the page goes to it too. */
export const LinkField: React.FC = () => {
  const { error } = useLinkImport();
  const [text, setText] = useState('');
  const [pasteHint, setPasteHint] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const at = e.target as HTMLElement | null;
      if (at?.closest?.('input, textarea, [contenteditable="true"]') || document.querySelector('[aria-modal="true"]')) return;
      const pasted = e.clipboardData?.getData('text') ?? '';
      if (parseMediaLink(pasted)) {
        e.preventDefault();
        takeLink(pasted);
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  const change = (value: string) => {
    setText(value);
    setPasteHint(false);
    clearLinkError();
    // A whole link needs no button.
    if (parseMediaLink(value)) takeLink(value);
  };

  const paste = async () => {
    if (text.trim()) return void takeLink(text);
    const copied = await navigator.clipboard?.readText().catch(() => null);
    if (copied?.trim()) {
      setText(copied.trim().slice(0, 500));
      takeLink(copied);
    } else setPasteHint(true);
    inputRef.current?.focus();
  };

  const note = error || (pasteHint ? 'Nothing to paste. Copy a link first, or press Ctrl + V here.' : null);
  return (
    // The drop area opens the file picker on a click; the field's own clicks stay here.
    <div className="flex-1 min-w-0 basis-64" onClick={(e) => e.stopPropagation()}>
      <div
        className={`flex items-center gap-2.5 h-11 pl-3 pr-1 rounded-[10px] border bg-slate-950 transition-colors focus-within:border-indigo-400 ${error ? 'border-rose-400/70' : 'border-slate-700'}`}
      >
        <YoutubeMark height={12} />
        <DriveMark height={13} />
        <input
          ref={inputRef}
          type="text"
          inputMode="url"
          value={text}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') takeLink(text);
          }}
          placeholder="Paste a YouTube or Google Drive link"
          aria-label="YouTube or Google Drive link"
          aria-invalid={Boolean(error)}
          aria-describedby={note ? 'link-note' : undefined}
          spellCheck={false}
          autoComplete="off"
          className="flex-1 min-w-0 h-full bg-transparent text-[13.5px] text-slate-100 placeholder:text-slate-500 outline-none"
        />
        <button type="button" onClick={() => void paste()} className={secondary}>
          {text.trim() ? 'Open link' : 'Paste'}
        </button>
      </div>
      {note && (
        <p id="link-note" role={error ? 'alert' : 'status'} className={`mt-2 text-left text-[12.5px] ${error ? 'text-rose-300' : 'text-slate-400'}`}>
          {note}
        </p>
      )}
    </div>
  );
};

const Thumb: React.FC<{ src: string | null; seconds: number }> = ({ src, seconds }) => (
  <div className="relative w-[190px] lg:w-64 aspect-video shrink-0 rounded-[10px] overflow-hidden bg-slate-800 flex items-center justify-center text-slate-500">
    {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <Film className="w-7 h-7" />}
    {seconds > 0 && <span className="absolute right-1.5 bottom-1.5 px-1.5 rounded bg-black/75 text-white text-[12px] leading-[18px] font-medium tabular-nums">{clock(seconds)}</span>}
  </div>
);

const AutoSwitch: React.FC = () => {
  const { auto } = useLinkImport();
  return (
    <button type="button" role="switch" aria-checked={auto} onClick={() => setLinkAuto(!auto)} className="h-8 inline-flex items-center gap-2 text-[13px] text-slate-200 cursor-default">
      <span aria-hidden="true" className={`relative w-7 h-4 rounded-full transition-colors ${auto ? 'bg-indigo-500' : 'bg-slate-700'}`}>
        <span className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${auto ? 'translate-x-3' : ''}`} />
      </span>
      Transcribe when it is in
    </button>
  );
};

/** In the drop area's place once there is a link: what it holds, then its download. */
export const LinkCard: React.FC<{ onFile: (file: File, transcribe: boolean) => void }> = ({ onFile }) => {
  const { item, auto } = useLinkImport();
  const ready = item?.phase === 'ready' ? item : null;

  // Downloaded, maybe while another project was open: opened by itself, once.
  useEffect(() => {
    if (!ready || ready.handed) return;
    linkFileHanded();
    onFile(ready.file, auto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  if (!item) return null;

  const close = (
    <button type="button" onClick={dropLink} aria-label="Remove this link" title="Remove this link" className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-100 hover:bg-white/5 cursor-default">
      <X className="w-4 h-4" />
    </button>
  );

  if (item.phase === 'reading')
    return (
      <div role="status" className="flex items-center gap-2.5 text-sm text-slate-200">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-300" />
        {item.firstTime ? 'Getting ready for YouTube, first time only…' : 'Reading the link…'}
        {close}
      </div>
    );

  if (item.phase === 'refused') {
    const locked = item.code === 'no_access';
    return (
      <div className="flex items-start gap-3 max-w-[600px] text-left">
        <span className="w-10 h-10 shrink-0 rounded-xl border border-edge bg-slate-950/60 text-amber-300 flex items-center justify-center">
          {locked ? <Lock className="w-[18px] h-[18px]" /> : <TriangleAlert className="w-[18px] h-[18px]" />}
        </span>
        <div className="min-w-0">
          <p role="alert" className="text-sm font-semibold text-slate-50">
            {locked ? 'Dhvani cannot open this link' : item.message}
          </p>
          {locked && (
            <p className="mt-1 text-[13px] text-slate-400">
              It is shared only with some people in Drive. Open it there, download it and drop the file here. Or have it shared with “Anyone with the link”, then try again.
            </p>
          )}
          <div className="mt-3.5 flex flex-wrap gap-2">
            {locked && (
              <button type="button" className={primary} onClick={() => openOutside(item.url)}>
                <ExternalLink className="w-4 h-4" /> Open in Drive
              </button>
            )}
            <button type="button" className={locked ? secondary : primary} onClick={() => takeLink(item.url, item.back)}>
              Try again
            </button>
            <button type="button" className={ghost} onClick={dropLink}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (item.phase === 'folder') {
    const { title, files, others } = item.info;
    return (
      <div className="w-full max-w-[760px] text-left">
        <div className="flex items-center gap-2 mb-2">
          {item.back ? (
            <button type="button" onClick={dropLink} aria-label="Back to the folder before" title="Back" className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-white/5 cursor-default">
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <DriveMark height={15} />
          )}
          <span className="min-w-0 truncate text-sm font-semibold text-slate-100">{title}</span>
          <span className="flex-1 text-[12.5px] text-slate-400 whitespace-nowrap">
            {others > 0 && `${others} other ${others === 1 ? 'file' : 'files'} not shown`}
          </span>
          {!item.back && close}
        </div>
        {files.length === 0 ? (
          <p className="rounded-[10px] border border-edge bg-slate-950/50 px-3.5 py-6 text-center text-[13px] text-slate-400">No audio or video in this folder.</p>
        ) : (
          <ul className="max-h-[230px] overflow-auto custom-scrollbar rounded-[10px] border border-edge bg-slate-950/50 divide-y divide-edge">
            {files.map((f) => (
              <li key={f.link} className="flex items-center gap-2.5 pl-3.5 pr-2 py-1.5 text-[13px] text-slate-100">
                {f.folder ? <Folder className="w-4 h-4 text-slate-500 shrink-0" /> : <Film className="w-4 h-4 text-slate-500 shrink-0" />}
                <span className="flex-1 min-w-0 truncate" title={f.name}>
                  {f.name}
                </span>
                <button type="button" className={`${secondary} !h-8`} aria-label={`${f.folder ? 'Open' : 'Use'} ${f.name}`} onClick={() => takeLink(f.link, item)}>
                  {f.folder ? 'Open' : 'Use'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const { info } = item;
  const choice = info.choices.find((c) => c.id === item.quality) ?? info.choices[0];
  const youtube = info.kind === 'youtube';
  const what = [info.by, ...(youtube && item.phase === 'found' ? [] : [choice.label, ...(choice.bytes ? [size(choice.bytes)] : [])])].join(' · ');
  return (
    <div className="w-full max-w-[800px] flex flex-col sm:flex-row sm:items-center gap-5 text-left">
      <Thumb src={info.thumb} seconds={info.seconds} />
      <div className="flex-1 min-w-0">
        <p className="text-[15.5px] leading-snug font-semibold text-slate-50 line-clamp-2 break-words" title={info.title}>
          {info.title}
        </p>
        <p className="mt-1.5 flex items-center gap-2 text-[12.5px] text-slate-400 min-w-0">
          <Mark source={item.source} />
          <span className="truncate">{what}</span>
        </p>

        {item.phase === 'found' && (
          <>
            <div className="mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-2">
              {youtube && (
                <Select
                  ariaLabel="Quality"
                  value={choice.id}
                  onChange={setLinkQuality}
                  options={info.choices.map((c) => ({ value: c.id, label: c.label, hint: c.bytes ? size(c.bytes) : undefined }))}
                  className="min-w-[150px]"
                  menuWidth={210}
                />
              )}
              <AutoSwitch />
            </div>
            {item.problem && (
              <p role="alert" className="mt-2.5 text-[12.5px] text-rose-300">
                {item.problem}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={primary} onClick={() => void startLinkDownload()}>
                <Download className="w-4 h-4" /> {auto ? 'Download and transcribe' : 'Download'}
              </button>
              <button type="button" className={ghost} onClick={dropLink}>
                {item.back ? 'Back to the folder' : 'Cancel'}
              </button>
            </div>
          </>
        )}

        {item.phase === 'download' && (
          <>
            <div
              role="progressbar"
              aria-label="Download"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={item.total ? Math.round((item.got / item.total) * 100) : undefined}
              className="mt-4 h-[5px] rounded-full bg-slate-800 overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-[width] duration-500 ${item.stopped ? 'bg-amber-400/80' : 'bg-indigo-500'} ${item.step !== 'coming' && !item.stopped ? 'animate-pulse' : ''}`}
                style={{ width: `${item.total ? Math.min(100, (item.got / item.total) * 100) : 4}%` }}
              />
            </div>
            <p className="mt-2 flex justify-between gap-3 text-[12.5px] text-slate-400 tabular-nums" role={item.stopped ? 'alert' : undefined}>
              <span className={item.stopped ? 'text-amber-300' : ''}>
                {item.stopped
                  ? `${item.stopped}${item.got > 0 && item.got < item.total ? ` ${size(item.got)} of ${size(item.total)} is kept.` : ''}`
                  : item.step === 'joining'
                    ? 'Joining the picture and the sound…'
                    : item.step === 'opening'
                      ? 'Opening it…'
                      : item.got > 0
                        ? `${size(item.got)} of ${size(item.total)}`
                        : 'Starting…'}
              </span>
              {!item.stopped && item.step === 'coming' && item.left !== null && <span className="shrink-0">{clock(item.left)} left</span>}
            </p>
            <div className="mt-3.5 flex flex-wrap gap-2">
              {item.stopped ? (
                <>
                  <button type="button" className={primary} onClick={() => void resumeLinkDownload()}>
                    Continue
                  </button>
                  <button type="button" className={ghost} onClick={dropLink}>
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" className={secondary} onClick={dropLink}>
                  Stop
                </button>
              )}
            </div>
          </>
        )}

        {item.phase === 'ready' && (
          <>
            <p role="status" className="mt-3.5 flex items-center gap-1.5 text-[13px] text-emerald-300">
              <Check className="w-4 h-4" /> Downloaded
            </p>
            <div className="mt-3.5 flex flex-wrap gap-2">
              <button type="button" className={primary} onClick={() => onFile(item.file, auto)}>
                Open
              </button>
              <button type="button" className={ghost} onClick={dropLink}>
                Remove
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
