// Copy animation bench: a made-up reference (tmp/copy-graphic/ref.mp4, its two
// texts given as found) taken apart and remade, both drawn at the same times.
// Open bench/copy-graphic.html on the "bench" server. Not in the app's build.
import { openMeasurer } from '../services/screenTextScan';
import { openGraphicScanner } from '../services/graphicScan';
import { animationsIn, graphicComp, type Graphic } from '../services/graphicCopy';
import { compReady, drawCompItem } from '../services/comp/item';
import { openHiddenVideo, seekVideo } from '../services/personCutout';
import { newTextItem } from '../services/textOverlay';
import type { ScreenFind } from '../services/screenText';

void newTextItem;
const url = new URLSearchParams(location.search).get('video') ?? '/tmp/copy-graphic/ref.mp4';
const find = (id: string, text: string, box: ScreenFind['box'], start: number, end: number): ScreenFind => ({ id, text, kind: 'title', start, end, box, replace: '' });
const run = async () => {
  const t0 = performance.now();
  const stop = new AbortController();
  // As the model reads them: coarse boxes, times to half a second.
  const finds = [
    find('a', 'INNER ENGINEERING', { x: 0.2, y: 0.7, w: 0.455, h: 0.07 }, 1.5, 4.5),
    find('b', '7-day online program', { x: 0.2, y: 0.735, w: 0.25, h: 0.07 }, 2, 4.5),
  ];
  const m = await openMeasurer(url);
  const measured: ScreenFind[] = [];
  for (const f of finds) {
    const got = await m.measure(f, 1, stop.signal);
    measured.push({ ...f, ...got, measured: true });
  }
  const t1 = performance.now();
  const scanner = await openGraphicScanner(url);
  const [spot] = animationsIn(measured);
  // ?moment=3: with no texts told, from where it is all there.
  const moment = Number(new URLSearchParams(location.search).get('moment'));
  const g: Graphic = await scanner.scan(moment ? { name: 'Animation', finds: [], start: moment - 1.2, end: moment + 1.2, wide: true } : spot, { signal: stop.signal });
  const t2 = performance.now();
  Object.assign(window, { scanner, spot, g, measured, times: [t1 - t0, t2 - t1] });
  const comp = graphicComp(g, null);
  await compReady(comp);
  const video = await openHiddenVideo(url);
  const clean = document.createElement('canvas');
  clean.width = 1280;
  clean.height = 720;
  const cc = clean.getContext('2d')!;
  await seekVideo(video, 0.5);
  cc.drawImage(video, 0, 0, 1280, 720);
  const root = document.getElementById('root')!;
  root.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:4px';
  const at = (new URLSearchParams(location.search).get('at') ?? '1.07,1.2,1.35,1.5,1.65,1.8,2,2.3,3,4.55,4.7,4.85').split(',').map(Number);
  for (const t of at) {
    const box = document.createElement('div');
    for (const which of ['ref', 'copy']) {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 200;
      c.style.cssText = 'width:100%;display:block;margin-bottom:2px';
      const ctx = c.getContext('2d')!;
      // The bottom left of a 1280 × 720 picture, where the graphic is.
      ctx.scale(0.8, 0.8);
      ctx.translate(-20, -455);
      if (which === 'ref') {
        await seekVideo(video, t);
        ctx.drawImage(video, 0, 0, 1280, 720);
      } else {
        ctx.drawImage(clean, 0, 0, 1280, 720);
        drawCompItem(ctx, comp, 1280, 720, (t - g.start) * 1000, 0.5, 0.5, 1, new Set());
      }
      box.append(c);
    }
    box.append(`${t.toFixed(2)} s`);
    root.append(box);
  }
  document.title = 'done';
};
run().catch((e) => {
  document.title = 'failed';
  document.body.append(String(e?.stack ?? e));
});
