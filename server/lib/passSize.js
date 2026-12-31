/** The most a frame measures on its long side on its way to the page and back: more is seldom seen and takes long. */
const MOST = 3840;
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
/** The size a picture is drawn on at (server/lib/pageEffects.js): its own, even both ways, and no larger than that. The page asks for the same. */
export const passSize = ({ width, height }) => {
  const k = Math.min(1, MOST / Math.max(width, height));
  return { width: even(width * k), height: even(height * k) };
};
