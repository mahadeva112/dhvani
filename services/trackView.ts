/*
 * Which tracks Video edit's timeline shows (docs/track-view-mock.html,
 * 2027-01-01): every one, one kind, or the ones left when some are put out of
 * sight. Only what is seen: a track out of sight plays and exports as before.
 *
 * The third keeps what is hidden, not what is shown, so a track made later is
 * in sight at once.
 */

/** Video edit's kinds of lanes, top to bottom, and the sound under the bar. */
export type LaneKind = 'captions' | 'text' | 'video';
export type WholeView = 'all' | LaneKind | 'audio';
export interface PartView {
  /** The tracks out of sight, by the key each keeps its height under. */
  hidden: string[];
  /** Asked for by name: in sight though empty (an empty text track shows only when asked for). */
  kept: string[];
  /** What was shown before: Shift + H goes back to it. */
  before: WholeView;
}
export type TrackView = WholeView | PartView;

/** One track as the view knows it. `off`: empty and not on the timeline until its kind or its name is asked for. */
export interface ViewTrack {
  key: string;
  kind: LaneKind | 'audio';
  off?: boolean;
}

export const isTrackShown = (view: TrackView, { key, kind, off }: ViewTrack): boolean =>
  typeof view === 'string' ? (view === 'all' ? !off : view === kind) : view.kept.includes(key) || (!off && !view.hidden.includes(key));

export const shownTracks = (view: TrackView, tracks: readonly ViewTrack[]) => tracks.filter((t) => isTrackShown(view, t));

const beforeOf = (view: TrackView): WholeView => (typeof view === 'string' ? view : view.before);

/** Only the tracks `keys` in sight. */
export const onlyTracks = (view: TrackView, tracks: readonly ViewTrack[], keys: readonly string[]): TrackView => {
  const kept = tracks.filter((t) => keys.includes(t.key)).map((t) => t.key);
  return kept.length === 0 ? view : { hidden: tracks.filter((t) => !kept.includes(t.key)).map((t) => t.key), kept, before: beforeOf(view) };
};

/** The tracks `keys` out of sight too; null when that would leave none. */
export const withoutSight = (view: TrackView, tracks: readonly ViewTrack[], keys: readonly string[]): TrackView | null => {
  const left = shownTracks(view, tracks).filter((t) => !keys.includes(t.key)).map((t) => t.key);
  return left.length === 0 ? null : { hidden: tracks.filter((t) => !left.includes(t.key)).map((t) => t.key), kept: left, before: beforeOf(view) };
};

/** Shift + H: only the picked tracks; again, back to what was shown before. One kind in sight and nothing picked: every track. Null: nothing to do. */
export const flipView = (view: TrackView, tracks: readonly ViewTrack[], picked: readonly string[]): TrackView | null => {
  if (typeof view !== 'string') return view.before;
  if (picked.length > 0) return onlyTracks(view, tracks, picked);
  return view === 'all' ? null : 'all';
};
