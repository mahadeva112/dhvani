/*
 * Files for Video edit's made stills (pack 5): a solid colour is a PNG of
 * that colour, a blur box a small clear PNG. Being real picture files, they
 * go everywhere an image clip goes (the timeline, the project, the MP4).
 */

const pngOf = (width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return reject(new Error('No canvas to draw on.'));
    paint(ctx);
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the picture.'))), 'image/png');
  });

/** #rrggbb, or null when it isn't one. */
export const hexColor = (raw: unknown): string | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(raw ?? '').trim());
  return m ? `#${m[1].toLowerCase()}` : null;
};

/** A PNG of one colour in the frame's shape (`aspect` = width / height). */
export const solidFile = async (color: string, aspect: number): Promise<File> => {
  const c = hexColor(color) ?? '#000000';
  const height = 180;
  const width = Math.max(2, Math.round(height * (Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9)));
  const blob = await pngOf(width, height, (ctx) => {
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, width, height);
  });
  return new File([blob], `Solid ${c}.png`, { type: 'image/png' });
};

/** A blur box's file: a small clear PNG (what it shows is the blur, drawn by the preview and the MP4). */
export const blurBoxFile = async (): Promise<File> => new File([await pngOf(16, 16, () => {})], 'Blur box.png', { type: 'image/png' });

/** Any picture the browser opens (WebP, GIF, BMP…) as a PNG of the same size: its first frame for a GIF. */
export const asPng = async (blob: Blob): Promise<Blob> => {
  const bitmap = await createImageBitmap(blob);
  try {
    return await pngOf(bitmap.width, bitmap.height, (ctx) => ctx.drawImage(bitmap, 0, 0));
  } finally {
    bitmap.close();
  }
};

/** An image file's own size; null when it can't be read. */
export const imageSize = (file: File): Promise<{ width: number; height: number } | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const done = (v: { width: number; height: number } | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    img.onload = () => done(img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
    img.onerror = () => done(null);
    img.src = url;
  });
