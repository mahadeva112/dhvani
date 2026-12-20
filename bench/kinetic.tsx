// Bench: the reel's opening as Hindi kinetic type (reelStack), drawn by the app's own drawTextItem, frame by frame.
import { kineticTexts, KINETIC_STYLES } from '../services/kineticText';
import { drawTextItem, textMotion } from '../services/textOverlay';
import { loadBundledFonts } from '../services/bundledFonts';

const lines = [
  { text: 'क्यों कई *क्रिएटर्स* अपने', start: 0.2, end: 1.6 },
  { text: '_पागल_ टेक्स्ट डालते हैं', start: 1.9, end: 3.0 },
  { text: 'अपने वीडियो पर?', start: 3.2, end: 4.2 },
  { text: 'why do many *creators* add _crazy_ text', start: 4.6, end: 6.6 },
];
const W = 360;
const H = 640;
const root = document.getElementById('root')!;
const styleSel = document.createElement('select');
for (const s of KINETIC_STYLES) styleSel.append(new Option(s.label, s.id));
root.append(styleSel);
const strip = document.createElement('div');
strip.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;padding:8px';
root.append(strip);
const paintBg = (ctx: CanvasRenderingContext2D) => {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#5a4a3c');
  g.addColorStop(1, '#1d1915');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2b2520';
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.62, 90, 230, 0, 0, Math.PI * 2);
  ctx.fill();
};
const render = () => {
  strip.innerHTML = '';
  const texts = kineticTexts(lines, { style: styleSel.value });
  // A 3D one: turned sideways and tipped back, across the whole bench.
  texts.push({ ...texts[0], id: 'tilt3d', text: 'तीन डी टेक्स्ट', words: undefined, keys: undefined, kinetic: undefined, start: 0, end: 10, y: 0.8, size: 8, tilt: { x: 20, y: 40 } });
  texts.push({ ...texts[0], id: 'fire', text: 'आग FIRE', words: undefined, keys: undefined, kinetic: undefined, start: 0, end: 10, y: 0.58, size: 9, effect: 'fire', color: '#fff3b0', accent: '#ff5a00' });
  texts.push({ ...texts[0], id: 'water', text: 'पानी WATER', words: undefined, keys: undefined, kinetic: undefined, start: 0, end: 10, y: 0.92, size: 7, effect: 'water', color: '#bff4ff', accent: '#0b5fa5' });
  texts.push({ ...texts[0], id: 'khand', text: 'क्रिएटर्स KHAND', words: undefined, keys: undefined, kinetic: undefined, start: 0, end: 10, y: 0.05, size: 7, font: 'Khand' });
  (window as unknown as { texts: unknown }).texts = texts;
  for (const t of [0.5, 1.0, 1.5, 2.3, 2.8, 3.6, 4.3, 5.4, 6.4]) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    c.style.width = '180px';
    const ctx = c.getContext('2d')!;
    paintBg(ctx);
    for (const item of texts) if (item.start <= t && t < item.end) drawTextItem(ctx, item, W, H, textMotion(item, t));
    const box = document.createElement('div');
    box.append(c, Object.assign(document.createElement('div'), { textContent: `${t.toFixed(1)} s` }));
    strip.append(box);
  }
};
styleSel.onchange = render;
void loadBundledFonts().then(() => document.fonts.ready).then(render);
