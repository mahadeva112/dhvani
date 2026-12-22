import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awayKeys, crop, drawnShare, findParts, findSparks, followPart, inkOfText, linesFor, orderOf, otherInk, settle, uncovered, type PxBox, type Raster, type Rgb } from './graphicParts.ts';

/*
 * A lower third drawn by hand: an orange bar slides in from the left, a white
 * line wipes on under it, a yellow disc pops up, a ring draws itself round it,
 * a white mark sits on the disc and white letters rise into the bar, over a
 * shot that keeps moving.
 */
const W = 320;
const H = 180;
const ORANGE: Rgb = [228, 87, 46];
const YELLOW: Rgb = [255, 176, 32];
const WHITE: Rgb = [250, 250, 250];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number, a: number, b: number) => 1 - (1 - clamp((t - a) / (b - a))) ** 3;
const LETTERS = Array.from({ length: 12 }, (_, k) => 70 + k * 9);

const frame = (t: number, only?: string): Raster => {
  const data = new Uint8ClampedArray(W * H * 4);
  const put = (x: number, y: number, c: Rgb, a = 1) => {
    if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
    const i = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) data[i + k] = data[i + k] * (1 - a) + c[k] * a;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = Math.sin(x * 0.05 + t * 1.3) * 26 + Math.sin(y * 0.07 - t * 0.9) * 18;
      put(x, y, [50 + v, 88 + v, 100 + v]);
      data[(y * W + x) * 4 + 3] = 255;
    }
  const shows = (n: string) => !only || only === n;
  if (t >= 1 && t < 5) {
    const out = t > 4.6 ? 1 - clamp((t - 4.6) / 0.3) : 1;
    if (shows('bar') && out === 1) for (let y = 125; y < 153; y++) for (let x = 40; x < 195; x++) put(Math.round(x - (1 - ease(t, 1, 1.5)) * 220), y, ORANGE);
    if (shows('line') && t >= 1.2 && out === 1) for (let y = 157; y < 160; y++) for (let x = 40; x < 40 + 155 * ease(t, 1.2, 1.8); x++) put(x, y, WHITE);
    const s = ease(t, 1.3, 1.7) * out;
    for (let y = 100; y < 180; y++)
      for (let x = 0; x < 90; x++) {
        const d = Math.hypot(x + 0.5 - 40, y + 0.5 - 139);
        if (shows('disc') && t >= 1.3 && d <= 18 * s) put(x, y, YELLOW);
        const turn = (Math.atan2(x + 0.5 - 40, -(y + 0.5 - 139)) / (Math.PI * 2) + 1) % 1;
        if (shows('ring') && t >= 1.5 && out === 1 && Math.abs(d - 23) <= 1.2 && turn <= clamp((t - 1.5) / 0.6)) put(x, y, YELLOW);
      }
    if (shows('mark') && t >= 1.7 && out === 1) for (let y = 131; y < 147; y++) for (let x = 40 - (y - 131) / 2; x < 40 + (y - 131) / 2; x++) put(Math.round(x), y, WHITE);
    if (shows('text') && out === 1)
      LETTERS.forEach((x0, k) => {
        const p = ease(t, 1.6 + k * 0.03, 1.9 + k * 0.03);
        if (t < 1.6 + k * 0.03) return;
        for (let y = 0; y < 11; y++) for (let x = 0; x < 6; x++) if (x < 2 || y < 2 || y === 5) put(x0 + x, Math.round(133 + y + (1 - p) * 8), WHITE, p);
      });
  }
  return { w: W, h: H, data };
};
const TEXT: PxBox = { x0: 70, y0: 133, x1: 70 + 11 * 9 + 6, y1: 144 };
const hold = [2.6, 2.9, 3.2, 3.5, 3.8, 4.1].map((t) => frame(t));
const parts = () => {
  const { still, stable, moved } = settle(hold);
  return findParts({ still, stable, moved, before: frame(0.6), after: frame(5.3), texts: [{ box: TEXT }] });
};
const by = (form: string, colour: Rgb, height?: number) => parts().find((p) => p.form === form && Math.abs(p.color[2] - colour[2]) < 30 && (height === undefined || Math.abs(p.box.y1 - p.box.y0 - height) <= 1))!;
const FPS = 30;
const back = Array.from({ length: 62 }, (_, k) => frame(2.6 - k / FPS));

