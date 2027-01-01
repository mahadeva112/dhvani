import React, { useEffect, useRef, useState } from 'react';
import { AlignLeft, FolderOpen, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import type { BatchJob } from '../types';
import { DEFAULT_PROMPT_PRESET_ID, SAVED_PROMPT_ID_PREFIX, TRANSLATION_PRESETS, getPresetById } from '../services/translationPromptPresets';
import { deleteSavedPrompt, loadSavedPrompts, renameSavedPrompt, saveNamedPrompt, updateSavedPromptText } from '../services/savedTranslationPrompts';
import { addWholeStyle, changeStyle, chooseStyle, fetchWholeStyle, isOwnStyle, makeStyle, readStyleRules, removeStyle, styleFile, styleLine, stylesInFile, type StyleRule, type StyleTab, type WholeStyle } from '../services/ownStyles';
import { styleFrom, type StyleSource } from '../services/styleMake';
import { scriptToTeach } from '../services/learnedLines';
import { PRESET_FILE_EXTENSION } from '../services/presetShare';
import { saveFileAs } from '../services/saveFile';
import { Select, languageOptions } from './Select';
import { StableLabel } from './StableLabel';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton, toolTextButton } from './ToolWindow';
import { StyleInstructions } from './style/StyleInstructions';
import { StyleLines, StyleWords } from './style/StyleLines';
import { StyleMake } from './style/StyleMake';
import { StyleRules, StyleText } from './style/StyleRules';
import { StyleSample } from './style/StyleSample';
import { said, useStyles } from './style/parts';
import { keepStyleChoice } from '../services/styleChoice';

/**
 * Translation style (docs/own-style-mock.html): how Dhvani writes the
 * translation. On the left the user's own styles, the prompts they saved and
 * the styles that come with the app; on the right the one looked at, with its
 * rules (or instructions), its sample script, its sentences and its words. An
 * own style keeps these for itself; the others share the language's.
 */
export interface TranslationStyleWindowProps {
  onClose: () => void;
  /** The tab it opens on. */
  tab?: StyleTab;
  currentPrompt: string;
  currentPresetId: string;
  targetLanguage: string;
  languages: Parameters<typeof languageOptions>[0];
  /** All projects, for samples and for making a style; and the open one's id. */
  projects: BatchJob[];
  openId?: string;
  /** The open project, when it has a script to learn from. */
  teaches: BatchJob | null;
  projectName: string;
  onSavePrompt: (prompt: string, presetId: string) => void;
  /** Fast translate uses the transcript context and this prompt to write whole sentences. */
  onRetranslateSegments?: (prompt: string, options?: { fast?: boolean }) => Promise<void>;
  onRetranscribeAudio?: (prompt: string) => Promise<void>;
  isTranslating?: boolean;
  translationPreview?: string;
  /** How many cues and how much audio a re-run would cover, for the buttons' wording. */
  segmentCount?: number;
  audioDuration?: number;
}

const isSaved = (id: string) => id.startsWith(SAVED_PROMPT_ID_PREFIX);

