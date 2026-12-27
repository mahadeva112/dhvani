import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChatAnswer, ChatFormatOn } from './editChat.ts';
import { EditChat, type ChatDesk } from './editChatStore.ts';
import { cleanFormat, partsOfSpec, type EditFormat, type PutResult } from './formats.ts';

const made = (id: string, name: string, more: object = {}) => cleanFormat({ id, name, from: 'said', parts: partsOfSpec({ captions: { color: '#fde047' }, title: { seconds: 3 } }), ...more })!;
const satsang = made('f1', 'সৎসঙ্গ রিল', { uses: 'প্রশ্নোত্তরের রিল' });
const quote = made('f2', 'Quote reel', { rules: 'One yellow word a reel' });

/** A video with a format on it as the project has it, and a model that answers as told. */
const desk = (answers: Partial<ChatAnswer>[], { formats = [satsang, quote] as EditFormat[], put = {} as Partial<PutResult>, gone = false, where = (): string => 'p/main' } = {}) => {
  const asked: Record<string, any>[] = [];
  const used: { id: string; title: string; sub: string }[] = [];
  const video: { on: ChatFormatOn | null } = { on: null };
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    asked.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ reply: 'হয়েছে', steps: [], not: [], ask: '', lost: 0, ...answers.shift() }), { headers: { 'Content-Type': 'application/json' } });
  }) as never;
  const lent = (): ChatDesk => ({
    place: { clips: [], texts: [], tracks: null, length: 20, aspect: 9 / 16, playhead: 4, lines: [{ n: 1, start: 3, end: 6, text: 'নদী বয়ে যায়' }] },
    pickedId: null,
    takeFrame: null,
    model: '',
    formats: {
      where: where(),
      all: () => formats,
      on: video.on,
      use: async (f, words) => {
        if (gone) return null;
        used.push({ id: f.id, ...words });
        video.on = { id: f.id, name: f.name, noTitle: !words.title };
        return { updates: {}, render: false, done: ['Colour: Yellow'], needs: words.title ? [] : [{ row: 'title', text: 'The title’s words' }], ...put };
      },
      off: () => void (video.on = null),
    },
  });
  return { lent, asked, used, video };
};
const last = (chat: EditChat) => {
  const m = chat.get().messages.at(-1)!;
  assert.equal(m.who, 'app');
  return m as Extract<typeof m, { who: 'app' }>;
};

test('a format said by name goes on the video, and the model was told what each is for', async () => {
  const { lent, asked, used, video } = desk([{ steps: [{ do: 'format', of: 'f1' }] }]);
  const chat = new EditChat();
  assert.equal(await chat.send('এটা সৎসঙ্গ রিলে করো', lent), true);
  assert.deepEqual(asked[0].formats.map((f: { name: string; uses: string }) => [f.name, f.uses]), [['সৎসঙ্গ রিল', 'প্রশ্নোত্তরের রিল'], ['Quote reel', '']]);
  assert.deepEqual(used, [{ id: 'f1', title: '', sub: '' }]);
  assert.deepEqual([last(chat).format, last(chat).state], [{ id: 'f1', name: 'সৎসঙ্গ রিল', done: ['Colour: Yellow'] }, 'draft']);
  assert.match(last(chat).warn.join(), /title has no words yet/);
  assert.equal(chat.formatRow(video.on), last(chat).id);
  assert.equal(chat.get().busy, null);
});

test('the title has only the words the user said', async () => {
  const { lent, used } = desk([{ steps: [{ do: 'format', of: 'f1', title: 'The story of a river', sub: 'x' }] }, { steps: [{ do: 'format', of: 'f1', title: 'নদীর গল্প', sub: 'প্রথম ভাগ' }] }]);
  const chat = new EditChat();
  await chat.send('সৎসঙ্গ রিলে করো', lent);
  await chat.send('টাইটেল "নদীর গল্প", নিচে "প্রথম ভাগ"', lent);
  assert.deepEqual(used, [{ id: 'f1', title: '', sub: '' }, { id: 'f1', title: 'নদীর গল্প', sub: 'প্রথম ভাগ' }]);
  assert.deepEqual(last(chat).warn, []);
});

test('when it is not clear which one is meant, nothing goes on and the question is shown', async () => {
  const { lent, used } = desk([{ reply: '', ask: 'সৎসঙ্গ রিল, না Quote reel?' }]);
  const chat = new EditChat();
  assert.equal(await chat.send('মানানসই ডিজাইন দাও', lent), true);
  assert.deepEqual([used.length, last(chat).text, last(chat).format, last(chat).state], [0, 'সৎসঙ্গ রিল, না Quote reel?', undefined, null]);
});

