import test from 'node:test';
import assert from 'node:assert/strict';
import { addLibraryVoice, countLibrary, findVoices, getVoices } from './speech.js';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('getVoices pages through /v2/voices and sorts by name', async () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return String(url).includes('next_page_token=t1')
      ? json({ voices: [{ voice_id: 'a', name: 'Anna' }], has_more: false, next_page_token: null })
      : json({ voices: [{ voice_id: 'z', name: 'Zed' }], has_more: true, next_page_token: 't1' });
  };
  const voices = await getVoices({ apiKey: 'k' });
  assert.deepEqual(voices.map((v) => v.name), ['Anna', 'Zed']);
  assert.ok(urls.every((u) => u.includes('/v2/voices?')), urls.join('\n'));
});

test('getVoices falls back to /v1/voices when /v2 is unavailable', async () => {
  globalThis.fetch = async (url) =>
    String(url).includes('/v2/voices')
      ? json({ detail: { message: 'nope' } }, 404)
      : json({ voices: [{ voice_id: 'b', name: 'Bela' }] });
  const voices = await getVoices({ apiKey: 'k' });
  assert.deepEqual(voices.map((v) => v.voice_id), ['b']);
});

test('getVoices keeps the pages it has when a later /v2 page fails', async () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).includes('next_page_token=t1')) return json({ detail: { message: 'bad gateway' } }, 502);
    return String(url).includes('/v2/voices')
      ? json({ voices: [{ voice_id: 'z', name: 'Zed' }], has_more: true, next_page_token: 't1' })
      : json({ voices: [{ voice_id: 'b', name: 'Bela' }] });
  };
  const voices = await getVoices({ apiKey: 'k' });
  assert.deepEqual(voices.map((v) => v.voice_id), ['z']);
  assert.ok(urls.every((u) => u.includes('/v2/voices?')), urls.join('\n'));
});

test('a candidate key is probed even when another key is already stored', async () => {
  const { config } = await import('../../env.js');
  const { getUser } = await import('./speech.js');
  const saved = Object.getOwnPropertyDescriptor(config.elevenlabs, 'apiKey');
  Object.defineProperty(config.elevenlabs, 'apiKey', { get: () => 'sk_old', configurable: true });
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    sent.push(init.headers['xi-api-key']);
    return json({ subscription: { tier: 'enterprise' } });
  };
  try {
    await getUser({ apiKey: 'sk_new', candidate: true });
    await getUser({ apiKey: 'sk_new' });
    assert.deepEqual(sent, ['sk_new', 'sk_old']);
  } finally {
    Object.defineProperty(config.elevenlabs, 'apiKey', saved);
  }
});

test('getVoices reads every kind once and stops where the two ends meet', async () => {
  const account = {
    professional: Array.from({ length: 5 }, (_, i) => `pro${i}`),
    cloned: ['clone0', 'clone1'],
    generated: ['made0'],
    premade: ['ready0'],
  };
  const all = Object.values(account).flat();
  let pages = 0;
  globalThis.fetch = async (url) => {
    const q = new URL(String(url)).searchParams;
    if (q.get('page_size') === '1') return json({ voices: [], total_count: all.length });
    pages += 1;
    const ids = [...account[q.get('category')]];
    if (q.get('sort_direction') === 'desc') ids.reverse();
    const at = Number(q.get('next_page_token') || 0);
    return json({
      voices: ids.slice(at, at + 1).map((id) => ({ voice_id: id, name: id, samples: ['big'], verified_languages: [{ language: 'hi', model_id: 'a' }, { language: 'hi', model_id: 'b' }] })),
      total_count: at ? undefined : ids.length,
      has_more: at + 1 < ids.length,
      next_page_token: String(at + 1),
    });
  };
  const voices = await getVoices({ apiKey: 'k' });
  assert.deepEqual(voices.map((v) => v.voice_id).sort(), [...all].sort());
  assert.ok(pages <= 10, `${pages} pages`);
  assert.equal(voices[0].samples, undefined);
  assert.equal(voices[0].verified_languages.length, 1);
});

test('getVoices reads the plain list too when a kind it does not know is on the account', async () => {
  globalThis.fetch = async (url) => {
    const q = new URL(String(url)).searchParams;
    if (q.get('page_size') === '1') return json({ voices: [], total_count: 2 });
    const voices = [{ voice_id: 'p', name: 'P' }];
    if (!q.get('category')) voices.push({ voice_id: 'new', name: 'New kind' });
    return json({ voices, total_count: voices.length, has_more: false });
  };
  assert.deepEqual((await getVoices({ apiKey: 'k' })).map((v) => v.voice_id), ['new', 'p']);
});

