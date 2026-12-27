import test from 'node:test';
import assert from 'node:assert/strict';
import { chatPrompt, chatRequest, newPicturePrompt, picturePrompt, readChat } from './editChat.js';

const things = [
  { id: 'p1', kind: 'picture', name: 'নদী', start: 3, end: 6, draft: true, zoom: 'in' },
  { id: 't1', kind: 'text', name: 'আলো', start: 3, end: 6, picked: true },
];
const asked = (more = {}) => chatRequest({ say: 'রাত করে দাও', things, playhead: 3, length: 20, ...more });

test('nothing said is no request; the rest is made safe', () => {
  assert.equal(chatRequest({ say: ' \n ' }), null);
  const r = chatRequest({ say: 'river', aspect: 'x', playhead: -1, line: { n: 2, start: 5, end: 4, text: 'x' }, lines: 'no', things: [{ id: '' }, null, { id: 'a', kind: 'comp', zoom: 'spin' }], before: [{ said: '' }, { said: 'a', did: 'b' }] });
  assert.deepEqual([r.aspect, r.playhead, r.line, r.lines, r.before], [16 / 9, 0, null, [], [{ said: 'a', did: 'b' }]]);
  assert.deepEqual(r.things, [{ id: 'a', kind: 'picture', name: '', start: 0, end: 0 }]);
});

test('the prompt carries the sentence, the line, what is there, the frame and the marked place', () => {
  const p = chatPrompt(asked({ line: { n: 2, start: 3, end: 6, text: 'নদী বয়ে যায়' }, frame: true, marked: '40% to 60% across', reference: true, options: { effects: [{ id: 'neon', label: 'Neon' }] } }));
  for (const part of [/রাত করে দাও/, /line 2, 3\.00 to 6\.00/, /নদী বয়ে যায়/, /"id":"p1"/, /"of":"frame"/, /40% to 60% across/, /PICTURE OF THEIR OWN/, /neon/]) assert.match(p, part);
  const bare = chatPrompt(chatRequest({ say: 'river', canFrame: false }));
  assert.match(bare, /NOTHING IS THERE YET/);
  assert.doesNotMatch(bare, /MARKED A PLACE|or "frame"/);
});

test('one sentence, several steps, in order', () => {
  const { steps, reply, not, lost } = readChat(
    {
      reply: ' নদী  এলো ',
      steps: [
        { do: 'picture', name: 'নদী', prompt: 'a river', zoom: 'in', start: 3, end: '6' },
        { do: 'text', of: null, change: { color: '#ffd400', build: {}, start: 9, text: null } },
        { do: 'edit', of: 'p1', name: 'রাত', prompt: 'make it night' },
        { do: 'move', of: 'p1', zoom: 'out' },
        { do: 'remove', of: 'p1' },
      ],
      not: ['গান দাও: এখানে হয় না', 4],
    },
    asked()
  );
  assert.deepEqual(steps, [
    { do: 'picture', name: 'নদী', prompt: 'a river', zoom: 'in', start: 3, end: 6 },
    { do: 'text', of: null, change: { color: '#ffd400' } },
    { do: 'edit', of: 'p1', name: 'রাত', prompt: 'make it night' },
    { do: 'move', of: 'p1', zoom: 'out' },
    { do: 'remove', of: 'p1' },
  ]);
  assert.deepEqual([reply, not, lost], ['নদী এলো', ['গান দাও: এখানে হয় না'], 0]);
});