/** A style in the list: what it is, whether the project is written in it, and for the user's own its name and bin. */
const Row: React.FC<{
  on: boolean;
  inUse: boolean;
  name: string;
  note: string;
  badge?: string;
  disabled?: boolean;
  onPick: () => void;
  onRename?: (name: string) => boolean | Promise<boolean>;
  onDelete?: () => void;
}> = ({ on, inUse, name, note, badge, disabled, onPick, onRename, onDelete }) => {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const box = on ? 'border-indigo-500 ring-4 ring-indigo-500/10 bg-slate-900' : 'border-edge bg-slate-900 hover:bg-slate-800/60';
  const rename = async () => {
    if (renaming === null) return;
    if (renaming.trim() === name || (await onRename?.(renaming))) setRenaming(null);
  };
  if (renaming !== null)
    return (
      <div className="flex items-center gap-1.5 rounded-[11px] border border-indigo-500 bg-slate-900 p-2">
        <input
          autoFocus
          value={renaming}
          maxLength={60}
          onChange={(e) => setRenaming(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void rename();
            if (e.key === 'Escape') {
              e.stopPropagation();
              setRenaming(null);
            }
          }}
          aria-label="New name"
          className="h-7 min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950/60 px-2 text-[12.5px] text-slate-100 focus:border-indigo-500 focus:outline-none"
        />
        <button type="button" onClick={() => void rename()} className="h-7 cursor-default rounded-md bg-indigo-600 px-2 text-[12px] font-semibold text-white hover:bg-indigo-500">Rename</button>
      </div>
    );
  return (
    <div className={`group flex items-start rounded-[11px] border transition-colors ${box}`}>
      <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onPick} className="flex min-w-0 flex-1 cursor-default items-start gap-2.5 p-2.5 text-left">
        <span className={`mt-0.5 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full border-[1.5px] ${on ? 'border-indigo-400' : 'border-slate-600'}`}>{on && <span className="h-[7px] w-[7px] rounded-full bg-indigo-400" />}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-slate-100">
            <span className="min-w-0 break-words">{name}</span>
            {inUse ? <span className="rounded-full bg-emerald-500/15 px-1.5 py-px text-[11px] font-semibold text-emerald-300">In use</span> : badge ? <span className="rounded-full border border-slate-700 px-1.5 py-px text-[11px] font-semibold text-slate-400">{badge}</span> : null}
          </span>
          <span className="mt-0.5 line-clamp-4 text-[12px] leading-snug text-slate-400">{note}</span>
        </span>
      </button>
      {onDelete && (
        <span className="flex shrink-0 items-center gap-0.5 p-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setSure(false);
              setRenaming(name);
            }}
            title="Rename"
            aria-label={`Rename ${name}`}
            className="flex h-6 w-6 cursor-default items-center justify-center rounded-md text-slate-500 hover:bg-slate-800 hover:text-slate-200"
          >
            <Pencil className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => (sure ? onDelete() : setSure(true))}
            onBlur={() => setSure(false)}
            title={sure ? 'Click again to delete' : 'Delete'}
            aria-label={sure ? `Click again to delete ${name}` : `Delete ${name}`}
            className={`flex h-6 cursor-default items-center justify-center rounded-md ${sure ? 'bg-red-500/15 px-1.5 text-[12px] font-semibold text-red-300' : 'w-6 text-slate-500 hover:bg-slate-800 hover:text-red-300'}`}
          >
            {sure ? 'Delete?' : <Trash2 className="h-3 w-3" />}
          </button>
        </span>
      )}
    </div>
  );
};

