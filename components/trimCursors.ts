// The Blade, trim, roll and fade cursors of Edit timing and Video edit. Their buttons' marks are BladeIcon and
// TrimIcon in components/icons/railIcons.ts.

/** Every cursor is drawn 1:1 on 32 px, its bars on whole pixels, so nothing in it is soft at the edge. */
const PX = 32;
const DARK = '#0b0d12';
const svgCursor = (drawing: string, x: number, y: number, fallback: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${PX}' height='${PX}' viewBox='0 0 ${PX} ${PX}'>${drawing}</svg>`)}") ${x} ${y}, ${fallback}`;

/**
 * DaVinci Resolve's trim cursors, pixel for pixel (user's recording, 2027-01-01): a part's end is a piece of film
 * and its bracket, ▯]▸, its start ◂[▯, and a cut the two brackets with the cut's line free between them, ◂] [▸. A
 * dark pixel goes round all of it, so it reads on any wave; `round` is the brackets a pixel longer, for that.
 */
const marks = (ends: string, round: string, arrows: string, film = '', holes = '') =>
  `<g fill='${DARK}' stroke='${DARK}' stroke-width='2' stroke-linejoin='round'><path d='${film}${arrows}'/><path d='${round}' fill='none' stroke-width='4'/></g>` +
  `<path d='${film}${arrows}' fill='#fff'/><path d='${holes}' fill='${DARK}'/><path d='${ends}' fill='none' stroke='#fff' stroke-width='2'/>`;
export const TRIM_END_CURSOR = svgCursor(
  marks('M12 6H13.5A1.5 1.5 0 0 1 15 7.5V23.5A1.5 1.5 0 0 1 13.5 25H12', 'M11 6H13.5A1.5 1.5 0 0 1 15 7.5V23.5A1.5 1.5 0 0 1 13.5 25H11', 'M18 13L22 15.5L18 18Z', 'M8 9H12V22H8Z', 'M9 10H11V12H9ZM9 19H11V21H9Z'),
  16,
  15,
  'e-resize'
);
export const TRIM_START_CURSOR = svgCursor(
  marks('M20 6H18.5A1.5 1.5 0 0 0 17 7.5V23.5A1.5 1.5 0 0 0 18.5 25H20', 'M21 6H18.5A1.5 1.5 0 0 0 17 7.5V23.5A1.5 1.5 0 0 0 18.5 25H21', 'M14 13L10 15.5L14 18Z', 'M20 9H24V22H20Z', 'M21 10H23V12H21ZM21 19H23V21H21Z'),
  16,
  15,
  'w-resize'
);
export const ROLL_CURSOR = svgCursor(
  marks('M8 6H10.5A1.5 1.5 0 0 1 12 7.5V23.5A1.5 1.5 0 0 1 10.5 25H8M23 6H20.5A1.5 1.5 0 0 0 19 7.5V23.5A1.5 1.5 0 0 0 20.5 25H23',
    'M7 6H10.5A1.5 1.5 0 0 1 12 7.5V23.5A1.5 1.5 0 0 1 10.5 25H7M24 6H20.5A1.5 1.5 0 0 0 19 7.5V23.5A1.5 1.5 0 0 0 20.5 25H24',
    'M8 13L4 15.5L8 18ZM23 13L27 15.5L23 18Z'),
  16,
  15,
  'col-resize'
);

/** The Blade: a knife's blade held upright, its ground edge on the line that shows the cut, its back shaded like steel. */
const BLADE = 'M5 4L18 9V23L5 28Z';
export const BLADE_CURSOR = svgCursor(
  `<defs><filter id='s' x='-20%' y='-20%' width='140%' height='140%'><feDropShadow dx='0' dy='1' stdDeviation='0.8' flood-color='#000' flood-opacity='.45'/></filter>` +
    `<linearGradient id='b' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#fff'/><stop offset='.5' stop-color='#dfe4ec'/><stop offset='1' stop-color='#9aa4b5'/></linearGradient></defs>` +
    `<g filter='url(#s)' stroke-linecap='round' stroke-linejoin='round'><path d='${BLADE}' fill='none' stroke='${DARK}' stroke-width='3'/>` +
    `<path d='${BLADE}' fill='url(#b)'/>` +
    `<path d='M5 4L9 5.5V26.5L5 28Z' fill='#fff'/>` +
    `<path d='M9.5 5.9V26.1' stroke='#7c8698' stroke-width='1' stroke-linecap='butt'/>` +
    `<path d='M14 13V19' stroke='${DARK}' stroke-width='2'/></g>`,
  5,
  16,
  'crosshair'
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
