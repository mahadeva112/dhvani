// The trim, roll and fade cursors Edit timing (Pro) and Simple Mode's timeline share.

/**
 * DaVinci Resolve's trim cursors, 28 px: ◂] trims a part's end, [▸ its start,
 * ◂][▸ rolls a cut. A rounded white bracket and a small white triangle
 * pointing into the part that changes, outlined dark to read on any wave.
 * Drawn on a 32-unit grid; `x` is the bracket's bar, where the edge is.
 */
export const TRIM_CURSOR_PX = 28;
export const trimCursor = (bracket: string, triangle: string, x: number, flip: boolean, fallback: string) => {
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${TRIM_CURSOR_PX}' height='${TRIM_CURSOR_PX}' viewBox='-1 -1 34 34'>` +
    `<defs><filter id='s' x='-20%' y='-20%' width='140%' height='140%'><feDropShadow dx='0' dy='0.8' stdDeviation='0.7' flood-color='#000' flood-opacity='.5'/></filter></defs>` +
    `<g filter='url(#s)' stroke-linecap='round' stroke-linejoin='round'${flip ? " transform='matrix(-1 0 0 1 32 0)'" : ''}>` +
    `<path d='${bracket}' fill='none' stroke='#111827' stroke-width='5.6'/>` +
    `<path d='${bracket}' fill='none' stroke='#ffffff' stroke-width='2.8'/>` +
    `<path d='${triangle}' fill='#ffffff' stroke='#111827' stroke-width='1.5' paint-order='stroke fill'/>` +
    `</g></svg>`;
  const at = (u: number) => Math.round(((u + 1) / 34) * TRIM_CURSOR_PX);
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${at(flip ? 32 - x : x)} ${at(16)}, ${fallback}`;
};
const END_BRACKET = 'M13.5 5.5H16.5Q19.5 5.5 19.5 8.5V23.5Q19.5 26.5 16.5 26.5H13.5';
export const TRIM_END_CURSOR = trimCursor(END_BRACKET, 'M5.5 16L11.5 11V21Z', 19.5, false, 'e-resize');
export const TRIM_START_CURSOR = trimCursor(END_BRACKET, 'M5.5 16L11.5 11V21Z', 19.5, true, 'w-resize');
export const ROLL_CURSOR = trimCursor(
  'M9 5.5H11Q14 5.5 14 8.5V23.5Q14 26.5 11 26.5H9 M23 5.5H21Q18 5.5 18 8.5V23.5Q18 26.5 21 26.5H23',
  'M1.5 16L7.5 11V21Z M30.5 16L24.5 11V21Z',
  16,
  false,
  'col-resize'
);
/**
 * On a clip's top corner, where a fade is dragged: REAPER's plain fade cursor,
 * ↔ alone (user, 2026-12-10: just the arrow), for a sideways drag; outlined dark, 20 px.
 */
const FADE_CURSOR_PX = 20;
const fadeSvg =
  `<svg xmlns='http://www.w3.org/2000/svg' width='${FADE_CURSOR_PX}' height='${FADE_CURSOR_PX}' viewBox='0 0 20 20'>` +
  `<path d='M2 10H18M4.5 7.5L2 10L4.5 12.5M15.5 7.5L18 10L15.5 12.5' fill='none' stroke='#111827' stroke-width='3.6' stroke-linecap='round' stroke-linejoin='round'/>` +
  `<path d='M2 10H18M4.5 7.5L2 10L4.5 12.5M15.5 7.5L18 10L15.5 12.5' fill='none' stroke='#ffffff' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/>` +
  `</svg>`;
export const FADE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(fadeSvg)}") 10 10, ew-resize`;
