// Run with the Vite server up: npm run dev -- --port 3197 --strictPort
// Then run: node node_modules/electron/cli.js bench/paste-alignment.cjs
const assert = require('node:assert/strict');
const { writeSync } = require('node:fs');
const { app, BrowserWindow } = require('electron');

function writeOutput(fd, message) {
  // Electron may finish after the terminal or runner closes its output pipe.
  try {
    writeSync(fd, `${message}\n`);
  } catch (error) {
    if (error.code !== 'EPIPE') throw error;
  }
}

app.disableHardwareAcceleration();

async function checkAlignment() {
  const window = new BrowserWindow({
    show: false,
    webPreferences: { backgroundThrottling: false, offscreen: true, partition: 'paste-alignment-bench' },
  });
  const run = (fn, ...args) => window.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);
  const load = async (width, height, longList = false) => {
    window.setContentSize(width, height);
    await window.loadURL(`http://127.0.0.1:3197/bench/paste-alignment.html${longList ? '?long' : ''}`);
    await run(async () => {
      for (let frame = 0; frame < 200; frame++) {
        if (document.querySelector('[aria-label="Bengali for cue 1"]')) return;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      throw new Error('Timed out waiting for the first cue');
    });
  };

  const readLayout = () => run(() => {
    const review = document.querySelector('[aria-labelledby="align-review-title"]');
    const scroller = review.parentElement;
    const editors = [...review.querySelectorAll('textarea')];
    const rows = editors.map((editor) => {
      const row = editor.parentElement.parentElement;
      const source = row.querySelector('p').getBoundingClientRect();
      const rect = editor.getBoundingClientRect();
      return {
        x: rect.x,
        width: rect.width,
        top: rect.top,
        height: rect.height,
        sourceX: source.x,
        sourceTop: source.top,
        sourceBottom: source.bottom,
        status: row.lastElementChild.textContent,
        value: editor.value,
        direction: getComputedStyle(editor).direction,
      };
    });
    const grid = getComputedStyle(editors[0].parentElement.parentElement).gridTemplateColumns;
    return {
      rows,
      columns: grid.split(' ').length,
      scrollWidth: scroller.scrollWidth,
      clientWidth: scroller.clientWidth,
      reviewTop: review.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
    };
  });

  const pasteAndMatch = (script) => run(async (pasted) => {
    const waitForButton = async (label) => {
      for (let frame = 0; frame < 200; frame++) {
        const button = [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === label && !item.disabled);
        if (button) return button;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      throw new Error(`Timed out waiting for the "${label}" button`);
    };

    const draft = document.getElementById('align-paste');
    draft.dispatchEvent(new Event('paste', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(draft, pasted);
    draft.dispatchEvent(new Event('input', { bubbles: true }));
    (await waitForButton('Split into cues')).click();
    await waitForButton('Use this script');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, script);

  const script = ['প্রথম লাইন।', 'দ্বিতীয় লাইনে অনেক শব্দ আছে। '.repeat(7).trim(), 'السطر الثالث 3', 'শেষ লাইন।'];
  const sizes = [[1440, 900, 4], [1024, 768, 4], [800, 700, 4], [390, 780, 2], [320, 640, 2]];
  for (const [width, height, columns] of sizes) {
    await load(width, height);
    const before = await readLayout();
    await pasteAndMatch(script.join('\n'));
    const after = await readLayout();
    assert.equal(after.columns, columns, `column count at ${width} px`);
    assert.equal(after.scrollWidth, after.clientWidth, `no horizontal overflow at ${width} px`);
    assert.deepEqual(after.rows.map((row) => row.value), script);
    for (const row of after.rows) {
      assert.equal(row.x, before.rows[0].x, 'script position stays fixed');
      assert.equal(row.width, before.rows[0].width, 'script width stays fixed');
      assert.equal(row.sourceX, before.rows[0].sourceX, 'original text position stays fixed');
    }
    assert.notEqual(after.rows[0].status, after.rows[1].status);
    assert.ok(after.rows[1].height > after.rows[0].height, 'long scripts expand their editor');
    assert.equal(after.rows[0].direction, 'ltr');
    assert.equal(after.rows[2].direction, 'rtl');
    if (columns === 2) {
      assert.ok(after.rows[0].top >= after.rows[0].sourceBottom, 'script stacks below the original');
      assert.ok(Math.abs(after.reviewTop) < 2, 'review scrolls into view on narrow screens');
    } else {
      assert.equal(after.rows[0].top, after.rows[0].sourceTop, 'script is beside the original');
    }

    const applied = await run(async () => {
      [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Use this script').click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return JSON.parse(document.getElementById('applied-script').textContent);
    });
    assert.deepEqual(applied, script.map((textTarget, index) => ({ id: index + 1, textTarget })));
    writeOutput(1, `${width} px: ${columns} columns, all four cues applied`);
  }

  await load(1440, 900, true);
  const initial = await readLayout();
  assert.ok(initial.rows.length > 0 && initial.rows.length < 160);
  const lastCue = await run(async () => {
    const scroller = document.querySelector('[aria-labelledby="align-review-title"]').parentElement;
    for (let frame = 0; frame < 8; frame++) {
      scroller.scrollTop = scroller.scrollHeight;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return document.querySelector('[aria-label="Bengali for cue 160"]')?.value;
  });
  assert.ok(lastCue, 'scrolling reaches the final cue in the virtualized list');
  writeOutput(1, `160 cues: first ${initial.rows.length} rendered initially, final cue reachable`);
}

app.whenReady().then(checkAlignment).then(() => app.exit(0), (error) => {
  try {
    writeOutput(2, error.stack ?? String(error));
  } finally {
    app.exit(1);
  }
});
