// The one edge of a clip, or the cut, that is picked on the timeline (as DaVinci Resolve picks an edit point): lit
// green until something else is pressed, moved a frame at a time by , and . and, a cut, taken out by Delete. Each kind
// of lane (the dub and sounds, the clips over V1, V1, V1's own sound, the captions, the texts) says how its own edges move.

export type EdgeOwner = 'dub' | 'clip' | 'v1' | 'v1Sound' | 'caption' | 'text';
export interface EdgePick {
  owner: EdgeOwner;
  /** The part whose end is picked, and the part whose start is: both at a cut that is picked in its middle. */
  left: string | null;
  right: string | null;
}
export interface EdgeDoer {
  /** Moves the picked edge by so many frames; false when it is no longer there. */
  step: (pick: EdgePick, frames: number) => boolean;
  /** Takes the picked cut out, where its two sides go on from each other; false when it is no longer there. */
  join: (pick: EdgePick) => boolean;
}

/** With Shift, this many frames, as Resolve's own multi-frame nudge. */
export const BIG_STEP = 5;

let now: EdgePick | null = null;
const doers = new Map<EdgeOwner, EdgeDoer>();
const all = new Set<() => void>();

export const edgePick = () => now;
export const pickEdge = (next: EdgePick | null) => {
  const pick = next && (next.left || next.right) ? next : null;
  if (pick === now || (pick && now && pick.owner === now.owner && pick.left === now.left && pick.right === now.right)) return;
  now = pick;
  all.forEach((changed) => changed());
};
export const subscribeEdgePick = (changed: () => void) => {
  all.add(changed);
  return () => void all.delete(changed);
};
/** A lane takes over its own kind of edge; what it returns lets go, and with it the edge picked there. */
export const edgeDoer = (owner: EdgeOwner, doer: EdgeDoer) => {
  doers.set(owner, doer);
  return () => {
    if (doers.get(owner) !== doer) return;
    doers.delete(owner);
    if (now?.owner === owner) pickEdge(null);
  };
};

/** The side of `id` that is picked, as the edge to light. */
export const litSide = (pick: EdgePick | null, owner: EdgeOwner, id: string): 'start' | 'end' | null =>
  pick?.owner !== owner ? null : pick.right === id ? 'start' : pick.left === id ? 'end' : null;

type Key = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>;
/** Keys that neither pick something else nor change it: playing, zooming, and the edge's own. */
const STAYS = new Set([',', '<', '.', '>', 'Delete', 'Backspace', 'Escape', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', ' ', 'j', 'k', 'l', 'J', 'K', 'L', '=', '+', '-', '_', 'Home', 'End']);
/**
 * Any other key lets the edge go, before it does what it does: it may pick another line or move the pieces, and , . or
 * Delete must then be for that. Undo and redo leave it, as the edge is looked up again each time.
 */
export const edgeLetsGo = (e: Key): boolean => {
  const undo = (e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key);
  return !undo && (!STAYS.has(e.key) || ((e.ctrlKey || e.metaKey || e.altKey) && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)));
};
/** A key for the picked edge: true when it was one. Esc lets the edge go and is still everyone else's. */
export const edgeKey = (e: Key): boolean => {
  const pick = now;
  const doer = pick && doers.get(pick.owner);
  if (!pick || !doer || e.ctrlKey || e.metaKey || e.altKey) return false;
  const way = e.key === ',' || e.key === '<' ? -1 : e.key === '.' || e.key === '>' ? 1 : 0;
  if (way) {
    if (doer.step(pick, way * (e.shiftKey ? BIG_STEP : 1))) return true;
    pickEdge(null);
    return false;
  }
  // One side alone is a clip's: Delete is that clip's, as it is when the clip is picked.
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (!e.shiftKey && pick.left && pick.right && doer.join(pick)) return true;
    pickEdge(null);
    return false;
  }
  if (e.key === 'Escape') pickEdge(null);
  return false;
};
