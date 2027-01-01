import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, ArrowUpFromLine, Check, Package } from 'lucide-react';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { saveFileAs } from '../services/saveFile';
import { addWholeStyle, stylesInFile } from '../services/ownStyles';
import {
  PRESET_FILE_EXTENSION,
  PRESET_KINDS,
  buildPresetFile,
  importPresets,
  loadPresetLists,
  mergePresets,
  parsePresetFile,
  presetFileName,
  presetName,
  type ImportSummary,
  type PresetKind,
  type PresetLists,
} from '../services/presetShare';

/*
 * Presets, like DaVinci's preset export: pick your saved looks and settings,
 * Export them to one .dhvanipreset file, and send it. Whoever gets it opens
 * this window, Imports the file and ticks what to add. Import only adds.
 */

const OPEN_PRESETS_EVENT = 'dhvani:open-presets';
type ShareTab = 'export' | 'import';
type ShareScope = { kind: PresetKind; tab: ShareTab };
export const openPresetShare = (scope?: ShareScope) => window.dispatchEvent(new CustomEvent(OPEN_PRESETS_EVENT, { detail: scope }));

const withinScope = (lists: PresetLists, scope: ShareScope | null): PresetLists =>
  scope ? { [scope.kind]: lists[scope.kind] } : lists;

export const presetShareSummary = () => {
  const lists = loadPresetLists();
  const n = PRESET_KINDS.reduce((sum, k) => sum + lists[k.kind].length, 0);
  return n ? `${n} saved` : null;
};

