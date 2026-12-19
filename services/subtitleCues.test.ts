import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindsBack, bindsFwd, buildCues, frameCues, sanitizeCues, vlen, type CueBudget, type TimedWord } from './subtitleCues.ts';

/** Words spoken back to back, `step` seconds each, with an optional pause after given indices. */
const stream = (texts: string[], { step = 0.3, pauses = {} as Record<number, number> } = {}): TimedWord[] => {
  let t = 1;
  return texts.map((raw, i) => {
    const word = { text: raw, raw, start: t, end: t + step - 0.02 };
    t += step + (pauses[i] ?? 0);
    return word;
  });
};

const budget = (over: Partial<CueBudget> = {}): CueBudget => ({
  maxCharsPerLine: 22,
  maxLines: 1,
  maxWordsPerLine: 3,
  maxSecs: 2.2,
  ...over,
});

test('vlen counts aksharas, not code points', () => {
  assert.equal(vlen('hello'), 5);
  assert.equal(vlen('কথা'), 2);
  assert.equal(vlen('क्या'), 2); // horizontal conjunct is wide
  assert.equal(vlen('ತ್ತ'), 1); // stacked conjunct is not
  assert.equal(vlen('ਪ੍ਰ'), 1); // Gurmukhi: subjoined
  assert.equal(vlen('ପ୍ର'), 1); // Odia: subjoined
  assert.equal(vlen('ക്ക'), 1); // Malayalam: one ligature
  assert.equal(vlen('ആണ്'), 2); // Malayalam: a word-final virama adds nothing
  assert.equal(vlen('சந்தை'), 3); // Tamil: the pulli joins nothing
});

test('function words come from the Srutilekha tables, punctuation and nukta ignored', () => {
  assert.ok(bindsBack('है'));
  assert.ok(bindsBack('ছিল।'));
  assert.ok(bindsBack('থেকে,'));
  assert.ok(bindsFwd('কিন্তু'));
  assert.ok(bindsFwd('And'));
  assert.ok(!bindsBack('আমি'));
});

test('every word lands in exactly one cue, in order, on its own timestamps', () => {
  const words = stream('this is a long sentence that keeps going without any punctuation at all here'.split(' '));
  const cues = buildCues(words, budget());
  assert.equal(cues.map((cue) => cue.text).join(' '), words.map((word) => word.text).join(' '));
  const starts = new Set(words.map((word) => word.start));
  const ends = new Set(words.map((word) => word.end));
  for (const cue of cues) {
    assert.ok(starts.has(cue.start), `start ${cue.start} is a word start`);
    assert.ok(ends.has(cue.end), `end ${cue.end} is a word end`);
  }
});

test('a cue never opens with a phrase-completing word', () => {
  // "আমি বাড়ি যাচ্ছিলাম ছিল" style: the auxiliary must stay with its head.
  const words = stream(['আমরা', 'সবাই', 'ওখানে', 'ছিলাম', 'কাল', 'রাতে', 'ঘুমিয়ে', 'ছিল']);
  const cues = buildCues(words, budget());
  for (const cue of cues) assert.ok(!bindsBack(cue.text.split(/\s+/)[0]), `"${cue.text}" opens with a bind-back word`);
});

test('a measured pause closes the cue there', () => {
  const words = stream(['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'], { pauses: { 1: 0.7 } });
  const cues = buildCues(words, budget({ maxWordsPerLine: 5, maxSecs: 5 }));
  assert.equal(cues[0].text, 'alpha bravo');
});

test('sentence punctuation beats the budget as a cut point', () => {
  const words = stream(['We', 'went', 'home.', 'Then', 'we', 'slept', 'well']);
  const cues = buildCues(words, budget({ maxWordsPerLine: 4, maxSecs: 5 }));
  assert.equal(cues[0].text, 'We went home.');
});

