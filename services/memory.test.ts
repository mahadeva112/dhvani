import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioSegment, BatchJob } from '../types';
import { addItems, cleanMemoryItem, cleanSet, isGenericName, itemFits, keepForSadhguru, keptForSadhguru, memoryFile, readMemoryFile, rememberedStyle, rememberedVoices, scopeLabel, scopesFor, startPlan, type Memory, type MemoryAbout, type MemoryItem, type MemorySet, type ProjectMemory } from './memory.ts';
import { askHabit, askWord, givesWay, noted, notedInDub, notedInExport, sameThing, wordHabits, type Noted } from './memoryWatch.ts';
import { autoCastPlan } from './speakerVoice.ts';
import { newTextItem } from './textOverlay.ts';

const item = (id: string, set?: MemorySet, scope = 'all', at = 0): MemoryItem => ({ id, area: set ? 'dub' : 'tr', text: id, how: 'told', seen: '', scope, on: true, at, ...(set && { set }) });
const about = (more: Partial<MemoryAbout> = {}): MemoryAbout => ({ language: 'Hindi', people: [], reels: false, off: [], ...more });
const memory = (more: Partial<Memory> = {}): Memory => ({ rev: 0, on: true, items: [], refused: [], log: [], ...more });

test('settings are made safe, whoever said them', () => {
  assert.deepEqual(cleanSet({ kind: 'srt', options: { maxLinesPerCue: 9, maxCharsPerLine: 25.4, colour: 'x' } }), { kind: 'srt', options: { maxLinesPerCue: 3, maxCharsPerLine: 25 } });
  assert.equal(cleanSet({ kind: 'srt', options: {} }), null);
  assert.equal(cleanSet({ kind: 'word', language: 'Hindi', word: 'मदद', say: 'मदद' }), null);
  assert.equal(cleanSet({ kind: 'voice', speaker: 'Priya', voiceId: 'zz' }, { voices: new Map([['v1', 'Meera']]) }), null);
  assert.deepEqual(cleanSet({ kind: 'voice', speaker: 'Priya', voiceId: 'v1' }, { voices: new Map([['v1', 'Meera']]) }), { kind: 'voice', speaker: 'Priya', voiceId: 'v1', voice: 'Meera' });
  assert.deepEqual(cleanSet({ kind: 'export', files: ['video:reels', 'video:youtube-1080', 'srt:srt', 'mail:me'] }), { kind: 'export', ticks: { on: ['video', 'srt'], picks: { video: ['reels', 'youtube-1080'], srt: ['srt'] } } });
  assert.deepEqual((cleanSet({ kind: 'style', key: 'place', value: { h: 'center', v: 'middle' } }) as { value: unknown }).value, { h: 'center', v: 'middle', mx: 0, my: 0 });
  assert.equal(cleanSet({ kind: 'style', key: 'color', value: 'yellow' }), null);
  assert.equal(cleanSet({ kind: 'rm', path: '/' }), null);
});

test('an item nothing would come of is left out', () => {
  assert.equal(cleanMemoryItem({ id: 'a', area: 'dub', text: 'be nice' }), null);
  assert.equal(cleanMemoryItem({ id: 'a', area: 'tr', text: 'x', set: { kind: 'gone' } }), null);
  assert.ok(cleanMemoryItem({ id: 'a', area: 'tr', text: 'आप, never तुम' }));
});

test('who an item is for', () => {
  assert.ok(itemFits(item('a', undefined, 'person:Sadhguru'), about({ people: ['Sadguru'] })));
  assert.ok(!itemFits(item('a', undefined, 'lang:Tamil'), about()));
  assert.ok(!itemFits(item('a'), about({ off: ['a'] })));
  assert.deepEqual(scopesFor(about({ people: ['Priya', 'Speaker 2', 'Sadhguru'] }), 'lang:Tamil').map((s) => s.value), ['all', 'lang:Hindi', 'person:Sadhguru', 'person:Priya', 'reels', 'lang:Tamil']);
  assert.equal(scopeLabel('person:Priya'), 'Priya’s videos');
  assert.deepEqual(['Speaker 1', 'speaker', 'Host', '', 'Priya'].map(isGenericName), [true, true, true, true, false]);
});

