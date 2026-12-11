import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INDIC_LANGUAGES, swapPlacedWord, transliterateWordOffline } from './indicTransliteration.ts';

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