test('sanitizeCues bridges short gaps, keeps long silences, and enforces a readable minimum', () => {
  const out = sanitizeCues([
    { start: 1, end: 1.1, text: 'a' },
    { start: 1.8, end: 2.5, text: 'b' },
    { start: 5, end: 6, text: 'c' },
  ]);
  assert.ok(Math.abs(out[0].end - 1.799) < 1e-9); // 0.1s cue stretched, then the 0.7s gap bridged
  assert.equal(out[1].end, 2.5); // 2.5s of silence stays blank
  assert.equal(out[2].start, 5);
});

test('sanitizeCues removes overlaps', () => {
  const out = sanitizeCues([
    { start: 1, end: 3, text: 'a' },
    { start: 2, end: 4, text: 'b' },
  ]);
  assert.equal(out[0].end, 2);
  assert.equal(out[1].start, 2);
});

/* ------------------------------------------------------------------ */
/* Hindi dub with no punctuation and almost no pauses (2026-11-27)     */
/* ------------------------------------------------------------------ */

import { readFileSync } from 'node:fs';

/** A real Hindi dub's words, force-aligned: no danda, no comma, gaps mostly under 0.1 s. */
const hindiDub = (): TimedWord[] =>
  (JSON.parse(readFileSync(new URL('./testdata/hindi-dub-words.json', import.meta.url), 'utf8')) as [string, number, number][]).map(
    ([text, start, end]) => ({ text, raw: text, start, end })
  );

/** Word pairs the user found cut apart, and pairs from two clauses found joined. */
const KEEP_TOGETHER = ['रख दें', 'के बाद', 'तक कि', 'किसी होटल', 'एक खास', 'अच्छी तरह', 'समेट कर', 'खोल कर', '10 लोग'];
const KEEP_APART = ['हैं तो', 'है ऐसे', 'है बिस्तर', 'दें और', 'चाहिए इसे', 'चाहिए आप', 'है हमारे', 'होगा अगर'];

for (const [name, over] of [
  ['one line, 5 words', { maxWordsPerLine: 5, maxCharsPerLine: 32, maxSecs: 3.5 }],
  ['short-form, 3 words', { maxWordsPerLine: 3, maxCharsPerLine: 22, maxSecs: 2.2 }],
] as const) {
  test(`Hindi dub (${name}): phrases stay whole and clauses stay apart`, () => {
    const words = hindiDub();
    const cues = buildCues(words, budget(over));
    assert.equal(cues.map((cue) => cue.text).join(' '), words.map((word) => word.text).join(' '));
    const seams = cues.slice(1).map((cue, i) => `${cues[i].text.split(/\s+/).at(-1)} ${cue.text.split(/\s+/)[0]}`);
    for (const pair of KEEP_TOGETHER) assert.ok(!seams.includes(pair), `"${pair}" was cut apart`);
    const inside = cues.map((cue) => ` ${cue.text.replace(/\n/g, ' ')} `);
    for (const pair of KEEP_APART) assert.ok(!inside.some((text) => text.includes(` ${pair} `)), `"${pair}" shares a cue`);
  });
}

for (const [lines, secs] of [[2, 6], [3, 7.5]] as const) {
  for (const fillLines of [true, false]) {
    test(`Hindi dub, ${lines} lines (${fillLines ? 'use all lines' : 'only when full'}): subtitles show on ${lines} lines, clauses each on a line`, () => {
      const words = hindiDub();
      const cues = buildCues(words, budget({ maxLines: lines, maxWordsPerLine: 6, maxCharsPerLine: 32, maxSecs: secs, fillLines }));
      // Every word once, in order.
      assert.equal(cues.map((cue) => cue.text.replace(/\n/g, ' ')).join(' '), words.map((word) => word.text).join(' '));
      const shown = cues.map((cue) => cue.text.split('\n'));
      assert.ok(shown.every((l) => l.length <= lines), 'a subtitle runs past its lines');
      assert.ok(shown.every((l) => l.every((line) => vlen(line) <= 32 || !line.includes(' '))), 'a line runs past 32 characters');
      // Most subtitles use the lines picked: 3 lines must not look like 2.
      const full = shown.filter((l) => l.length === lines).length;
      assert.ok(full / cues.length >= (fillLines ? 0.7 : 0.3), `only ${full} of ${cues.length} subtitles on ${lines} lines`);
      const lineSeams = shown.flatMap((l) => l.slice(1).map((line, i) => `${l[i].split(' ').at(-1)} ${line.split(' ')[0]}`));
      for (const pair of KEEP_TOGETHER) assert.ok(!lineSeams.includes(pair), `"${pair}" broken across lines`);
      for (const pair of KEEP_APART) assert.ok(!shown.flat().some((line) => ` ${line} `.includes(` ${pair} `)), `"${pair}" shares a line`);
    });
  }
}