test('a step on something that is not there is not taken, and counted', () => {
  const r = readChat({ steps: [{ do: 'edit', of: 'p9', prompt: 'x' }, { do: 'edit', of: 't1', prompt: 'x' }, { do: 'text', of: 'p1', change: { size: 9 } }, { do: 'remove', of: 't1' }, { do: 'move', of: 'p1' }, { do: 'picture' }] }, asked());
  assert.deepEqual([r.steps, r.lost], [[], 6]);
  assert.equal(readChat({ steps: [{ do: 'edit', of: 'frame', prompt: 'x' }] }, asked({ canFrame: false })).lost, 1);
  assert.equal(readChat({ steps: [{ do: 'edit', of: 'frame', prompt: 'x' }] }, asked()).steps.length, 1);
  assert.deepEqual(readChat('no', asked()), { reply: '', steps: [], not: [], ask: '', lost: 0 });
  assert.equal(readChat({ steps: Array.from({ length: 10 }, () => ({ do: 'picture', prompt: 'x' })) }, asked()).lost, 2);
});

const formats = [
  { id: 'f1', name: 'সৎসঙ্গ রিল', uses: 'প্রশ্নোত্তরের রিল', about: 'Captions: yellow, bottom' },
  { id: 'f2', name: 'Quote reel', uses: '', about: 'Captions: white' },
  { id: 'ready-clean', name: 'Clean', about: 'Only clear white captions', ready: true },
  { id: '', name: 'broken' },
];

test('the prompt has the formats with what each is for, and how one is picked', () => {
  const p = chatPrompt(asked({ formats, formatOn: { id: 'f2', name: 'Quote reel', noTitle: true } }));
  for (const part of [/"id":"f1","name":"সৎসঙ্গ রিল","about":"Captions: yellow, bottom","for":"প্রশ্নোত্তরের রিল"/, /"id":"ready-clean".*"ready":true/, /Only when exactly one fits/, /NOW, not kept yet: "Quote reel" \(id f2\)\. It still waits/, /"do":"formatOff"/]) assert.match(p, part);
  assert.doesNotMatch(p, /broken/);
  const none = chatPrompt(asked());
  assert.doesNotMatch(none, /"do":"format/);
  assert.match(none, /cannot be put on here now/);
});

test('a format goes on by its id or name, once, with the title said; never while it is asked which', () => {
  const r = asked({ formats });
  const read = (steps, more = {}) => readChat({ steps, ...more }, r);
  assert.deepEqual(read([{ do: 'format', of: 'f1', title: ' নদীর গল্প ', sub: 4 }]).steps, [{ do: 'format', of: 'f1', title: 'নদীর গল্প' }]);
  assert.deepEqual(read([{ do: 'format', of: 'quote REEL' }]).steps, [{ do: 'format', of: 'f2' }]);
  const two = read([{ do: 'format', of: 'f1' }, { do: 'format', of: 'f2' }]);
  assert.deepEqual([two.steps.map((s) => s.of), two.lost], [['f1'], 1]);
  assert.deepEqual(read([{ do: 'format', of: 'f9' }, { do: 'format' }]), { reply: '', steps: [], not: [], ask: '', lost: 2 });
  const unsure = read([{ do: 'format', of: 'f1' }, { do: 'picture', prompt: 'a river' }], { ask: 'সৎসঙ্গ রিল, না Quote reel?' });
  assert.deepEqual([unsure.steps.map((s) => s.do), unsure.ask, unsure.lost], [['picture'], 'সৎসঙ্গ রিল, না Quote reel?', 0]);
  assert.equal(read([{ do: 'formatOff' }]).lost, 1, 'none is on');
  assert.deepEqual(readChat({ steps: [{ do: 'formatOff' }] }, asked({ formats, formatOn: { id: 'f1', name: 'x' } })).steps, [{ do: 'formatOff' }]);
});

test('the picture model is told what must stay', () => {
  const p = picturePrompt({ prompt: 'remove the pole', marked: '40% to 60% across', reference: true });
  assert.match(p, /only in this place of the picture: 40% to 60% across/);
  assert.match(p, /Never change the face, body/);
  assert.match(p, /second picture is only for reference/);
  assert.match(p, /THE CHANGE: remove the pole$/);
  assert.match(newPicturePrompt('a river', 9 / 16), /9:16/);
  assert.match(newPicturePrompt('a river', 16 / 9), /16:9/);
  assert.match(newPicturePrompt('a river', 1), /square/);
});