test('a lower third comes apart into its bar, line, disc, ring and mark, not its letters', () => {
  const found = parts();
  const forms = found.map((p) => p.form).sort();
  assert.deepEqual(forms, ['ellipse', 'picture', 'rect', 'rect', 'ring'], JSON.stringify(found.map((p) => [p.form, p.box, p.color])));
  const bar = by('rect', ORANGE, 28);
  assert.ok(Math.abs(bar.box.x1 - 195) <= 1 && bar.box.y0 === 125 && bar.round === 0, JSON.stringify(bar.box));
  const disc = by('ellipse', YELLOW);
  assert.ok(Math.abs(disc.box.x0 - 22) <= 1 && Math.abs(disc.box.x1 - 58) <= 1);
  assert.ok(bar.z < disc.z, 'the disc is over the bar');
});

test('nothing is made of the shot itself', () => {
  const plain = [2.6, 2.9, 3.2, 3.5].map((t) => frame(t, 'none'));
  const { still, stable, moved } = settle(plain);
  assert.deepEqual(findParts({ still, stable, moved, before: frame(0.6), after: frame(5.3), texts: [] }), []);
});

test('the bar is followed as a slide of one width, out past the picture’s edge', () => {
  const bar = by('rect', ORANGE, 28);
  const poses = followPart(back, bar, frame(0.6), null);
  const at = (t: number) => poses[Math.round((2.6 - t) * FPS)];
  assert.ok(Math.abs(at(1.2).x1 - (195 - (1 - ease(1.2, 1, 1.5)) * 220)) <= 2, JSON.stringify(at(1.2)));
  assert.equal(at(0.9).alpha, 0);
  assert.equal(at(2).alpha, 1);
});

test('the line wipes on: its left edge stays, its right edge runs', () => {
  const line = by('rect', WHITE, 3);
  const poses = followPart(back, line, frame(0.6), null);
  const at = poses[Math.round((2.6 - 1.4) * FPS)];
  assert.ok(Math.abs(at.x1 - (40 + 155 * ease(1.4, 1.2, 1.8))) <= 3, JSON.stringify(at));
});

test('the disc grows from its middle and the ring draws itself from the top', () => {
  const disc = by('ellipse', YELLOW);
  const poses = followPart(back, disc, frame(0.6), null);
  const at = poses[Math.round((2.6 - 1.4) * FPS)];
  assert.ok(Math.abs((at.x0 + at.x1) / 2 - 40) <= 1 && at.x1 - at.x0 < 30, JSON.stringify(at));
  const ring = by('ring', YELLOW);
  const half = drawnShare(frame(1.8), ring);
  assert.ok(Math.abs(half.share - 0.5) < 0.08 && (half.from < 0.05 || half.from > 0.95), JSON.stringify(half));
  assert.ok(drawnShare(frame(3), ring).share > 0.97);
});

test('the letters are told from the bar passing behind them, and come one by one', () => {
  // Its own spot and a text height round it, as the scanner looks.
  // (The ends are where 1% of its ink is: a few pixels in, on letters this small.)
  const spot: PxBox = { x0: 62, y0: 122, x1: 186, y1: 160 };
  const look = (t: number) => crop(frame(t), spot).data;
  const away = look(0.6);
  const w = spot.x1 - spot.x0;
  const h = spot.y1 - spot.y0;
  const skip = otherInk(look(3), away, w, h, WHITE, ORANGE, { x0: TEXT.x0 - 2 - spot.x0, y0: TEXT.y0 - 2 - spot.y0, x1: TEXT.x1 + 2 - spot.x0, y1: TEXT.y1 + 2 - spot.y0 });
  const ink = (t: number) => inkOfText(look(t), away, w, h, WHITE, ORANGE, skip);
  const full = ink(3);
  assert.ok(Math.abs(full.x0 + spot.x0 - TEXT.x0) <= 5 && Math.abs(full.x1 + 1 + spot.x0 - TEXT.x1) <= 5, JSON.stringify([full.x0, full.x1]));
  // The bar is sliding through at 1.2 s: no ink yet.
  assert.ok(ink(1.2).n < full.n * 0.05, String(ink(1.2).n / full.n));
  assert.ok(ink(1.55).n < full.n * 0.05, String(ink(1.55).n / full.n));
  const frames = Array.from({ length: 40 }, (_, k) => ink(1.5 + k / FPS));
  const order = orderOf(frames, full, 1 / FPS, 12, [12]);
  assert.equal(order.by, 'letter');
  assert.ok(Math.abs(order.step - 0.03) < 0.012, String(order.step));
});