test('one line per subtitle stays as it was: clauses never packed', () => {
  const words = hindiDub();
  const one = buildCues(words, budget({ maxWordsPerLine: 5, maxCharsPerLine: 32, maxSecs: 3.5 }));
  assert.ok(one.every((cue) => !cue.text.includes('\n')));
  assert.equal(one.length, 38);
});

test('a cue never runs from one dub line into the next', () => {
  const words = stream(['हम', 'घर', 'गए', 'वहां', 'खाना', 'खाया']);
  words[2] = { ...words[2], lineEnd: true };
  const cues = buildCues(words, budget({ maxWordsPerLine: 6, maxCharsPerLine: 40, maxSecs: 5 }));
  assert.deepEqual(cues.map((cue) => cue.text), ['हम घर गए', 'वहां खाना खाया']);
});

test('Hindi "तो" opens the next clause; words that only finish a phrase are not counted against the word limit', () => {
  assert.ok(!bindsBack('तो'));
  assert.ok(bindsFwd('तो'));
  assert.ok(bindsBack('তো'), 'Bengali emphatic তো still finishes the word before');
  const cues = buildCues(stream(['हम', 'होटल', 'में', 'जाते', 'हैं']), budget({ maxWordsPerLine: 3 }));
  assert.deepEqual(cues.map((cue) => cue.text), ['हम होटल में जाते हैं']);
});

test('frame rate puts every time on a frame; the gap leaves frames clear between touching subtitles', () => {
  const cues = [
    { start: 1.013, end: 2.499, text: 'a' },
    { start: 2.5, end: 3.987, text: 'b' },
    { start: 6, end: 6.01, text: 'c' },
  ];
  assert.deepEqual(frameCues(cues), cues, 'off: unchanged');
  const on = frameCues(cues, { fps: 25 });
  for (const cue of on) {
    assert.ok(Math.abs(cue.start * 25 - Math.round(cue.start * 25)) < 1e-9);
    assert.ok(Math.abs(cue.end * 25 - Math.round(cue.end * 25)) < 1e-9);
    assert.ok(cue.end > cue.start, 'a subtitle keeps at least one frame');
  }
  const gapped = frameCues(cues, { fps: 25, gapFrames: 2 });
  assert.ok(Math.abs(gapped[1].start - gapped[0].end - 2 / 25) < 1e-9, 'two frames clear');
  assert.equal(gapped[1].end, on[1].end, 'a long silence stays as it was');
  // A subtitle too short to give up two frames keeps touching rather than vanish.
  const tiny = frameCues([{ start: 1, end: 1.04, text: 'x' }, { start: 1.04, end: 2, text: 'y' }], { fps: 25, gapFrames: 2 });
  assert.ok(tiny[0].end > tiny[0].start);
});

