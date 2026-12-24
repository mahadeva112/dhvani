import assert from 'node:assert/strict';
import test from 'node:test';
import { TakenError, clearRun, countOf, currentRun, replaceTaken, shareOfKind, startRun, stopRun, tryAgain, type ExportJob } from './exportRun.ts';

const job = (name: string, make: ExportJob['make'] = async () => ({}), kind: ExportJob['kind'] = 'audio'): ExportJob => ({ kind, name, make });
const states = () => currentRun()?.items.map((i) => i.state);

test('files are made one after another, in the order asked', async () => {
  clearRun();
  const said: string[] = [];
  const slow = (n: string): ExportJob['make'] => async () => {
    said.push(`${n} starts`);
    await new Promise((r) => setTimeout(r, 5));
    said.push(`${n} ends`);
    return { note: '1 MB' };
  };
  const run = await startRun([job('a.wav', slow('a')), job('b.srt', slow('b'))]);
  assert.deepEqual(said, ['a starts', 'a ends', 'b starts', 'b ends']);
  assert.equal(run?.going, false);
  assert.deepEqual(states(), ['saved', 'saved']);
  assert.equal(currentRun()?.items[0].made?.note, '1 MB');
});

test('one that fails says why, and the rest still go; trying again makes only it', async () => {
  clearRun();
  let full = true;
  let others = 0;
  await startRun([
    job('a.wav', async () => {
      if (full) throw new Error('The disk is full.');
      return {};
    }),
    job('b.srt', async () => {
      others++;
      return {};
    }),
  ]);
  assert.deepEqual(states(), ['failed', 'saved']);
  assert.equal(currentRun()?.items[0].error, 'The disk is full.');
  full = false;
  await tryAgain();
  assert.deepEqual(states(), ['saved', 'saved']);
  assert.equal(others, 1);
});

test('one that is there already is left, and written over only when asked', async () => {
  clearRun();
  const wrote: string[] = [];
  const taken = (name: string) =>
    job(name, async () => {
      throw new TakenError('There already', async () => {
        wrote.push(name);
        return {};
      });
    });
  await startRun([taken('a.wav'), taken('b.srt'), job('c.txt', async () => Promise.reject(new Error('The disk is full.')))]);
  assert.deepEqual(states(), ['failed', 'failed', 'failed']);
  await tryAgain();
  assert.deepEqual(wrote, []);
  assert.equal(currentRun()!.items.filter((i) => i.replace).length, 2);
  await replaceTaken();
  assert.deepEqual(wrote, ['a.wav', 'b.srt']);
  assert.deepEqual(states(), ['saved', 'saved', 'failed']);
});

test('a folder of files counts as all of them', async () => {
  clearRun();
  await startRun([job('a.wav'), { ...job('For DaVinci'), count: 6 }, job('b.srt', async () => Promise.reject(new Error('no')))]);
  assert.deepEqual(countOf(currentRun()!), { all: 8, saved: 7 });
});

test('Stop ends the one being made and leaves the others', async () => {
  clearRun();
  const going = startRun([
    job('a.mp4', ({ signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted'))))),
    job('b.srt'),
  ]);
  assert.deepEqual(states(), ['making', 'waiting']);
  // A second press while it goes does nothing.
  assert.equal(startRun([job('c.wav')]), null);
  stopRun();
  await going;
  assert.deepEqual(states(), ['stopped', 'stopped']);
});

test('a run put away is not written to by what was still going', async () => {
  clearRun();
  let finish = () => {};
  const first = startRun([job('a.mp4', () => new Promise((yes) => (finish = () => yes({}))))]);
  clearRun();
  assert.equal(currentRun(), null);
  const second = startRun([job('b.srt', () => new Promise(() => {}))]);
  finish();
  await first;
  assert.ok(second);
  assert.deepEqual(states(), ['making']);
  clearRun();
});

test('a kind is as far as its files are together', async () => {
  clearRun();
  let share = (_: number) => {};
  void startRun([job('a.srt', async () => ({}), 'srt'), job('a.mp4', (ctx) => new Promise(() => (share = ctx.share)), 'video'), job('b.mp4', async () => ({}), 'video')]);
  await new Promise((r) => setTimeout(r, 1));
  share(0.5);
  const run = currentRun()!;
  assert.equal(shareOfKind(run, 'srt'), 1);
  assert.equal(shareOfKind(run, 'video'), 0.25);
  assert.equal(shareOfKind(run, 'edl'), null);
  clearRun();
});
