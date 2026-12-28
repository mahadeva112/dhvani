import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { COMP_PARTS, registerCompTools } from './compTools.js';
import { registerVideoEditTools } from './videoEditTools.js';

const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const setup = (answer) => {
  const tools = new Map();
  const calls = [];
  const kit = {
    tool: (run) => run,
    text,
    inApp: async (command, args) => {
      calls.push([command, args]);
      return answer(command, args);
    },
    api: async () => ({}),
    FREE: { readOnlyHint: true },
    CHANGE: { readOnlyHint: false },
  };
  const server = { registerTool: (name, spec, run) => tools.set(name, { ...spec, run }) };
  registerCompTools(server, kit);
  registerVideoEditTools(server, kit);
  return { calls, ask: async (name, args) => JSON.parse((await tools.get(name).run(args)).content[0].text), tools };
};
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('each part has an example the engine draws whole, and settings it has', async () => {
  const { ask, tools } = setup(() => ({}));
  const { normalizeComp } = await import('../services/comp/model.ts');
  const { unreadIn } = await import('../services/comp/unread.ts');
  const { checkExpression } = await import('../services/comp/expression.ts');
  const model = read('services/comp/model.ts');
  for (const [part, { what, settings, example }] of Object.entries(COMP_PARTS)) {
    assert.deepEqual(unreadIn(example), [], part);
    assert.equal(normalizeComp(example).layers.length, example.layers.length, part);
    if (part !== 'code') for (const name of Object.keys(settings).flatMap((k) => k.split('/'))) assert.match(model, new RegExp(`\\b${name.trim().split('.').at(-1)}\\?:`), `${part}: ${name}`);
    assert.equal((await ask('dhvani_app_comp_presets', { part })).what, what);
    assert.ok(tools.get('dhvani_app_add_comp').description.includes(part), part);
  }
  assert.equal(checkExpression(COMP_PARTS.code.example.layers[0].transform.position.x), null);
  const { presets } = await ask('dhvani_app_comp_presets', { part: 'particles' });
  assert.deepEqual(Object.keys(presets), ['confetti', 'circle', 'fire', 'smoke', 'water', 'sparks']);
  assert.ok(presets.fire.rate > 0);
});

test('what the engine does not know is named, in a whole comp and in a step', async () => {
  const comp = { w: 100, h: 100, duration: 1, layers: [
    { id: 'a', type: 'solid', solid: { color: '#ffffff', w: 9, h: 9 }, effects: [{ type: 'lensFlare' }, { type: 'glow', p: { strength: 3, radius: 5 } }], surface: 'velvet' },
    { id: 'b', type: 'video' },
    { id: 'c', type: 'shape', particles: { shape: 'rain' }, blend: 'burn' },
  ] };
  let kept = null;
  const { ask } = setup((command, args) => {
    if (command === 'add_text') kept = args.look.comp;
    if (command === 'edit_text' && args.change.comp) kept = args.change.comp;
    return command === 'add_text' ? { id: 't' } : { text: { id: 't', comp: kept } };
  });
  const made = await ask('dhvani_app_add_comp', { start: 0, comp });
  for (const word of ['lensFlare', 'strength', 'velvet', 'video', 'rain', 'burn']) assert.ok(made.ignored.some((s) => s.includes(`"${word}"`)), word);
  assert.equal(made.ignored.length, 6);
  const step = await ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'set', layer: 'a', path: 'effects', value: [{ type: 'lightRays' }] }] });
  assert.ok(step.ignored.some((s) => s.includes('"lightRays"')));
  const fine = await ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'set', layer: 'a', path: 'effects', value: [{ type: 'glow', p: { radius: 9 } }] }, { op: 'set', layer: 'a', path: 'surface', value: 'glass' }] });
  assert.ok(!fine.ignored?.some((s) => /glow|glass/.test(s)));
});

const HALO = { id: 'h1', name: 'Halo', code: 'vec4 effect(vec2 uv) { return pic(uv) * amount; }', settings: { amount: { kind: 'number', def: 1 } } };

