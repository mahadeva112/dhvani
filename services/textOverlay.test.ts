import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advancedIns, advancedOuts, advancedLoops, advancedPose, cyclePose, entryForExit } from './advancedText.ts';
import { BEHIND_PRESETS, drawTextItem, freeTextRow, normalizeFrame, TEXT_INS, TEXT_LOOPS, TEXT_OUTS, TEXT_TITLES, graphemes, inPose, loopPhaseAt, newTextItem, newBehindItem, newTitleItem, normalizeTextItems, outPose, textMotion, shiftColor, textAt, typedText, textKeyAt, textPlacedAt, setTextKey, hasTextKey, shapeEm, textHasShapes, shapePose, motionAmountKeys } from './textOverlay.ts';

test('newTextItem starts at the playhead, three seconds, inside the video', () => {
  const item = newTextItem(5, 60, 'a');
  assert.equal(item.start, 5);
  assert.equal(item.end, 8);
  const late = newTextItem(59.8, 60, 'b');
  assert.ok(late.start <= 59.5 && late.end <= 60 && late.end > late.start);
});

test('normalizeTextItems drops broken ones and keeps fields in range', () => {
  const items = normalizeTextItems([null, { text: 'no id' }, { id: 'x', text: 'हाँ', start: 4, end: 2, x: 3, size: 99, effect: 'sparkle', animIn: 'pop', color: 'red' }]);
  assert.equal(items.length, 1);
  const [x] = items;
  assert.equal(x.end, 4.2);
  assert.equal(x.x, 1);
  assert.equal(x.size, 30);
  assert.equal(x.effect, 'plain');
  assert.equal(x.animIn, 'pop');
  assert.equal(x.color, '#ffffff');
  assert.deepEqual(normalizeTextItems('nope'), []);
});

test('textMotion: in over animSeconds, out over the last of it, never more than half', () => {
  const item = { start: 10, end: 14, animIn: 'fade' as const, animOut: 'fade' as const, animSeconds: 0.5 };
  assert.deepEqual(textMotion(item, 10), { inShare: 0, outShare: 0, loopPhase: 0, ms: 0 });
  assert.deepEqual(textMotion(item, 10.25), { inShare: 0.5, outShare: 0, loopPhase: 0, ms: 250 });
  assert.deepEqual(textMotion(item, 12), { inShare: 1, outShare: 0, loopPhase: 0, ms: 2000 });
  assert.deepEqual(textMotion(item, 13.75), { inShare: 1, outShare: 0.5, loopPhase: 0, ms: 3750 });
  const short = { start: 0, end: 0.4, animIn: 'pop' as const, animOut: 'none' as const, animSeconds: 1 };
  assert.equal(textMotion(short, 0.2).inShare, 1);
});

test('typedText types whole letters: a conjunct or a vowel sign never splits', () => {
  assert.deepEqual(graphemes('ध्यान'), ['ध्या', 'न']);
  assert.equal(typedText('ध्यान', 0.5), 'ध्या');
  assert.equal(typedText('ध्यान', 1), 'ध्यान');
  assert.equal(typedText('abc', 0), '');
});

test('normalizeTextItems: texts saved before loops and titles move as they did', () => {
  const [old] = normalizeTextItems([{ id: 'o', text: 'hi', start: 0, end: 3, animIn: 'typewriter', animOut: 'fade', animSeconds: 0.7 }]);
  assert.equal(old.animIn, 'typewriter');
  assert.equal(old.animOut, 'fade');
  assert.equal(old.outSeconds, 0.7);
  assert.equal(old.loop, 'none');
  assert.equal(old.loopSpeed, 1);
  assert.equal(old.title, 'none');
  assert.equal(old.sub, '');
  const [odd] = normalizeTextItems([{ id: 'x', title: 'banner', loop: 'spin', animOut: 'melt', loopSpeed: 9 }]);
  assert.equal(odd.title, 'none');
  assert.equal(odd.loop, 'none');
  assert.equal(odd.animOut, 'none');
  assert.equal(odd.loopSpeed, 3);
});

