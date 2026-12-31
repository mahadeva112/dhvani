/**
 * Nothing that comes, goes or changes by itself may move what is beside it
 * (user rule, 2026-12-31). `moved(run)` takes the place of every button,
 * slider, field, track and picture in the page, lets `run` make something
 * come or go, and gives back what is no longer where it was. What came or
 * went itself is not counted, only what was there both before and after.
 */
const WATCHED = 'button, input, textarea, select, video, canvas, h1, h2, h3, [role="slider"], [role="tab"], [data-track-pane], [data-watch], section, footer, header, aside';

const placesOf = () => {
  const places = new Map<Element, DOMRect>();
  for (const el of document.querySelectorAll(WATCHED)) {
    const box = el.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) places.set(el, box);
  }
  return places;
};

const nameOf = (el: Element) =>
  `${el.tagName.toLowerCase()} ${(el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-watch') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}`;

export const settle = (ms = 250) => new Promise<void>((done) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => done())), ms));

export const moved = async (run: () => unknown, ms = 250) => {
  const before = placesOf();
  await run();
  await settle(ms);
  const out: { what: string; by: string }[] = [];
  for (const [el, was] of before) {
    if (!el.isConnected) continue;
    const now = el.getBoundingClientRect();
    if (now.width === 0 && now.height === 0) continue;
    const by = [now.left - was.left, now.top - was.top, now.width - was.width, now.height - was.height].map((n) => Math.round(n * 10) / 10);
    if (by.some((n) => Math.abs(n) > 0.6)) out.push({ what: nameOf(el), by: `x ${by[0]}, y ${by[1]}, w ${by[2]}, h ${by[3]}` });
  }
  return out;
};