export const TranslationStyleWindow: React.FC<TranslationStyleWindowProps> = ({
  onClose,
  tab: firstTab = 'rules',
  currentPrompt,
  currentPresetId,
  targetLanguage,
  languages,
  projects,
  openId,
  teaches,
  projectName,
  onSavePrompt,
  onRetranslateSegments,
  onRetranscribeAudio,
  isTranslating = false,
  translationPreview,
  segmentCount = 0,
  audioDuration = 0,
}) => {
  const [language, setLanguage] = useState(targetLanguage);
  // As it was when the window opened: nothing behind the window can change it.
  const [script] = useState(() => (teaches ? scriptToTeach(teaches.segments ?? [], teaches) : null));
  const { styles, error: readError } = useStyles(language);
  const [savedPrompts, setSavedPrompts] = useState(loadSavedPrompts);
  const [viewed, setViewed] = useState(currentPresetId || DEFAULT_PROMPT_PRESET_ID);
  const [promptText, setPromptText] = useState(currentPrompt || getPresetById(currentPresetId).prompt);
  const [tab, setTab] = useState<StyleTab>(firstTab);
  const [making, setMaking] = useState(false);
  const [asText, setAsText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'done' | 'error'; text: string } | null>(null);
  const [removed, setRemoved] = useState<WholeStyle | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [ruleError, setRuleError] = useState<{ id: string; text: string } | null>(null);
  /** A sample, a rule or a text is being written and not kept yet. */
  const [unkept, setUnkept] = useState(false);
  const leaving = useRef<string | null>(null);
  useEffect(() => {
    leaving.current = null;
  }, [unkept]);
  const [fastRunning, setFastRunning] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const own = styles?.styles.find((s) => s.id === viewed) ?? null;
  // An own style of another language, or one that is gone: the project is written in the app's default.
  const missing = isOwnStyle(viewed) && !own;
  useEffect(() => {
    if (missing && styles) {
      setViewed(DEFAULT_PROMPT_PRESET_ID);
      setPromptText(getPresetById(DEFAULT_PROMPT_PRESET_ID).prompt);
    }
  }, [missing, styles]);
  const inUse = (() => {
    if (!isOwnStyle(currentPresetId)) return currentPresetId || DEFAULT_PROMPT_PRESET_ID;
    return styles?.styles.some((s) => s.id === currentPresetId) ? currentPresetId : DEFAULT_PROMPT_PRESET_ID;
  })();

  const saved = savedPrompts.find((p) => p.id === viewed);
  const preset = getPresetById(viewed);
  // A saved prompt from a project made on another computer keeps the project's text.
  const baseName = own?.name ?? (isSaved(viewed) ? saved?.name || 'Your saved prompt' : preset.name);
  const baseText = isSaved(viewed) ? saved?.prompt ?? currentPrompt : preset.prompt;
  const edited = !own && promptText.trim() !== baseText.trim();
  const working = busy || isTranslating || transcribing;
  const book = own?.id ?? language;

  /** Goes on, unless something is being written here that is not kept yet: then it is said, and the same press again leaves it. */
  const leave = (where: string, go: () => void): void | false => {
    if (!unkept || leaving.current === where) {
      leaving.current = null;
      setUnkept(false);
      return go();
    }
    leaving.current = where;
    tell('error', 'What you are writing is not kept yet. Press again to leave it.');
    return false;
  };
  const close = () => leave('close', onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const tell = (kind: 'done' | 'error', text: string) => {
    // A style taken out can be put back until something else is done: a fault never takes that away.
    if (kind === 'done') setRemoved(null);
    setNotice({ kind, text });
  };
  const run = async (call: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setNotice(null);
    try {
      await call();
      return true;
    } catch (err) {
      if (alive.current) tell('error', said(err));
      return false;
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const view = (id: string, prompt = '') => {
    setViewed(id);
    setPromptText(prompt);
    setMaking(false);
    setAsText(false);
  };
  const changeRules = (rules: StyleRule[]) => own && void run(() => changeStyle(language, own.id, { rules }));

  const readRules = async (id: string) => {
    setReading(id);
    setRuleError(null);
    try {
      const { found } = await readStyleRules(language, id);
      if (alive.current && !found) setRuleError({ id, text: 'No clear habits were found in these scripts. Add more of them, or write a rule yourself.' });
    } catch (err) {
      if (alive.current) setRuleError({ id, text: `The rules could not be read: ${said(err)}` });
    } finally {
      if (alive.current) setReading((now) => (now === id ? null : now));
    }
  };
  const make = (name: string, picked: StyleSource[]) =>
    void run(async () => {
      const { made } = await makeStyle({ language, name, ...styleFrom(picked, language) });
      if (!alive.current) return;
      view(made);
      setTab('rules');
      void readRules(made);
    });

  const share = () =>
    own &&
    void run(async () => {
      const { name, text } = styleFile(await fetchWholeStyle(language, own.id));
      const out = await saveFileAs(new Blob([text], { type: 'application/json' }), name, { description: 'Dhvani style', mime: 'application/json', extension: PRESET_FILE_EXTENSION });
      if (out.status === 'saved') tell('done', `Saved as ${out.name}. A colleague opens it here with “Open a style file”.`);
    });
  const openFile = (file: File | undefined) =>
    file &&
    void run(async () => {
      const found = stylesInFile(await file.text());
      if (!found.length) throw new Error(`There is no translation style in ${file.name}.`);
      let last = { made: '', language: '' };
      for (const style of found) last = { made: (await addWholeStyle(style)).made, language: style.language };
      if (!alive.current) return;
      if (last.language === language) view(last.made);
      tell('done', found.length === 1 ? (last.language === language ? `Added “${found[0].name}”.` : `Added “${found[0].name}” to ${last.language}.`) : `Added ${found.length} styles.`);
    });
  const remove = (id: string) =>
    void run(async () => {
      const { removed: whole } = await removeStyle(language, id);
      if (viewed === id) view(DEFAULT_PROMPT_PRESET_ID, getPresetById(DEFAULT_PROMPT_PRESET_ID).prompt);
      setRemoved(whole);
    });
  const putBack = () =>
    removed &&
    void run(async () => {
      const { made } = await addWholeStyle(removed);
      setRemoved(null);
      if (removed.language === language) view(made);
    });

  /** Makes the style looked at the one in use; edits to a saved prompt are written back into it. */
  const commit = () => {
    if (own) onSavePrompt(getPresetById(DEFAULT_PROMPT_PRESET_ID).prompt, own.id);
    else {
      if (saved && promptText !== saved.prompt) setSavedPrompts(updateSavedPromptText(saved.id, promptText));
      onSavePrompt(promptText, viewed);
    }
    // Dub many and AI apps have no project to say it: they take the one last put in use.
    void chooseStyle(language, own?.id ?? null).catch(() => {});
  };
  // Looking at another language's styles says nothing about the project, which has its own.
  const elsewhere = language !== targetLanguage;
  // For another language only an own style can be picked: the others are one choice for every language, made in a project.
  const nothingToDo = elsewhere ? !own : viewed === inUse && !edited;
  const use = () => leave('use', useIt);
  const useIt = () => {
    if (nothingToDo) return onClose();
    if (elsewhere && own)
      return void run(() => chooseStyle(language, own.id)).then((done) => {
        if (!done) return;
        keepStyleChoice(language, own.id);
        tell('done', `New ${language} projects and Dub many are written in “${own.name}” from now on.`);
      });
    commit();
    onClose();
  };
  const saveAs = (name: string) => {
    const { list, saved: kept, replaced } = saveNamedPrompt(name, promptText);
    setSavedPrompts(list);
    setViewed(kept.id);
    // Looking at another language, the open project keeps the style it has.
    if (!elsewhere) onSavePrompt(promptText, kept.id);
    tell('done', replaced ? `Updated “${kept.name}”.` : `Saved as “${kept.name}”.`);
  };
  /** Until the page is drawn with the style just put in use, its requests still name the one before. */
  const drawn = () => new Promise((done) => setTimeout(done, 0));
  const latest = useRef({ retranslate: onRetranslateSegments, retranscribe: onRetranscribeAudio });
  latest.current = { retranslate: onRetranslateSegments, retranscribe: onRetranscribeAudio };
  const retranslate = async (fast: boolean) => {
    commit();
    setFastRunning(fast);
    await drawn();
    try {
      await latest.current.retranslate?.(promptText, { fast });
      if (alive.current) tell('done', `Re-translated in ${targetLanguage}.`);
    } catch {
      // The failure is shown in the job's warning banner.
    } finally {
      if (alive.current) setFastRunning(false);
    }
  };
  const retranscribe = async () => {
    commit();
    setTranscribing(true);
    await drawn();
    try {
      await latest.current.retranscribe?.(promptText);
      if (alive.current) tell('done', 'Transcribed again. Choose translate or your own script next.');
    } catch {
      // Shown by the page.
    } finally {
      if (alive.current) setTranscribing(false);
    }
  };

  const counts = own ?? styles?.common ?? null;
  const tabs: { id: StyleTab; label: string; count?: number }[] = [
    { id: 'rules', label: own || missing ? 'Rules' : 'Instructions', ...(own && { count: own.rules.filter((r) => r.on).length }) },
    { id: 'sample', label: 'Sample' },
    { id: 'lines', label: 'Sentences', count: counts?.sentences },
    { id: 'words', label: 'Words', count: counts?.words },
  ];
  const showsText = Boolean(own) && tab === 'rules' && (asText || own!.text !== null);
  const label = 'px-1 text-[12px] font-semibold text-slate-500';

  return (
    <ToolWindow
      onClose={close}
      title="Translation style"
      subtitle={`How Dhvani writes your ${language}`}
      icon={AlignLeft}
      tone="indigo"
      widthClassName="max-w-[62rem]"
      heightClassName="h-[44rem]"
      titleId="translation-style-title"
      closeDisabled={isTranslating || transcribing}
      closeOnBackdrop={!unkept}
      bodyScrolls={false}
      headerExtra={<Select value={language} onChange={(to) => leave(`language ${to}`, () => { setLanguage(to); setMaking(false); setAsText(false); })} options={languageOptions(languages)} ariaLabel="Dub language" disabled={working} className="w-40" />}
      footer={
        <>
          {own ? (
            <button type="button" onClick={share} disabled={working || making} className={toolSecondaryButton}>
              <Upload className="h-4 w-4" aria-hidden="true" /> Share with my team
            </button>
          ) : (
            <button type="button" onClick={() => setPromptText(baseText)} disabled={!edited || working} className={toolTextButton}>
              {isSaved(viewed) ? 'Reset to the saved text' : "Reset to the style's own text"}
            </button>
          )}
          {removed ? (
            <span role="status" className="flex min-w-0 flex-1 items-center justify-end gap-2 text-[12.5px] text-slate-300">
              <span className={`min-w-0 truncate ${notice?.kind === 'error' ? 'text-rose-200' : ''}`} title={notice?.text}>{notice?.kind === 'error' ? notice.text : `Deleted “${removed.name}”`}</span>
              <button type="button" disabled={busy} onClick={putBack} className="cursor-default whitespace-nowrap font-medium text-indigo-300 hover:text-indigo-200">Put back</button>
            </span>
          ) : (
            <span role={notice?.kind === 'error' ? 'alert' : 'status'} title={notice?.text} className={`min-w-0 flex-1 truncate text-right text-[12.5px] ${notice?.kind === 'error' ? 'text-rose-200' : notice ? 'text-emerald-200' : 'text-slate-500'}`}>
              {notice?.text ?? 'Kept on this computer'}
            </span>
          )}
          <button type="button" onClick={use} disabled={working || making || (missing && !styles)} className={toolPrimaryButton}>
            <StableLabel at={nothingToDo ? 1 : 0}>{['Use this style', 'Done']}</StableLabel>
          </button>
        </>
      }
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[18rem_minmax(0,1fr)] md:overflow-hidden">
        <div role="radiogroup" aria-label="Style" className="flex min-h-0 flex-col gap-1.5 border-b border-edge bg-slate-950/40 p-3.5 [scrollbar-width:thin] md:overflow-y-auto md:border-b-0 md:border-r">
          <span className={label}>Yours</span>
          {readError && !styles && <p role="alert" className="px-1 text-[12px] leading-snug text-rose-200">{readError}</p>}
          {!styles && !readError && (
            <p role="status" className="flex items-center gap-2 px-1 py-1 text-[12px] text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Loading…
            </p>
          )}
          {styles?.styles.map((style) => (
            <Row
              key={style.id}
              on={!making && style.id === viewed}
              inUse={!elsewhere && style.id === inUse}
              name={style.name}
              note={styleLine(style) || 'Nothing in it yet'}
              disabled={working}
              onPick={() => leave(style.id, () => view(style.id))}
              onRename={(name) => (name.trim() ? run(() => changeStyle(language, style.id, { name })) : false)}
              onDelete={() => remove(style.id)}
            />
          ))}
          {savedPrompts.map((prompt) => (
            <Row
              key={prompt.id}
              on={!making && prompt.id === viewed}
              inUse={!elsewhere && prompt.id === inUse}
              name={prompt.name}
              note={prompt.prompt.trim().split('\n')[0] || 'No instructions'}
              disabled={working}
              onPick={() => leave(prompt.id, () => view(prompt.id, prompt.prompt))}
              onRename={(name) => {
                const list = renameSavedPrompt(prompt.id, name);
                if (list) setSavedPrompts(list);
                else tell('error', name.trim() ? `Another prompt is already called “${name.trim()}”.` : 'A name is needed.');
                return Boolean(list);
              }}
              onDelete={() => {
                setSavedPrompts(deleteSavedPrompt(prompt.id));
                // The text stays in the box, now as custom instructions.
                if (viewed === prompt.id) setViewed('custom');
                tell('done', `Deleted “${prompt.name}”.`);
              }}
            />
          ))}
          <button
            type="button"
            onClick={() =>
              leave('make', () => {
                setMaking(true);
                setNotice(null);
              })
            }
            disabled={working || !styles}
            className={`flex h-9 shrink-0 cursor-default items-center justify-center gap-1.5 rounded-[9px] border border-dashed text-[13px] font-medium disabled:opacity-40 ${making ? 'border-indigo-400 bg-indigo-500/10 text-slate-100' : 'border-slate-600 text-slate-200 hover:bg-slate-800'}`}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Make from my scripts
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={working || !styles} className="flex h-8 shrink-0 cursor-default items-center justify-center gap-1.5 rounded-[9px] text-[12.5px] text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40">
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" /> Open a style file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={`${PRESET_FILE_EXTENSION},.json,application/json`}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              openFile(file);
            }}
          />
          <span className={`${label} mt-2`}>Comes with Dhvani</span>
          {TRANSLATION_PRESETS.map((one) => (
            <Row key={one.id} on={!making && one.id === viewed} inUse={!elsewhere && one.id === inUse} name={one.name} note={one.shortDesc} badge={one.badge} disabled={working} onPick={() => leave(one.id, () => view(one.id, one.prompt))} />
          ))}
        </div>

        <div className="flex min-h-[26rem] min-w-0 flex-col md:min-h-0">
          {making ? (
            <>
              <h3 className="flex h-12 shrink-0 items-center border-b border-edge px-5 text-[14.5px] font-semibold text-slate-100">A style from your {language} scripts</h3>
              <StyleMake key={language} language={language} projects={projects} common={styles?.common ?? null} openId={openId} busy={busy} error={notice?.kind === 'error' ? notice.text : null} onMake={make} onCancel={() => setMaking(false)} />
            </>
          ) : (
            <>
              <div className="flex shrink-0 items-center gap-3 px-5 pt-3">
                <h3 className="min-w-0 flex-1 truncate text-[14.5px] font-semibold text-slate-100">{baseName}</h3>
                <button
                  type="button"
                  onClick={() =>
                    leave('text', () => {
                      setTab('rules');
                      setAsText(true);
                    })
                  }
                  disabled={!own || showsText || working}
                  className={`${toolSecondaryButton} h-7! px-2.5! text-[12px]! ${own ? '' : 'invisible'}`}
                >
                  Edit as text
                </button>
              </div>
              <div role="tablist" aria-label="What is in the style" className="flex shrink-0 gap-5 border-b border-edge px-5">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => (t.id === tab ? undefined : leave(`tab ${t.id}`, () => setTab(t.id)))}
                    className={`h-9 cursor-default border-b-2 text-[13px] font-medium ${tab === t.id ? 'border-indigo-500 text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-100'}`}
                  >
                    {t.label}
                    {t.count ? <span className="ml-1.5 font-normal tabular-nums text-slate-500">{t.count.toLocaleString('en')}</span> : null}
                  </button>
                ))}
              </div>
              {missing ? (
                <p role="status" className="flex items-center gap-2 px-5 py-4 text-[13px] text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
                </p>
              ) : tab === 'rules' ? (
                own ? (
                  showsText ? (
                    <StyleText key={`${own.id}${own.text === null}`} style={own} busy={busy} onText={(text) => run(() => changeStyle(language, own.id, { text }))} onClose={() => setAsText(false)} onUnkept={setUnkept} />
                  ) : (
                    <StyleRules key={own.id} style={own} busy={busy} reading={reading === own.id} readError={ruleError?.id === own.id ? ruleError.text : null} onRead={() => void readRules(own.id)} onRules={changeRules} onUnkept={setUnkept} />
                  )
                ) : (
                  <StyleInstructions
                    text={promptText}
                    onText={setPromptText}
                    baseName={baseName}
                    edited={edited}
                    savedNames={savedPrompts.map((p) => p.name)}
                    onSaveAs={saveAs}
                    targetLanguage={targetLanguage}
                    busy={working}
                    isTranslating={isTranslating}
                    fastRunning={fastRunning}
                    isTranscribing={transcribing}
                    cueText={segmentCount > 0 ? `${segmentCount} ${segmentCount === 1 ? 'cue' : 'cues'}` : 'the cues'}
                    lengthText={audioDuration > 0 ? `${Math.floor(audioDuration / 60)}:${String(Math.round(audioDuration % 60)).padStart(2, '0')}` : null}
                    onRetranslate={!elsewhere && segmentCount > 0 && onRetranslateSegments ? (fast) => void retranslate(fast) : undefined}
                    onRetranscribe={!elsewhere && onRetranscribeAudio ? () => void retranscribe() : undefined}
                    preview={translationPreview}
                  />
                )
              ) : tab === 'sample' ? (
                <StyleSample key={book} language={language} book={book} projects={projects} onUnkept={setUnkept} />
              ) : tab === 'lines' ? (
                <StyleLines key={book} language={language} book={book} styleName={baseName} script={elsewhere ? null : script} projectName={projectName} />
              ) : (
                <StyleWords key={book} language={language} book={book} styleName={baseName} own={Boolean(own)} />
              )}
            </>
          )}
        </div>
      </div>
    </ToolWindow>
  );
};
