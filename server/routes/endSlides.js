import express, { Router } from 'express';
import { ApiError, badRequest } from '../errors.js';
import { keepSlide, readEndSlides, slidePath, writeEndSlides } from '../lib/endSlides.js';

/** The user's own end slides (server/lib/endSlides.js). */
export const endSlidesRouter = Router();

/** GET /api/end-slides → `{ rev, on, sets, picked, lengths }`. */
endSlidesRouter.get('/end-slides', (_req, res) => res.json(readEndSlides()));

/** PUT /api/end-slides `{ rev, on, sets, picked, lengths }` → as kept; 409 when they were changed since `rev`. */
endSlidesRouter.put('/end-slides', (req, res) => {
  const kept = writeEndSlides(req.body, Number(req.body?.rev));
  if (!kept) throw new ApiError('The end slides were changed in another window.', { status: 409, code: 'end_slides_changed' });
  res.json(kept);
});

/** PUT /api/end-slides/files?name=… (a slide's picture or video) → `{ id }`. */
endSlidesRouter.put('/end-slides/files', express.raw({ type: () => true, limit: '201mb' }), (req, res) => {
  const id = keepSlide(String(req.query.name ?? ''), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
  if (!id) throw badRequest('An end slide is a PNG, JPG or WebP picture, or an MP4, MOV or WebM video.');
  res.json({ id });
});

/** GET /api/end-slides/files/:id → its file. */
endSlidesRouter.get('/end-slides/files/:id', (req, res) => {
  const target = slidePath(req.params.id);
  if (!target) throw new ApiError('That end slide is not on this computer any more.', { status: 404, code: 'no_slide' });
  res.sendFile(target, { dotfiles: 'allow' });
});
