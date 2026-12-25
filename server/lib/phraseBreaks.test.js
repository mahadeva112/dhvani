import test from 'node:test';
import assert from 'node:assert/strict';
import { PHRASE_LANGUAGES, findPhraseBreaks, knowsPhrases, moveBreak, phraseBreak } from './phraseBreaks.js';

/** For each dub language: stops that cut a phrase in two, and stops that fall well. */
const CASES = {
  Hindi: {
    cut: [['पवित्र तमिल महीने मार्गज़ि', 'में पड़ता है।'], ['आकाश की', 'हलचलों की झलक मिले।'], ['फिर पच्चीस', 'दिसंबर ही क्यों?'], ['वहाँ भी बारिश', 'होती थी।'], ['ये 25', 'दिसंबर को है।']],
    well: [['इसीलिए साल के अंत में', 'हम सब मिलते हैं।'], ['उन्होंने हमारी मदद की', 'और चले गए।'], ['कसरत ज़रूर होगी,', 'पर थकान नहीं।'], ['वे आए', 'पर रुके नहीं।'], ['ये उसी का है।', 'की बात अलग है']],
  },
  Bengali: {
    cut: [['আমরা পাহাড়', 'থেকে নেমে এলাম।'], ['পিরামিডের', 'ভিতরে আলো ঢোকে।'], ['এটা আমার', 'জীবনের কথা।'], ['২৫', 'ডিসেম্বর']],
    well: [['আমি তাদের', 'বললাম।'], ['সে ফের', 'এল।'], ['এটা আমার', 'আর ওটা তোমার।'], ['আলো নিভল', 'সঙ্গে সঙ্গে অন্ধকার।']],
  },
  Assamese: { cut: [['ঘৰৰ', 'পৰা ওলাই আহিল।'], ['মানুহবোৰৰ', 'মনত আছে।'], ['ই মোৰ', 'কথা।']], well: [['তেওঁ আহিল', 'আৰু কলে।'], ['আজি ঘৰ', 'খোলা আছে।']] },
  Odia: { cut: [['ଆମ', 'ପାଇଁ ଭଲ।'], ['ଲୋକମାନଙ୍କର', 'ଜୀବନ'], ['ମୋର', 'କଥା']], well: [['ଶଙ୍କର', 'ଆସିଲେ।'], ['ସେ ଆସିଲେ', 'ଏବଂ କହିଲେ।']] },
  Gujarati: { cut: [['સવારથી સાંજ', 'સુધી ચાલે.'], ['લોકોની', 'વાત'], ['આ મારી', 'સાધના']], well: [['આપણે સાધના', 'કરીએ.'], ['કોરોના', 'આવ્યો.'], ['તે આવ્યો', 'અને બોલ્યો.']] },
  Marathi: { cut: [['सूर्याच्या', 'दिशेने'], ['हे खरे', 'आहे.'], ['माणसांची', 'गोष्ट'], ['जीवनाचा', 'अर्थ']], well: [['तो आला', 'आणि बसला.'], ['तुम्ही वाचा', 'हे पुस्तक.'], ['काय करायचे', 'ते ठरवा.']] },
  Nepali: { cut: [['संसार', 'को कुरा'], ['मानिसहरूको', 'जीवन'], ['यो राम्रो', 'छ।']], well: [['ऊ आयो', 'र बस्यो।'], ['त्यो गएको', 'बाटो']] },
  Punjabi: { cut: [['ਧਰਤੀ', 'ਤੋਂ ਦੂਰ'], ['ਅਸਮਾਨ ਦੀ', 'ਗੱਲ'], ['ਇਹ ਸੱਚ', 'ਹੈ।']], well: [['ਉਹ ਆਇਆ', 'ਅਤੇ ਬੈਠ ਗਿਆ।'], ['ਉਹ ਆਇਆ', 'ਨਾਲ ਹੀ ਮੀਂਹ ਪਿਆ।']] },
  Tamil: { cut: [['பூமியின்', 'மேல்'], ['வாழ்க்கையைப்', 'பற்றி'], ['மனிதர்களின்', 'மனம்'], ['என்', 'வீடு']], well: [['அதன் பின்', 'வந்தான்.'], ['அவர் வந்தார்', 'ஆனால் பேசவில்லை.']] },
  Telugu: { cut: [['జీవితం', 'గురించి'], ['చక్రాల', 'శక్తి'], ['నా', 'ఇల్లు']], well: [['చాలా', 'మంచిది.'], ['అతను వచ్చాడు', 'కానీ మాట్లాడలేదు.']] },
  Kannada: { cut: [['ಜೀವನದ', 'ಬಗ್ಗೆ'], ['ಮನುಷ್ಯರುಗಳ', 'ಮನಸ್ಸು'], ['ನನ್ನ', 'ಮನೆ']], well: [['ಅಲ್ಲಿ ಜಗಳ', 'ಆಯಿತು.'], ['ಅವನು ಬಂದ', 'ಮತ್ತು ಕುಳಿತ.']] },
  Malayalam: { cut: [['ജീവിതത്തിന്റെ', 'അർത്ഥം'], ['അവരുടെ', 'വീട്'], ['ഇത് സത്യം', 'ആണ്.']], well: [['ഇവിടെ', 'വരൂ.'], ['അവൻ വന്നു', 'എന്നാൽ സംസാരിച്ചില്ല.']] },
};