test('a made effect is put on by its name, whole, in a comp and in a step', async () => {
  let kept = null;
  const { ask, calls } = setup((command, args) => {
    if (command === 'effects') {
      if (args.effect !== 'Halo') throw new Error('There is no made effect called that');
      return HALO;
    }
    if (command === 'add_text') kept = args.look.comp;
    if (command === 'edit_text' && args.change.comp) kept = args.change.comp;
    return command === 'add_text' ? { id: 't' } : { text: { id: 't', comp: kept } };
  });
  const custom = (p) => ({ type: 'custom', effect: 'Halo', p });
  const comp = { w: 100, h: 100, duration: 1, layers: [{ id: 'a', type: 'solid', solid: { color: '#ffffff', w: 9, h: 9 }, effects: [custom({ amount: { k: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } }), custom({ amout: 1 })] }] };
  const made = await ask('dhvani_app_add_comp', { start: 0, comp });
  assert.deepEqual(kept.layers[0].effects.map((e) => [e.name, e.made.id, 'effect' in e]), [['Halo', 'h1', false], ['Halo', 'h1', false]]);
  assert.equal(made.ignored.length, 1);
  assert.match(made.ignored[0], /Halo has no setting "amout" \(it has: amount\)/);
  assert.equal(calls.filter(([c]) => c === 'effects').length, 1);
  await ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'addLayer', layer: { id: 'b', type: 'null', effects: [custom({})] } }, { op: 'set', layer: 'a', path: 'effects.0', value: custom({ amount: 0.5 }) }] });
  assert.equal(kept.layers.find((l) => l.id === 'b').effects[0].made.name, 'Halo');
  assert.equal(kept.layers.find((l) => l.id === 'a').effects[0].p.amount, 0.5);
  await assert.rejects(ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'set', layer: 'a', path: 'effects.0', value: { type: 'custom', effect: 'Nope' } }] }), /no made effect/);
  await assert.rejects(ask('dhvani_app_add_comp', { start: 0, comp: { layers: [{ type: 'null', effects: [{ type: 'custom' }] }] } }), /effect: its name/);
});

test('the effects tool shows the picture, and what it says of the code is true', async () => {
  const { tools } = setup(() => ({ kept: { name: 'Halo' }, picture: 'AAAA' }));
  const { run, description } = tools.get('dhvani_app_effects');
  const { content } = await run({ action: 'make' });
  assert.deepEqual(content[1], { type: 'image', mimeType: 'image/jpeg', data: 'AAAA' });
  assert.ok(!content[0].text.includes('AAAA'));
  const { MAX_CODE, MAX_SETTINGS, checkMade, madeShader } = await import('../services/comp/made.ts');
  assert.ok(description.includes(`${MAX_CODE} characters`) && description.includes(`${MAX_SETTINGS} at most`));
  assert.equal(checkMade({ name: 'x', code: 'vec4 effect(vec2 uv) { vec4 s = vec4(0.0); for (int i = 0; i < 24; i++) { s += pic(uv); } return s / 24.0; }' }), null);
  const shader = madeShader(HALO);
  for (const [name, type] of [['pic', 'vec4'], ['picEdge', 'vec4'], ['noise', 'float'], ['fbm', 'float'], ['rand', 'float'], ['hsv', 'vec3'], ['luma', 'float'], ['spin', 'mat2'], ['time', 'uniform float'], ['size', 'uniform vec2']]) {
    assert.ok(shader.includes(`${type} ${name}`), name);
    assert.match(description, new RegExp(`\\b${name}\\b`));
  }
  assert.match(read('App.tsx'), /case 'effects'/);
});

