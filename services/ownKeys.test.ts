import assert from 'node:assert/strict';
import test from 'node:test';
import { chordOf, cleanOwnKeys, COMMANDS, commandAt, eventOf, giveKey, KEY_SETS, keptFor, keyOf, keySetOf, showChord, translate } from './ownKeys.ts';

const press = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

test('every command has a key of its own that can be written, pressed and read back', () => {
  const keys = COMMANDS.map((c) => c.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(new Set(COMMANDS.map((c) => c.id)).size, COMMANDS.length);
  for (const c of COMMANDS) {
    assert.equal(chordOf({ metaKey: false, ...eventOf(c.key) } as never), c.key, c.key);
    assert.equal(keptFor(c.key), null, c.key);
  }
});

test('a press is named by its key, whatever Shift or another script makes of it', () => {
  assert.equal(chordOf(press('b', 'KeyB', { ctrlKey: true })), 'Ctrl+B');
  assert.equal(chordOf(press('B', 'KeyB', { metaKey: true, shiftKey: true })), 'Ctrl+Shift+B');
  assert.equal(chordOf(press('{', 'BracketLeft', { shiftKey: true })), 'Shift+[');
  assert.equal(chordOf(press('ব', 'KeyB')), 'B');
  assert.equal(chordOf(press(' ', 'Space')), 'Space');
  assert.equal(chordOf(press('ArrowLeft', 'ArrowLeft', { altKey: true })), 'Alt+Left');
  assert.equal(chordOf(press('Shift', 'ShiftLeft', { shiftKey: true })), null);
  // Another layout: the letter that is printed counts.
  assert.equal(chordOf(press('q', 'KeyA')), 'Q');
});

test('a command gives its own handlers what they look at', () => {
  assert.deepEqual(eventOf('Shift+['), { key: '{', code: 'BracketLeft', ctrlKey: false, altKey: false, shiftKey: true });
  assert.deepEqual(eventOf('Ctrl+Shift+,'), { key: '<', code: 'Comma', ctrlKey: true, altKey: false, shiftKey: true });
  assert.deepEqual(eventOf('Space'), { key: ' ', code: 'Space', ctrlKey: false, altKey: false, shiftKey: false });
  assert.deepEqual(eventOf('Shift+Left'), { key: 'ArrowLeft', code: 'ArrowLeft', ctrlKey: false, altKey: false, shiftKey: true });
  assert.deepEqual(eventOf('F9'), { key: 'F9', code: 'F9', ctrlKey: false, altKey: false, shiftKey: false });
  assert.deepEqual([showChord('Ctrl+Shift+B'), showChord('Alt+Left'), showChord('-')], ['Ctrl + Shift + B', 'Alt + ←', '−']);
});

test('a key given to a command is taken from the one that had it', () => {
  const { own, from } = giveKey({}, 'blade', 'C');
  assert.equal(from, null);
  assert.deepEqual(own, { blade: 'C' });
  assert.equal(translate('C', own), 'B');
  // B is nobody's now: it does nothing.
  assert.equal(translate('B', own), 'off');
  const two = giveKey(own, 'select', 'C');
  assert.equal(two.from?.id, 'blade');
  assert.deepEqual(two.own, { blade: null, select: 'C' });
  assert.equal(keyOf('blade', two.own), null);
  // Back on its own key, nothing is left to keep.
  assert.deepEqual(giveKey(giveKey(two.own, 'select', 'A').own, 'blade', 'B').own, {});
  assert.equal(translate('A', {}), null);
  assert.equal(translate('Ctrl+Z', own), null);
});

test('two commands can change places', () => {
  let own = giveKey({}, 'delete', 'Shift+Delete').own;
  own = giveKey(own, 'ripple', 'Delete').own;
  assert.equal(translate('Delete', own), 'Shift+Delete');
  assert.equal(translate('Shift+Delete', own), 'Delete');
});

test('saved keys are read safely', () => {
  assert.deepEqual(cleanOwnKeys({ blade: 'C', nobody: 'X', select: 7, split: 'Ctrl+Z', join: 'Hyper+J', cut: null }), { blade: 'C', cut: null });
  assert.deepEqual(cleanOwnKeys({ blade: 'C', select: 'C' }), { blade: null, select: 'C' });
  assert.deepEqual(cleanOwnKeys('x'), {});
});

test("another editor's keys: none twice, none the app keeps, and all of them known", () => {
  for (const set of KEY_SETS) {
    const own = cleanOwnKeys(set.own);
    for (const [id, key] of Object.entries(set.own)) assert.equal(keyOf(id, own), key, `${set.name}: ${id}`);
    const used = COMMANDS.map((c) => keyOf(c.id, own)).filter(Boolean);
    assert.equal(new Set(used).size, used.length, set.name);
    assert.deepEqual(COMMANDS.filter((c) => !keyOf(c.id, own)).map((c) => c.id), [], `${set.name} leaves these without a key`);
    assert.equal(keySetOf(own), set.id);
  }
  assert.equal(keySetOf({ blade: 'X' }), null);
  assert.equal(commandAt('C', cleanOwnKeys(KEY_SETS[1].own))?.id, 'blade');
});
