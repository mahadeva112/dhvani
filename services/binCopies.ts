/*
 * Light copies of big videos (V1's and the clips': services/lightCopies.ts),
 * kept on this computer by the file each was made from, so they are there again when the project opens and
 * in every other project with that file (storageService.ts getBinCopy).
 */

/** What they may take together; the ones used longest ago go first. */
export const BIN_COPIES_MOST = 10 * 1024 ** 3;

export const copiesToDrop = (rows: { id: string; size: number; used: number }[], most = BIN_COPIES_MOST): string[] => {
  let total = rows.reduce((sum, r) => sum + r.size, 0);
  const drop: string[] = [];
  // The newest always stays, however large.
  for (const row of [...rows].sort((a, b) => a.used - b.used).slice(0, -1)) {
    if (total <= most) break;
    total -= row.size;
    drop.push(row.id);
  }
  return drop;
};
