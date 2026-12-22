/**
 * Whether a playhead has just run off the right edge of the timeline by
 * moving, so the timeline turns a page. `before` is where it was the last time
 * it was drawn, `now` where it is, and `start` and `span` the stretch on
 * screen now. A scroll or a zoom by hand that leaves the playhead behind the
 * edge is not that: the timeline stays where the hand put it. A jump to
 * somewhere farther off is not playing on, either.
 */
export const ranOffRight = (before: number, now: number, start: number, span: number) => {
  const end = start + span;
  return before >= start && before <= end && now > end && now <= end + span * 0.5;
};

/**
 * What a zoom by the wheel holds still. While playing it is the playhead, when
 * it is on screen, so zooming never loses sight of what is heard; else the
 * time under the pointer. `at` is the place across the timeline, 0 to 1.
 */
export const zoomHold = (playing: boolean, playhead: number, pointerAt: number, start: number, span: number): { time: number; at: number } =>
  playing && playhead >= start && playhead <= start + span ? { time: playhead, at: (playhead - start) / span } : { time: start + pointerAt * span, at: pointerAt };
