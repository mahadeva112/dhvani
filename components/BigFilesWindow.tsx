import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { HardDrive } from 'lucide-react';
import { ToolWindow, toolPrimaryButton } from './ToolWindow';
import { canReadByPath, onReadByPath, readByPathOn, setReadByPath } from '../services/readByPath';

/**
 * Big files, opened from Tools and settings: whether the desktop app reads a
 * file's sound where it is on this computer instead of uploading the whole
 * file to its helper first (services/readByPath.ts). Off until turned on.
 */

const OPEN_BIG_FILES_EVENT = 'dhvani:open-big-files';
export const openBigFiles = () => window.dispatchEvent(new CustomEvent(OPEN_BIG_FILES_EVENT));

/** Whether big files are read where they are, kept up to date wherever it is changed. */
export const useReadByPath = () => {
  const [on, setOn] = useState(readByPathOn);
  useEffect(() => onReadByPath(() => setOn(readByPathOn())), []);
  return on;
};

/** What Tools and settings shows under Big files. */
export const bigFilesSummary = (on: boolean) => (!canReadByPath() ? 'Desktop app only' : on ? 'Read where they are (beta)' : 'Uploaded to Dhvani, as before');

export const BigFilesWindow: React.FC = () => {
  const [open, setOpen] = useState(false);
  const on = useReadByPath();
  const desktop = canReadByPath();
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_BIG_FILES_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_BIG_FILES_EVENT, onOpen);
  }, []);
  if (!open) return null;
  const close = () => setOpen(false);
  // On the page itself: the header it is mounted in would hold a fixed window inside it.
  return createPortal(
    <ToolWindow
      onClose={close}
      title="Big files"
      subtitle="How Dhvani reads the sound of a long video"
      icon={HardDrive}
      tone="slate"
      widthClassName="max-w-[32rem]"
      bodyClassName="px-5 py-4"
      footer={
        <button type="button" onClick={close} className={toolPrimaryButton}>
          Done
        </button>
      }
    >
      <label className={`flex items-start gap-3 ${desktop ? 'cursor-default' : 'opacity-50'}`}>
        <input
          type="checkbox"
          checked={desktop && on}
          disabled={!desktop}
          onChange={(e) => setReadByPath(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-indigo-500"
        />
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-slate-100">
            Read files where they are <span className="ml-1 text-[11px] font-medium text-amber-300">Beta</span>
          </span>
          <span className="block mt-1 text-[12.5px] leading-relaxed text-slate-400">
            Dhvani takes the sound out of the file where it is on this computer, instead of first copying the whole file to its helper. A 9 GB video
            then opens without 9 GB written to the drive each time its project opens.
          </span>
        </span>
      </label>
      <div className="mt-4 grid gap-1.5 text-[12px] leading-relaxed text-slate-500">
        {desktop ? (
          <>
            <p>Your file is only read, never changed. If it has moved or changed since you added it, Dhvani copies it as before.</p>
            <p>
              Its sound is kept for next time, so opening the project again is quick: at most 3 GB in all, the oldest going first, and only while the
              drive keeps 20 GB free.
            </p>
            <p>
              A big video you keep at full size is kept as a link to your file, not a copy, when you add it by dropping it or with browse files.
              After a restart Dhvani may ask you once to open it (Open video). If it has moved, add it again; the project keeps its work.
            </p>
            <p>A video added as a smaller copy is still copied once, as the copy is made from it.</p>
          </>
        ) : (
          <p>Only the desktop app knows where a file is on this computer. In a browser, files are always copied to Dhvani.</p>
        )}
      </div>
    </ToolWindow>,
    document.body
  );
};