test('a bar whose end a disc covers once settled is as long as it was seen before the disc came', () => {
  const bar = by('rect', ORANGE, 28);
  const poses = followPart(back, bar, frame(0.6), null);
  const { full } = uncovered(poses, bar.box);
  // The disc is nearly there before the bar stops: at least part of the hidden end is won back.
  assert.ok(full.x0 <= bar.box.x0 && full.x1 === bar.box.x1, JSON.stringify([bar.box, full]));
});

test('keys: the slide starts off the picture, the wipe from nothing at its left, a fade from clear', () => {
  const keysOf = (p: ReturnType<typeof by>) => {
    const poses = followPart(back, p, frame(0.6), null);
    return awayKeys(poses, p.box, W, H);
  };
  const slide = keysOf(by('rect', ORANGE, 28));
  assert.ok(slide.length > 6 && slide.at(-1)!.x <= -0.55 && slide[0].x === 0, JSON.stringify(slide.at(-1)));
  const wipe = keysOf(by('rect', WHITE, 3)).at(-1)!;
  assert.ok(wipe.sx === 0 && wipe.x < -0.2, JSON.stringify(wipe));
  const box = { x0: 10, y0: 10, x1: 50, y1: 20 };
  const fade = awayKeys([1, 1, 0.75, 0.5, 0.25, 0].map((alpha) => ({ ...box, alpha, seen: alpha > 0.7 })), box, 100, 100);
  assert.deepEqual(fade.map((k) => k.o), [1, 0.75, 0.5, 0.25, 0]);
  assert.deepEqual(awayKeys([1, 1, 1, 0].map((alpha) => ({ ...box, alpha, seen: true })), box, 100, 100), [], 'a cut has no keys');
});

test('sparks: many small spots of one colour on the move; a moving shot is none', () => {
  const plain = (k: number, dots: boolean): Raster => {
    const data = new Uint8ClampedArray(W * H * 4).fill(60);
    if (dots)
      for (let i = 0; i < 14; i++) {
        const x = 30 + ((i * 37) % 80);
        const y = 60 + ((i * 53 + k * 17) % 90);
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) data.set(YELLOW, ((y + a) * W + x + b) * 4);
      }
    return { w: W, h: H, data };
  };
  const dots = [0, 1, 2, 3, 4, 5].map((k) => plain(k, true));
  const got = findSparks(dots, settle(dots).still, plain(0, false))!;
  assert.ok(got && got.count >= 10 && got.count <= 15 && Math.abs(got.size - 3.4) < 0.6, JSON.stringify(got));
  assert.equal(findSparks(hold, settle(hold).still, frame(0.6)), null);
});

test('a bar sliding in at one width that ends half hidden is as wide as it slid', () => {
  const full = { x0: 100, y0: 50, x1: 200, y1: 60 };
  // At rest its left 20 are under a disc; sliding, all 120 of it was seen.
  const poses = [200, 200, 199, 196, 190, 180, 165, 140].map((x1, i) => ({ x0: i < 2 ? 100 : x1 - 120, y0: 50, x1, y1: 60, alpha: 1, seen: true }));
  const got = uncovered(poses, full);
  assert.deepEqual(got.full, { x0: 80, y0: 50, x1: 200, y1: 60 });
  assert.ok(got.poses.every((p) => p.x1 - p.x0 === 120));
});

test('two lines read with boxes that run into each other each get their own line', () => {
  const title = { x0: 131, y0: 256, x1: 412, y1: 275 };
  const second = { x0: 131, y0: 285, x1: 264, y1: 299 };
  const under = { x0: 80, y0: 311, x1: 390, y1: 314 };
  // As the model gave them: the second one's box begins on the title.
  const texts = [{ box: { x0: 123, y0: 245, x1: 412, y1: 273 }, letters: 17 }, { box: { x0: 131, y0: 259, x1: 412, y1: 293 }, letters: 20 }];
  assert.deepEqual(linesFor(texts, [title, second, under]), [title, second]);
  assert.deepEqual(linesFor([texts[1]], [under]), [null]);
});