type Picks = Record<string, boolean>;
const pickKey = (kind: PresetKind, i: number) => `${kind}:${i}`;
const allPicked = (lists: PresetLists): Picks => {
  const out: Picks = {};
  for (const { kind } of PRESET_KINDS) (lists[kind] ?? []).forEach((_, i) => (out[pickKey(kind, i)] = true));
  return out;
};
const pickedLists = (lists: PresetLists, picks: Picks): PresetLists => {
  const out: PresetLists = {};
  for (const { kind } of PRESET_KINDS) {
    const list = (lists[kind] ?? []).filter((_, i) => picks[pickKey(kind, i)]);
    if (list.length) out[kind] = list;
  }
  return out;
};
const count = (lists: PresetLists) => PRESET_KINDS.reduce((n, k) => n + (lists[k.kind]?.length ?? 0), 0);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const Box: React.FC<{ on: boolean; mixed?: boolean }> = ({ on, mixed }) => (
  <span
    className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center ${
      on || mixed ? 'bg-indigo-500 border-indigo-400' : 'border-slate-600 bg-slate-950'
    }`}
  >
    {on ? <Check className="w-3 h-3 text-white" /> : mixed ? <span className="w-2 h-0.5 bg-white rounded" /> : null}
  </span>
);

/** The kinds and their presets with tick boxes; `note` says what import would do with one. */
const PresetPicker: React.FC<{
  lists: PresetLists;
  picks: Picks;
  setPicks: React.Dispatch<React.SetStateAction<Picks>>;
  note?: (kind: PresetKind, i: number) => string | null;
}> = ({ lists, picks, setPicks, note }) => (
  <div className="flex flex-col gap-3">
    {PRESET_KINDS.filter((k) => lists[k.kind]?.length).map((spec) => {
      const list = lists[spec.kind]!;
      const keys = list.map((_, i) => pickKey(spec.kind, i));
      const on = keys.filter((k) => picks[k]).length;
      return (
        <div key={spec.kind} className="rounded-xl border border-slate-700/70 bg-slate-950/40">
          <button
            type="button"
            onClick={() => setPicks((p) => ({ ...p, ...Object.fromEntries(keys.map((k) => [k, on !== keys.length])) }))}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-left cursor-default"
            title={spec.hint}
          >
            <Box on={on === keys.length} mixed={on > 0 && on < keys.length} />
            <span className="text-[13px] font-semibold text-slate-200">{spec.label}</span>
            <span className="text-[12px] text-slate-500">
              {on}/{keys.length}
            </span>
            <span className="ml-auto truncate text-[11.5px] text-slate-500">{spec.hint}</span>
          </button>
          <div className="border-t border-slate-800 px-1.5 py-1 grid grid-cols-2 gap-x-1">
            {list.map((item, i) => {
              const key = pickKey(spec.kind, i);
              const what = note?.(spec.kind, i);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPicks((p) => ({ ...p, [key]: !p[key] }))}
                  className="min-w-0 flex items-center gap-2 px-1.5 py-1 rounded-md hover:bg-slate-800/60 text-left cursor-default"
                >
                  <Box on={!!picks[key]} />
                  <span className="truncate text-[12.5px] text-slate-300">{presetName(spec.kind, item)}</span>
                  {what && <span className="ml-auto shrink-0 text-[11px] text-slate-500">{what}</span>}
                </button>
              );
            })}
          </div>
        </div>
      );
    })}
  </div>
);

const summaryText = (summary: ImportSummary) => {
  let added = 0;
  let skipped = 0;
  let renamed = 0;
  let full = 0;
  for (const r of Object.values(summary)) {
    if (!r) continue;
    added += r.added;
    skipped += r.skipped;
    renamed += r.renamed;
    full += r.full;
  }
  return [
    `Added ${plural(added, 'preset')}`,
    renamed ? `${renamed} renamed to avoid name conflicts` : '',
    skipped ? `${skipped} already here, skipped` : '',
    full ? `${full} left out: Sync presets keep 30` : '',
  ]
    .filter(Boolean)
    .join(' · ');
};

export const PresetShareWindow: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ShareTab>('export');
  const [scope, setScope] = useState<ShareScope | null>(null);
  const [mine, setMine] = useState<PresetLists>({});
  const [exportPicks, setExportPicks] = useState<Picks>({});
  const [incoming, setIncoming] = useState<{ name: string; lists: PresetLists } | null>(null);
  const [importPicks, setImportPicks] = useState<Picks>({});
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileRead = useRef(0);

  useEffect(() => {
    const onOpen = (event: Event) => {
      fileRead.current += 1;
      const nextScope = (event as CustomEvent<ShareScope | null>).detail;
      const lists = withinScope(loadPresetLists(), nextScope);
      setScope(nextScope);
      setMine(lists);
      setExportPicks(allPicked(lists));
      setIncoming(null);
      setMessage(null);
      setTab(nextScope?.tab ?? (count(lists) ? 'export' : 'import'));
      setOpen(true);
    };
    window.addEventListener(OPEN_PRESETS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PRESETS_EVENT, onOpen);
  }, []);

  /** What import would do with each preset in the file, against what is here now. */
  const notes = useMemo(() => {
    const out: Record<string, string> = {};
    if (!incoming) return out;
    for (const { kind } of PRESET_KINDS) {
      (incoming.lists[kind] ?? []).forEach((item, i) => {
        const r = mergePresets(kind, mine[kind] ?? [], [item]);
        out[pickKey(kind, i)] = r.skipped ? 'already here' : r.full ? 'list full' : r.renamed ? `as ${presetName(kind, r.list[r.list.length - 1])}` : 'new';
      });
    }
    return out;
  }, [incoming, mine]);

  if (!open) return null;
  const scopedLabel = PRESET_KINDS.find((spec) => spec.kind === scope?.kind)?.label;
  const close = () => {
    fileRead.current += 1;
    setOpen(false);
  };
  const toExport = pickedLists(mine, exportPicks);
  const toImport = incoming ? pickedLists(incoming.lists, importPicks) : {};

  const doExport = async () => {
    setMessage(null);
    const file = buildPresetFile(toExport);
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    try {
      const out = await saveFileAs(blob, presetFileName(toExport), { description: 'Dhvani presets', mime: 'application/json', extension: PRESET_FILE_EXTENSION });
      if (out.status === 'saved') setMessage({ tone: 'ok', text: `Saved ${plural(count(toExport), 'preset')} to ${out.name}.` });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : 'The file could not be saved.' });
    }
  };

  const readFile = async (file: File) => {
    const request = ++fileRead.current;
    setMessage(null);
    try {
      const text = await file.text();
      if (request !== fileRead.current) return;
      // Translation styles are kept by the backend, not with these lists (services/ownStyles.ts).
      const styles = scope ? [] : stylesInFile(text);
      for (const style of styles) await addWholeStyle(style);
      if (request !== fileRead.current) return;
      let all: PresetLists = {};
      try {
        all = parsePresetFile(text);
      } catch (e) {
        if (!styles.length) throw e;
      }
      if (styles.length) setMessage({ tone: 'ok', text: `Added ${styles.map((s) => `the ${s.language} translation style “${s.name}”`).join(', ')}. Pick it in Translation style.` });
      if (styles.length && !count(all)) return;
      const lists = withinScope(all, scope);
      if (!count(lists)) throw new Error(`This file has no ${scopedLabel} to import.`);
      const here = loadPresetLists();
      setMine(withinScope(here, scope));
      setIncoming({ name: file.name, lists });
      // Presets already here start unticked: importing them would do nothing.
      const picks = allPicked(lists);
      for (const { kind } of PRESET_KINDS)
        (lists[kind] ?? []).forEach((item, i) => {
          if (mergePresets(kind, here[kind], [item]).skipped) picks[pickKey(kind, i)] = false;
        });
      setImportPicks(picks);
      setTab('import');
    } catch (e) {
      if (request !== fileRead.current) return;
      setIncoming(null);
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : 'This file could not be read.' });
    }
  };

  const doImport = () => {
    try {
      const summary = importPresets(toImport);
      const lists = withinScope(loadPresetLists(), scope);
      setMine(lists);
      setExportPicks(allPicked(lists));
      setIncoming(null);
      setMessage({ tone: 'ok', text: summaryText(summary) });
    } catch {
      setMessage({ tone: 'error', text: 'The presets could not be saved on this computer.' });
    }
  };

  const tabButton = (id: ShareTab, label: string, Icon: React.ComponentType<{ className?: string }>) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => {
        setTab(id);
        setMessage(null);
      }}
      className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] cursor-default ${
        tab === id ? 'bg-indigo-500/25 text-indigo-50 font-medium ring-1 ring-inset ring-indigo-400/40' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
      }`}
    >
      <Icon className="w-4 h-4" />
      {label}
    </button>
  );

  const footer = (
    <>
      <span className={`flex-1 min-w-0 text-[12.5px] ${message?.tone === 'ok' ? 'text-emerald-300' : 'text-amber-300'}`}>{message?.text}</span>
      <button type="button" onClick={close} className={toolSecondaryButton}>
        Close
      </button>
      {tab === 'export' ? (
        <button type="button" onClick={doExport} disabled={!count(toExport)} className={toolPrimaryButton}>
          <ArrowUpFromLine className="w-4 h-4" />
          Export {count(toExport) ? plural(count(toExport), 'preset') : ''}
        </button>
      ) : incoming ? (
        <button type="button" onClick={doImport} disabled={!count(toImport)} className={toolPrimaryButton}>
          <ArrowDownToLine className="w-4 h-4" />
          Import {count(toImport) ? plural(count(toImport), 'preset') : ''}
        </button>
      ) : (
        <button type="button" onClick={() => fileInput.current?.click()} className={toolPrimaryButton}>
          <ArrowDownToLine className="w-4 h-4" />
          Choose a preset file
        </button>
      )}
    </>
  );

  return createPortal(
    <ToolWindow
      onClose={close}
      title={scopedLabel ?? 'Presets'}
      subtitle={scope ? undefined : 'Share your caption looks, text looks and settings with other Dhvani users'}
      icon={Package}
      tone="indigo"
      widthClassName="max-w-[40rem]"
      heightClassName="h-[min(36rem,85vh)]"
      layerClassName={scope ? 'z-[60]' : undefined}
      bodyClassName="px-5 py-4"
      footer={footer}
    >
      <input
        ref={fileInput}
        type="file"
        accept={`${PRESET_FILE_EXTENSION},.json`}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void readFile(f);
        }}
      />
      <div
        className="flex flex-col gap-3 min-h-full"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) void readFile(f);
        }}
      >
        <div role="tablist" className="flex gap-1 p-1 self-start rounded-xl border border-slate-700/70 bg-slate-950/50">
          {tabButton('export', 'Export', ArrowUpFromLine)}
          {tabButton('import', 'Import', ArrowDownToLine)}
        </div>
        {tab === 'export' ? (
          count(mine) ? (
            <>
              <p className="text-[12.5px] text-slate-400">Tick what to share. It all goes into one {PRESET_FILE_EXTENSION} file.</p>
              <PresetPicker lists={mine} picks={exportPicks} setPicks={setExportPicks} />
            </>
          ) : (
            <p className="text-[12.5px] text-slate-400 leading-relaxed">
              {scope ? `Save one of your ${scopedLabel} before exporting.` : 'Save a caption look, text look, SRT preset, sync preset or translation prompt to export it here.'}
            </p>
          )
        ) : incoming ? (
          <>
            <p className="text-[12.5px] text-slate-400">
              From <span className="text-slate-200">{incoming.name}</span>. Import only adds: nothing you have now changes. A different preset with a name you already use comes in with (2).
            </p>
            <PresetPicker lists={incoming.lists} picks={importPicks} setPicks={setImportPicks} note={(kind, i) => notes[pickKey(kind, i)] ?? null} />
            <button type="button" onClick={() => fileInput.current?.click()} className="self-start text-[12.5px] text-slate-400 hover:text-slate-100 cursor-default">
              Choose another file…
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="flex-1 min-h-[12rem] rounded-xl border border-dashed border-slate-600 hover:border-indigo-400 flex flex-col items-center justify-center gap-2 text-slate-400 hover:text-slate-100 cursor-default"
          >
            <ArrowDownToLine className="w-6 h-6" />
            <span className="text-[13px]">Drop a {PRESET_FILE_EXTENSION} file here, or click to choose one</span>
            {!scope && <span className="text-[11.5px] text-slate-500">Sync preset files exported before also work</span>}
          </button>
        )}
      </div>
    </ToolWindow>,
    document.body
  );
};
