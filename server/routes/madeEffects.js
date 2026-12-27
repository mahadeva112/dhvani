import { Router } from 'express';
import { ApiError } from '../errors.js';
import { readEffects, writeEffects } from '../lib/madeEffects.js';

/** The effects made in Dhvani and kept (server/lib/madeEffects.js). */
export const madeEffectsRouter = Router();

/** GET /api/effects → `{ rev, effects }`. */
madeEffectsRouter.get('/effects', (_req, res) => res.json(readEffects()));

/** PUT /api/effects `{ rev, effects }` → as kept; 409 when they were changed since `rev`. */
madeEffectsRouter.put('/effects', (req, res) => {
  const kept = writeEffects(req.body, Number(req.body?.rev));
  if (!kept) throw new ApiError('The effects were changed in another window.', { status: 409, code: 'effects_changed' });
  res.json(kept);
});