test('a project starts with the settings that fit it, the narrowest winning, and what was there comes back', () => {
  const items = [item('all', { kind: 'expression', value: 'natural' }), item('hindi', { kind: 'expression', value: 'neutral' }, 'lang:Hindi'), item('srt', { kind: 'srt', options: { maxLinesPerCue: 2 } }), item('tamil', { kind: 'sync', preset: 'long' }, 'lang:Tamil')];
  const read = (kind: string) => (kind === 'expression' ? 'off' : { maxLinesPerCue: 1, maxCharsPerLine: 32 });
  const usual = (kind: string) => (kind === 'expression' ? 'off' : { maxLinesPerCue: 1, maxCharsPerLine: 32 });
  const first = startPlan(items, about(), { off: [] }, read, usual)!;
  assert.deepEqual(first.put, { expression: 'neutral', srt: { maxLinesPerCue: 2, maxCharsPerLine: 32 } });
  assert.deepEqual(first.memory.base, { expression: 'off', srt: { maxLinesPerCue: 1, maxCharsPerLine: 32 } });
  // Nothing new: what the user sets by hand from now on is theirs.
  assert.equal(startPlan(items, about(), first.memory, read, usual), null);
  const off: ProjectMemory = { ...first.memory, off: ['hindi'] };
  const second = startPlan(items, about({ off: off.off }), off, () => assert.fail('asked again'), usual)!;
  assert.deepEqual(second.put, { expression: 'natural' });
  const third = startPlan(items, about({ off: ['hindi', 'all', 'srt'] }), { ...second.memory, off: ['hindi', 'all', 'srt'] }, () => assert.fail('asked again'), usual)!;
  assert.deepEqual(third.put, { expression: 'off', srt: { maxLinesPerCue: 1, maxCharsPerLine: 32 } });
  // The last project had the very same: turned off, it goes back to the app's own.
  const already = startPlan(items, about(), { off: [] }, (kind) => (kind === 'expression' ? 'neutral' : { maxLinesPerCue: 2, maxCharsPerLine: 40 }), usual)!;
  assert.deepEqual(already.memory.base, { expression: 'off', srt: { maxLinesPerCue: 1, maxCharsPerLine: 40 } });
});

test('a remembered voice is given to its speaker, unless the user picked one or it is gone', () => {
  const voices = [{ voice_id: 'v1', name: 'Meera', labels: { gender: 'female' } }, { voice_id: 'v2', name: 'Asha', labels: { gender: 'female' } }] as never;
  const remembered = rememberedVoices([item('a', { kind: 'voice', speaker: 'Priya', voiceId: 'v2' })], about());
  const plan = (s: object, r = remembered) => autoCastPlan([{ name: 'Priya', gender: 'woman', ...s } as never], voices, { language: 'Hindi', engine: 'elevenlabs', remembered: r }).voices;
  assert.deepEqual(plan({}), { Priya: 'v2' });
  assert.deepEqual(plan({ voiceId: 'v1', picked: true }), {});
  assert.deepEqual(plan({ voiceId: 'v2' }), {});
  assert.notEqual(plan({}, { priya: 'gone' }).Priya, 'gone');
  assert.deepEqual(rememberedStyle([item('p', { kind: 'style', key: 'pace', value: 3 }), item('q', { kind: 'style', key: 'pace', value: 2 }, 'reels')], about({ reels: true })), { pace: 2 });
});

const script = (lines: [string, string][], more: object = {}) => {
  const segs = (at: 0 | 1) => lines.map((l, i) => ({ id: i, textSource: 'x', textTarget: l[at] })) as unknown as AudioSegment[];
  return { segments: segs(1), job: { targetSource: 'ai', reviewHistory: { pool: segs(0), steps: [{ cues: lines.map((_, i) => i) }, { cues: [] }] }, ...more } as unknown as BatchJob };
};
const HELP: [string, string][] = [['ज़रूरत हो तो सहायता माँगिए।', 'ज़रूरत हो तो मदद माँगिए।'], ['थोड़ी सी सहायता काम आती है।', 'थोड़ी सी मदद काम आती है।'], ['एक पल बैठिए।', 'एक पल बैठिए।'], ['उसकी सहायता कीजिए।', 'उसकी मदद कीजिए।']];

