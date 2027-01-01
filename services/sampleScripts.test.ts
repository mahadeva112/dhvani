import test from 'node:test';
import assert from 'node:assert/strict';
import { projectScripts, sampleInUse, sampleState, scriptIn, wordCount } from './sampleScripts.ts';

test('a subtitle file gives running text, a pasted script stays as it is', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,000\r\nदेखिए, सुबह उठते ही\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\nआप क्या करते हैं?\r\n\r\n3\r\n00:00:04,000 --> 00:00:05,000\r\nफोन उठाते हैं।\r\n';
  assert.equal(scriptIn(srt), 'देखिए, सुबह उठते ही आप क्या करते हैं?\nफोन उठाते हैं।');
  assert.equal(scriptIn('एक बात।\n\nदूसरी बात।'), 'एक बात।\n\nदूसरी बात।');
  assert.equal(scriptIn('{"kind":"something else"}'), null);
  assert.equal(scriptIn('[{"a":1}]'), null);
  assert.equal(scriptIn('[हँसी] देखिए'), '[हँसी] देखिए');
});

test('only projects with a script in the language are offered, the last worked on first', () => {
  const job = (id: string, language: string, lines: string[], updatedAt: number) => ({ id, language, updatedAt, segments: lines.map((textTarget) => ({ textTarget })) }) as any;
  const found = projectScripts(
    [
      job('old', 'Hindi', ['देखिए', 'ये बात है।'], 1),
      job('none', 'Hindi', ['', ''], 5),
      job('english', 'Hindi', ['Not translated yet'], 6),
      job('bn', 'Bengali', ['দেখুন'], 7),
      job('new', 'Hindi', ['सुनिए।', 'रुकिए।'], 3),
      { id: 'empty', language: 'Hindi' } as any,
    ],
    'Hindi'
  );
  assert.deepEqual(found.map((p) => [p.job.id, p.lines, p.text]), [['new', 2, 'सुनिए।\nरुकिए।'], ['old', 2, 'देखिए ये बात है।']]);
});

test('what is said of a new sample', () => {
  assert.deepEqual(sampleState('  ', 'Hindi').ok, false);
  assert.match(sampleState('This is English', 'Hindi').text, /not written in Hindi/);
  assert.deepEqual(sampleState('बस इतनी बात', 'Hindi'), { ok: true, warn: true, text: '3 words. It works, but a page or more shows the style better.' });
  assert.deepEqual(sampleState('बात '.repeat(1200), 'Hindi'), { ok: true, warn: false, text: '1,200 words' });
  assert.equal(wordCount('एक'), '1 word');
  assert.equal(sampleInUse({ language: 'Hindi', book: 'Hindi', chosen: 'b', samples: [{ id: 'b', name: 'B', text: 'x' }] })?.name, 'B');
  assert.equal(sampleInUse(null), null);
});
