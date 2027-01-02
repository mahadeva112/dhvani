import { Router } from 'express';
import { z } from 'zod';
import { badRequest } from '../errors.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { parseJsonResponse } from '../providers/gemini/client.js';
import { editGatewayImage, generateGatewayImage } from '../providers/mediaGateway.js';
import { generateText } from '../providers/textModel.js';
import { animationLookPrompt, animationPrompt, animationRequest, readAnimation } from '../lib/chatAnimation.js';
import { chatPrompt, chatRequest, newPicturePrompt, picturePrompt, readChat } from '../lib/editChat.js';
import { wishesBlock } from '../lib/memory.js';
import { logger } from '../logger.js';
import { generationConfig, referenceImage } from './mediaGeneration.js';

/** Video edit's Chat: what was said, as steps; and a picture made or changed for it. */
export const editChatRouter = Router();

/**
 * POST /api/edit-chat
 * { say, before, line, lines, things, frame, marked, reference, aspect, playhead, length, options }
 * → { reply, steps: [{ do: 'picture' | 'edit' | 'move' | 'text' | 'animate' | 'remove', … }], not: [], ask, lost }
 */
editChatRouter.post(
  '/edit-chat',
  asyncHandler(async (req, res) => {
    const asked = chatRequest(req.body);
    if (!asked) throw badRequest('Say what you want on the video first.');
    const started = Date.now();
    const { response } = await generateText({
      contents: { role: 'user', parts: [{ text: `${wishesBlock('edit')}\n${chatPrompt(asked)}`.trim() }] },
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
      effort: 'low',
      apiKey: req.get('x-gemini-key') || undefined,
    });
    const answer = readChat(parseJsonResponse(response.text, 'Chat'), asked);
    logger.info(`Chat: ${answer.steps.map((s) => s.do).join(', ') || 'no step'} in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    res.json(answer);
  })
);

/**
 * POST /api/edit-chat/animation
 * { say, brief, w, h, seconds, spoken, marked, overVideo, options, comp?, change?, reference?: the user's picture, look?: the comp's frames as one picture, moments?, faults? }
 * → { ok, name, wrong, comp }: with `look`, ok says nothing is wrong and comp is the one put right.
 */
editChatRouter.post(
  '/edit-chat/animation',
  asyncHandler(async (req, res) => {
    const asked = animationRequest(req.body);
    if (!asked) throw badRequest('Say what the animation should show first.');
    const look = typeof req.body?.look === 'string' && req.body.look ? req.body.look : null;
    if (look && !asked.comp) throw badRequest('Send the animation with its frames.');
    const reference = typeof req.body?.reference === 'string' && req.body.reference ? req.body.reference : null;
    const pictures = [look, reference].filter(Boolean).map((data) => ({ inlineData: { data, mimeType: referenceImage(data).type } }));
    const started = Date.now();
    const words = [look ? animationLookPrompt(asked) : animationPrompt(asked), reference ? `THE ${look ? 'SECOND ' : ''}PICTURE IS THE USER'S OWN, to go by (its colours, its style, the thing in it): draw what fits it, as it cannot be put in.` : ''];
    const { response } = await generateText({
      contents: { role: 'user', parts: [...pictures, { text: `${wishesBlock('edit')}\n${words.join('\n\n')}`.trim() }] },
      generationConfig: { responseMimeType: 'application/json', temperature: look ? 0.2 : 0.6 },
      effort: 'medium',
      apiKey: req.get('x-gemini-key') || undefined,
    });
    const answer = readAnimation(parseJsonResponse(response.text, 'The animation'));
    logger.info(`Chat animation: ${look ? (answer.ok ? 'looked at, nothing wrong' : `looked at, put right (${answer.wrong || 'not said'})`) : `${answer.comp?.layers.length ?? 0} layer(s)`} in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    res.json(answer);
  })
);

const BASE64_8MB = 4 * Math.ceil((8 * 1024 * 1024) / 3);
const pictureRequest = z.object({
  prompt: z.string().trim().min(1).max(4000),
  model: z.string().trim().min(1).max(200).regex(/^[\w./:@-]+$/).optional(),
  aspect: z.number().min(0.25).max(4),
  /** The picture to change; a new one is made without it. */
  picture: z.string().min(40).max(BASE64_8MB).optional(),
  /** The user's own picture, to go by. */
  reference: z.string().min(40).max(BASE64_8MB).optional(),
  marked: z.string().trim().max(200).optional(),
});

/** POST /api/edit-chat/picture → the picture's bytes, as the model made them. */
editChatRouter.post(
  '/edit-chat/picture',
  asyncHandler(async (req, res) => {
    const parsed = pictureRequest.safeParse(req.body);
    if (!parsed.success) throw badRequest('Send what to make, and pictures up to 8 MB.');
    const { prompt, model: picked, aspect, picture, reference, marked } = parsed.data;
    const { gateway, model } = generationConfig('image', picked);
    const pictures = [picture, reference].filter(Boolean).map(referenceImage);
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    const made = picture
      ? await editGatewayImage(gateway, model, picturePrompt({ prompt, marked, reference: Boolean(reference) }), pictures, controller.signal)
      : reference
        ? await editGatewayImage(gateway, model, `Make a new picture. The picture given is only to go by (its colours, light, style, or the thing named).\n${newPicturePrompt(prompt, aspect)}`, pictures, controller.signal)
        : await generateGatewayImage(gateway, model, newPicturePrompt(prompt, aspect), controller.signal);
    if (controller.signal.aborted) return;
    res.set('Cache-Control', 'no-store').type(made.type).send(made.bytes);
  })
);
