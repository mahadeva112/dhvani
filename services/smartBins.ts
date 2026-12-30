import { mediaKey, mediaLength, mediaName, type MediaItem } from './videoEdit.ts';

/*
 * Smart bins (Studio step 2, 2026-12-30), as Resolve's: a bin that holds
 * whatever fits its rules, now and as files come and go. Kept on this
 * computer, for every project.
 */

export type RuleField = 'kind' | 'name' | 'keywords' | 'bin' | 'used' | 'length' | 'height' | 'shape' | 'type' | 'age';
export interface Rule {
  field: RuleField;
  op: string;
  value: string;
}
export interface SmartBin {
  id: string;
  name: string;
  /** Every rule has to fit, or any one of them. */
  match: 'all' | 'any';
  rules: Rule[];
}

type Choice = [value: string, label: string];
interface Field {
  field: RuleField;
  label: string;
  ops: Choice[];
  /** What can be picked, or what is typed: words, or a number with its unit. */
  values?: Choice[];
  unit?: string;
  start: string;
}
const HAS: Choice[] = [['has', 'has'], ['hasNot', 'does not have']];
const IS: Choice[] = [['is', 'is'], ['isNot', 'is not']];
export const FIELDS: Field[] = [
  { field: 'kind', label: 'Kind', ops: IS, values: [['video', 'Video'], ['image', 'Picture'], ['audio', 'Sound']], start: 'video' },
  { field: 'name', label: 'Name', ops: [...HAS, ['starts', 'starts with']], start: '' },
  { field: 'keywords', label: 'Keywords', ops: HAS, start: '' },
  { field: 'bin', label: 'Bin', ops: IS, start: '' },
  { field: 'used', label: 'On the timeline', ops: [['yes', 'yes'], ['no', 'not yet']], start: '' },
  { field: 'length', label: 'Length', ops: [['more', 'over'], ['less', 'under']], unit: 's', start: '10' },
  { field: 'height', label: 'Picture size', ops: [['least', 'at least'], ['less', 'under']], values: [['2160', '4K'], ['1440', '1440p'], ['1080', '1080p'], ['720', '720p']], start: '1080' },
  { field: 'shape', label: 'Shape', ops: IS, values: [['wide', 'Wide'], ['tall', 'Upright'], ['square', 'Square']], start: 'tall' },
  { field: 'type', label: 'File type', ops: IS, start: 'mov' },
  { field: 'age', label: 'File from', ops: [['less', 'the last'], ['more', 'more than']], unit: 'days', start: '7' },
];
export const fieldOf = (field: RuleField) => FIELDS.find((f) => f.field === field)!;
export const newRule = (field: RuleField = 'kind'): Rule => {
  const f = fieldOf(field);
  return { field, op: f.ops[0][0], value: f.start };
};

/** A rule whose value is still to be typed: it counts for nothing. */
const unset = (rule: Rule) => {
  const f = fieldOf(rule.field);
  return rule.field !== 'used' && !f.values && (f.unit ? !(Number(rule.value) >= 0) || rule.value.trim() === '' : rule.value.trim() === '');
};

export const ruleHolds = (rule: Rule, item: MediaItem, used: boolean, now = Date.now()): boolean => {
  const word = rule.value.trim().toLowerCase();
  const n = Number(rule.value);
  const size = item.width && item.height ? { w: item.width, h: item.height } : null;
  switch (rule.field) {
    case 'kind':
      return (item.kind === rule.value) === (rule.op === 'is');
    case 'name': {
      const name = `${mediaName(item)}\n${item.file.name}`.toLowerCase();
      return rule.op === 'starts' ? name.split('\n').some((x) => x.startsWith(word)) : name.includes(word) === (rule.op === 'has');
    }
    case 'keywords':
      return (item.keywords ?? '').toLowerCase().includes(word) === (rule.op === 'has');
    case 'bin':
      return ((item.bin ?? '').toLowerCase() === word) === (rule.op === 'is');
    case 'used':
      return used === (rule.op === 'yes');
    case 'length':
      return item.kind !== 'image' && (rule.op === 'more' ? mediaLength(item) > n : mediaLength(item) < n);
    // An upright 4K video is 4K too: by its short side.
    case 'height':
      return size !== null && (rule.op === 'least' ? Math.min(size.w, size.h) >= n : Math.min(size.w, size.h) < n);
    case 'shape': {
      if (!size) return false;
      const ratio = size.w / size.h;
      return (rule.value === (ratio > 1.05 ? 'wide' : ratio < 0.95 ? 'tall' : 'square')) === (rule.op === 'is');
    }
    case 'type':
      return (item.file.name.toLowerCase().split('.').pop() === word.replace(/^\./, '')) === (rule.op === 'is');
    case 'age': {
      const days = (now - item.file.lastModified) / 86_400_000;
      return rule.op === 'less' ? days <= n : days > n;
    }
  }
};

