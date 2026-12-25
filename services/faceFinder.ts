import type { FaceDetector } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import modelPath from '../assets/models/blaze_face_short_range.tflite?url';
import { faceTiles, sameFaces, type FaceBox } from './textPlace';

/*
 * Faces in a frame, found on this computer with MediaPipe's BlazeFace
 * (Apache-2.0) shipped inside the app: nothing is uploaded and no credits are
 * spent. The model is made for faces near the camera, so a frame is looked at
 * whole and again in parts, where a face farther off is large enough to see.
 */

let loading: Promise<FaceDetector> | null = null;

const loadFaces = (): Promise<FaceDetector> => {
  if (!loading) {
    loading = (async () => {
      const { FaceDetector: Detector } = await import('@mediapipe/tasks-vision');
      const modelAssetPath = new URL(modelPath, document.baseURI).href;
      // Small pictures one at a time: the processor is as quick at them as the graphics chip, and always there.
      return Detector.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, { baseOptions: { modelAssetPath, delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.5 });
    })();
    // A failed load is tried again the next time it is asked for.
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
};

let tile: HTMLCanvasElement | null = null;

/** The faces in a drawn frame, in shares of it. */
export const findFaces = async (frame: HTMLCanvasElement): Promise<FaceBox[]> => {
  const finder = await loadFaces();
  tile ??= document.createElement('canvas');
  tile.width = tile.height = 256;
  const ctx = tile.getContext('2d')!;
  const { width, height } = frame;
  const found: FaceBox[] = [];
  for (const t of faceTiles(width, height)) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(frame, t.x, t.y, t.side, t.side, 0, 0, 256, 256);
    for (const d of finder.detect(tile).detections) {
      const b = d.boundingBox;
      if (!b) continue;
      const k = t.side / 256;
      // The model's box is the face alone; the hair and the chin are its too.
      const [w, h] = [b.width * k, b.height * k];
      const [x, y] = [t.x + b.originX * k, t.y + b.originY * k];
      found.push({ x: (x - w * 0.05) / width, y: (y - h * 0.3) / height, w: (w * 1.1) / width, h: (h * 1.4) / height, score: d.categories[0]?.score ?? 0 });
    }
  }
  return sameFaces(found);
};
