import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INDIC_LANGUAGES, getPhoneticSuggestions, knownPhoneticSpelling, rememberSpelling, swapPlacedWord, transliterateTextSmart, transliterateWordOffline } from './indicTransliteration.ts';

(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const t = transliterateWordOffline;

// offline phonetic spelling
test('writes Malayalam the way Malayalam typists type it', () => {
  assert.equal(t('ente', 'Malayalam'), 'എന്റെ');
  assert.equal(t('ninte', 'Malayalam'), 'നിന്റെ');
  assert.equal(t('kutti', 'Malayalam'), 'കുട്ടി');
  assert.equal(t('veedu', 'Malayalam'), 'വീട്');
  assert.equal(t('undu', 'Malayalam'), 'ഉണ്ട്');
  assert.equal(t('engane', 'Malayalam'), 'എങ്ങനെ');
  assert.equal(t('aanu', 'Malayalam'), 'ആണ്');
  assert.equal(t('vannu', 'Malayalam'), 'വന്നു');
  assert.equal(t('athu', 'Malayalam'), 'അത്');
  assert.equal(t('avan', 'Malayalam'), 'അവൻ');
});

test('reads Bengali o as the inherent vowel and a as আ', () => {
  assert.equal(t('kharap', 'Bengali'), 'খারাপ');
  assert.equal(t('erokom', 'Bengali'), 'এরকম');
  assert.equal(t('jol', 'Bengali'), 'জল');
  assert.equal(t('dekho', 'Bengali'), 'দেখো');
  assert.equal(t('shomoy', 'Bengali'), 'শময়');
});

test('writes Tamil t as ட and ng before a vowel as ங்க', () => {
  assert.equal(t('ettu', 'Tamil'), 'எட்டு');
  assert.equal(t('kadal', 'Tamil'), 'கடல்');
  assert.equal(t('enga', 'Tamil'), 'எங்க');
  assert.equal(t('vandhu', 'Tamil'), 'வந்து');
});

test('writes Gurmukhi clusters without halant and doubles with adhak', () => {
  assert.equal(t('patta', 'Punjabi'), 'ਪੱਤਾ');
  assert.equal(t('matlab', 'Punjabi'), 'ਮਤਲਬ');
  assert.equal(t('shakti', 'Punjabi'), 'ਸ਼ਕਤੀ'.normalize('NFC'));
});

test('reads ny as n + y, not ñ', () => {
  assert.equal(t('dhanyavada', 'Kannada'), 'ಧನ್ಯವದ');
  assert.equal(t('anya', 'Hindi'), 'अन्या');
});

test('makes a Hindi word-final i long', () => {
  assert.equal(t('bhi', 'Hindi'), 'भी');
  assert.equal(t('ji', 'Hindi'), 'जी');
});

test('uses Bengali Om for Bengali', () => {
  assert.equal(INDIC_LANGUAGES.Bengali.om, 'ওঁ');
});

// swapPlacedWord
test('puts the first suggestion where the offline spelling went', () => {
  assert.equal(swapPlacedWord('എന്തെ കുട്ടി', 0, 'എന്തെ', 'എന്റെ'), 'എന്റെ കുട്ടി');
  assert.equal(swapPlacedWord('ഞാൻ എന്തെ ', 'ഞാൻ '.length, 'എന്തെ', 'എന്റെ'), 'ഞാൻ എന്റെ ');
});

test('leaves the text alone when the word changed or moved', () => {
  assert.equal(swapPlacedWord('എന്തെ', 0, 'എന്തെ', 'എന്തെ'), null);
  assert.equal(swapPlacedWord('x എന്തെ', 0, 'എന്തെ', 'എന്റെ'), null);
  assert.equal(swapPlacedWord('എന്തെക', 0, 'എന്തെ', 'എന്റെ'), null);
  assert.equal(swapPlacedWord('', 0, 'എന്തെ', 'എന്റെ'), null);
});

// getPhoneticSuggestions
const withGoogle = async (answer: (word: string) => string[], run: (asked: string[]) => Promise<void>) => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    const word = new URL(url, 'http://localhost').searchParams.get('text') || '';
    asked.push(word);
    return new Response(JSON.stringify({ candidates: answer(word) }));
  }) as typeof fetch;
  try {
    await run(asked);
  } finally {
    globalThis.fetch = real;
  }
};