test('one of My animations goes on the picture with words and settings of its own, and one is kept with them', async () => {
  const kept = { name: 'অতিথির নাম', comp: { w: 1920, h: 1080, fps: 30, duration: 6, controls: [
    { id: 'text1', label: 'নাম', kind: 'text', to: [{ layer: 'n', path: 'text.text' }] },
    { id: 'color1', label: 'Plate', kind: 'color', to: [{ layer: 'p', path: 'solid.color' }] },
  ], layers: [{ id: 'n', type: 'text', text: { text: 'আশা', size: 80, fill: '#ffffff', font: 'Hind Siliguri' } }, { id: 'p', type: 'solid', solid: { color: '#112233', w: 500, h: 120 } }] } };
  const { ask, calls, tools } = setup((command, args) => {
    if (command === 'my_animations') return args.action === 'read' ? kept : { kept: { name: args.name }, picture: 'AAAA' };
    if (command === 'edit_text') return { text: { id: 't', start: 0, end: 5, comp: kept.comp } };
    return { added: { id: 't' } };
  });
  await ask('dhvani_app_add_comp', { start: 2, mine: 'অতিথির নাম', text: 'রবি', values: { plate: '#ff8800' } });
  const { text: said, end, look } = calls.at(-1)[1];
  assert.deepEqual([said, end, look.comp.layers[0].text.text, look.comp.layers[1].solid.color], ['রবি', 8, 'রবি', '#ff8800']);
  await assert.rejects(ask('dhvani_app_add_comp', { start: 2, mine: 'অতিথির নাম', values: { Plat: '#ff8800' } }), /no setting "Plat"\. There are: নাম, Plate/);

  const { run } = tools.get('dhvani_app_my_animations');
  const { content } = await run({ action: 'keep', name: 'Guest', textId: 't', ops: [{ op: 'setting', name: 'Plate', label: 'পাত' }, { op: 'setting', name: 'Plate shown', layer: 'p', path: 'hidden' }].slice(0, 1) });
  assert.deepEqual(calls.at(-1)[1].comp.controls.map((c) => c.label), ['নাম', 'পাত']);
  assert.deepEqual(content[1], { type: 'image', mimeType: 'image/jpeg', data: 'AAAA' });
  await run({ action: 'change', animation: 'Guest', ops: [{ op: 'settings', list: null }] });
  assert.equal(calls.at(-1)[1].comp.controls, undefined);
  await run({ action: 'delete', animation: 'Guest' });
  assert.deepEqual(calls.at(-1), ['my_animations', { action: 'delete', animation: 'Guest' }]);
  await assert.rejects(run({ action: 'keep', name: 'Nothing' }), /what to keep/);
  assert.match(read('App.tsx'), /case 'my_animations'/);
});

test('every preset is known to the engine in full', async () => {
  const { COMP_PRESETS, buildPreset } = await import('../services/comp/presets.ts');
  const { unreadIn } = await import('../services/comp/unread.ts');
  for (const { id } of COMP_PRESETS) assert.deepEqual(unreadIn(buildPreset(id, { text: 'শান্তি' })), [], id);
});

test('frames come back as pictures, each with what is on screen, and the window knows the command', async () => {
  const { tools, calls } = setup(() => ({ projectId: 'p', width: 1024, height: 576, leadIn: 2, frames: [{ at: 1, jpeg: 'AAAA', caption: 'হ্যাঁ' }, { at: 2, jpeg: 'BBBB' }] }));
  const { run, inputSchema, annotations } = tools.get('dhvani_app_frames');
  const { content } = await run({ times: [1, 2] });
  assert.deepEqual(content.map((c) => c.type), ['text', 'text', 'image', 'text', 'image']);
  assert.deepEqual(content[2], { type: 'image', mimeType: 'image/jpeg', data: 'AAAA' });
  assert.match(content[0].text, /2 s of black/);
  assert.ok(!content[0].text.includes('AAAA') && content[1].text.includes('হ্যাঁ'));
  assert.deepEqual(calls, [['frames', { times: [1, 2] }]]);
  assert.equal(annotations.readOnlyHint, true);
  assert.equal(z.object(inputSchema).safeParse({ times: [1, 2, 3, 4, 5, 6, 7, 8, 9] }).success, false);
  assert.match(read('App.tsx'), /case 'frames'/);
  assert.match(read('mcp/server.js'), /dhvani_app_frames/);
  for (const agent of ['caption-designer', 'motion-copy']) assert.match(read(`.claude/agents/${agent}.md`), /mcp__dhvani__dhvani_app_frames/);
});

