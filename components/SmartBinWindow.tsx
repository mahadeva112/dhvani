import React, { useState } from 'react';
import { Folder, Minus, Plus, Trash2 } from 'lucide-react';
import { FIELDS, fieldOf, newRule, sayRules, type Rule, type RuleField, type SmartBin } from '../services/smartBins';
import { Select } from './Select';
import { ToolWindow } from './ToolWindow';

/** A smart bin's rules, and what they find while they are being set. */
export const SmartBinWindow: React.FC<{
  bin: SmartBin;
  /** Not in the list yet. */
  fresh: boolean;
  /** The project's own bins, for the Bin rule. */
  bins: string[];
  /** What the rules find now, by name. */
  find: (bin: SmartBin) => string[];
  onSave: (bin: SmartBin) => void;
  onDelete: () => void;
  onClose: () => void;
}> = ({ bin, fresh, bins, find, onSave, onDelete, onClose }) => {
  const [now, setNow] = useState(bin);
  const found = find(now);
  const words = sayRules(now);
  const setRule = (n: number, rule: Rule) => setNow({ ...now, rules: now.rules.map((r, i) => (i === n ? rule : r)) });
  const box = 'h-7 min-w-0 px-2 rounded-md bg-slate-950 border border-slate-700 text-[12px] text-white placeholder:text-slate-500 outline-none focus:border-indigo-400';
  const save = () => words && onSave({ ...now, name: now.name.trim() || words.slice(0, 40) });
  return (
    <ToolWindow
      onClose={onClose}
      title={fresh ? 'New smart bin' : 'Smart bin'}
      icon={Folder}
      tone="indigo"
      widthClassName="max-w-[36rem]"
      closeOnBackdrop={false}
      bodyClassName="px-5 pt-4 pb-4"
      footer={
        <>
          {!fresh && (
            <button type="button" onClick={onDelete} className="h-8 px-2.5 rounded-md inline-flex items-center gap-1.5 text-[12px] whitespace-nowrap text-slate-400 hover:text-rose-300 cursor-default">
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          )}
          <span className="ml-auto" />
          <button type="button" onClick={onClose} className="h-8 px-3 rounded-md text-[12px] whitespace-nowrap text-slate-300 hover:text-white hover:bg-slate-800 cursor-default">Cancel</button>
          <button type="button" onClick={save} disabled={!words} className="h-8 px-3.5 rounded-md bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-[12px] font-medium whitespace-nowrap text-white cursor-default">{fresh ? 'Make it' : 'Save'}</button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <input
          autoFocus
          value={now.name}
          maxLength={40}
          onChange={(e) => setNow({ ...now, name: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder={words || 'Name'}
          aria-label="Name of the smart bin"
          className={`${box} h-8 w-full`}
        />
        <div className="flex items-center gap-2 text-[12px] text-slate-400">
          Files that fit
          <Select size="sm" segmented ariaLabel="How the rules count" value={now.match} onChange={(match) => setNow({ ...now, match: match as SmartBin['match'] })} options={[{ value: 'all', label: 'All of these' }, { value: 'any', label: 'Any of these' }]} />
        </div>
        <ul className="flex flex-col gap-1.5">
          {now.rules.map((rule, n) => {
            const f = fieldOf(rule.field);
            const values = f.values ?? (rule.field === 'bin' && bins.length > 0 ? bins.map((b): [string, string] => [b, b]) : null);
            return (
              <li key={n} className="flex items-center gap-1.5">
                <Select size="sm" ariaLabel="Rule" className="w-36" searchable={false} value={rule.field} onChange={(field) => setRule(n, newRule(field as RuleField))} options={FIELDS.map((x) => ({ value: x.field, label: x.label }))} />
                <Select size="sm" ariaLabel={f.label} className="w-36" value={rule.op} onChange={(op) => setRule(n, { ...rule, op })} options={f.ops.map(([value, label]) => ({ value, label }))} />
                {rule.field === 'used' ? (
                  <span className="flex-1" />
                ) : values ? (
                  <Select size="sm" ariaLabel={`${f.label}: value`} className="flex-1 min-w-0" placeholder="Pick one" value={rule.value} onChange={(value) => setRule(n, { ...rule, value })} options={values.map(([value, label]) => ({ value, label }))} />
                ) : (
                  <span className="flex-1 min-w-0 flex items-center gap-1.5">
                    <input
                      value={rule.value}
                      inputMode={f.unit ? 'decimal' : 'text'}
                      onChange={(e) => setRule(n, { ...rule, value: f.unit ? e.target.value.replace(/[^\d.]/g, '') : e.target.value })}
                      onKeyDown={(e) => e.key === 'Enter' && save()}
                      placeholder={rule.field === 'type' ? 'mov, mp4, png' : rule.field === 'bin' ? 'Name of a bin' : f.unit ? '0' : 'Words'}
                      aria-label={`${f.label}: value`}
                      className={`${box} ${f.unit ? 'w-20 text-right tabular-nums' : 'flex-1'}`}
                    />
                    {f.unit && <span className="text-[12px] text-slate-400">{f.unit}</span>}
                  </span>
                )}
                <button type="button" disabled={now.rules.length < 2} onClick={() => setNow({ ...now, rules: now.rules.filter((_, i) => i !== n) })} title="Take this rule off" aria-label={`Take off rule ${n + 1}`} className="shrink-0 w-7 h-7 grid place-items-center rounded-md text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 cursor-default">
                  <Minus className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" disabled={now.rules.length >= 12} onClick={() => setNow({ ...now, rules: [...now.rules, newRule(FIELDS.find((f) => !now.rules.some((r) => r.field === f.field))?.field)] })} className="self-start h-7 px-2 rounded-md inline-flex items-center gap-1.5 text-[12px] text-indigo-300 hover:text-indigo-200 hover:bg-slate-800 cursor-default">
          <Plus className="w-3.5 h-3.5" /> Add a rule
        </button>
        <p role="status" className="text-[12px] text-slate-400">
          {!words ? 'Fill in a rule to see what it finds.' : found.length === 0 ? 'Nothing in this project fits yet.' : (
            <>
              <span className="text-slate-100 tabular-nums">{found.length}</span> {found.length === 1 ? 'file fits' : 'files fit'}: {found.slice(0, 3).join(', ')}{found.length > 3 ? ` and ${found.length - 3} more` : ''}
            </>
          )}
        </p>
      </div>
    </ToolWindow>
  );
};
