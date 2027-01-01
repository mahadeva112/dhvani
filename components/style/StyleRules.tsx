import React, { useState } from 'react';
import { ArrowRight, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toolPrimaryButton, toolSecondaryButton } from '../ToolWindow';
import { StableLabel } from '../StableLabel';
import type { OwnStyle, StyleRule } from '../../services/ownStyles';
import { MAX_STYLE_TEXT } from '../../services/ownStyles';
import { Switch, field, iconButton, partBody, partFoot, useUnkept } from './parts';

/**
 * The rules of an own style, each with a line of the user's before and after.
 * They are read from the corrections on a button, never by themselves; one
 * the user writes, changes or switches off is never replaced.
 */

const RuleForm: React.FC<{ rule?: StyleRule; busy: boolean; onUnkept: (unkept: boolean) => void; onSave: (words: { title: string; say: string }) => void; onCancel: () => void }> = ({ rule, busy, onUnkept, onSave, onCancel }) => {
  const [title, setTitle] = useState(rule?.title ?? '');
  const [say, setSay] = useState(rule?.say ?? '');
  const ready = Boolean(title.trim() || say.trim()) && !busy;
  const changed = title !== (rule?.title ?? '') || say !== (rule?.say ?? '');
  useUnkept(changed, onUnkept);
  return (
    <form
      className="flex flex-col gap-2 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSave({ title: title.trim(), say: say.trim() });
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onCancel();
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={90} placeholder="The rule in a few words" aria-label="The rule in a few words" className={`${field} h-9 rounded-[9px] px-3 text-[13px]`} />
      <textarea value={say} onChange={(e) => setSay(e.target.value)} maxLength={600} rows={2} placeholder="What the translator should do, and when. In any language." aria-label="What the translator should do" className={`${field} resize-none rounded-[9px] px-3 py-2 text-[13px] leading-relaxed`} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={`${toolSecondaryButton} h-8!`}>Cancel</button>
        <button type="submit" disabled={!ready} className={`${toolPrimaryButton} h-8!`}>{rule ? 'Save the rule' : 'Add the rule'}</button>
      </div>
    </form>
  );
};

