import { prepareClips, hasClip } from './stream.ts';
import { usesSandbox } from './sandbox.ts';
import { compReady, renderComp } from './render.ts';
import type { Comp } from './model.ts';

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export async function exportMotion(comp: Comp, format: string, progress: (s: string) => void, signal: AbortSignal, time = 0) {
  const name = (comp.name || 'Motion').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
  if (format === 'template') {
    save(new Blob([JSON.stringify({ dhvaniMotion: 1, comp })], { type: 'application/json' }), name + '.dhvani.json');
    return 'Template saved';
  }
  const { w: width, h: height, fps } = comp;
  const linked = hasClip(comp);
  if (format === 'frame') {
    await compReady(comp);
    if (linked) await prepareClips(comp, time);
    const target = document.createElement('canvas');
    target.width = width;
    target.height = height;
    const errors = new Set<string>();
    renderComp(target.getContext('2d')!, comp, time, width, height, { errors });
    if (errors.size) throw new Error([...errors][0]);
    const blob = await new Promise<Blob | null>((done) => target.toBlob(done, 'image/png'));
    signal.throwIfAborted();
    if (!blob) throw new Error('Could not encode PNG');
    save(blob, name + '-' + Math.round(time * fps) + '.png');
    return 'Frame saved';
  }
  const count = Math.ceil(comp.duration * fps - 1e-8);
  if (count > 100000) throw new Error('Export supports up to 100000 frames.');
  if (format !== 'png' && ![23.976, 24, 25, 29.97, 30, 50, 59.94, 60].includes(fps))
    throw new Error('Choose a standard video frame rate or export PNG.');
  const { apiJson, apiPutBlob } = await import('../apiClient.ts');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  await compReady(comp);
  const zip = format === 'png' ? new (await import('jszip')).default() : null;
  const frames = [];
  let bytes = 0;
  let base = '';
  let worker: Worker | undefined;
  const errors = new Set<string>();
  // Keep DOM fonts, media decoding, 3D context and the JS VM on their
  // originating thread. Shape-only comps can render entirely in the worker.
  const canRender =
    !usesSandbox(comp) &&
    [comp, ...Object.values(comp.assets ?? {})].every((c) => c.layers.every((l) => !l.text && !l.image && !l.threeD && !l.particles?.text));
  const draw = (i: number) => {
    ctx.clearRect(0, 0, width, height);
    renderComp(ctx, comp, i / fps, width, height, { errors });
    if (errors.size) throw new Error([...errors][0]);
  };
  try {
    if (!zip) {
      const { id } = await apiJson<{ id: string }>('/video-export', { body: {}, signal, retry: false });
      base = '/video-export/' + encodeURIComponent(id);
    }
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      try {
        worker = new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        worker = undefined;
      }
    }
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      progress('Exporting frame ' + (i + 1) + ' / ' + count);
      if (linked) await prepareClips(comp, i / fps);
      if (!canRender) draw(i);
      const file = 'c_' + String(i + 1).padStart(5, '0') + '.png';
      let png: Blob | undefined;
      if (worker) {
        const encoder = worker;
        try {
          const bitmap = canRender ? null : await createImageBitmap(canvas);
          png = await new Promise<Blob>((resolve, reject) => {
            encoder.onmessage = (e) => (e.data instanceof Blob ? resolve(e.data) : reject());
            encoder.onerror = reject;
            if (bitmap) encoder.postMessage(bitmap, [bitmap]);
            else encoder.postMessage({ frame: i, comp: i === 0 ? comp : undefined });
          });
        } catch {
          encoder.terminate();
          worker = undefined;
        }
      }
      if (!png && canRender) draw(i);
      png ??= await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.')))));
      if (zip) {
        bytes += png.size;
        if (bytes > 512 * 1024 * 1024) throw new Error('PNG archive exceeds 512 MiB. Shorten the comp.');
        zip.file(file, png);
      } else {
        await apiPutBlob(base + '/files/' + file, png, { signal, retry: false });
        frames.push({ file, seconds: 1 / fps });
      }
    }
    signal.throwIfAborted();
    if (zip) {
      const archive = await zip.generateAsync({ type: 'blob' });
      signal.throwIfAborted();
      save(archive, name + '.zip');
      return 'PNG sequence saved';
    }
    const music = !!comp.soundtrack && !comp.soundtrack.muted;
    if (music) {
      const { musicFile } = await import('./music.ts');
      await apiPutBlob(base + '/files/dub.wav', await musicFile(comp), { signal, retry: false });
    }
    progress('Encoding video…');
    const result = await apiJson<{ path: string }>(base + '/clip', {
      method: 'PUT',
      body: { name, width, height, fps, frames, format, music },
      signal,
      retry: false,
    });
    base = '';
    return result.path;
  } finally {
    worker?.terminate();
    if (base) void fetch('/api' + base, { method: 'DELETE', keepalive: true }).catch(() => undefined);
  }
}
