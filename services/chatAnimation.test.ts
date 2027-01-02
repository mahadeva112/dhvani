import test from 'node:test';
import assert from 'node:assert/strict';
import { animationDraft, animationMoved, animationSpan, chatThings, keepDrafts, type ChatAnswer, type ChatPlace } from './editChat.ts';
import { EditChat, type ChatDesk } from './editChatStore.ts';
import { animationItem, animationOptions, canChange, compSize, isOffline, makeAnimation, momentsOf, OFFLINE, ownWords, standsAt, type AnimationAnswer, type AnimationAsk, type Sheet } from './chatAnimation.ts';
import { normalizeComp, type Comp } from './comp/model.ts';
import { unreadIn } from './comp/unread.ts';
import { COMP_PARTS, RECIPES } from '../server/lib/compGuide.js';
import { animationPrompt, animationRequest } from '../server/lib/chatAnimation.js';

const title = (text: unknown, more: object = {}) => ({ id: 'title', type: 'text', name: 'Title', text: { text, font: 'Hind Siliguri', size: 150, fill: '#ffcf6b', justify: 'center' }, transform: { position: [540, 900], opacity: { k: [{ t: 0, v: 0, e: 'outCubic' }, { t: 0.5, v: 100 }] } }, ...more });
const raw = (...layers: object[]) => ({ w: 1080, h: 1920, fps: 30, duration: 99, layers });
const asked: AnimationAsk = { say: 'প্রদীপ জ্বলুক, লেখা "শুভ দীপাবলি"', brief: 'a lamp', w: 1080, h: 1920, seconds: 6, spoken: [], marked: '', overVideo: false };
const signal = new AbortController().signal;
const sheet = (errors: string[] = []): Sheet => ({ picture: 'AAAA', moments: momentsOf(6), errors });
const reply = (a: Partial<AnimationAnswer>): AnimationAnswer => ({ ok: false, name: '', wrong: '', comp: null, ...a });
/** A model that answers as told, and an engine that finds the faults it is given. */
const tools = (answers: (Partial<AnimationAnswer> | Error)[], sheets: (Sheet | null)[] = []) => {
  const bodies: Record<string, any>[] = [];
  return {
    bodies,
    how: {
      ask: async (body: object) => {
        bodies.push(body);
        const a = answers.shift();
        if (a instanceof Error) throw a;
        return reply(a ?? { ok: true });
      },
      draw: async () => (sheets.length ? sheets.shift()! : sheet()),
    },
  };
};

test('drawn, looked at, and nothing wrong: as long as its place, its words and colours to set', async () => {
  const { bodies, how } = tools([{ name: 'দীপাবলি', comp: raw(title('শুভ দীপাবলি')) }, { ok: true }]);
  const busy: string[] = [];
  const made = await makeAnimation(asked, { said: asked.say, signal, onBusy: (b) => busy.push(b) }, how);
  assert.deepEqual([made.name, made.comp.name, made.comp.duration, made.warn], ['দীপাবলি', 'দীপাবলি', 6, []]);
  assert.deepEqual(made.comp.controls?.map((c) => c.kind), ['text', 'font', 'color']);
  assert.ok(made.comp.fixedEnds);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].look, undefined);
  assert.deepEqual([bodies[1].look, bodies[1].moments.length, bodies[1].faults], ['AAAA', 6, []]);
  assert.deepEqual(busy, ['Drawing the animation', 'Looking at it']);
});

test('what is wrong is told and put right, and looked at once more; never more than that', async () => {
  const bad = raw(title('শুভ দীপাবলি', { effects: [{ type: 'sparkle' }] }));
  const good = raw(title('শুভ দীপাবলি'));
  const { bodies, how } = tools([{ name: 'a', comp: bad }, { comp: good, wrong: 'x' }, { comp: good }, { comp: bad }], [sheet(['wiggle is not known']), sheet(), sheet(), sheet()]);
  const made = await makeAnimation(asked, { said: asked.say, signal }, how);
  assert.equal(bodies.length, 3);
  assert.match(bodies[1].faults.join(), /wiggle is not known.*there is no effect "sparkle"/);
  assert.deepEqual([bodies[2].faults, made.warn, made.name], [[], [], 'a']);
});

test('put right into something worse: the one before stays', async () => {
  const { how } = tools([{ name: 'a', comp: raw(title('শুভ দীপাবলি')) }, { name: 'b', comp: raw(title('শুভ')) }], [sheet(), sheet(['Nothing shows'])]);
  const made = await makeAnimation(asked, { said: asked.say, signal }, how);
  assert.deepEqual([made.name, made.comp.layers[0].text?.text, made.warn], ['a', 'শুভ দীপাবলি', []]);
});

test('no comp twice is no animation; a look that fails leaves the animation and says so', async () => {
  const none = tools([{}, { comp: { layers: [] } }]);
  await assert.rejects(makeAnimation(asked, { said: '', signal }, none.how), /did not give an animation/);
  assert.match(none.bodies[1].faults.join(), /no comp/);
  const blind = tools([{ comp: raw(title('শুভ দীপাবলি')) }, new Error('This model takes no pictures')]);
  const made = await makeAnimation(asked, { said: asked.say, signal }, blind.how);
  assert.match(made.warn.join(), /could not look/);
});

