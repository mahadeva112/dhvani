import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayedPlaces, isQuiet, landingOf, placeClock, placeDay, quietly, type PlacesStore, type PlayerNow } from './playedPlaces.ts';

const END = 5050;
/** A player of an 84-minute track: it plays, is moved, and tells the places as the app does. */
const player = (saved: Record<string, string> = {}) => {
  const store: PlacesStore = { read: (id) => saved[id] ?? null, write: (id, v) => void (saved[id] = v), remove: (id) => void delete saved[id] };
  const places = createPlayedPlaces(store);
  let t = 0;
  let now = 1_000_000;
  let playing = false;
  const p = (): PlayerNow => ({ now, playing, rate: 1, start: 0, end: END });
  const api = {
    places,
    saved,
    open: (id: string | null) => {
      places.open(id, p());
      t = 0;
      places.arrive(0, p());
    },
    play: (seconds: number) => {
      playing = true;
      places.seen(t, p());
      for (let s = 0; s < seconds; s += 0.25) {
        now += 250;
        t += 0.25;
        places.seen(t, p());
      }
    },
    pause: () => {
      playing = false;
      places.seen(t, p());
    },
    wait: (seconds: number) => void (now += seconds * 1000),
    seek: (to: number) => {
      places.moved(to, p());
      t = to;
      if (t >= END) playing = false;
      places.seen(t, p());
    },
    quiet: (to: number) => {
      places.shifted(to, p());
      t = to;
      places.seen(t, p());
    },
    go: (way: 'back' | 'forward' | number) => {
      const to = typeof way === 'number' ? places.pick(way, p()) : places[way](p());
      if (!to) return null;
      t = to.t;
      playing = to.playing;
      places.landed(to, t, p());
      places.seen(t, p());
      return to;
    },
    at: () => t,
    list: () => places.get().places.map((x) => Math.round(x.t)),
  };
  api.open('a');
  return api;
};
/** Listening at 12:30 for a minute, come to by hand. */
const listening = (saved?: Record<string, string>) => {
  const it = player(saved);
  it.seek(690);
  it.play(60);
  return it;
};

test('End by accident: Back goes to where it was playing, and forward to the end again', () => {
  const it = listening();
  assert.equal(it.places.get().last, null);
  it.seek(END);
  const { last, jumps } = it.places.get();
  assert.ok(last && Math.abs(last.t - 750) < 0.5 && last.playing && Math.abs(last.heard - 60) < 1, JSON.stringify(last));
  assert.equal(jumps, 1);
  assert.ok(Math.abs(it.go('back')!.t - 750) < 0.5);
  assert.equal(it.places.get().ahead, true);
  // Closed right after going back, the place is still kept.
  assert.equal(JSON.parse(it.saved.a).length, 1);
  assert.equal(it.go('forward')!.t, END);
  // Back once more, with no time spent anywhere: the place is not lost.
  assert.ok(Math.abs(it.go('back')!.t - 750) < 0.5);
});

test('two wrong keys in a row still lead back to where it was playing', () => {
  const it = listening();
  it.seek(0);
  it.seek(END);
  it.seek(3000);
  assert.deepEqual(it.list(), [750]);
  assert.equal(it.places.get().jumps, 1);
});

test('a drag along the ruler is one move, from where it began', () => {
  const it = listening();
  for (let x = 751; x < 1400; x += 1) {
    it.wait(0.02);
    it.seek(x);
  }
  assert.deepEqual(it.list(), [750]);
  assert.equal(it.places.get().jumps, 1);
});

test('going back a sentence to hear it again is the same place, and its listening adds up', () => {
  const it = listening();
  it.seek(744);
  it.play(20);
  it.seek(758);
  it.play(20);
  it.seek(END);
  assert.equal(it.places.get().places.length, 1);
  assert.ok(Math.abs(it.places.get().last!.heard - 100) < 2, String(it.places.get().last!.heard));
});

test('steps of a frame and playing on leave nothing', () => {
  const it = listening();
  it.pause();
  for (let i = 0; i < 20; i++) {
    it.wait(3);
    it.seek(it.at() + 0.04);
  }
  assert.deepEqual(it.list(), []);
});

test('the app moving the playhead itself leaves no place, and the listening goes on', () => {
  const it = listening();
  it.quiet(900);
  it.play(10);
  assert.deepEqual(it.list(), []);
  it.seek(END);
  assert.deepEqual(it.list(), [910]);
  assert.ok(Math.abs(it.places.get().last!.heard - 70) < 2);
  quietly(() => assert.equal(isQuiet(), true));
  assert.throws(() => quietly(() => { throw new Error('x'); }));
  assert.equal(isQuiet(), false);
});