test('all twelve dub languages have rules, and no other', () => {
  assert.deepEqual([...PHRASE_LANGUAGES].sort(), Object.keys(CASES).sort());
  assert.equal(PHRASE_LANGUAGES.length, 12);
  assert.equal(knowsPhrases('French'), false);
  assert.equal(phraseBreak('आकाश की', 'हलचलों', 'French'), null);
});

for (const [language, { cut, well }] of Object.entries(CASES)) {
  test(`${language}: a stop inside a phrase is found, one that falls well is not`, () => {
    for (const [a, b] of cut) assert.ok(phraseBreak(a, b, language), `${a} ‖ ${b}`);
    for (const [a, b] of well) assert.equal(phraseBreak(a, b, language), null, `${a} ‖ ${b}`);
  });
}

test('the stop moves to the nearest good place and every word stays, in order', () => {
  const pairs = [
    ['पवित्र तमिल महीने मार्गज़ि', 'में पड़ता है। परंपरा में लोग इसे मार्गशीर्ष से', 'पवित्र तमिल महीने मार्गज़ि में'],
    ['फिर पच्चीस', 'दिसंबर ही क्यों?', 'फिर'],
  ];
  for (const [a, b, before] of pairs) {
    const moved = moveBreak(a, b, 'Hindi');
    assert.equal(moved.before, before);
    assert.equal(`${moved.before} ${moved.after}`, `${a} ${b}`);
    assert.equal(phraseBreak(moved.before, moved.after, 'Hindi'), null);
  }
});

test('words move to the end of their own sentence, never past it', () => {
  assert.deepEqual(moveBreak('तुम्हारा घर यहीं', 'है। अब चलते हैं', 'Hindi'), { before: 'तुम्हारा घर यहीं है।', after: 'अब चलते हैं' });
  // Only "घर" is left of its sentence before the stop, and the line after is one word.
  assert.equal(moveBreak('ठीक है। घर', 'है।', 'Hindi'), null);
});

test('no line is emptied, and a line with tags is left alone', () => {
  assert.equal(moveBreak('आकाश', 'में', 'Hindi'), null);
  assert.equal(moveBreak('[laughs] मार्गज़ि', 'में पड़ता है', 'Hindi'), null);
});

test('only a heard pause between two cues of one speaker counts, and a full line takes no more words', () => {
  const cue = (id, text, start, end, speaker = 'A') => ({ id, text, start, end, speaker });
  const line = ['पवित्र तमिल महीने मार्गज़ि', 'में पड़ता है'];
  assert.equal(findPhraseBreaks([cue(1, line[0], 0, 3), cue(2, line[1], 3.4, 5)], 'Hindi').length, 1);
  assert.equal(findPhraseBreaks([cue(1, line[0], 0, 3), cue(2, line[1], 3.1, 5)], 'Hindi').length, 0);
  assert.equal(findPhraseBreaks([cue(1, line[0], 0, 3), cue(2, line[1], 3.4, 5, 'B')], 'Hindi').length, 0);
  const [full] = findPhraseBreaks([cue(1, line[0], 0, 0.8), cue(2, line[1], 1.2, 1.5)], 'Hindi');
  assert.equal(full.fix, null);
});

test('a repair never leaves a tiny word alone, which is likely half of a name', () => {
  const made = moveBreak('तै पूसम का', 'खास महत्व है', 'Hindi');
  assert.notEqual(made?.before, 'तै');
});