test('every Indian script breaks the line after the finite verb; only Devanagari and Bengali close the cue on it', () => {
  const twoLines = budget({ maxCharsPerLine: 42, maxLines: 2, maxWordsPerLine: 0, maxSecs: 7 });
  const cases: [string, string][] = [
    ['அவன் நேற்று காலை வீட்டுக்குப் போனான்', 'நாங்கள் இன்று மாலை சந்தைக்குப் போவோம்'],
    ['ಅವನು ನಿನ್ನೆ ಬೆಳಿಗ್ಗೆ ಮನೆಗೆ ಹೋದನು', 'ನಾವು ಇಂದು ಸಂಜೆ ಮಾರುಕಟ್ಟೆಗೆ ಹೋಗುತ್ತೇವೆ'],
    ['അവൻ ഇന്നലെ രാവിലെ വീട്ടിൽ പോയി', 'ഞങ്ങൾ ഇന്ന് വൈകുന്നേരം ചന്തയിൽ പോകും'],
    ['అతను నిన్న ఉదయం ఇంటికి వెళ్ళాడు', 'మేము ఈ రోజు సాయంత్రం బజారుకు వెళ్తాము'],
    ['તે ગઈકાલે સવારે ઘરે ગયો', 'અમે આજે સાંજે બજારમાં જઈશું'],
  ];
  for (const [first, second] of cases) {
    const cues = buildCues(stream(`${first} ${second}`.split(' '), { step: 0.4 }), twoLines);
    assert.equal(cues.length, 1, `one subtitle: ${first}`);
    assert.equal(cues[0].text, `${first}\n${second}`);
  }
});

test('a cue never mixes two Indian scripts', () => {
  const cues = buildCues(stream('நான் வருகிறேன் मैं आता हूँ'.split(' ')), budget({ maxWordsPerLine: 0, maxCharsPerLine: 42 }));
  assert.deepEqual(cues.map((c) => c.text), ['நான் வருகிறேன்', 'मैं आता हूँ']);
});

test('Kannada (one line, 32 letters): a cue closes on its verb, keeps an "if" clause whole and never ends on ಒಂದು or ನಿಮ್ಮ', () => {
  const text =
    'ನಾವು ಪ್ರತಿದಿನ ಬೆಳಿಗ್ಗೆ ಯೋಗ ಮಾಡುತ್ತೇವೆ ಆದರೆ ಅನೇಕ ಜನರು ಅದರ ನಿಜವಾದ ಅರ್ಥವನ್ನು ತಿಳಿದಿಲ್ಲ ' +
    'ಯೋಗ ಎಂದರೆ ಕೇವಲ ವ್ಯಾಯಾಮ ಅಲ್ಲ ಅದು ಜೀವನದ ಒಂದು ವಿಧಾನವಾಗಿದೆ ' +
    'ನೀವು ಅದನ್ನು ಗಮನದಿಂದ ಮಾಡಿದರೆ ನಿಮ್ಮ ಮನಸ್ಸು ಶಾಂತವಾಗುತ್ತದೆ ಮತ್ತು ದೇಹವು ಆರೋಗ್ಯವಾಗಿರುತ್ತದೆ';
  const cues = buildCues(stream(text.split(' '), { step: 0.45 }), budget({ maxCharsPerLine: 32, maxWordsPerLine: 0, maxSecs: 4 }));
  assert.deepEqual(cues.map((c) => c.text), [
    'ನಾವು ಪ್ರತಿದಿನ ಬೆಳಿಗ್ಗೆ ಯೋಗ ಮಾಡುತ್ತೇವೆ',
    'ಆದರೆ ಅನೇಕ ಜನರು ಅದರ ನಿಜವಾದ ಅರ್ಥವನ್ನು ತಿಳಿದಿಲ್ಲ',
    'ಯೋಗ ಎಂದರೆ ಕೇವಲ ವ್ಯಾಯಾಮ ಅಲ್ಲ',
    'ಅದು ಜೀವನದ ಒಂದು ವಿಧಾನವಾಗಿದೆ',
    'ನೀವು ಅದನ್ನು ಗಮನದಿಂದ ಮಾಡಿದರೆ ನಿಮ್ಮ ಮನಸ್ಸು ಶಾಂತವಾಗುತ್ತದೆ',
    'ಮತ್ತು ದೇಹವು ಆರೋಗ್ಯವಾಗಿರುತ್ತದೆ',
  ]);
  assert.ok(bindsFwd('ಒಂದು') && bindsFwd('ನಿಮ್ಮ') && bindsFwd('ಎಂದರೆ'));
});

