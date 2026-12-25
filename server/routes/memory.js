import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { generateText } from '../providers/textModel.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { projectOf, readMemory, readTold, tellPrompt, tellRequest, withProject, writeMemory } from '../lib/memory.js';

/** What the app remembers of how the user works (server/lib/memory.js). */
export const memoryRouter = Router();

/** Every request says which project it is about; what it asks an AI then follows the memory for that one. */
export const memoryContext = (req, _res, next) => withProject(projectOf(req.get('x-dhvani-memory')), next);

/** GET /api/memory → `{ rev, on, items, refused, log }`. */
memoryRouter.get('/memory', (_req, res) => res.json(readMemory()));

/** PUT /api/memory `{ rev, …the whole of it }` → as kept; 409 when it was changed since `rev`. */
memoryRouter.put('/memory', (req, res) => {
  const kept = writeMemory(req.body, Number(req.body?.rev));
  if (!kept) throw new ApiError('The memory was changed in another window.', { status: 409, code: 'memory_changed' });
  res.json(kept);
});

/** POST /api/memory/understand (tellRequest) → `{ entries, replaces, ask }`. Keeps nothing: the user says yes first. */
memoryRouter.post(
  '/memory/understand',
  asyncHandler(async (req, res) => {
    const asked = tellRequest(req.body);
    if (!asked) throw badRequest('Say what to remember first.');
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: tellPrompt(asked) }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      effort: 'low',
      apiKey: req.get('x-gemini-key') || undefined,
    });
    res.json(readTold(parseJsonResponse(response.text, 'Memory'), asked));
  })
);