test('the list has older places too, the newest first, and picking one loses none', () => {
  const it = listening();
  for (const to of [1500, 2500, 3500]) {
    it.seek(to);
    it.play(30);
  }
  it.seek(END);
  assert.deepEqual(it.list(), [3530, 2530, 1530, 750]);
  const oldest = it.places.get().places.at(-1)!;
  it.go(oldest.id);
  assert.equal(Math.round(it.at()), 750);
  assert.deepEqual(it.list(), [3530, 2530, 1530]);
  it.play(5);
  it.go('back');
  assert.equal(Math.round(it.at()), 3530);
  assert.deepEqual(it.list(), [755, 2530, 1530]);
});

test('at most 20, and of the places only stopped at just the latest', () => {
  const it = player();
  for (let i = 1; i <= 30; i++) {
    it.seek(i * 100);
    it.play(10);
  }
  it.seek(END);
  assert.equal(it.places.get().places.length, 20);
  assert.equal(it.list()[0], 3010);
  it.pause();
  for (const to of [150, 450, 850]) {
    it.seek(to);
    it.wait(60);
  }
  it.seek(END);
  assert.equal(it.list()[0], 850);
  assert.equal(it.places.get().places.filter((x) => x.heard < 2).length, 1);
});

test('the places are there after Dhvani is closed, each project with its own', () => {
  const saved: Record<string, string> = {};
  const it = listening(saved);
  // Closed without warning, while playing: the last ten seconds at most are missing.
  const next = player(saved);
  const [last] = next.places.get().places;
  assert.ok(last && last.t > 739 && last.t <= 750, JSON.stringify(last));
  // Paused, it is exact.
  it.pause();
  assert.ok(Math.abs(player(saved).places.get().last!.t - 750) < 0.3);
  // Opening another project keeps this one's.
  it.open('b');
  assert.deepEqual(it.list(), []);
  it.open('a');
  assert.deepEqual(it.list(), [750]);
  it.places.forget('a');
  assert.deepEqual(it.list(), []);
  assert.equal(saved.a, undefined);
  assert.deepEqual(player({ a: 'not json' }).list(), []);
  assert.deepEqual(player({ a: '[{"t":"x"},null,{"t":9,"heard":3,"on":5}]' }).list(), [9]);
});

test('a playhead found far from where it was due was moved, whatever moved it', () => {
  const it = listening();
  it.places.seen(4000, { now: 1_000_000 + 60_250, playing: true, rate: 1, start: 0, end: END });
  assert.deepEqual(it.list(), [750]);
  // A window that was covered tells the time late: that is playing on.
  const late = listening();
  late.places.seen(950, { now: 1_000_000 + 60_000 + 200_000, playing: true, rate: 1, start: 0, end: END });
  assert.deepEqual(late.list(), []);
});

test('come back to by hand, Back goes to the place before it', () => {
  const it = listening();
  it.seek(2000);
  it.play(30);
  it.seek(END);
  it.seek(2030.5);
  it.wait(5);
  assert.equal(Math.round(it.go('back')!.t), 750);
  // What was heard there is still known.
  assert.ok(it.places.get().places[0].heard >= 30, JSON.stringify(it.places.get().places));
});

test('playing, a sentence starts over; stopped, the very spot', () => {
  const lines = [
    { key: 'a', start: 10 },
    { key: 'b', start: 14 },
    { key: 'b', start: 17 },
    { key: 'c', start: 40 },
    { key: 'c', start: 62 },
  ];
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
  near(landingOf({ t: 18, playing: true }, lines, 0), 13.85);
  near(landingOf({ t: 18, playing: false }, lines, 0), 18);
  // In the pause after a line: that line again.
  near(landingOf({ t: 13.5, playing: true }, lines, 0), 9.85);
  // A line in parts, long: from the part that was heard.
  near(landingOf({ t: 63, playing: true }, lines, 0), 61.85);
  // No line near, or none at all.
  near(landingOf({ t: 90, playing: true }, lines, 0), 88);
  near(landingOf({ t: 1, playing: true }, [], 0), 0);
});

test('times and days as the list says them', () => {
  assert.deepEqual([0, 749.99, 3600, 5050.4].map(placeClock), ['0:00', '12:29', '1:00:00', '1:24:10']);
  const now = new Date(2026, 11, 27, 9, 0);
  assert.deepEqual([new Date(2026, 11, 27, 0, 5), new Date(2026, 11, 26, 23, 50), new Date(2026, 11, 20, 12, 0)].map((d) => placeDay(d.getTime(), now)), ['Today', 'Yesterday', '20 Dec']);
});
