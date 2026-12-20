/**
 * A picture heavy to play at full size: 4K and up, either way round. The
 * browser decodes it frame by frame in the page, and a slower computer
 * (no hardware decoding for it) falls behind or freezes, however small the
 * file. Such a video is offered a smaller copy when added, as a big one is.
 */
export const HEAVY_SHORT_SIDE = 1440;

/** True for a picture whose shorter side is over 1440 pixels (3840×2160 one way or the other). */
export const isHeavyPicture = (info: { width: number; height: number } | null | undefined) =>
  Boolean(info && Math.min(info.width, info.height) > HEAVY_SHORT_SIDE);
