import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BEHIND_PRESETS, TEXT_INS, TEXT_LOOPS, TEXT_OUTS, TEXT_TITLES, graphemes, inPose, loopPhaseAt, newTextItem, newBehindItem, newTitleItem, normalizeTextItems, outPose, textMotion, shiftColor, typedText } from './textOverlay.ts';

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
