import React from 'react';
import { Check } from 'lucide-react';
import type { TranslationDoubt } from '../../types';

/**
 * A line the translation's meaning check still doubts after every fix
 * (translationDoubts): a small amber note after the original's words, with
 * what the check found on hover. The user reads the line and decides: fix it,
 * or "Looks right" to drop the note. Nothing is changed for them. A doubt of
 * kind `pause` is about where the voice stops, not about the words.
 */
export function MeaningDoubt({ doubt, onDismiss }: { doubt: TranslationDoubt; onDismiss?: () => void }) {
  const pause = doubt.kind === 'pause';
  return (
    <span className="ml-2 inline-flex items-center gap-1 align-middle rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-px text-[11px] font-medium text-amber-300">
      <span title={pause ? `Check the pause: ${doubt.problem}. Move a few words to the other line, or reword it.` : `The meaning check may have found: ${doubt.problem}. Read this line against the original.`}>{pause ? 'Check pause' : 'Check meaning'}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onDismiss();
          }}
          className="rounded p-px text-amber-300/80 hover:bg-amber-500/20 hover:text-amber-200"
          title="Looks right: remove this note"
          aria-label="Looks right: remove this note"
        >
          <Check size={11} />
        </button>
      )}
    </span>
  );
}