test('every motion and title has its own id, and every title starts inside the picture', () => {
  for (const list of [TEXT_INS, TEXT_OUTS, TEXT_LOOPS, TEXT_TITLES]) assert.equal(new Set(list.map((m) => m.id)).size, list.length);
  for (const def of TEXT_TITLES) {
    const item = newTitleItem(def, 2, 60, def.id);
    assert.equal(item.title, def.id);
    assert.equal(item.end - item.start, 4);
    assert.ok(item.x > 0 && item.x < 1 && item.y > 0 && item.y < 1);
    assert.deepEqual(normalizeTextItems([item])[0], item);
  }
});

test('every In ends still and whole, every Out ends gone', () => {
  for (const m of TEXT_INS.filter((m) => !m.by)) {
    const end = { alpha: 1, dx: 0, dy: 0, scale: 1, rot: 0, blur: 0, spacing: 0, revealX: 1, revealY: 1, ...inPose(m.id, 1) };
    assert.ok(Math.abs(end.alpha - 1) < 1e-6 && Math.abs(end.dx) < 1e-3 && Math.abs(end.dy) < 1e-6 && Math.abs(end.scale - 1) < 1e-6 && Math.abs(end.rot) < 1e-6, m.id);
    assert.ok(end.blur < 1e-6 && end.spacing < 1e-6 && end.revealX === 1 && end.revealY === 1, m.id);
  }
  for (const m of TEXT_OUTS.filter((m) => !m.by && m.id !== 'none')) assert.equal(outPose(m.id, 1).alpha, 0, m.id);
});

test('a loop counts from when the text shows, at its speed', () => {
  const item = { start: 10, end: 20, animIn: 'none' as const, animOut: 'none' as const, animSeconds: 0.4, loop: 'float' as const, loopSpeed: 2 };
  assert.equal(loopPhaseAt(item, 10), 0);
  assert.equal(loopPhaseAt(item, 10.5), 0.5);
  assert.equal(loopPhaseAt(item, 11), 0);
  assert.equal(loopPhaseAt({ ...item, loop: 'none' }, 10.5), 0);
});

test('normalizeTextItems: behind the person, Edge and Grow kept in range; old texts stay in front', () => {
  const [old, back, wild] = normalizeTextItems([
    { id: 'a', start: 0, end: 2 },
    { id: 'b', start: 1, end: 3, behind: true, edge: 0.7, grow: -0.4 },
    { id: 'c', start: 2, end: 4, behind: 'yes', edge: 9, grow: -9 },
  ]);
  assert.equal(old.behind, false);
  assert.equal(old.edge, 0.3);
  assert.equal(old.grow, 0);
  assert.equal(back.behind, true);
  assert.equal(back.edge, 0.7);
  assert.equal(back.grow, -0.4);
  assert.equal(wild.behind, false);
  assert.equal(wild.edge, 1);
  assert.equal(wild.grow, -1);
  assert.equal(newTextItem(0, 10, 'n').behind, false);
});

test('a title colour turned round the wheel keeps its strength and stays a colour', () => {
  assert.equal(shiftColor('#ff0000', 120), '#00ff00');
  assert.equal(shiftColor('#ff0000', 0), '#ff0000');
  assert.equal(shiftColor('#808080', 90), '#808080');
  assert.equal(shiftColor('#000000', 0, 0.5), '#808080');
  assert.equal(shiftColor('not a colour', 40), 'not a colour');
});

test('every behind-the-person text goes on T2, big, and saves as made', () => {
  assert.equal(new Set(BEHIND_PRESETS.map((d) => d.id)).size, BEHIND_PRESETS.length);
  for (const def of BEHIND_PRESETS) {
    const item = newBehindItem(def, 2, 60, def.id);
    assert.equal(item.behind, true, def.id);
    assert.equal(item.title, 'none');
    assert.ok(item.size >= 14, def.id);
    assert.deepEqual(normalizeTextItems([item])[0], item);
  }
});