test('Telugu (one line, 32 letters): a cue closes on its verb, మంది is not a verb, మీ and ఒక lead into the next word', () => {
  const text =
    'మేము ప్రతిరోజూ ఉదయం యోగా చేస్తాము కానీ చాలా మంది ప్రజలకు దాని నిజమైన అర్థం తెలియదు ' +
    'యోగా అంటే కేవలం వ్యాయామం కాదు అది జీవితంలో ఒక విధానం మీరు దానిని శ్రద్ధగా చేస్తే ' +
    'మీ మనస్సు ప్రశాంతంగా ఉంటుంది మరియు శరీరం ఆరోగ్యంగా ఉంటుంది ' +
    'నేను నిన్న ఆశ్రమానికి వెళ్ళాను అక్కడ చాలా మంది సాధకులను కలిశాను';
  const cues = buildCues(stream(text.split(' '), { step: 0.45 }), budget({ maxCharsPerLine: 32, maxWordsPerLine: 0, maxSecs: 4 }));
  assert.deepEqual(cues.map((c) => c.text), [
    'మేము ప్రతిరోజూ ఉదయం యోగా చేస్తాము',
    'కానీ చాలా మంది ప్రజలకు దాని నిజమైన అర్థం తెలియదు',
    'యోగా అంటే కేవలం వ్యాయామం కాదు',
    // "అది జీవితంలో ఒక విధానం" has no verb to close on (Telugu drops "is");
    // without a pause or a full stop it runs on into the next clause.
    'అది జీవితంలో ఒక విధానం మీరు దానిని శ్రద్ధగా చేస్తే',
    'మీ మనస్సు ప్రశాంతంగా ఉంటుంది',
    'మరియు శరీరం ఆరోగ్యంగా ఉంటుంది',
    'నేను నిన్న ఆశ్రమానికి వెళ్ళాను',
    'అక్కడ చాలా మంది సాధకులను కలిశాను',
  ]);
});