const sentences = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'sentence' : 'sentences'}`;

export const StyleRules: React.FC<{
  style: OwnStyle;
  busy: boolean;
  /** The rules are being read from the corrections. */
  reading: boolean;
  readError: string | null;
  onRead: () => void;
  onRules: (rules: StyleRule[]) => void;
  /** Told while a rule is being written. */
  onUnkept: (unkept: boolean) => void;
}> = ({ style, busy: changing, reading, readError, onRead, onRules, onUnkept }) => {
  // While they are read again, the rules read before may be gone in a moment: none is changed meanwhile.
  const busy = changing || reading;
  const [editing, setEditing] = useState<string | null>(null);
  const { rules } = style;
  const edit = (id: string, change: Partial<StyleRule>) => onRules(rules.map((rule) => (rule.id === id ? { ...rule, ...change } : rule)));
  const fresh = Math.max(0, style.corrected - style.read);
  const canRead = style.sentences > 0;
  const note = reading
    ? 'Reading your scripts. This can take a minute.'
    : readError ??
      (!canRead
        ? 'Add sentences to this style, then Dhvani can read its rules from them.'
        : !style.read && !rules.length
          ? `Dhvani can read the rules of your style from its ${sentences(style.sentences)}.`
          : fresh
            ? `${sentences(fresh)} corrected since the rules were read.`
            : 'Switch off a rule that is not yours, or write it your way.');

  return (
    <>
      <div className={partBody}>
        {rules.length === 0 && editing !== 'new' && (
          <p className="py-4 text-[13px] leading-relaxed text-slate-400">
            No rules yet. A rule is one habit of your writing, such as “End a line with । and not with !”.
          </p>
        )}
        <ul className="divide-y divide-edge">
          {rules.map((rule) =>
            editing === rule.id ? (
              <li key={rule.id}>
                <RuleForm
                  rule={rule}
                  busy={busy}
                  onUnkept={onUnkept}
                  onCancel={() => setEditing(null)}
                  onSave={({ title, say }) => {
                    edit(rule.id, { title: title || say, say, mine: true });
                    setEditing(null);
                  }}
                />
              </li>
            ) : (
              <li key={rule.id} className="group flex items-start gap-3.5 py-3">
                <Switch on={rule.on} label={`Use the rule: ${rule.title}`} disabled={busy} onChange={() => edit(rule.id, { on: !rule.on })} className="mt-px" />
                <div className={`min-w-0 flex-1 ${rule.on ? '' : 'opacity-50'}`}>
                  <p className="text-[13.5px] font-semibold text-slate-100">{rule.title}</p>
                  {rule.say && <p className="mt-0.5 text-[12.5px] leading-relaxed text-slate-400">{rule.say}</p>}
                  {rule.now && (
                    <p className="mt-1 text-[14.5px] leading-relaxed text-slate-100" title={rule.english}>
                      {rule.was && (
                        <>
                          <span className="text-slate-500">{rule.was}</span>
                          <ArrowRight className="mx-2 inline h-3.5 w-3.5 text-slate-500" aria-label="to" />
                        </>
                      )}
                      {rule.now}
                    </p>
                  )}
                </div>
                <span className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                  <button type="button" disabled={busy} onClick={() => setEditing(rule.id)} title="Change the rule" aria-label={`Change the rule: ${rule.title}`} className={iconButton}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button type="button" disabled={busy} onClick={() => onRules(rules.filter((r) => r.id !== rule.id))} title="Take the rule out" aria-label={`Take out the rule: ${rule.title}`} className={iconButton}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              </li>
            )
          )}
        </ul>
        {editing === 'new' ? (
          <RuleForm
            busy={busy}
            onUnkept={onUnkept}
            onCancel={() => setEditing(null)}
            onSave={({ title, say }) => {
              onRules([...rules, { id: crypto.randomUUID(), title: title || say, say, on: true, mine: true }]);
              setEditing(null);
            }}
          />
        ) : (
          <button type="button" onClick={() => setEditing('new')} disabled={busy} className="my-2 flex h-9 cursor-default items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Write a rule
          </button>
        )}
      </div>
      <div className={partFoot}>
        <span role={readError ? 'alert' : 'status'} className={`min-w-0 flex-1 truncate ${readError && !reading ? 'text-rose-200' : ''}`} title={note}>{note}</span>
        <button type="button" onClick={onRead} disabled={!canRead || busy || editing !== null} title="Uses your translation engine" className={`${toolSecondaryButton} h-8!`}>
          <StableLabel at={reading ? 1 : 0} className="gap-2">
            {[style.read || rules.some((r) => !r.mine) ? 'Read them again' : 'Read the rules', <React.Fragment key="busy"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Reading…</React.Fragment>]}
          </StableLabel>
        </button>
      </div>
    </>
  );
};

/** An own style's instructions as one text, for who would rather write it all themselves. */
export const StyleText: React.FC<{ style: OwnStyle; busy: boolean; onText: (text: string | null) => Promise<boolean>; onClose: () => void; onUnkept: (unkept: boolean) => void }> = ({ style, busy, onText, onClose, onUnkept }) => {
  const [draft, setDraft] = useState(style.text ?? style.composed);
  const [sure, setSure] = useState(false);
  const changed = draft.trim() !== (style.text ?? style.composed).trim();
  useUnkept(changed, onUnkept);
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col px-5 py-4">
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_STYLE_TEXT} aria-label={`Instructions of ${style.name}`} spellCheck={false} className={`${field} min-h-[12rem] flex-1 resize-none rounded-xl px-3.5 py-3 text-[13px] leading-relaxed [scrollbar-width:thin]`} />
      </div>
      <div className={partFoot}>
        <span className="min-w-0 flex-1 truncate">{style.text ? 'Your own text is used. The rules are set aside.' : 'What you save here is used in place of the rules.'}</span>
        {style.text ? (
          <button
            type="button"
            disabled={busy}
            onBlur={() => setSure(false)}
            onClick={() => {
              if (!sure) return setSure(true);
              void onText(null).then((done) => done && onClose());
            }}
            className={`${toolSecondaryButton} h-8! ${sure ? 'border-red-500/40! text-red-300!' : ''}`}
          >
            <StableLabel at={sure ? 1 : 0}>{['Back to the rules', 'Lose this text?']}</StableLabel>
          </button>
        ) : (
          <button type="button" onClick={onClose} className={`${toolSecondaryButton} h-8!`}>Back to the rules</button>
        )}
        <button type="button" disabled={!changed || !draft.trim() || busy} onClick={() => void onText(draft)} className={`${toolPrimaryButton} h-8!`}>Save the text</button>
      </div>
    </>
  );
};