test('words nobody said are named to the model, and to the user when they stay', async () => {
  const c = (...layers: object[]) => normalizeComp(raw(...layers)) as Comp;
  assert.deepEqual(ownWords(c(title('শুভ\nদীপাবলি'), title('✨')), asked.say), []);
  assert.deepEqual(ownWords(c(title('Happy Diwali'), title({ k: [{ t: 0, v: 'শুভ' }, { t: 1, v: '2027' }] })), asked.say), ['Happy Diwali', '2027']);
  assert.deepEqual(ownWords(c(title({ x: 'thisComp.layer("Title").position[0] > 1 ? "Yes" : "No"', v: '' })), 'no'), ['Yes']);
  assert.deepEqual(ownWords(c(title('Old words')), 'redder', c(title('Old words'))), []);
  const { bodies, how } = tools([{ comp: raw(title('Happy Diwali')) }, { ok: true }]);
  const made = await makeAnimation(asked, { said: asked.say, signal }, how);
  assert.match(bodies[1].faults.join(), /not the user's: “Happy Diwali”/);
  assert.match(made.warn.join(), /Not your words: “Happy Diwali”/);
});

test('changed: the model has it as it is, and the names the user gave its settings stay', async () => {
  const was = { ...normalizeComp(raw(title('শুভ দীপাবলি')))!, duration: 6, name: 'দীপাবলি', controls: [{ id: 'mine', label: 'শুভেচ্ছা', kind: 'text' as const, to: [{ layer: 'title', path: 'text.text' }] }] };
  const { bodies, how } = tools([{ comp: raw(title('শুভ দীপাবলি'), title('শুভ', { id: 'two', name: 'Two' })) }]);
  const made = await makeAnimation({ ...asked, say: 'আরেকটা লেখা দাও' }, { was, said: asked.say, signal }, how);
  assert.deepEqual([bodies[0].change, bodies[0].comp.controls, bodies[0].comp.layers.length], [true, undefined, 1]);
  assert.deepEqual(made.comp.controls?.filter((c) => c.kind === 'text').map((c) => c.label), ['শুভেচ্ছা', 'Two']);
  assert.equal(new Set(made.comp.controls?.map((c) => c.id)).size, made.comp.controls?.length);
  assert.equal(made.name, 'দীপাবলি');
  assert.equal(canChange(was), true);
  assert.equal(canChange({ ...was, layers: [{ id: 'p', type: 'image', image: { src: 'data:,' } } as never] }), false);
});

const lines = [{ n: 1, start: 3, end: 6, text: 'নদী বয়ে যায়' }];
const place = (more: Partial<ChatPlace> = {}): ChatPlace => ({ clips: [], texts: [], tracks: null, length: 20, aspect: 9 / 16, playhead: 4, lines, ...more });
const comp = { ...(normalizeComp(raw(title('শুভ দীপাবলি'))) as Comp), duration: 6, name: 'দীপাবলি' };

test('where it goes: on the line, as said, or six seconds; never where there is no room', () => {
  assert.deepEqual(animationSpan({}, place()), { start: 3, end: 6 });
  assert.deepEqual(animationSpan({}, place({ playhead: 8 })), { start: 8, end: 14 });
  assert.deepEqual(animationSpan({ end: 16 }, place({ playhead: 8 })), { start: 8, end: 16 });
  assert.deepEqual(animationSpan({}, place({ playhead: 17 })), { start: 17, end: 20 });
  assert.throws(() => animationSpan({}, place({ playhead: 20 })), /no room/);
  const item = animationItem(comp, 3, 9, 20);
  assert.ok(Math.abs(standsAt(item) - 5.1) < 1e-9);
  assert.equal(standsAt({ ...item, comp: { ...comp, fixedEnds: { in: 5, out: 0.5 } } }), 6.6);
  assert.deepEqual(animationMoved(item, { start: 10 }, 20), { start: 10, end: 16 });
  assert.deepEqual(animationMoved(item, { end: 12 }, 20), { start: 3, end: 12 });
  assert.deepEqual([compSize(9 / 16), compSize(16 / 9), compSize(1)], [{ w: 1080, h: 1920 }, { w: 1920, h: 1080 }, { w: 1080, h: 1080 }]);
});

test('a draft is a motion title; the model is told of it as an animation; kept beside the rest', () => {
  const d = animationDraft(comp, { start: 3, end: 9 }, 20, null, null);
  assert.deepEqual([d.item.start, d.item.end, d.item.animIn, d.item.x, d.item.y, d.item.comp], [3, 9, 'none', 0.5, 0.5, comp]);
  const own = { ...animationItem(comp, 3, 9, 20), id: 'own' };
  const grows = { ...animationItem({ ...comp, grows: {} as never }, 3, 9, 20), id: 'grows' };
  assert.deepEqual(chatThings([d], place({ texts: [own, grows] }), null).map((t) => [t.id, t.kind, (t as { name?: string }).name]), [[d.id, 'animation', 'দীপাবলি'], ['own', 'animation', 'দীপাবলি']]);
  const again = animationDraft({ ...comp, bg: '#000000' }, { start: 3, end: 9 }, 20, own, own);
  const kept = keepDrafts([d, again], [], [{ ...own, x: 0.3 }], 20, null).texts;
  assert.deepEqual(kept.map((t) => [t.id === 'own', t.x, t.comp?.bg]), [[true, 0.3, '#000000'], [false, 0.5, undefined]]);
});

/** The chat with a server that answers as told, by address. */
const talk = (chat: Partial<ChatAnswer>[], animations: (Partial<AnimationAnswer> | { error: object; status: number })[], p = place()) => {
  const asks: Record<string, any>[] = [];
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (!url.endsWith('/animation')) return json({ reply: 'হয়েছে', steps: [], not: [], ask: '', lost: 0, ...chat.shift() });
    asks.push(JSON.parse(init.body));
    const a = animations.shift() ?? {};
    return 'error' in a ? json({ error: a.error }, a.status) : json(reply(a));
  }) as never;
  const lent = (): ChatDesk => ({ place: p, pickedId: null, takeFrame: null, model: '', formats: null });
  return { asks, lent };
};
const last = (chat: EditChat) => chat.get().messages.at(-1) as Extract<ReturnType<EditChat['get']>['messages'][number], { who: 'app' }>;