/** A canvas that only measures: each letter is half its font's height wide; what is written is kept. */
const measuringCtx = () => {
  const written: { text: string; x: number; y: number; px: number }[] = [];
  const state = { font: '10px sans-serif' };
  const px = () => Number(/(\d+)px/.exec(state.font)?.[1] ?? 10);
  const ctx = new Proxy(state as Record<string, unknown>, {
    get(target, key) {
      if (key === 'measureText') return (t: string) => ({ width: [...t].length * px() * 0.5 });
      if (key === 'fillText') return (text: string, x: number, y: number) => written.push({ text, x, y, px: px() });
      if (key in target) return target[key as string];
      return () => ({ addColorStop: () => undefined });
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, written };
};

test('advanced entrances, exits and loops survive save/load and draw with Bengali text', () => {
  assert.equal(advancedIns.length, 20);
  assert.equal(advancedOuts.length, 20);
  assert.equal(advancedLoops.length, 10);
  for (const [i, entry] of advancedIns.entries()) {
    const animOut = advancedOuts[i].id;
    const loop = advancedLoops[i % advancedLoops.length].id;
    assert.equal(entryForExit(animOut), entry.id);
    const [item] = normalizeTextItems([{ ...newTextItem(0, 3, 'advanced'), text: 'শক্তি আছে', effect: 'plain', animIn: entry.id, animOut, loop }]);
    assert.deepEqual([item.animIn, item.animOut, item.loop], [entry.id, animOut, loop]);
    for (const words of [undefined, { 0: { color: '#aa88ff' } }]) {
      for (const t of [0, 0.24, 1, 2.76, 3]) {
        const { ctx, written } = measuringCtx();
        drawTextItem(ctx, { ...item, words }, 1280, 720, textMotion(item, t));
        if (t === 0 || t === 3) assert.equal(written.length, 0, entry.id);
        if (t === 1) assert.equal(written.map((w) => w.text).join('').replace(/\s/g, ''), 'শক্তিআছে', entry.id);
      }
    }
    if (entry.by) {
      assert.ok(motionAmountKeys('in', entry.id).includes('step'));
      assert.ok(motionAmountKeys('out', animOut).includes('step'));
    }
    for (const n of [1, 2, 9]) for (let k = 0; k < n; k++) {
      assert.equal(advancedPose(entry.id, 0, k, n).alpha, 0);
      assert.deepEqual(advancedPose(entry.id, 1, k, n), {});
      for (const v of Object.values(advancedPose(entry.id, 0.65, k, n, 1.4))) {
        if (typeof v === 'number') assert.ok(Number.isFinite(v), entry.id);
      }
    }
  }
});

test('advanced cycles close seamlessly and word motion preserves whole runs', () => {
  for (const loop of advancedLoops) {
    const first = cyclePose(loop.id, 0, 3);
    const last = cyclePose(loop.id, 1, 3);
    assert.notDeepEqual(first, cyclePose(loop.id, 0.35, 3));
    for (const k of Object.keys(first) as (keyof typeof first)[]) {
      assert.ok(Math.abs(Number(first[k]) - Number(last[k])) < 1e-8, loop.id);
    }
  }
  const item = { ...newTextItem(0, 3, 'word'), text: 'প্রথম শব্দ', effect: 'plain' as const, animIn: 'vault' as const, loop: 'bounceBeat' as const };
  for (const words of [undefined, { 0: { color: '#aa88ff' } }]) {
    const { ctx, written } = measuringCtx();
    drawTextItem(ctx, { ...item, words }, 1280, 720, textMotion(item, 1));
    assert.deepEqual(written.map((w) => w.text), ['প্রথম', 'শব্দ']);
  }
});

test('a text without a box of its own is drawn as before: its box is its lines', () => {
  const item = { ...newTextItem(0, 10, 'a'), text: 'one two', size: 10, x: 0.5, y: 0.5 };
  const { ctx, written } = measuringCtx();
  const box = drawTextItem(ctx, item, 1000, 1000)!;
  // 7 letters at 100 px, half as wide: 350 px wide, one line of 1.2 × 100.
  assert.equal(box.w, 350);
  assert.equal(box.h, 120);
  assert.deepEqual(written.map((w) => w.text), ['one two']);
});

test('a text in its own box wraps at its width and gets smaller until it fits its height', () => {
  const base = { ...newTextItem(0, 10, 'a'), text: 'one two three four', size: 10, x: 0.5, y: 0.5 };
  const wrap = measuringCtx();
  const wrapped = drawTextItem(wrap.ctx, { ...base, frame: { w: 0.3 } }, 1000, 1000)!;
  assert.equal(wrapped.w, 300);
  assert.ok(wrap.written.length >= 2, 'wraps');
  assert.ok(wrap.written.every((w) => w.px === 100), 'keeps its size when only the width is set');
  const fit = measuringCtx();
  const fixed = drawTextItem(fit.ctx, { ...base, frame: { w: 0.3, h: 0.15, valign: 'top' } }, 1000, 1000)!;
  assert.equal(fixed.h, 150);
  assert.ok(fit.written[0].px < 100, 'smaller to fit');
  const lines = fit.written.length;
  assert.ok(lines * fit.written[0].px * 1.2 <= 150 + 1);
  // Top: the first line sits half a line under the box's top.
  assert.ok(Math.abs(fit.written[0].y - (500 - 75 + fit.written[0].px * 0.6)) < 1.5);
});

test('normalizeFrame keeps a box in range and drops a broken one', () => {
  assert.equal(normalizeFrame(null), undefined);
  assert.equal(normalizeFrame({ h: 0.2 }), undefined);
  assert.deepEqual(normalizeFrame({ w: 5, h: -1, valign: 'side', pad: 0 }), { w: 2, h: 0.02 });
  assert.deepEqual(normalizeFrame({ w: 0.4, valign: 'bottom', pad: 0.5 }), { w: 0.4, valign: 'bottom', pad: 0.5 });
  const [kept] = normalizeTextItems([{ id: 'a', text: 'x', frame: { w: 0.5, h: 0.3 } }, { id: 'b', text: 'y' }]);
  assert.deepEqual(kept.frame, { w: 0.5, h: 0.3 });
  assert.equal(normalizeTextItems([{ id: 'b', text: 'y' }])[0].frame, undefined);
});

test('a new text goes below the texts shown with it, not on top of them', () => {
  const at = (y: number, start = 0, end = 3, behind = false) => ({ y, start, end, behind });
  assert.equal(freeTextRow([], 0, 3), 0.2);
  assert.equal(freeTextRow([at(0.2)], 0, 3), 0.32);
  assert.equal(freeTextRow([at(0.2), at(0.32)], 0, 3), 0.44);
  // Shown at another time, or behind the person: no matter.
  assert.equal(freeTextRow([at(0.2, 5, 8)], 0, 3), 0.2);
  assert.equal(freeTextRow([at(0.2, 0, 3, true)], 0, 3), 0.2);
  // Every row taken: the top one.
  assert.equal(freeTextRow([0.08, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8].map((y) => at(y)), 0, 3), 0.2);
});
test('word changes: the words swap at their time with a short flash; whip-in smears sideways', () => {
  const [item] = normalizeTextItems([{ id: 'a', text: 'New', start: 2, end: 4, swaps: [{ at: 0.5, text: 'OLD' }, { at: 9, text: 'late' }] }]);
  assert.deepEqual(item.swaps, [{ at: 0.5, text: 'OLD' }, { at: 1.95, text: 'late' }]);
  assert.equal(textAt(item, 100).text, 'New');
  const mid = textAt(item, 590);
  assert.equal(mid.text, 'OLD');
  assert.ok(mid.share > 0 && mid.share < 1);
  assert.equal(textAt(item, 1000).share, 1);
  assert.ok((inPose('whip', 0).smear ?? 0) > 1);
  assert.ok((inPose('whipleft', 0).dx ?? 0) < 0);
  assert.equal(inPose('whip', 1).smear, 0);
});

test('text keyframes: glide between keys, hold before and after, set and take away at a time', () => {
  const [item] = normalizeTextItems([{ id: 'k', text: 'Hi', start: 2, end: 6, x: 0.5, y: 0.5, keys: { x: [{ t: 0, v: 0.2 }, { t: 2, v: 0.8 }], opacity: [{ t: 1, v: 9 }] } }]);
  assert.equal(textKeyAt(item.keys?.x, 1, 0.5), 0.5);
  assert.equal(textKeyAt(item.keys?.x, 3, 0.5), 0.8);
  assert.equal(item.keys?.opacity?.[0].v, 1);
  assert.equal(textPlacedAt(item, 3).x, 0.5);
  const more = setTextKey(item.keys, 'y', 1, 0.3);
  assert.equal(hasTextKey(more, 'y', 1.01), true);
  assert.equal(setTextKey(more, 'y', 1, null)?.y, undefined);
});

test('shapes keep their own size once the text alone is resized', () => {
  const [t] = normalizeTextItems([{ id: 'a', text: 'নাম', size: 12, shapeSize: 8 }]);
  assert.equal(t.shapeSize, 8);
  assert.equal(shapeEm(t, 120), 80);
  const [plain] = normalizeTextItems([{ id: 'b', text: 'নাম', size: 12 }]);
  assert.equal(plain.shapeSize, undefined);
  assert.equal(shapeEm(plain, 120), 120);
  assert.equal(textHasShapes(plain), false);
  assert.equal(textHasShapes({ ...plain, shade: { box: { on: true } } } as never), true);
});

test('a letters\' effect (gold, outline, shadow…) keeps its own size when the text alone is resized', () => {
  const [plain] = normalizeTextItems([{ id: 'p', text: 'Your title', size: 8 }]);
  const [gold] = normalizeTextItems([{ id: 'g', text: 'Your title', size: 8, effect: 'gold' }]);
  assert.equal(textHasShapes(plain), false);
  assert.equal(textHasShapes(gold), true);
  assert.equal(textHasShapes({ ...plain, shade: { stroke: { on: true } } } as never), true);
  // Text size 16 with the effect left at 8: the outline and shadow are drawn half as thick for the letters' size.
  assert.equal(shapeEm({ ...gold, size: 16, shapeSize: 8 }, 160), 80);
});

test('a motion\'s numbers set by hand: further, another way, bigger; and which numbers a motion has', () => {
  const slide = inPose('slideleft', 0);
  const far = shapePose(slide, { move: 2 });
  assert.ok(Math.abs((far.dx ?? 0) - (slide.dx ?? 0) * 2) < 1e-9);
  const down = shapePose(slide, { angle: 90 });
  assert.ok(Math.abs(down.dx ?? 0) < 1e-9 && Math.abs((down.dy ?? 0) - (slide.dx ?? 0)) < 1e-9);
  const punch = inPose('punch', 0);
  assert.ok(Math.abs((shapePose(punch, { size: 0.5 }).scale ?? 1) - (1 + ((punch.scale ?? 1) - 1) * 0.5)) < 1e-9);
  assert.deepEqual(motionAmountKeys('in', 'fade'), []);
  assert.deepEqual(motionAmountKeys('in', 'slideleft'), ['move', 'angle']);
  assert.ok(motionAmountKeys('in', 'cascade').includes('step'));
  assert.ok(motionAmountKeys('loop', 'glow').includes('glow'));
  const [t] = normalizeTextItems([{ id: 'a', text: 'x', amounts: { in: { move: 2, size: 1 }, out: { blur: 99 } } }]);
  assert.deepEqual(t.amounts, { in: { move: 2 }, out: { blur: 5 } });
});

test('a ready-made title\'s parts set by hand are kept, and nothing set is kept as nothing', () => {
  const [t] = normalizeTextItems([{ id: 'a', text: 'Name', title: 'lowerThird', titleTune: { padX: 2, bar: 1, tilt: 99, plate: '#7F1D1D', subColor: 'red', nope: 3 } }]);
  assert.deepEqual(t.titleTune, { padX: 2, tilt: 4, plate: '#7f1d1d' });
  const [plain] = normalizeTextItems([{ id: 'b', text: 'Name', title: 'lowerThird', titleTune: { padX: 1 } }]);
  assert.equal(plain.titleTune, undefined);
});

test('a conjunct is one letter group, so letter animations never break it', () => {
  assert.deepEqual(graphemes('ক্ষমতা'), ['ক্ষ', 'ম', 'তা']);
  assert.deepEqual(graphemes('স্ক্রিপ্ট'), ['স্ক্রি', 'প্ট']);
  assert.deepEqual(graphemes('स्त्री'), ['स्त्री']);
  assert.deepEqual(graphemes('ab c'), ['a', 'b', ' ', 'c']);
});

test('the trending ways in and loops are listed, and each moves what it should', () => {
  for (const id of ['stomp', 'elastic', 'scramble', 'glitchin', 'blurslide', 'neonin', 'strokein', 'slicein', 'shinein']) assert.ok(TEXT_INS.some((m) => m.id === id && m.family === 'Trending'), id);
  for (const id of ['wordmark', 'marker', 'glitch', 'shine']) assert.ok(TEXT_LOOPS.some((m) => m.id === id && m.family === 'Trending'), id);
  assert.equal(inPose('strokein', 0.3).draw, 0.3);
  assert.ok((inPose('slicein', 0.2).slice ?? 1) < 1);
  assert.ok(motionAmountKeys('in', 'glitchin').includes('split'));
  assert.ok(motionAmountKeys('in', 'stomp').includes('size'));
  assert.ok(motionAmountKeys('in', 'elastic').includes('move'));
  const [t] = normalizeTextItems([{ id: 'a', text: 'x', animIn: 'stomp', loop: 'wordmark' }]);
  assert.equal(t.animIn, 'stomp');
  assert.equal(t.loop, 'wordmark');
});

test('a motion comp is a new picture each of its frames: the preview and the clips draw it moving', async () => {
  const { textFrameKey, newTextItem } = await import('./textOverlay.ts');
  const item = { ...newTextItem(0, 10), comp: { w: 100, h: 100, fps: 30, duration: 2, layers: [] } };
  assert.notEqual(textFrameKey(item, 0), textFrameKey(item, 500));
  assert.equal(textFrameKey(item, 500), textFrameKey(item, 510));
});

test('a picked motion title shows once it is in while paused, not its empty first frame, then follows the playhead', async () => {
  const { pickedMotion, newTextItem } = await import('./textOverlay.ts');
  const comp = { w: 100, h: 100, fps: 30, duration: 3, layers: [] };
  const title = { ...newTextItem(0, 10), start: 2, end: 5, comp };
  assert.equal(pickedMotion(title, 2).ms, 1600);
  assert.equal(pickedMotion(title, 4.5).ms, 2500);
  // Cut short on the timeline, it shows inside what is left of it.
  assert.ok(Math.abs(pickedMotion({ ...title, end: 3 }, 2).ms! - 600) < 1e-6);
  // Keys of its own are set at the playhead, so it shows there.
  assert.equal(pickedMotion({ ...title, keys: { scale: [{ t: 0, v: 1 }] } } as typeof title, 2).ms, 0);
  // A plain text shows whole, as before.
  assert.equal(pickedMotion({ ...newTextItem(0, 10), start: 2, end: 5 }, 2).ms, undefined);
});