/** One passage in every dub language but Hindi, Bengali, Kannada and Telugu (those have their own tests), 32 letters on one line. */
const PASSAGES: Record<string, { text: string; cues: string[] }> = {
  // Not ideal yet: પણ is "but" and also "also", so the first cue keeps it.
  Gujarati: {
    text: "અમે દરરોજ સવારે યોગ કરીએ છીએ પણ ઘણા લોકો તેનો સાચો અર્થ જાણતા નથી યોગ એટલે માત્ર કસરત નથી તે જીવનની એક રીત છે જો તમે તેને ધ્યાનથી કરો તો તમારું મન શાંત થાય છે અને શરીર સ્વસ્થ રહે છે હું ગઈકાલે આશ્રમમાં ગયો ત્યાં હું ઘણા સાધકોને મળ્યો",
    cues: [
      "અમે દરરોજ સવારે યોગ કરીએ છીએ પણ",
      "ઘણા લોકો તેનો સાચો અર્થ જાણતા નથી",
      "યોગ એટલે માત્ર કસરત નથી",
      "તે જીવનની એક રીત છે",
      "જો તમે તેને ધ્યાનથી કરો",
      "તો તમારું મન શાંત થાય છે",
      "અને શરીર સ્વસ્થ રહે છે",
      "હું ગઈકાલે આશ્રમમાં ગયો",
      "ત્યાં હું ઘણા સાધકોને મળ્યો",
    ],
  },
  Punjabi: {
    text: "ਅਸੀਂ ਹਰ ਰੋਜ਼ ਸਵੇਰੇ ਯੋਗ ਕਰਦੇ ਹਾਂ ਪਰ ਬਹੁਤ ਸਾਰੇ ਲੋਕ ਇਸ ਦਾ ਅਸਲੀ ਅਰਥ ਨਹੀਂ ਜਾਣਦੇ ਯੋਗ ਸਿਰਫ਼ ਕਸਰਤ ਨਹੀਂ ਹੈ ਇਹ ਜੀਵਨ ਦਾ ਇੱਕ ਤਰੀਕਾ ਹੈ ਜੇ ਤੁਸੀਂ ਇਸ ਨੂੰ ਧਿਆਨ ਨਾਲ ਕਰੋ ਤਾਂ ਤੁਹਾਡਾ ਮਨ ਸ਼ਾਂਤ ਹੁੰਦਾ ਹੈ ਅਤੇ ਸਰੀਰ ਤੰਦਰੁਸਤ ਰਹਿੰਦਾ ਹੈ ਮੈਂ ਕੱਲ੍ਹ ਆਸ਼ਰਮ ਗਿਆ ਉੱਥੇ ਮੈਂ ਬਹੁਤ ਸਾਰੇ ਸਾਧਕਾਂ ਨੂੰ ਮਿਲਿਆ",
    cues: [
      "ਅਸੀਂ ਹਰ ਰੋਜ਼ ਸਵੇਰੇ ਯੋਗ ਕਰਦੇ ਹਾਂ",
      "ਪਰ ਬਹੁਤ ਸਾਰੇ ਲੋਕ ਇਸ ਦਾ ਅਸਲੀ ਅਰਥ",
      "ਨਹੀਂ ਜਾਣਦੇ",
      "ਯੋਗ ਸਿਰਫ਼ ਕਸਰਤ ਨਹੀਂ ਹੈ",
      "ਇਹ ਜੀਵਨ ਦਾ ਇੱਕ ਤਰੀਕਾ ਹੈ",
      "ਜੇ ਤੁਸੀਂ ਇਸ ਨੂੰ ਧਿਆਨ ਨਾਲ ਕਰੋ",
      "ਤਾਂ ਤੁਹਾਡਾ ਮਨ ਸ਼ਾਂਤ ਹੁੰਦਾ ਹੈ",
      "ਅਤੇ ਸਰੀਰ ਤੰਦਰੁਸਤ ਰਹਿੰਦਾ ਹੈ",
      "ਮੈਂ ਕੱਲ੍ਹ ਆਸ਼ਰਮ ਗਿਆ",
      "ਉੱਥੇ ਮੈਂ ਬਹੁਤ ਸਾਰੇ ਸਾਧਕਾਂ ਨੂੰ ਮਿਲਿਆ",
    ],
  },
  // Not ideal yet: the verbless "ଏହା ଜୀବନର ଏକ ପଦ୍ଧତି" runs on, and the line is full before କରନ୍ତି.
  Odia: {
    text: "ଆମେ ପ୍ରତିଦିନ ସକାଳେ ଯୋଗ କରୁ କିନ୍ତୁ ଅନେକ ଲୋକ ଏହାର ପ୍ରକୃତ ଅର୍ଥ ଜାଣନ୍ତି ନାହିଁ ଯୋଗ କେବଳ ବ୍ୟାୟାମ ନୁହେଁ ଏହା ଜୀବନର ଏକ ପଦ୍ଧତି ଯଦି ଆପଣ ଏହାକୁ ଧ୍ୟାନର ସହିତ କରନ୍ତି ତେବେ ଆପଣଙ୍କ ମନ ଶାନ୍ତ ହୁଏ ଏବଂ ଶରୀର ସୁସ୍ଥ ରହେ ମୁଁ କାଲି ଆଶ୍ରମକୁ ଗଲି ସେଠାରେ ମୁଁ ଅନେକ ସାଧକଙ୍କୁ ଭେଟିଲି",
    cues: [
      "ଆମେ ପ୍ରତିଦିନ ସକାଳେ ଯୋଗ କରୁ",
      "କିନ୍ତୁ ଅନେକ ଲୋକ ଏହାର ପ୍ରକୃତ ଅର୍ଥ ଜାଣନ୍ତି ନାହିଁ",
      "ଯୋଗ କେବଳ ବ୍ୟାୟାମ ନୁହେଁ",
      "ଏହା ଜୀବନର ଏକ ପଦ୍ଧତି ଯଦି ଆପଣ ଏହାକୁ",
      "ଧ୍ୟାନର ସହିତ କରନ୍ତି",
      "ତେବେ ଆପଣଙ୍କ ମନ ଶାନ୍ତ ହୁଏ",
      "ଏବଂ ଶରୀର ସୁସ୍ଥ ରହେ",
      "ମୁଁ କାଲି ଆଶ୍ରମକୁ ଗଲି",
      "ସେଠାରେ ମୁଁ ଅନେକ ସାଧକଙ୍କୁ ଭେଟିଲି",
    ],
  },
  // Not ideal yet: the verbless "ই জীৱনৰ এটা পদ্ধতি" runs on into the "if" clause.
  Assamese: {
    text: "আমি প্ৰতিদিনে ৰাতিপুৱা যোগ কৰোঁ কিন্তু বহুতো মানুহে ইয়াৰ প্ৰকৃত অৰ্থ নাজানে যোগ কেৱল ব্যায়াম নহয় ই জীৱনৰ এটা পদ্ধতি যদি আপুনি ইয়াক মনোযোগেৰে কৰে তেন্তে আপোনাৰ মন শান্ত হয় আৰু শৰীৰ সুস্থ থাকে মই কালি আশ্ৰমলৈ গৈছিলোঁ তাত মই বহুতো সাধকক লগ পালোঁ",
    cues: [
      "আমি প্ৰতিদিনে ৰাতিপুৱা যোগ কৰোঁ",
      "কিন্তু বহুতো মানুহে ইয়াৰ প্ৰকৃত অৰ্থ নাজানে",
      "যোগ কেৱল ব্যায়াম নহয়",
      "ই জীৱনৰ এটা পদ্ধতি যদি আপুনি ইয়াক",
      "মনোযোগেৰে কৰে তেন্তে আপোনাৰ মন শান্ত হয়",
      "আৰু শৰীৰ সুস্থ থাকে",
      "মই কালি আশ্ৰমলৈ গৈছিলোঁ",
      "তাত মই বহুতো সাধকক লগ পালোঁ",
    ],
  },
  Marathi: {
    text: "आम्ही दररोज सकाळी योग करतो पण अनेक लोकांना त्याचा खरा अर्थ माहीत नाही योग म्हणजे फक्त व्यायाम नाही ती जीवनाची एक पद्धत आहे जर तुम्ही ते लक्षपूर्वक केले तर तुमचे मन शांत होते आणि शरीर निरोगी राहते मी काल आश्रमात गेलो तिथे मी अनेक साधकांना भेटलो",
    cues: [
      "आम्ही दररोज सकाळी योग करतो",
      "पण अनेक लोकांना त्याचा खरा अर्थ माहीत नाही",
      "योग म्हणजे फक्त व्यायाम नाही",
      "ती जीवनाची एक पद्धत आहे",
      "जर तुम्ही ते लक्षपूर्वक केले",
      "तर तुमचे मन शांत होते",
      "आणि शरीर निरोगी राहते",
      "मी काल आश्रमात गेलो",
      "तिथे मी अनेक साधकांना भेटलो",
    ],
  },
  Nepali: {
    text: "हामी हरेक दिन बिहान योग गर्छौं तर धेरै मानिसहरूलाई यसको वास्तविक अर्थ थाहा छैन योग भनेको केवल व्यायाम होइन यो जीवनको एउटा तरिका हो यदि तपाईं यसलाई ध्यान दिएर गर्नुहुन्छ भने तपाईंको मन शान्त हुन्छ र शरीर स्वस्थ रहन्छ म हिजो आश्रम गएँ त्यहाँ मैले धेरै साधकहरूलाई भेटें",
    cues: [
      "हामी हरेक दिन बिहान योग गर्छौं",
      "तर धेरै मानिसहरूलाई यसको वास्तविक अर्थ थाहा छैन",
      "योग भनेको केवल व्यायाम होइन",
      "यो जीवनको एउटा तरिका हो",
      "यदि तपाईं यसलाई ध्यान दिएर गर्नुहुन्छ भने",
      "तपाईंको मन शान्त हुन्छ",
      "र शरीर स्वस्थ रहन्छ",
      "म हिजो आश्रम गएँ",
      "त्यहाँ मैले धेरै साधकहरूलाई भेटें",
    ],
  },
  // Not ideal yet: the verbless "அது வாழ்க்கையின் ஒரு வழி" runs on.
  Tamil: {
    text: "நாங்கள் தினமும் காலையில் யோகா செய்கிறோம் ஆனால் பலருக்கு அதன் உண்மையான அர்த்தம் தெரியாது யோகா என்பது வெறும் உடற்பயிற்சி அல்ல அது வாழ்க்கையின் ஒரு வழி நீங்கள் அதைக் கவனத்துடன் செய்தால் உங்கள் மனம் அமைதியாகிறது மற்றும் உடல் ஆரோக்கியமாக இருக்கிறது நான் நேற்று ஆசிரமத்துக்குச் சென்றேன் அங்கே பல சாதகர்களைச் சந்தித்தேன்",
    cues: [
      "நாங்கள் தினமும் காலையில் யோகா செய்கிறோம்",
      "ஆனால் பலருக்கு அதன் உண்மையான அர்த்தம் தெரியாது",
      "யோகா என்பது வெறும் உடற்பயிற்சி அல்ல",
      "அது வாழ்க்கையின் ஒரு வழி நீங்கள் அதைக் கவனத்துடன்",
      "செய்தால் உங்கள் மனம் அமைதியாகிறது",
      "மற்றும் உடல் ஆரோக்கியமாக இருக்கிறது",
      "நான் நேற்று ஆசிரமத்துக்குச் சென்றேன்",
      "அங்கே பல சாதகர்களைச் சந்தித்தேன்",
    ],
  },
  // Not ideal yet: Malayalam never closes a cue on a verb (-ും is also "and"); the line break still falls after it.
  Malayalam: {
    text: "ഞങ്ങൾ എല്ലാ ദിവസവും രാവിലെ യോഗ ചെയ്യുന്നു പക്ഷേ പലർക്കും അതിന്റെ യഥാർത്ഥ അർത്ഥം അറിയില്ല യോഗ എന്നാൽ വെറും വ്യായാമം അല്ല അത് ജീവിതത്തിന്റെ ഒരു രീതിയാണ് നിങ്ങൾ അത് ശ്രദ്ധയോടെ ചെയ്താൽ നിങ്ങളുടെ മനസ്സ് ശാന്തമാകും ശരീരം ആരോഗ്യത്തോടെ ഇരിക്കും ഞാൻ ഇന്നലെ ആശ്രമത്തിൽ പോയി അവിടെ ഞാൻ പല സാധകരെയും കണ്ടു",
    cues: [
      "ഞങ്ങൾ എല്ലാ ദിവസവും രാവിലെ യോഗ ചെയ്യുന്നു",
      "പക്ഷേ പലർക്കും അതിന്റെ യഥാർത്ഥ അർത്ഥം അറിയില്ല",
      "യോഗ എന്നാൽ വെറും വ്യായാമം അല്ല",
      "അത് ജീവിതത്തിന്റെ ഒരു രീതിയാണ് നിങ്ങൾ അത് ശ്രദ്ധയോടെ ചെയ്താൽ",
      "നിങ്ങളുടെ മനസ്സ് ശാന്തമാകും ശരീരം ആരോഗ്യത്തോടെ ഇരിക്കും",
      "ഞാൻ ഇന്നലെ ആശ്രമത്തിൽ പോയി",
      "അവിടെ ഞാൻ പല സാധകരെയും കണ്ടു",
    ],
  },
};

for (const [language, { text, cues }] of Object.entries(PASSAGES)) {
  test(`${language} (one line, 32 letters): cues close on verbs and open on "but", "if", "and"`, () => {
    const got = buildCues(stream(text.split(' '), { step: 0.45 }), budget({ maxCharsPerLine: 32, maxWordsPerLine: 0, maxSecs: 4 }));
    assert.deepEqual(got.map((c) => c.text), cues);
  });
}