test('a picture is given as a file, never sent back as text, and kept by what stands in its place', async () => {
  const { withoutPictures } = await import('./pictures.js');
  const src = `data:image/webp;base64,${'A'.repeat(900_000)}`;
  let kept = null;
  const { ask, calls } = setup((command, args) => {
    if (command === 'comp_picture') return { image: { src, w: 400, h: 200, fps: 30, frames: [] } };
    if (command === 'add_text') kept = args.look.comp;
    if (command === 'edit_text' && args.change.comp) kept = args.change.comp;
    return command === 'add_text' ? { id: 't' } : { text: { id: 't', comp: kept } };
  });
  const logo = { id: 'logo', type: 'image', image: { file: '/pics/logo.png', w: 400 } };
  const made = await ask('dhvani_app_add_comp', { start: 0, comp: { w: 1080, h: 1920, fps: 25, duration: 4, layers: [logo, { ...logo, id: 'again' }] } });
  assert.equal(made.ignored, undefined);
  // The same file is read once, to fit the room it was given.
  assert.deepEqual(calls.filter(([c]) => c === 'comp_picture').map(([, a]) => a), [{ filePath: '/pics/logo.png', w: 400, h: 1920, fps: 25, duration: 4 }]);
  // Whole, though longer than any other text in a comp may be.
  assert.equal(kept.layers[0].image.src, src);

  const seen = JSON.parse(JSON.stringify(kept, withoutPictures));
  assert.match(seen.layers[0].image.src, /^picture kept in the comp \(\d+ KB\)$/);
  assert.ok(JSON.stringify(seen).length < 2000);
  seen.layers[0].transform = { position: [540, 300] };
  await ask('dhvani_app_edit_comp', { textId: 't', comp: seen });
  assert.equal(kept.layers[0].image.src, src);
  assert.deepEqual(kept.layers[0].transform.position, [540, 300]);

  // In a step: a new layer with a file, and a picture put in another's place.
  await ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'addLayer', layer: { id: 'new', type: 'image', image: { file: '/pics/b.png' } } }, { op: 'set', layer: 'logo', path: 'image', value: { file: '/pics/c.png' } }] });
  assert.equal(kept.layers.find((l) => l.id === 'new').image.src, src);
  assert.equal(calls.filter(([c]) => c === 'comp_picture').length, 3);

  await assert.rejects(ask('dhvani_app_edit_comp', { textId: 't', ops: [{ op: 'addLayer', layer: { id: 'x', type: 'image', image: seen.layers[0].image } }] }), /no picture to keep/);
  const empty = await ask('dhvani_app_add_comp', { start: 0, comp: { layers: [{ id: 'e', type: 'image', image: { w: 10, h: 10 } }] } });
  assert.match(empty.ignored[0], /has no picture/);
});

test('a long picture with frames is named in answers too, and short texts are left as they are', async () => {
  const { withoutPictures } = await import('./pictures.js');
  const frame = `data:image/webp;base64,${'B'.repeat(5000)}`;
  assert.deepEqual(JSON.parse(JSON.stringify({ image: { src: frame, frames: [frame, frame] }, text: 'x'.repeat(5000) }, withoutPictures)), { image: { src: 'picture kept in the comp (4 KB)', frames: '2 more frames' }, text: 'x'.repeat(5000) });
});