test("lists Google's spellings, then the word as typed", async () => {
  await withGoogle(
    () => ['വെള്ളം', 'വെല്ലം', 'വെളളം', 'വെള്ളം', 'വേലം'],
    async (asked) => {
      assert.equal(knownPhoneticSpelling('vellam', 'Malayalam'), null);
      const list = await getPhoneticSuggestions('vellam', 'Malayalam');
      assert.deepEqual(list, ['വെള്ളം', 'വെല്ലം', 'വെളളം', 'വേലം', 'vellam']);
      assert.equal(knownPhoneticSpelling('Vellam', 'Malayalam'), 'വെള്ളം');
      assert.equal((await getPhoneticSuggestions('Vellam', 'Malayalam')).at(-1), 'Vellam');
      assert.deepEqual(asked, ['vellam']);
    }
  );
});

test('asks once for a word looked up twice at the same time', async () => {
  await withGoogle(
    () => ['ധ്യാനം'],
    async (asked) => {
      await Promise.all([getPhoneticSuggestions('dhyanam', 'Malayalam'), getPhoneticSuggestions('dhyanam', 'Malayalam')]);
      assert.equal(asked.length, 1);
    }
  );
});

test('falls back to the offline spelling, and asks again next time', async () => {
  await withGoogle(
    () => [],
    async (asked) => {
      assert.deepEqual(await getPhoneticSuggestions('kutti', 'Malayalam'), ['കുട്ടി', 'kutti']);
      assert.equal(knownPhoneticSpelling('kutti', 'Malayalam'), null);
      await getPhoneticSuggestions('kutti', 'Malayalam');
      assert.equal(asked.length, 2);
    }
  );
});

test("converting a whole line leaves every spelling in the word's list", async () => {
  await withGoogle(
    () => ['പട്ടു', 'പാട്ടു', 'പാട്ട്'],
    async () => {
      assert.equal(await transliterateTextSmart('pattu 2', 'Malayalam'), 'പട്ടു 2');
      assert.equal((await getPhoneticSuggestions('pattu', 'Malayalam')).length, 4);
    }
  );
});

// offline Malayalam: whole words, beginnings with their endings, endings alone
test('spells everyday Malayalam with no internet', () => {
  const words: Record<string, string> = {
    santhosham: 'സന്തോഷം', vellam: 'വെള്ളം', ellam: 'എല്ലാം', lokathil: 'ലോകത്തിൽ', lokathinte: 'ലോകത്തിന്റെ',
    jeevithathil: 'ജീവിതത്തിൽ', kudikkanam: 'കുടിക്കണം', kaanan: 'കാണാൻ', chinthakal: 'ചിന്തകൾ', chodichu: 'ചോദിച്ചു',
    paranju: 'പറഞ്ഞു', orkkuka: 'ഓർക്കുക', bodhathode: 'ബോധത്തോടെ', ningalkku: 'നിങ്ങൾക്ക്', manushyarude: 'മനുഷ്യരുടെ',
    thudangam: 'തുടങ്ങാം', illaathe: 'ഇല്ലാതെ', athinte: 'അതിന്റെ', buddhi: 'ബുദ്ധി', prakruthiyumaayi: 'പ്രകൃതിയുമായി',
    joli: 'ജോലി', jolikku: 'ജോലിക്ക്', pakshikal: 'പക്ഷികൾ', arogyamulla: 'ആരോഗ്യമുള്ള', Nalla: 'നല്ല',
  };
  for (const [roman, native] of Object.entries(words)) assert.equal(t(roman, 'Malayalam'), native.normalize('NFC'), roman);
});

test('reads capitals typed inside a Malayalam word as the exact letters', () => {
  assert.equal(t('kaNi', 'Malayalam'), 'കണി');
  assert.equal(t('paRa', 'Malayalam'), 'പറ');
});

test("a word Google spelled once is spelled so with no internet", async () => {
  const before = t('thanalukal', 'Malayalam');
  await withGoogle(
    () => ['തണലുകൾ', 'തനലുകൾ'],
    async () => {
      await getPhoneticSuggestions('thanalukal', 'Malayalam');
      assert.equal(t('thanalukal', 'Malayalam'), before, 'only looked up, not used');
      rememberSpelling('thanalukal', 'Malayalam', 'xതനലുകൾ');
      assert.equal(t('thanalukal', 'Malayalam'), before, "not one of Google's");
      rememberSpelling('Thanalukal', 'Malayalam', 'തണലുകൾ');
      assert.equal(t('thanalukal', 'Malayalam'), 'തണലുകൾ');
      assert.notEqual(t('thanalukal', 'Hindi'), 'തണലുകൾ');
    }
  );
});
