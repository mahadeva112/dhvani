import test from 'node:test';
import assert from 'node:assert/strict';
import { FONT_LANGUAGES, cleanLanguageFonts, fontFor, fontLanguage, languageFontsText, languageOfWords } from './languageFonts.ts';
import { cleanFormat, partsOfSpec, putFormat, rowText, withLanguageFonts, type PutContext } from './formats.ts';
import { textScript } from './fontScript.ts';

const has = (...fonts: string[]) => (font: string) => fonts.includes(font);
const none = { title: {}, captions: {} };
const ctx = (more: Partial<PutContext> = {}): PutContext => ({ length: 60, starts: [0, 5], captioned: true, cues: {}, title: 'नदी', language: 'Hindi', draws: has('Vesper Libre', 'Rasa', 'Mukta'), newId: () => 'n1', ...more });
const format = (parts: unknown) => cleanFormat({ id: 'f', name: 'Reel', from: 'said', parts, rules: '' })!;

test('every language is written in the script its fonts are tried with', () => {
  for (const [name, { script, words, own }] of Object.entries(FONT_LANGUAGES)) {
    assert.equal(textScript(words)?.name ?? null, script, name);
    assert.equal(textScript(own)?.name ?? null, script, name);
  }
});

test('the font picked, else the first of the list this computer has, else the system’s', () => {
  assert.equal(fontFor(none, 'title', 'Hindi', has('Vesper Libre', 'Eczar')).font, 'Vesper Libre');
  assert.equal(fontFor(none, 'title', 'Gujarati', has('Vesper Libre', 'Rasa')).font, 'Rasa');
  assert.equal(fontFor(none, 'title', 'Tamil', has()).font, 'Nirmala UI');
  const mine = { title: { Hindi: 'Yatra One' }, captions: {} };
  assert.deepEqual(fontFor(mine, 'title', 'Hindi', has('Yatra One', 'Vesper Libre')), { font: 'Yatra One' });
  assert.deepEqual(fontFor(mine, 'title', 'Hindi', has('Vesper Libre')), { font: 'Vesper Libre', missing: 'Yatra One' });
});

test('fonts said for a language: both, one of them, and back to the best', () => {
  const on = partsOfSpec({ captions: { place: 'bottom' }, fonts: { hindi: 'Vesper Libre', Gujarati: { title: 'Rasa' }, Klingon: 'X' } });
  assert.deepEqual(on.fonts, { title: { Hindi: 'Vesper Libre', Gujarati: 'Rasa' }, captions: { Hindi: 'Vesper Libre' } });
  assert.match(rowText(on, 'fonts'), /Gujarati Rasa, Hindi Vesper Libre; the best for the rest/);
  assert.deepEqual(partsOfSpec({ fonts: { Hindi: null, Gujarati: { title: null } } }, on).fonts, none);
  assert.equal(partsOfSpec({ fonts: null }, on).fonts, undefined);
  assert.equal(languageFontsText(none), 'The best for each language');
  assert.equal(cleanLanguageFonts('x'), undefined);
  assert.equal(fontLanguage(' tamil '), 'Tamil');
});

test('a new format gets them, unless it names a font of its own', () => {
  assert.deepEqual(withLanguageFonts({ captions: { place: 'top' } }).fonts, none);
  assert.equal(withLanguageFonts({ captions: { font: 'Rasa' } }).fonts, undefined);
  assert.equal(withLanguageFonts({ music: { gainDb: -20 } }).fonts, undefined);
});

test('one format, each language in its own font; a title in other letters follows its words', () => {
  const reel = format({ captions: { place: 'bottom', font: 'Nirmala UI' }, title: { look: { font: 'Arial' }, x: 0.5, y: 0.7, seconds: 3 }, fonts: none });
  const hindi = putFormat({}, reel, ctx());
  assert.equal(hindi.updates.captionStyle!.font, 'Mukta');
  assert.equal(hindi.updates.videoTexts![0].font, 'Vesper Libre');
  assert.ok(hindi.done.some((d) => d === 'Fonts: Hindi captions in Mukta, Hindi title in Vesper Libre'));
  const gujarati = putFormat({}, reel, ctx({ language: 'Gujarati', title: 'નદી' }));
  assert.equal(gujarati.updates.videoTexts![0].font, 'Rasa');
  assert.equal(putFormat({}, reel, ctx({ language: 'Gujarati' })).updates.videoTexts![0].font, 'Vesper Libre');
  assert.equal(languageOfWords(null, 'Gujarati'), 'Gujarati');
  const missing = putFormat({}, format({ ...reel.parts, fonts: { title: { Hindi: 'Yatra One' }, captions: {} } }), ctx());
  assert.ok(missing.needs.some((n) => n.row === 'fonts' && /Yatra One is not on this computer/.test(n.text)));
});

test('a language that is not in the list keeps the format’s own fonts', () => {
  const put = putFormat({}, format({ captions: { place: 'bottom', font: 'Arial' }, fonts: none }), ctx({ language: null }));
  assert.equal(put.updates.captionStyle!.font, 'Arial');
});
