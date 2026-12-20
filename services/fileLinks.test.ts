import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canLink, LINK_MIN_BYTES, linkFor, matchesLink, openLinked, rememberDropped, rememberHandle, savedVideo, type FileLink } from './fileLinks.ts';

/** A file as the page sees it; `size` as big as a test needs, nothing read. */
const fileOf = (name: string, size: number, lastModified = 1_700_000_000_000) => ({ name, size, lastModified, type: 'video/mp4' }) as File;

const files = new WeakMap<object, () => File>();
/** A link as Chromium keeps one: its methods on the class, so it copies as a handle does. */
class FakeHandle {
  kind = 'file';
  permission: PermissionState;
  ask: PermissionState;
  constructor(file: () => File, permission: PermissionState = 'granted', ask: PermissionState = 'granted') {
    files.set(this, file);
    this.permission = permission;
    this.ask = ask;
  }
  async getFile() {
    return files.get(this)!();
  }
  async queryPermission() {
    return this.permission;
  }
  async requestPermission() {
    this.permission = this.ask;
    return this.ask;
  }
}

/** Big files on or off, and a browser with or without links to files. */
const browser = ({ on = true, picker = true } = {}) => {
  const store = new Map<string, string>(on ? [['dhvani_read_by_path', '1']] : []);
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem() {}, removeItem() {} };
  (globalThis as any).window = picker ? { showOpenFilePicker: async () => [] } : {};
  return () => {
    delete (globalThis as any).window;
    delete (globalThis as any).localStorage;
  };
};

const big = fileOf('talk.mp4', 9e9);

test('a big video is kept as a link only with Big files on, in a browser that keeps links, when its link is known', async () => {
  const done = browser();
  try {
    assert.equal(canLink(), true);
    const handle = new FakeHandle(() => big) as unknown as FileSystemFileHandle;
    rememberHandle(big, handle);
    assert.deepEqual(await linkFor(big), { handle, name: 'talk.mp4', size: 9e9, lastModified: 1_700_000_000_000, type: 'video/mp4' });
    assert.equal(await linkFor(fileOf('other.mp4', 9e9)), null, 'no link known: copied as before');
    const small = fileOf('clip.mp4', LINK_MIN_BYTES - 1);
    rememberHandle(small, handle);
    assert.equal(await linkFor(small), null, 'a smaller file is copied as before');
  } finally {
    done();
  }
  for (const setup of [{ on: false }, { picker: false }]) {
    const off = browser(setup);
    try {
      rememberHandle(big, new FakeHandle(() => big) as unknown as FileSystemFileHandle);
      assert.equal(await linkFor(big), null);
    } finally {
      off();
    }
  }
});

test('a dropped file keeps the link the drop gave', async () => {
  const done = browser();
  try {
    const dropped = fileOf('dropped.mp4', 9e9);
    const handle = new FakeHandle(() => dropped);
    rememberDropped({ items: [{ getAsFileSystemHandle: async () => handle }], files: [dropped] } as unknown as DataTransfer);
    assert.equal((await linkFor(dropped))?.handle, handle);
  } finally {
    done();
  }
});

test('a project saves only the link while its file is that very file; another file put in its place is saved as before', () => {
  const link = { handle: {} as FileSystemFileHandle, name: 'talk.mp4', size: 9e9, lastModified: 1_700_000_000_000, type: 'video/mp4' };
  assert.deepEqual(savedVideo({ file: big, fileLink: link }), { file: null, fileLink: link });
  assert.deepEqual(savedVideo({ file: null, fileLink: link }), { file: null, fileLink: link }, 'not opened yet: the link is kept');
  const smaller = fileOf('talk 480p.mp4', 3e8);
  assert.deepEqual(savedVideo({ file: smaller, fileLink: link }), { file: smaller, fileLink: null });
  assert.deepEqual(savedVideo({ file: big }), { file: big, fileLink: null });
  assert.equal(matchesLink(fileOf('talk.mp4', 9e9, 1_700_000_001_000), link), true, 'a second off is the same file');
  assert.equal(matchesLink(fileOf('talk.mp4', 9e9, 1_700_000_060_000), link), false);
});

test('a link opens its file when allowed, asks only from a click, and says when the file moved or changed', async () => {
  const link = (handle: FakeHandle): FileLink => ({ handle: handle as unknown as FileSystemFileHandle, name: 'talk.mp4', size: 9e9, lastModified: 1_700_000_000_000, type: 'video/mp4' });
  assert.equal(await openLinked(link(new FakeHandle(() => big))), big);
  const asking = new FakeHandle(() => big, 'prompt');
  assert.equal(await openLinked(link(asking)), 'denied', 'not asked without a click');
  assert.equal(await openLinked(link(asking), { ask: true }), big);
  assert.equal(await openLinked(link(new FakeHandle(() => big, 'prompt', 'denied')), { ask: true }), 'denied');
  assert.equal(
    await openLinked(
      link(
        new FakeHandle(() => {
          throw Object.assign(new Error('gone'), { name: 'NotFoundError' });
        })
      )
    ),
    'changed'
  );
  assert.equal(await openLinked(link(new FakeHandle(() => fileOf('talk.mp4', 8e9)))), 'changed', 'another size: edited since');
});