test('the animation guide says what is so: its recipes draw, its tools and fonts are there', async () => {
  const { animationGuide, animatePrompt } = await import('./animationGuide.js');
  const { ask, tools } = setup(() => ({}));
  const { normalizeComp } = await import('../services/comp/model.ts');
  const { unreadIn } = await import('../services/comp/unread.ts');
  const { checkExpression } = await import('../services/comp/expression.ts');
  const { BUNDLED_FONTS } = await import('../services/bundledFonts.ts');
  const { EASES } = await import('../services/comp/value.ts');
  assert.deepEqual(await ask('dhvani_app_comp_presets', { guide: true }), JSON.parse(JSON.stringify(animationGuide())));
  const { recipes } = animationGuide();
  const comp = { w: 1920, h: 1080, fps: 30, duration: 3, layers: Object.values(recipes).map((r) => r.layer) };
  assert.deepEqual(unreadIn(comp), []);
  assert.equal(normalizeComp(comp).layers.length, comp.layers.length);
  assert.equal(checkExpression(recipes.numberCounts.layer.text.text.x), null);

  const said = JSON.stringify(animationGuide());
  const everyTool = ['mcp/server.js', 'mcp/videoEditTools.js', 'mcp/compTools.js', 'mcp/moreTools.js'].map(read).join('\n');
  for (const [name] of said.matchAll(/dhvani_app_\w+/g)) assert.ok(everyTool.includes(`'${name}'`), name);
  for (const [name] of said.matchAll(/\b(?:in|out|inOut|ease)(?:Cubic|Expo|InOut)\b/g)) assert.ok(name in EASES, name);
  const fonts = new Set(BUNDLED_FONTS.map((f) => f.family));
  const named = /come with Dhvani: (.+?)\. Look/.exec(said)[1].split(/[,;]/).map((s) => s.replace(/\(.*\)/, '').trim());
  assert.ok(named.length > 12);
  for (const font of named) assert.ok(fonts.has(font), font);
  for (const r of Object.values(recipes)) if (r.layer.text) assert.ok(fonts.has(r.layer.text.font));

  const prompt = animatePrompt({ what: 'দীপাবলির শুভেচ্ছা', shape: '9:16', seconds: '8' });
  for (const part of ['দীপাবলির শুভেচ্ছা', 'Shape 9:16', 'About 8 seconds', 'new empty project']) assert.ok(prompt.includes(part), part);
  assert.match(read('mcp/server.js'), /'dhvani-animate'/);
  assert.ok(tools.has('dhvani_app_new_project'));
});

test('an empty project: the window and the backend know the command, and it counts as a change', () => {
  assert.match(read('App.tsx'), /case 'new_project'/);
  assert.match(read('App.tsx'), /case 'comp_picture'/);
  assert.match(read('server/routes/agent.js'), /tool === 'new_project'/);
  assert.match(read('services/appBridge.ts'), /CHANGING_TOOLS = new Set\(\[[^\]]*'new_project'/);
});

test('an SVG goes in as layers, on its own and into a comp that is there; the new steps reach the engine', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-svg-')), 'mark.svg');
  fs.writeFileSync(file, '<svg viewBox="0 0 100 100"><circle id="sun" cx="50" cy="30" r="20" fill="gold"/><rect id="sea" y="70" width="100" height="30" fill="#04f"/><image href="far.png" width="5" height="5"/></svg>');
  let kept = null;
  const { ask } = setup((command, args) => {
    if (command === 'add_text') kept = args.look.comp;
    if (command === 'edit_text' && args.change.comp) kept = args.change.comp;
    return command === 'add_text' ? { added: { id: 't' } } : { text: { id: 't', comp: kept }, ...(command === 'edit_text' && args.change.comp ? { missing: ['said nowhere'] } : {}) };
  });
  const made = await ask('dhvani_app_add_comp', { start: 0, svgPath: file });
  assert.deepEqual(kept.layers.map((l) => l.name), ['sea', 'sun', 'mark']);
  assert.match(made.ignored[0], /In mark: a picture kept in another file/);
  assert.deepEqual(made.outline.layers.map((l) => l.name), ['sea', 'sun', 'mark']);
  const step = await ask('dhvani_app_edit_comp', { textId: 't', ops: [
    { op: 'svg', file, w: 200, h: 200, x: 100, y: 100, name: 'small' },
    { op: 'stagger', layers: ['sun', 'sea'], gap: 0.3 },
    { op: 'key', layer: 'sun', path: 'transform.scale', t: 0, v: [0, 0], e: 'spring' },
    { op: 'key', layer: 'sun', path: 'transform.scale', t: 1, v: [100, 100] },
    { op: 'set', layer: 'sea', path: 'cue', value: { text: 'সাগর' } },
  ] });
  assert.equal(kept.layers.length, 6);
  assert.equal(kept.layers[2].name, 'small');
  assert.deepEqual(step.missing, ['said nowhere']);
  assert.deepEqual(kept.layers.find((l) => l.name === 'sun').transform.scale.k[0].e, { spring: 3, strength: 55 });
  await assert.rejects(ask('dhvani_app_add_comp', { start: 0, svgPath: 'mark.png' }), /not an \.svg/);
});
