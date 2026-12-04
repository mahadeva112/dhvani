import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCRIPT_FONTS, textScript } from './fontScript.ts';

test('Latin and empty text need no script fonts', () => {
  assert.equal(textScript(''), null);
  assert.equal(textScript(undefined), null);
  assert.equal(textScript('Hello, world 123'), null);
});

test('the script most letters are in wins, sampled without spaces', () => {
  const hi = textScript('यहाँ की हर ढलान OK');
  assert.equal(hi?.name, 'Devanagari');
  assert.ok(!/\s|O|K/.test(hi!.sample));
  assert.equal(textScript('আমি বাংলায় গান গাই, ok')?.name, 'Bengali');
  assert.equal(textScript('हाँ, আমি বাংলায় গান গাই')?.name, 'Bengali');
});

test('the sample keeps at most 24 letters', () => {
  assert.equal([...textScript('क'.repeat(100))!.sample].length, 24);
});

test('every Indian script the dub may use has fonts to offer', () => {
  for (const name of ['Devanagari', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Gujarati', 'Gurmukhi', 'Odia']) assert.ok(SCRIPT_FONTS[name]?.length > 1, name);
});
