import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { Select, languageOptions } from '../Select';

/**
 * Simple Check's languages, as ElevenLabs Dubbing Studio has them under its
 * dub: one tab per language this video is dubbed into (each its own project),
 * and + to add one. Adding asks which language and says what comes next and
 * about what the dub will cost before anything is made; nothing is
 * translated or voiced from here until the user presses Add.
 */
export const SimpleLanguages: React.FC<{
  current: string;
  family: { id: string; language: string }[];
  languages: { code: string; label: string }[] | string[];
  /** The original's language, never offered as a dub language. */
  sourceLanguage?: string;
  /** Characters of the original's words: about what a dub costs in ElevenLabs characters. */
  characters: number;
  credits: { used: number; limit: number } | null;
  onOpen?: (id: string) => void;
  onAdd?: (language: string) => Promise<void>;
}> = ({ current, family, languages, sourceLanguage, characters, credits, onOpen, onAdd }) => {
  const [adding, setAdding] = useState(false);
  const tabs = family.length > 0 ? family : [{ id: '', language: current }];
  return (
    <div className="flex items-center gap-1 min-w-0" role="tablist" aria-label="Dub languages">
      {tabs.map((tab) => {
        const on = tab.language === current;
        return (
          <button
            key={tab.id || tab.language}
            type="button"
            role="tab"
            aria-selected={on}
            disabled={on || !onOpen || !tab.id}
            onClick={() => onOpen?.(tab.id)}
            title={on ? `This dub: ${tab.language}` : `Open the ${tab.language} dub of this video`}
            className={`h-7 px-2.5 rounded-lg border text-[12px] flex items-center whitespace-nowrap cursor-default ${
              on ? 'bg-slate-100 text-slate-900 border-slate-100 font-medium' : 'border-edge text-slate-300 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            {tab.language}
          </button>
        );
      })}
      {onAdd && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          title="Dub this video into another language too"
          aria-label="Add a language"
          className="h-7 w-7 rounded-lg border border-dashed border-slate-600 text-slate-400 hover:text-slate-100 hover:border-slate-400 flex items-center justify-center cursor-default"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      )}
      {adding && onAdd && (
        <AddLanguageWindow
          taken={tabs.map((tab) => tab.language)}
          languages={languages}
          sourceLanguage={sourceLanguage}
          characters={characters}
          credits={credits}
          onAdd={onAdd}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
};

const codeOf = (lang: { code: string; label: string } | string) => (typeof lang === 'string' ? lang : lang.code);

const AddLanguageWindow: React.FC<{
  taken: string[];
  languages: { code: string; label: string }[] | string[];
  sourceLanguage?: string;
  characters: number;
  credits: { used: number; limit: number } | null;
  onAdd: (language: string) => Promise<void>;
  onClose: () => void;
}> = ({ taken, languages, sourceLanguage, characters, credits, onAdd, onClose }) => {
  const options = useMemo(() => {
    const out = (languages as ({ code: string; label: string } | string)[]).filter((lang) => {
      const code = codeOf(lang);
      return !taken.includes(code) && code !== sourceLanguage;
    });
    return languageOptions(out);
  }, [languages, taken, sourceLanguage]);
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = credits ? Math.max(0, credits.limit - credits.used) : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);

  const add = async () => {
    if (!language || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(language);
      onClose();
    } catch (err) {
      setError((err as Error)?.message || 'The new language could not be added.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="simple-add-language-title" className="w-[26rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-edge bg-slate-900 shadow-2xl p-5 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0">
            <h2 id="simple-add-language-title" className="text-[15px] font-semibold text-slate-100">
              Add a language
            </h2>
            <p className="text-[12.5px] text-slate-400 mt-1">The same video dubbed into another language, as its own project beside this one: the same lines, speakers and voices.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="ml-auto w-7 h-7 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-default">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label htmlFor="simple-add-language" className="block text-[12px] text-slate-400 mb-1.5">
            Dub into
          </label>
          <Select id="simple-add-language" value={language} onChange={setLanguage} options={options} placeholder="Pick a language" rememberAs="dub-language" className="w-full" />
        </div>

        <ol className="text-[12.5px] text-slate-300 flex flex-col gap-1.5 list-decimal pl-5">
          <li>The script is translated{language ? ` into ${language}` : ''}. No ElevenLabs credits.</li>
          <li>You read it, as with this dub.</li>
          <li>
            Dub: about <b className="font-semibold text-slate-100">{characters.toLocaleString()}</b> ElevenLabs credits
            {left !== null && <span className="text-slate-400"> · {left.toLocaleString()} left</span>}
          </li>
        </ol>
        {left !== null && characters > left && <p className="text-[12px] text-amber-300">That is more than the credits left: the dub may stop part way.</p>}
        {error && <p className="text-[12px] text-rose-300">{error}</p>}

        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="h-9 px-3.5 rounded-lg text-[12.5px] text-slate-300 hover:bg-slate-800 cursor-default">
            Cancel
          </button>
          <button
            type="button"
            onClick={add}
            disabled={!language || busy}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-default"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {language ? `Add ${language} and translate` : 'Add and translate'}
          </button>
        </div>
      </div>
    </div>
  );
};