test('findVoices answers from the account when the library fails, and says so', async () => {
  globalThis.fetch = async (url) =>
    String(url).includes('/shared-voices') ? json({ detail: { message: 'no' } }, 403) : json({ voices: [{ voice_id: 'a', name: 'Anna' }] });
  const found = await findVoices({ text: 'anna', filters: { search: 'anna' }, apiKey: 'k' });
  assert.deepEqual(found.account.map((v) => v.voice_id), ['a']);
  assert.deepEqual(found.library, []);
  assert.ok(found.libraryError);
});

test('findVoices shapes a library voice like one on the account', async () => {
  let asked = '';
  globalThis.fetch = async (url) => {
    if (!String(url).includes('/shared-voices')) return json({ voices: [] });
    asked = String(url);
    return json({ voices: [{ voice_id: 'v', public_owner_id: 'o', name: 'Riddo', gender: 'male', language: 'bn', descriptive: 'calm', is_added_by_user: true }], total_count: 113, has_more: true });
  };
  const found = await findVoices({ filters: { language: 'bn', gender: 'male' }, page: 2, apiKey: 'k' });
  assert.match(asked, /page=2/);
  assert.match(asked, /language=bn/);
  assert.equal(found.library[0].labels.language, 'bn');
  assert.equal(found.library[0].labels.description, 'calm');
  assert.equal(found.libraryTotal, 113);
  assert.equal(found.library[0].on_account, true);
});

test('addLibraryVoice posts to the owner and voice, and refuses an ID that is not one', async () => {
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), body: JSON.parse(init.body), method: init.method };
    return json({ voice_id: 'voice12345' });
  };
  assert.deepEqual(await addLibraryVoice({ ownerId: 'owner12345', voiceId: 'voice12345', name: ' Riddo ', apiKey: 'k' }), { voice_id: 'voice12345' });
  assert.ok(sent.url.endsWith('/voices/add/owner12345/voice12345'));
  assert.equal(sent.method, 'POST');
  assert.equal(sent.body.new_name, 'Riddo');
  await assert.rejects(addLibraryVoice({ ownerId: '../x', voiceId: 'voice12345', apiKey: 'k' }), /cannot be added/);
});

test('two askers at once share one reading of the list, and the next is read anew', async () => {
  let reads = 0;
  globalThis.fetch = async (url) => {
    if (new URL(String(url)).searchParams.get('category') === 'premade') reads += 1;
    return json({ voices: [{ voice_id: 'a', name: 'A' }], total_count: 1 });
  };
  await Promise.all([getVoices({ apiKey: 'k' }), getVoices({ apiKey: 'k' })]);
  assert.equal(reads, 1);
  await getVoices({ apiKey: 'k' });
  assert.equal(reads, 2);
});

test('the library is browsed with the picker\'s filters and order, and nothing typed', async () => {
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return json({ voices: [], total_count: 0 });
  };
  await findVoices({ filters: { language: 'hi', gender: 'female', use_cases: 'narrative_story', sort: 'cloned_by_count' }, page: 3, apiKey: 'k' });
  assert.equal(asked.length, 1);
  const q = new URL(asked[0]).searchParams;
  assert.deepEqual(['language', 'gender', 'use_cases', 'sort', 'page'].map((key) => q.get(key)), ['hi', 'female', 'narrative_story', 'cloned_by_count', '3']);
});

test('library counts are asked once each, and one that fails is left out', async () => {
  let asks = 0;
  globalThis.fetch = async (url) => {
    asks += 1;
    const language = new URL(String(url)).searchParams.get('language');
    return language === 'xx' ? json({ detail: { message: 'no' } }, 400) : json({ voices: [], total_count: language === 'hi' ? 9 : 4 });
  };
  const ask = { facet: 'language', values: ['hi', 'xx', 'bn'], filters: { gender: 'neutral', language: 'ta' }, apiKey: 'k' };
  assert.deepEqual(await countLibrary(ask), { hi: 9, bn: 4 });
  const before = asks;
  assert.deepEqual(await countLibrary({ ...ask, values: ['hi', 'bn'] }), { hi: 9, bn: 4 });
  assert.equal(asks, before);
});
