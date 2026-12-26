import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLED_FONTS, isBundledFont } from './bundledFonts.ts';
import { DEFAULT_CAPTION_STYLE } from './captionStyle.ts';
import { cleanFormat, findFormat, fitted, formatSummary, hasRow, putFormat, type EditFormat, type PutContext } from './formats.ts';
import { FONT_LANGUAGES, LANGUAGE_FIT, fontFor } from './languageFonts.ts';
import { READY_FORMATS, aboutReady, isReady, isWideReady } from './readyFormats.ts';

type Job = Parameters<typeof putFormat>[0];
const empty = { captionStyle: null, videoTexts: null, videoInserts: null, videoTracks: null, videoTrim: null, videoLooks: null, videoTransform: null, syncEdits: null, syncAudioTracks: null, syncAudioFiles: null, syncLockedLanes: null, videoFormat: null, captionCues: null } as unknown as Job;
const DUB = Object.keys(LANGUAGE_FIT);
const file = () => new File([new Uint8Array([1])], 'fade.png', { type: 'image/png' });
const ctx = (more: Partial<PutContext>): PutContext => {
  let n = 0;
  return { length: 60, starts: [0, 5], captioned: true, cues: { words: 5, lines: 1, chars: 40, seconds: 5 }, title: 'x', draws: isBundledFont, aspect: 9 / 16, fade: file(), logo: null, newId: () => `n${++n}`, ...more };
};
const byName = (name: string) => findFormat(READY_FORMATS, name)!;

test('the twelve dub languages have sizes and fonts that come with the app', () => {
  assert.equal(DUB.length, 12);
  assert.deepEqual([...DUB, 'English'].sort(), Object.keys(FONT_LANGUAGES).sort());
  for (const language of DUB) for (const use of ['title', 'captions'] as const) assert.equal(fontFor({ title: {}, captions: {} }, use, language, isBundledFont).font, FONT_LANGUAGES[language][use][0], `${language} ${use}`);
  assert.ok(BUNDLED_FONTS.length > 25);
});

test('six ready-made formats, whole as written, each under its own name', () => {
  assert.deepEqual(READY_FORMATS.map((f) => f.name), ['Miracle of Mind', 'Sadhguru Reel', 'Quote', 'Key word', 'Clean', 'Long talk']);
  for (const f of READY_FORMATS) {
    assert.ok(isReady(f.id) && f.from === 'ready' && formatSummary(f) && aboutReady(f.id));
    for (const row of ['place', 'color', 'letters', 'cues', 'fonts', 'fit'] as const) assert.ok(hasRow(f.parts, row), `${f.name} ${row}`);
    // Kept by the user, a copy holds the same and is theirs.
    const copy = cleanFormat(JSON.parse(JSON.stringify({ ...f, id: 'mine' }))) as EditFormat;
    assert.deepEqual(copy.parts, f.parts);
    assert.equal(copy.from, 'said');
  }
  assert.deepEqual(READY_FORMATS.filter((f) => isWideReady(f.id)).map((f) => f.name), ['Long talk']);
  assert.equal(byName('Miracle of Mind').parts.title!.look.shade!.box!.color, '#ffffff');
  assert.equal(byName('Quote').parts.captions!.shade!.deco![0].side, 'above');
});

test('on every language and shape: its own font and size, captions clear of the edge, the title clear of them', () => {
  for (const f of READY_FORMATS)
    for (const language of DUB)
      for (const aspect of [9 / 16, 4 / 5, 1, 16 / 9]) {
        const say = `${f.name} ${language} ${aspect.toFixed(2)}`;
        const { updates, needs } = putFormat(empty, f, ctx({ language, title: FONT_LANGUAGES[language].words, aspect }));
        assert.deepEqual(needs.map((n) => n.row), f.parts.logo ? ['logo'] : [], say);
        const style = updates.captionStyle!;
        assert.equal(style.font, FONT_LANGUAGES[language][f.id === 'ready-quote' ? 'title' : 'captions'][0], say);
        assert.equal(style.shade!.lineHeight, LANGUAGE_FIT[language].line, say);
        const cues = updates.captionCues!;
        assert.ok(cues.words! >= 2 && cues.words! <= 7, say);
        const captionTop = 100 - style.margin! - style.size! * style.shade!.lineHeight! * cues.lines!;
        assert.ok(style.margin! >= (aspect < 0.7 ? 18 : 7), say);
        const title = updates.videoTexts?.[0];
        if (!title) continue;
        const half = title.size * title.shade!.lineHeight! + title.size * (title.shade!.box?.padY ?? 0);
        assert.ok(title.y * 100 - half > 4 && title.y * 100 + half < captionTop + 0.5, `${say}: title to ${(title.y * 100 + half).toFixed(1)}, captions from ${captionTop.toFixed(1)}`);
      }
});

test('nothing of the look the captions had before stays', () => {
  const before = { ...empty, captionStyle: { ...DEFAULT_CAPTION_STYLE, shade: { textCase: 'upper', italic: true, glow: { on: true, size: 1, strength: 1, color: '#ff0000' } } } } as Job;
  for (const f of READY_FORMATS) {
    const { shade } = putFormat(before, f, ctx({ language: 'Bengali' })).updates.captionStyle!;
    assert.deepEqual([shade!.textCase, shade!.italic, shade!.glow], ['as', undefined, undefined], f.name);
  }
});

test('a title is set for the language of its own letters', () => {
  const { updates } = putFormat(empty, byName('Sadhguru Reel'), ctx({ language: 'Malayalam', title: 'जीवन आपके हाथ में है' }));
  assert.equal(updates.videoTexts![0].font, 'Vesper Libre');
  assert.equal(updates.videoTexts![0].size, 7);
  assert.equal(fitted(byName('Sadhguru Reel').parts, { language: 'Malayalam', aspect: 9 / 16 }).title!.look.size, 5.3);
});
