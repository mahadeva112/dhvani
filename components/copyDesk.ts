import type { Copied, CopiedFrom } from '../services/projectClipboard';

/** Copy and paste between projects, as Video edit and Audio edit are given it by the page that holds the open project. */
export interface CopyDesk {
  /** The project open now, and which of its timelines. */
  project: string;
  timeline: string;
  /** What a copy taken here keeps of this project. */
  from: () => CopiedFrom | null;
  /** Puts what was copied in another project on this one at `at`, as one step; null when nothing may be changed now. */
  paste: (copied: Copied, at: number) => Promise<{ picks: string[]; parts: string[]; note: string } | null>;
  /** Opens a project. */
  open?: (id: string) => void;
}