test('a word changed the same way in three lines is asked about, once', () => {
  const { segments, job } = script(HELP);
  assert.deepEqual(wordHabits(segments, job), [{ word: 'सहायता', say: 'मदद', times: 3 }]);
  assert.deepEqual(wordHabits(segments.slice(0, 2), job), []);
  assert.deepEqual(wordHabits(segments, { ...job, targetSource: 'custom' } as BatchJob), []);
  // Left standing in a line that was corrected: right in its place, not a word to avoid.
  const kept = script([...HELP, ['सहायता और साथ', 'सहायता और संग']]);
  assert.deepEqual(wordHabits(kept.segments, kept.job), []);
  const found = wordHabits(segments, job)[0];
  const asked = askWord(memory(), 'Hindi', found, new Set(), about())!;
  assert.deepEqual([asked.text, asked.seen], ['Say मदद, not सहायता', 'Changed in 3 lines']);
  assert.equal(askWord(memory({ refused: [asked.key] }), 'Hindi', found, new Set(), about()), null);
  assert.equal(askWord(memory(), 'Hindi', found, new Set(['सहायता']), about()), null);
  assert.equal(askWord(memory({ items: [{ ...item('w', asked.set), area: 'tr' }] }), 'Hindi', found, new Set(), about()), null);
  // Another word for it now than the memory says: asked, saying so.
  const changed = askWord(memory({ items: [{ ...item('w', { kind: 'word', language: 'Hindi', word: 'सहायता', say: 'सहारा' }), area: 'tr' }] }), 'Hindi', found, new Set(), about())!;
  assert.equal(changed.title, 'You changed सहायता to मदद in 3 lines. Memory says सहारा.');
});

const never = () => false;
const made = (expression: 'off' | 'natural', voiceId = 'v1', picked = true) => notedInDub({ cast: [{ speaker: 'Priya', voiceId, voice: 'Meera', picked }, { speaker: 'Speaker 2', voiceId: 'v9', voice: 'X', picked: true }], expression, preset: null });
const after = (list: [string, Noted[]][]) => list.reduce((log, [project, found], i) => noted(log, project, found, i + 1), [] as Memory['log']);

test('the same choice in three projects running is asked about; a break, one project three times, or what the app does anyway is not', () => {
  const three = after([['a', made('natural')], ['b', made('natural')], ['c', made('natural')]]);
  const ask = askHabit(memory({ log: three }), made('natural'), about(), never)!;
  assert.deepEqual([ask.text, ask.seen], ['Priya speaks in the voice “Meera”', 'Given in 3 projects']);
  assert.equal(askHabit(memory({ log: after([['a', made('natural')], ['a', made('natural')], ['a', made('natural')]]) }), made('natural'), about(), never), null);
  assert.equal(askHabit(memory({ log: after([['a', made('natural', 'v1', false)], ['b', made('off', 'v1', false)], ['c', made('natural', 'v1', false)]]) }), made('natural', 'v1', false), about(), never), null);
  const off = made('off', 'v1', false);
  assert.equal(askHabit(memory({ log: after([['a', off], ['b', off], ['c', off]]) }), off, about(), (s) => s.kind === 'expression' && s.value === 'off'), null);
  assert.equal(askHabit(memory({ log: three, refused: [ask.key] }), made('natural'), about(), never)!.set.kind, 'expression');
});

test('what is in the memory already is not asked again; something else in its place is', () => {
  const log = after([['a', made('natural')], ['b', made('natural')], ['c', made('natural')]]);
  const voice = item('v', { kind: 'voice', speaker: 'Priya', voiceId: 'v1', voice: 'Meera' });
  assert.equal(askHabit(memory({ log, items: [voice] }), made('natural'), about(), never)!.set.kind, 'expression');
  const other = askHabit(memory({ log, items: [{ ...voice, set: { kind: 'voice', speaker: 'priya ', voiceId: 'v7' } }] }), made('natural'), about(), never)!;
  // For one person only, what holds for all stays; said for all, what was for the person here goes too, and what is for another stays.
  const items = [{ ...voice, scope: 'all' }, { ...voice, id: 'hers', scope: 'lang:Hindi' }, { ...voice, id: 'other', scope: 'lang:Tamil' }];
  assert.deepEqual(givesWay(items, other.set, 'lang:Hindi', about()), ['hers']);
  assert.deepEqual(givesWay(items, other.set, 'all', about()), ['v', 'hers']);
  assert.equal(sameThing({ kind: 'srt', options: { maxLinesPerCue: 1 } }, { kind: 'srt', options: { maxCharsPerLine: 9 } }), false);
});