/** Whether a file belongs in the bin. One with nothing to go by yet holds nothing. */
export const inSmartBin = (bin: Pick<SmartBin, 'match' | 'rules'>, item: MediaItem, used: boolean, now = Date.now()): boolean => {
  const rules = bin.rules.filter((r) => !unset(r));
  if (rules.length === 0) return false;
  const holds = (r: Rule) => ruleHolds(r, item, used, now);
  return bin.match === 'any' ? rules.some(holds) : rules.every(holds);
};
export const isUsed = (used: ReadonlyMap<string, number>, item: MediaItem) => used.has(mediaKey(item.file));

/** Its rules in words, for a name when none is given. */
export const sayRules = ({ match, rules }: Pick<SmartBin, 'match' | 'rules'>): string =>
  rules
    .filter((r) => !unset(r))
    .map((r) => {
      const f = fieldOf(r.field);
      const value = f.values?.find(([v]) => v === r.value)?.[1] ?? r.value.trim();
      const op = f.ops.find(([o]) => o === r.op)?.[1] ?? '';
      if (r.field === 'kind') return `${r.op === 'isNot' ? 'Not ' : ''}${value.toLowerCase()}`;
      if (r.field === 'used') return r.op === 'yes' ? 'on the timeline' : 'not used yet';
      if (r.field === 'height') return `${op === 'under' ? 'under ' : ''}${value}${op === 'under' ? '' : ' and up'}`;
      if (r.field === 'shape' || r.field === 'type') return `${r.op === 'isNot' ? 'not ' : ''}${r.field === 'type' ? value.toUpperCase() : value.toLowerCase()}`;
      return f.unit ? `${r.field === 'age' ? '' : `${f.label.toLowerCase()} `}${op} ${value} ${f.unit}` : `${f.label.toLowerCase()} ${op} ${value}`;
    })
    .join(match === 'any' ? ' or ' : ', ')
    .replace(/^./, (c) => c.toUpperCase());

/** Saved bins made safe. */
export const cleanSmartBins = (raw: unknown): SmartBin[] =>
  (Array.isArray(raw) ? raw : []).slice(0, 60).flatMap((b): SmartBin[] => {
    if (!b || typeof b.id !== 'string' || !Array.isArray(b.rules)) return [];
    const rules = b.rules.slice(0, 12).flatMap((r: Partial<Rule> | null): Rule[] => {
      const f = r && FIELDS.find((x) => x.field === r.field);
      return f && f.ops.some(([o]) => o === r.op) && typeof r.value === 'string' && (!f.values || f.values.some(([v]) => v === r.value)) ? [{ field: f.field, op: r.op!, value: r.value.slice(0, 80) }] : [];
    });
    return rules.length > 0 ? [{ id: b.id, name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 40) : 'Smart bin', match: b.match === 'any' ? 'any' : 'all', rules }] : [];
  });

const STORE = 'dhvani.smartBins';
export const readSmartBins = (): SmartBin[] => {
  try {
    return cleanSmartBins(JSON.parse(localStorage.getItem(STORE) ?? '[]'));
  } catch {
    return [];
  }
};
export const saveSmartBins = (bins: SmartBin[]) => {
  try {
    localStorage.setItem(STORE, JSON.stringify(bins));
  } catch {
    // Not kept: they last until Dhvani closes.
  }
};
