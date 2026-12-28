// Bench: the motion comp editor and the Texts page on their own, with the app's styles.
// ?scene=path|shape|spring|many|sound|model opens one of the newer hands with something in it; ?sound gives any of them music and words.
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { CompEditor } from '../components/CompEditor';
import { TextsPage } from '../components/TextsPage';
import { buildPreset } from '../services/comp/presets.ts';
import { normalizeComp, type Comp, type Layer } from '../services/comp/model.ts';
import { tuneComp, type ProjectSound } from '../services/comp/heard.ts';
import { modelFrom, modelLayer } from '../services/comp/modelFile.ts';
import { sampleGlb } from './glbSample.ts';

const ask = new URLSearchParams(location.search);
const text = (id: string, words: string, more: Partial<Layer> = {}): Partial<Layer> => ({ id, name: words, type: 'text', text: { text: words, font: 'Hind Siliguri', weight: 700, size: 130, fill: '#ffffff', justify: 'center' }, ...more });
const fill = (color: string) => ({ ty: 'fill' as const, color });
const SCENES: Record<string, Partial<Layer>[]> = {
  path: [
    { id: 'plane', name: 'Plane', type: 'shape', shapes: [{ ty: 'path', path: { d: 'M90 0L-80 -66L-44 0L-80 66Z' } as never }, fill('#ffcf6b')], transform: { position: { k: [{ t: 0.3, v: [250, 800], e: [0.42, 0, 0.58, 1] }, { t: 1.8, v: [980, 300], e: [0.42, 0, 0.58, 1] }, { t: 3.4, v: [1660, 620] }] } } },
    text('title', 'নতুন যাত্রা', { transform: { position: [960, 990] } }),
  ],
  shape: [{ id: 'shape', name: 'Shape', type: 'shape', shapes: [{ ty: 'ellipse', size: [560, 560] }, fill('#ff9d4d')], transform: { position: [960, 540] } }],
  spring: [text('word', 'ধ্যান', { transform: { position: [960, 620], scale: { k: [{ t: 0.3, v: [0, 0], e: [0.42, 0, 0.58, 1] }, { t: 1.5, v: [260, 260] }] } } })],
  many: ['দেখুন', 'শুনুন', 'বুঝুন', 'ভাবুন', 'করুন'].map((w, n) => text(`w${n}`, w, { transform: { position: n ? [240 + n * 360, 560] : { k: [{ t: 0.2, v: [240, 900], e: [0.175, 0.885, 0.32, 1.275] }, { t: 0.9, v: [240, 560] }] }, ...(n ? {} : { opacity: { k: [{ t: 0.2, v: 0 }, { t: 0.5, v: 100 }] } }) } })),
  sound: [text('word', 'শ্বাস', { transform: { position: [960, 590] } }), { id: 'ring', name: 'Ring', type: 'shape', shapes: [{ ty: 'ellipse', size: [620, 620] }, { ty: 'stroke', color: '#ffb35c', width: 26 }], transform: { position: [960, 540] } }],
};
/** Music of a beat every 0.6 s and six words, lying from the tenth second of a made-up timeline. */
const makeSound = (): ProjectSound => {
  const rate = 24000;
  const music = new AudioBuffer({ length: rate * 8, sampleRate: rate, numberOfChannels: 1 });
  const m = music.getChannelData(0);
  const voice = new AudioBuffer({ length: rate * 8, sampleRate: rate, numberOfChannels: 1 });
  const v = voice.getChannelData(0);
  const words = [['একটু', 0.4, 0.78], ['থামুন,', 0.82, 1.4], ['শ্বাস', 1.86, 2.32], ['নিন,', 2.36, 2.78], ['মন', 3.24, 3.52], ['শান্ত', 3.56, 4.1]] as const;
  for (let n = 0; n < m.length; n++) {
    const t = n / rate;
    m[n] = 0.7 * Math.exp(-(t % 0.6) * 11) * Math.sin(2 * Math.PI * 70 * t);
    v[n] = words.some(([, a, b]) => t >= a && t <= b) ? 0.3 * Math.sin(2 * Math.PI * 210 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 5 * t)) : 0;
  }
  return { words: words.map(([w, a, b], n) => ({ line: n < 4 ? '5' : '6', word: n < 4 ? n : n - 4, text: w, start: 10 + a, end: 10 + b })), music: [{ wave: music, start: 10, offset: 0, length: 8 }], voice: [{ wave: voice, start: 10, offset: 0, length: 8 }] };
};

/** The sample model with a painted picture on its cube, as a file. */
const sampleFile = async () => {
  const c = new OffscreenCanvas(256, 256);
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2b04a';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#7b2f1d';
  for (let y = 0; y < 4; y++) for (let x = y % 2; x < 4; x += 2) g.fillRect(x * 64, y * 64, 64, 64);
  g.fillStyle = '#ffffff';
  g.font = '700 110px "Hind Siliguri", sans-serif';
  g.textAlign = 'center';
  g.fillText('ধ্ব', 128, 165);
  const png = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  return new File([sampleGlb({ mime: 'image/png', bytes: png }) as BlobPart], 'Sample.glb', { type: 'model/gltf-binary' });
};

const App = () => {
  const scene = SCENES[ask.get('scene') ?? ''];
  const [comp, setComp] = useState<Comp>(scene ? normalizeComp({ w: 1920, h: 1080, fps: 30, duration: 4, bg: '#1b2238', layers: scene })! : buildPreset(ask.get('preset') ?? 'boxed', { text: 'DHVANI' })!);
  const [open, setOpen] = useState(!ask.has('texts'));
  const [late, setLate] = useState(0);
  const sound = useMemo(() => {
    if (!ask.has('sound') && ask.get('scene') !== 'sound') return null;
    const s = makeSound();
    return { ...s, words: s.words.map((w) => (w.line === '5' ? { ...w, start: w.start + late, end: w.end + late } : w)) };
  }, [late]);
  // As the app does: whatever changes, the titles are put on their words again.
  const heard = useMemo(() => (sound ? tuneComp(comp, 10, comp.duration, sound) : comp), [comp, sound]);
  Object.assign(window, { bench: { comp: heard, setLate, setComp, sampleFile } });
  useEffect(() => {
    if (ask.get('scene') !== 'model') return;
    void (async () => {
      const model = await modelFrom(await sampleFile());
      setComp(normalizeComp({ w: 1920, h: 1080, fps: 30, duration: 4, bg: '#1b2238', layers: [{ id: 'm', ...modelLayer(model, { w: 1920, h: 1080 }), model: { ...model, size: 1150 } }, text('title', 'থ্রি-ডি মডেল', { transform: { position: [960, 180] } })] })!);
    })();
  }, []);
  return (
    <div className="ve-pro p-3 w-[330px] flex flex-col gap-3">
      <button type="button" onClick={() => setOpen(true)} className="px-3 py-1 rounded bg-violet-600 text-white text-sm mb-2">
        Open editor
      </button>
      <TextsPage
        playhead={0}
        onAdd={(make) => {
          const made = make(0, 10);
          if (!made.comp) return;
          setComp(made.comp);
          setOpen(true);
        }}
      />
      {open && <CompEditor comp={heard} onChange={setComp} onClose={() => setOpen(false)} words="DHVANI" title="Bench" sound={sound} from={10} length={heard.duration} />}
    </div>
  );
};
createRoot(document.getElementById('root')!).render(<App />);