test('an export says how its subtitles, files and texts are', () => {
  const text = (n: number, color = '#ffd24a') => ({ item: { ...newTextItem(n, n + 3, `t${n}`), color, size: 7 }, box: { x: 0.06 + n / 100, y: 0.7, w: 0.3, h: 0.2 } });
  const found = notedInExport({ srt: { maxLinesPerCue: 1, maxCharsPerLine: 25, maxWordsPerLine: 5, maxDurationSeconds: 3.5, includePunctuation: true }, captions: null, ticks: { on: ['video'], picks: { video: ['reels'] } }, files: ['Reels 9:16'], texts: [text(0), text(1), text(2, '#ffffff')], aspect: 16 / 9 });
  assert.deepEqual(found.map((f) => f.family), ['srt', 'export', 'style:place', 'style:color', 'style:size']);
  assert.equal(found[0].text, 'Subtitles: one line, 5 words and 25 letters a line');
  assert.equal(found[2].text, 'Text on the picture: lower left');
  assert.deepEqual(notedInExport({ srt: null, captions: null, ticks: { on: [], picks: {} }, files: [], texts: [text(0)], aspect: 1 }), []);
});

test('a file brings in what is not here yet', () => {
  const mine = [item('a'), item('b', { kind: 'expression', value: 'natural' })];
  const { text } = memoryFile(mine);
  assert.deepEqual(readMemoryFile(text, [mine[0]], () => 'new').map((i) => [i.id, i.text]), [['new', 'b']]);
  assert.throws(() => readMemoryFile('{}', [], () => ''), /not a Dhvani memory/);
  assert.deepEqual(addItems(memory({ items: mine }), [item('c')], ['a']).items.map((i) => i.id), ['c', 'b']);
});

test("Sadhguru's voice is kept one a language and engine: a new pick takes the old one's place", () => {
  const pick = (m: Memory, language: string, id: string, at = 1) => keepForSadhguru(m, language, id.startsWith('cartesia:') ? 'cartesia' : 'elevenlabs', { id, name: `Voice ${id}` }, at);
  let m = pick(memory({ items: [item('told', { kind: 'voice', speaker: 'Sadguru', voiceId: 'all' }, 'all', 99)] }), 'Hindi', 'h1');
  m = pick(pick(m, 'Bengali', 'b1'), 'Hindi', 'cartesia:c1');
  const hindi = (of: Memory, engine?: 'cartesia') => rememberedVoices(of.items, about(), engine).sadhguru;
  assert.deepEqual([hindi(m), hindi(m, 'cartesia'), rememberedVoices(m.items, about({ language: 'Bengali' })).sadhguru], ['h1', 'cartesia:c1', 'b1']);
  // No pick in Tamil: the one said for every language.
  assert.equal(rememberedVoices(m.items, about({ language: 'Tamil' })).sadhguru, 'all');
  const next = pick(m, 'Hindi', 'h2', 2);
  assert.equal(next.items.length, m.items.length);
  assert.equal(hindi(next), 'h2');
  assert.equal(pick(next, 'Hindi', 'h2', 3), next);
  // Read back as the server keeps it.
  assert.ok(next.items.every((it) => cleanMemoryItem(JSON.parse(JSON.stringify(it)))));
  // Turned off in the Memory window, then picked again: on again.
  const off = { ...next, items: next.items.map((it) => ({ ...it, on: false })) };
  assert.equal(hindi(off), undefined);
  assert.equal(hindi(pick(off, 'Hindi', 'h2')), 'h2');
  assert.deepEqual(keptForSadhguru(next.items, 'Hindi', 'elevenlabs'), { id: 'h2', name: 'Voice h2' });
  // The pick was for another language: what stood there before is back, or nothing.
  assert.equal(keptForSadhguru(keepForSadhguru(next, 'Bengali', 'elevenlabs', null).items, 'Bengali', 'elevenlabs'), null);
});