test('said in the chat: an animation as a draft, then changed, then only moved', async () => {
  const { asks, lent } = talk([{ steps: [{ do: 'animate', of: null, name: 'প্রদীপ', brief: 'a lamp lights' }] }], [{ comp: raw(title('শুভ দীপাবলি')) }, { name: 'লাল', comp: raw(title('শুভ দীপাবলি')) }]);
  const chat = new EditChat();
  assert.equal(await chat.send(asked.say, lent), true);
  const [d] = chat.get().drafts;
  assert.ok(d.kind === 'text' && d.item.comp?.name === 'প্রদীপ' && d.base === null);
  assert.deepEqual([last(chat).rows[0].kind, last(chat).rows[0].name, last(chat).state], ['animation', 'প্রদীপ', 'draft']);
  assert.deepEqual([asks[0].w, asks[0].h, asks[0].seconds, asks[0].spoken, asks[0].overVideo], [1080, 1920, 3, ['নদী বয়ে যায়'], false]);
  talk([{ steps: [{ do: 'animate', of: d.id, name: '', brief: 'redder' }] }, { steps: [{ do: 'animate', of: d.id, name: '', brief: '', start: 10 }] }], [{ name: 'লাল', comp: raw(title('শুভ দীপাবলি')) }]);
  await chat.send('লাল করো', lent);
  await chat.send('১০ সেকেন্ডে দাও', lent);
  const now = chat.get().drafts;
  assert.equal(now.length, 1);
  assert.ok(now[0].kind === 'text' && now[0].id === d.id && now[0].item.comp?.name === 'লাল');
  assert.deepEqual(now[0].kind === 'text' && [now[0].item.start, now[0].item.end], [10, 13]);
});

test('no internet: said plainly, and the user’s own animations offered', async () => {
  assert.equal(isOffline({ code: 'network_error' }), true);
  assert.equal(isOffline({ code: 'backend_unreachable', message: 'fetch failed' }), false);
  assert.equal(isOffline({ code: 'rate_limited', message: 'quota' }), false);
  const { lent } = talk([{ steps: [{ do: 'animate', of: null, name: 'x', brief: 'a lamp' }] }], [{ error: { message: 'Could not reach LLM gateway: no route', code: 'network_error' }, status: 503 }]);
  const chat = new EditChat();
  await chat.send('প্রদীপ', lent);
  assert.deepEqual([chat.get().offline, chat.get().drafts.length, last(chat).warn], [true, 0, [OFFLINE]]);
  talk([], []);
  await chat.send('আবার', lent);
  assert.equal(chat.get().offline, false);
});

test('the prompt tells what this engine draws, and its examples draw as they stand', () => {
  const p = animationPrompt(animationRequest({ ...asked, options: animationOptions() })!);
  for (const part of [/শুভ দীপাবলি/, /1080 × 1920 px/, /LASTS 6 s/, /outCubic/, /cinemaGlow/, /Hind Siliguri/, /heart/, /sparks/]) assert.match(p, part);
  assert.doesNotMatch(p, /dhvani_app_|undefined|\[object/);
  for (const k of ['solid3D', 'particles', 'path', 'morph', 'camera'] as const) assert.deepEqual(unreadIn(COMP_PARTS[k].example), [], k);
  assert.deepEqual(unreadIn({ layers: Object.values(RECIPES).map((r) => r.layer) }), []);
});
