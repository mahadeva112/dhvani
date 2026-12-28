import { Router } from 'express';
import { ApiError } from '../errors.js';
import { deleteMotion, readMotions, writeMotion } from '../lib/myMotions.js';

/** My animations (server/lib/myMotions.js). */
export const myMotionsRouter = Router();

/** GET /api/my-motions → `{ motions }`, the newest first. */
myMotionsRouter.get('/my-motions', (_req, res) => res.json({ motions: readMotions() }));

/** PUT /api/my-motions/:id `{ name, about, comp }` → as kept. */
myMotionsRouter.put('/my-motions/:id', (req, res) => {
  const { one, wrong } = writeMotion({ ...req.body, id: req.params.id });
  if (wrong) throw new ApiError(wrong, { status: 400, code: 'motion_not_kept' });
  res.json(one);
});

/** DELETE /api/my-motions/:id → `{ deleted }`. */
myMotionsRouter.delete('/my-motions/:id', (req, res) => res.json({ deleted: deleteMotion(req.params.id) }));
