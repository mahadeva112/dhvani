// Clip effects bench: the preview's own CSS and SVG filters (ClipFxSvg, tiltCss) on a test clip over a test picture,
// beside the MP4's frame of the same settings (tmp/fxbench/*.png, rendered by ffmpeg through buildExportArgs).
import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ClipFxSvg, fxFilter } from '../components/ClipFxSvg';
import { insertLayers, tiltCss, type VideoInsert } from '../services/videoEdit';

const Case: React.FC<{ name: string; fx: Partial<VideoInsert>; move?: { x: number; y: number } }> = ({ name, fx, move = { x: 0, y: 0 } }) => {
  const svg = useRef<SVGSVGElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const clip = { id: name, file: new File([], 'clip.mp4', { type: 'video/mp4' }), start: 0.5, duration: 4, length: 3, ...fx } as VideoInsert;
  const [layer] = insertLayers([clip], 10);
  useEffect(() => {
    const v = vid.current!;
    v.currentTime = 1.0;
    const tr = layer.transform;
    v.style.transform = `translate(${tr.x * 100}cqw, ${tr.y * 100}cqh) rotate(${tr.rotation}deg) scale(${tr.zoom})${tiltCss(tr)}`;
    const id = `fx-${layer.id}`;
    setTimeout(() => {
      // At a glitch burst when it has one, else 1.5 s in.
      const t = layer.glitch?.length ? layer.start + layer.glitch[0].a + 0.02 : 1.5;
      v.style.filter = fxFilter(svg.current, id, layer, t, frame.current!.offsetWidth, tr.zoom, move);
    }, 50);
  });
  return (
    <div className="flex gap-2 items-start">
      <div ref={frame} className="relative overflow-hidden" style={{ width: 270, height: 480, containerType: 'size' }}>
        <video src="/tmp/fxbench/base.mp4" muted className="absolute inset-0 w-full h-full object-fill" ref={(el) => { if (el) el.currentTime = 1.5; }} />
        <div className="absolute inset-0 grid place-items-center">
          <ClipFxSvg id={`fx-${layer.id}`} layer={layer} svgRef={svg} />
          <video ref={vid} src="/tmp/fxbench/clip.mp4" muted style={{ width: 'min(100cqw, 177.78cqh)', aspectRatio: '16 / 9' }} />
        </div>
      </div>
      <img src={`/tmp/fxbench/${name}.png`} width={270} height={480} alt="MP4" />
      <span className="text-slate-300 text-sm">{name}: preview | MP4</span>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <div className="p-4 flex flex-col gap-4">
    <Case name="chroma" fx={{ transform: { zoom: 0.8, x: 0, y: 0.15, rotation: 0 }, chroma: { color: '#00ff00', strength: 0.5, spill: 0.5 } }} />
    <Case name="tilt" fx={{ transform: { zoom: 0.8, x: 0, y: 0, rotation: 0, tiltY: 35, tiltX: 10 } }} />
    <Case name="glitch" fx={{ transform: { zoom: 0.8, x: 0, y: 0, rotation: 0 }, glitch: { amount: 0.9, every: 0.5, seed: 3 } }} />
    <Case name="blur" fx={{ transform: { zoom: 0.8, x: 0, y: 0, rotation: 0 }, motionBlur: 1 }} move={{ x: 12, y: 0 }} />
  </div>
);
