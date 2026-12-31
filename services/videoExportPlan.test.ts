import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionRun, exportSize, heightFor, heightsFor, largerBy, overlayRun } from './videoExportPlan.ts';
import { newTextItem } from './textOverlay.ts';
import { normalizeComp } from './comp/model.ts';
import { DEFAULT_CAPTION_STYLE } from './captionStyle.ts';

const sum = (entries: { duration: number }[]) => entries.reduce((s, e) => s + e.duration, 0);

test('exportSize keeps the shape, uses even numbers and never grows the video', () => {
  assert.deepEqual(exportSize({ width: 1920, height: 1080 }, null), { width: 1920, height: 1080 });
  assert.deepEqual(exportSize({ width: 1920, height: 1080 }, 720), { width: 1280, height: 720 });
  assert.deepEqual(exportSize({ width: 1920, height: 1080 }, 2160), { width: 1920, height: 1080 });
  assert.deepEqual(exportSize({ width: 1279, height: 721 }, 480), { width: 852, height: 480 });
});

const CUES = [
  { start: 1, end: 3, text: 'a b' },
  { start: 4, end: 5, text: 'c' },
];

test('captionRun: blank, caption, blank, back to back over the trim', () => {
  const run = captionRun(CUES, [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, { start: 0, end: 6 });
  assert.deepEqual(run.frames, [
    { text: '', saying: -1, inShare: 1, outShare: 0 },
    { text: 'a b', saying: -1, inShare: 1, outShare: 0 },
    { text: 'c', saying: -1, inShare: 1, outShare: 0 },
  ]);
  assert.deepEqual(run.entries, [
    { frame: 0, duration: 1 },
    { frame: 1, duration: 2 },
    { frame: 0, duration: 1 },
    { frame: 2, duration: 1 },
    { frame: 0, duration: 1 },
  ]);
});

test('captionRun cuts captions at the trim and keeps the length', () => {
  const run = captionRun(CUES, [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, { start: 2, end: 4.5 });
  assert.deepEqual(run.entries, [
    { frame: 1, duration: 1 },
    { frame: 0, duration: 1 },
    { frame: 2, duration: 0.5 },
  ]);
  assert.ok(Math.abs(sum(run.entries) - 2.5) < 1e-9);
});

test('captionRun with the highlight: a picture per word said, on the measured words', () => {
  const words = [
    { start: 1.2, end: 1.8 },
    { start: 2, end: 2.9 },
    { start: 4, end: 4.8 },
  ];
  const run = captionRun(CUES, words, { highlight: true, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, { start: 0, end: 6 });
  assert.deepEqual(
    run.frames.map((f) => `${f.text}|${f.saying}`),
    ['|-1', 'a b|-1', 'a b|0', 'a b|1', 'c|0']
  );
  assert.deepEqual(
    run.entries.map((e) => [e.frame, Math.round(e.duration * 100) / 100]),
    [
      [0, 1],
      [1, 0.2],
      [2, 0.8],
      [3, 1],
      [0, 1],
      [4, 1],
      [0, 1],
    ]
  );
  assert.ok(Math.abs(sum(run.entries) - 6) < 1e-9);
});

test('captionRun with no captions is one blank as long as the trim', () => {
  assert.deepEqual(captionRun([], [], { highlight: true, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, { start: 3, end: 10 }).entries, [{ frame: 0, duration: 7 }]);
});

test('captionRun with motion: pictures while a caption comes in and goes, still in between', () => {
  const run = captionRun([{ start: 1, end: 3, text: 'a' }], [], { highlight: false, animIn: 'fade', animOut: 'fade', animSeconds: 0.2 }, { start: 0, end: 4 });
  // 0.2 s at 30 a second: 6 coming in, 6 going, one still between, plus the blank.
  const moving = run.frames.filter((f) => f.text && (f.inShare < 1 || f.outShare > 0));
  assert.equal(moving.length, 12);
  assert.ok(moving[0].inShare > 0 && moving[0].inShare < 0.3);
  assert.ok(run.frames.some((f) => f.text && f.inShare === 1 && f.outShare === 0));
  assert.ok(Math.abs(sum(run.entries) - 4) < 1e-9);
});

test('captionRun with words coming in: a picture per word, even with the highlight off', () => {
  const words = [
    { start: 1, end: 1.4 },
    { start: 1.5, end: 2 },
  ];
  const run = captionRun([{ start: 1, end: 2, text: 'a b' }], words, { highlight: false, animIn: 'words', animOut: 'none', animSeconds: 0.3 }, { start: 0, end: 2 });
  assert.deepEqual(run.frames.slice(1).map((f) => f.saying), [0, 1]);
});

test('overlayRun lays texts and captions over each other, with the text moving in its own steps', () => {
  const title = { ...newTextItem(0, 10, 'title'), start: 1, end: 3, animIn: 'none' as const, animOut: 'none' as const };
  const run = overlayRun([{ start: 2, end: 4, text: 'c' }], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [title], { start: 0, end: 5 });
  // Nothing, the title alone, the title over the caption, the caption alone, nothing.
  assert.deepEqual(
    run.entries.map((e) => [run.frames[e.frame].caption?.text ?? '', run.frames[e.frame].texts.map((t) => t.id).join(','), e.duration]),
    [
      ['', '', 1],
      ['', 'title', 1],
      ['c', 'title', 1],
      ['c', '', 1],
      ['', '', 1],
    ]
  );
  const popping = overlayRun([], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [{ ...title, animIn: 'pop', animSeconds: 0.2 }], { start: 0, end: 4 });
  assert.equal(popping.frames.filter((f) => f.texts[0] && f.texts[0].inShare < 1).length, 6);
});

test('overlayRun: a looping text gets a picture every step it shows, and each turn reuses the first turn’s pictures', () => {
  const pulse = { ...newTextItem(0, 10, 'p'), start: 0, end: 4, animIn: 'none' as const, animOut: 'none' as const, loop: 'pulse' as const, loopSpeed: 1 };
  const run = overlayRun([], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [pulse], { start: 0, end: 4 });
  // One turn of a pulse is 1.3 s: 39 steps at 30 a second, so 39 pictures of it (and the blank) for all four seconds.
  assert.equal(run.frames.length, 40);
  assert.ok(Math.abs(sum(run.entries) - 4) < 1e-6);
  assert.ok(run.entries.length >= 119);
});

test('overlayRun: going takes outSeconds, apart from coming in', () => {
  const item = { ...newTextItem(0, 10, 'o'), start: 0, end: 4, animIn: 'none' as const, animOut: 'dropout' as const, outSeconds: 0.5 };
  const run = overlayRun([], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [item], { start: 0, end: 4 });
  assert.equal(run.frames.filter((f) => f.texts[0] && f.texts[0].outShare > 0).length, 15);
});

test('overlayRun: a text behind the person gets one picture per video frame, each cut from its own frame', () => {
  const behind = { ...newTextItem(0, 10, 'b'), start: 1, end: 2, animIn: 'none' as const, animOut: 'none' as const, behind: true };
  const run = overlayRun([], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [behind], { start: 0, end: 4 }, 25);
  const cut = run.frames.filter((f) => f.person !== null);
  assert.equal(cut.length, 25);
  // Each picture is cut at the middle of its frame: 1.02 s, 1.06 s, …
  assert.ok(Math.abs((cut[0].person ?? 0) - 1.02) < 1e-6);
  assert.ok(Math.abs((cut[24].person ?? 0) - 1.98) < 1e-6);
  assert.ok(Math.abs(sum(run.entries) - 4) < 1e-6);
  // Without the frame rate (no cutter), it stays one still picture.
  const plain = overlayRun([], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [behind], { start: 0, end: 4 });
  assert.equal(plain.frames.filter((f) => f.texts.length > 0).length, 1);
  assert.ok(plain.frames.every((f) => f.person === null));
});

test('overlayRun: frames for a text behind the person are counted from the trim, inside it', () => {
  const behind = { ...newTextItem(0, 10, 'b'), start: 0.5, end: 3, animIn: 'none' as const, animOut: 'none' as const, behind: true };
  const run = overlayRun([], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [behind], { start: 1.01, end: 1.5 }, 10);
  const cut = run.frames.filter((f) => f.person !== null);
  assert.equal(cut.length, 5);
  assert.ok(Math.abs((cut[0].person ?? 0) - 1.06) < 1e-6);
});

test('overlayRun draws a caption with an animation a frame at a time while it moves, once while still', () => {
  const cues = [{ start: 0, end: 4, text: 'Hello there', motion: 'fade' }];
  const plain = overlayRun([{ start: 0, end: 4, text: 'Hello there' }], [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [], { start: 0, end: 5 }, 0);
  const moving = overlayRun(cues, [], { highlight: false, animIn: 'none', animOut: 'none', animSeconds: 0.3 }, [], { start: 0, end: 5 }, 0);
  assert.ok(moving.frames.length > plain.frames.length + 10, `${moving.frames.length} vs ${plain.frames.length}`);
  assert.ok(moving.frames.some((f) => f.caption?.anim?.play));
  assert.ok(Math.abs(sum(moving.entries) - 5) < 1e-6);
});

test('an animated text and caption get a new picture every step while they move, none held twice', () => {
  const text = { ...newTextItem(0, 10, 't'), text: 'Hello', start: 1.37, end: 5.37, animIn: 'none' as const, animOut: 'none' as const, preset: 'rise' };
  const steps = (entries: { duration: number }[]) => entries.map((e) => Math.round(e.duration * 30));
  const run = overlayRun([], [], DEFAULT_CAPTION_STYLE, [text], { start: 0, end: 7 });
  assert.equal(steps(run.entries.slice(1, -1)).filter((n) => n === 2).length, 0);
  const captions = overlayRun([{ start: 1, end: 5, text: 'Hello there' }], [], { ...DEFAULT_CAPTION_STYLE, motion: 'rise' }, [], { start: 0, end: 7 });
  assert.equal(steps(captions.entries.slice(1, -1)).filter((n) => n === 2).length, 0);
});

test('a motion comp gets a picture for each of its own frames, wherever it starts', () => {
  const at = (fps: number, start: number) => {
    const comp = normalizeComp({ w: 100, h: 100, fps, duration: 3, layers: [{ id: 'a', type: 'text', text: { text: 'x', size: 20 } }] })!;
    const item = { ...newTextItem(0, 10, 'm'), start, end: start + 2, animIn: 'none' as const, animOut: 'none' as const, comp };
    return overlayRun([], [], DEFAULT_CAPTION_STYLE, [item], { start: 0, end: 5 }).frames.filter((f) => f.texts.length).length;
  };
  assert.deepEqual([at(30, 0), at(30, 1.37), at(24, 0.5), at(60, 0.5), at(120, 0.5)], [60, 60, 48, 120, 120]);
});

test('a stretch of V1 made larger lets the MP4 be as large, and only that', () => {
  const small = { width: 640, height: 360 };
  assert.equal(largerBy(small, []), 1);
  assert.equal(largerBy(small, [{ width: 1280, height: 720 }, null, { width: 1920, height: 800 }]), 2);
  assert.equal(largerBy(null, [{ width: 1280, height: 720 }]), 1);
  assert.deepEqual(heightsFor(small, 2), [720, 480]);
  assert.deepEqual(heightsFor({ width: 1920, height: 1080 }), [720, 480]);
  // A preset that asks for more than there is gets what there is.
  assert.deepEqual([heightFor(2160, small, 2), heightFor(2160, small), heightFor(480, small, 2), heightFor(null, small, 2), heightFor(360, small, 2)], [720, null, 480, null, null]);
  assert.deepEqual(exportSize(small, heightFor(2160, small, 2), 2), { width: 1280, height: 720 });
  assert.deepEqual(exportSize(small, 480, 2), { width: 854, height: 480 });
  assert.deepEqual(exportSize({ width: 203, height: 360 }, 720, 2), { width: 406, height: 720 });
  assert.deepEqual(exportSize(small, null, 2), { width: 640, height: 360 });
});