test('another format takes its place; the next question knows which is on, and off again', async () => {
  const { lent, asked, video } = desk([{ steps: [{ do: 'format', of: 'f1' }] }, { steps: [{ do: 'format', of: 'f2' }] }, { reply: 'তুলে দিলাম', steps: [{ do: 'formatOff' }] }]);
  const chat = new EditChat();
  await chat.send('সৎসঙ্গ রিলে করো', lent);
  const first = last(chat).id;
  await chat.send('না, Quote reel', lent);
  assert.deepEqual(asked[1].formatOn, { id: 'f1', name: 'সৎসঙ্গ রিল', noTitle: true });
  assert.match(asked[1].before[0].did, /format f1 "সৎসঙ্গ রিল" put on the video/);
  assert.match(last(chat).warn.join(), /yours to do: One yellow word a reel/);
  assert.equal(chat.formatRow(video.on), last(chat).id);
  const was = chat.get().messages.find((m) => m.id === first);
  assert.ok(was?.who === 'app' && was.state === 'back' && was.format?.off);
  await chat.send('ফরম্যাট তুলে দাও', lent);
  assert.deepEqual([video.on, last(chat).text, chat.formatRow(video.on)], [null, 'তুলে দিলাম', null]);
  assert.ok(chat.get().messages.every((m) => m.who === 'user' || m.state !== 'draft'));
});

test('kept with the drafts; one taken off by Ctrl + Z before that was not kept', async () => {
  const both = { steps: [{ do: 'format', of: 'f1' }, { do: 'text', of: null, change: {} }] } as Partial<ChatAnswer>;
  const { lent, video } = desk([both, both]);
  const kept = new EditChat();
  await kept.send('সৎসঙ্গ রিলে করো, লেখা দাও', lent);
  assert.equal(last(kept).rows.length, 1);
  kept.done(kept.formatRow(video.on));
  assert.deepEqual([last(kept).state, last(kept).format?.off, kept.get().drafts.length], ['kept', undefined, 0]);
  const undone = new EditChat();
  await undone.send('সৎসঙ্গ রিলে করো, লেখা দাও', lent);
  undone.done(undone.formatRow(null));
  assert.deepEqual([last(undone).state, last(undone).format?.off], ['kept', true]);
});

test('all of it undone: the reply says so, also when the same format is kept later', async () => {
  const { lent, video } = desk([{ steps: [{ do: 'format', of: 'f1' }] }, { steps: [{ do: 'format', of: 'f1' }] }]);
  const chat = new EditChat();
  await chat.send('সৎসঙ্গ রিলে করো', lent);
  const first = last(chat).id;
  chat.undoAll();
  await chat.send('আবার সৎসঙ্গ রিলে করো', lent);
  chat.done(chat.formatRow(video.on));
  const was = chat.get().messages.find((m) => m.id === first);
  assert.ok(was?.who === 'app' && was.state === 'back' && was.format?.off);
  assert.deepEqual([last(chat).state, last(chat).format?.off], ['kept', undefined]);
});

test('its text taken back, the format stays; nothing goes on another project or a nested timeline', async () => {
  const { lent, video } = desk([{ steps: [{ do: 'format', of: 'f1' }, { do: 'text', of: null, change: {} }] }]);
  const chat = new EditChat();
  await chat.send('সৎসঙ্গ রিলে করো, লেখা দাও', lent);
  chat.drop(last(chat).rows[0].draft);
  assert.deepEqual([last(chat).state, chat.formatRow(video.on)], ['draft', last(chat).id]);

  const away = desk([{ steps: [{ do: 'format', of: 'f1' }] }], { gone: true });
  const other = new EditChat();
  await other.send('সৎসঙ্গ রিলে করো', away.lent);
  assert.deepEqual([last(other).text, last(other).state], ['Nothing was changed.', null]);
  assert.match(last(other).warn.join(), /opened meanwhile/);

  // Another project opened while the model was reading: said of the first, it is not put on the second.
  let open = 'p/main';
  const moved = desk([{ steps: [{ do: 'format', of: 'f1' }] }], { where: () => open });
  const answer = globalThis.fetch;
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => ((open = 'q/main'), answer(...a))) as never;
  const switched = new EditChat();
  await switched.send('সৎসঙ্গ রিলে করো', moved.lent);
  assert.deepEqual([moved.used, moved.video.on, last(switched).state], [[], null, null]);
  assert.match(last(switched).warn.join(), /opened meanwhile/);

  const nested = desk([{ steps: [{ do: 'format', of: 'f1' }] }]);
  const inside = new EditChat();
  await inside.send('সৎসঙ্গ রিলে করো', () => ({ ...nested.lent(), formats: null }));
  assert.deepEqual([nested.asked[0].formats, last(inside).state], [[], null]);
  assert.match(last(inside).warn.join(), /whole timeline/);
});
