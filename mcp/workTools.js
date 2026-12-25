/*
 * How an AI app shows its work in Dhvani (Mock A, 2026-12-25): the plan
 * before it starts, the step it is on and why, and a question to the user
 * asked where they are looking. The window keeps all of it
 * (services/aiWork.ts); the changes themselves need nothing from here, the
 * window tells them apart by itself.
 */

import { z } from 'zod';

const ASK_STEP_MS = 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function registerWorkTools(server, { tool, text, inApp, CHANGE, stepMs = ASK_STEP_MS }) {
  const projectId = z.string().optional().describe('Leave out for the open project.');
  const SHOWN = { ...CHANGE, readOnlyHint: true };

  server.registerTool(
    'dhvani_app_plan',
    {
      title: 'Show your plan and where you are',
      description:
        'Shows the user in Dhvani what you will do, before you do it: each step stands on the timeline where it will happen, and the user can take one out. ' +
        'Use it whenever a job in the open app takes more than two changes. action set {goal, steps: [{what, why?, line? or dubLine? or at?, end?}]}; ' +
        'now {step, why?} right before you do a step: the answer says skip: true when the user took it out, then do not do it; ' +
        'done {summary} when everything is finished, the MP4 too; read. Write what and why for the user, in their language, short and plain: what happens to which line or picture ' +
        'and the reason ("Line 5 runs into line 6"), no tool names. It changes nothing in the project. userChanged in an answer lists what the user ' +
        'changed or put back by hand meanwhile: leave that alone. Free.',
      inputSchema: {
        projectId,
        action: z.enum(['set', 'now', 'done', 'read']).default('set'),
        goal: z.string().max(160).optional(),
        steps: z
          .array(
            z.object({
              what: z.string().max(120),
              why: z.string().max(160).optional(),
              line: z.number().int().min(1).optional().describe('The script line it is about, as dhvani_app_read_lines numbers it: gives the place on the timeline.'),
              dubLine: z.number().int().min(1).optional().describe('Instead of line: the dub line, as the timeline, dhvani_app_dub_lines and dhvani_app_sync_report number it.'),
              at: z.number().min(0).optional().describe('Seconds on the timeline.'),
              end: z.number().min(0).optional(),
            })
          )
          .max(40)
          .optional(),
        step: z.number().int().min(1).optional(),
        why: z.string().max(160).optional(),
        summary: z.string().max(200).optional(),
      },
      annotations: SHOWN,
    },
    tool(async (args) => text(await inApp('plan', args)))
  );

  server.registerTool(
    'dhvani_app_ask',
    {
      title: 'Ask the user in Dhvani',
      description:
        'Asks the user a question inside Dhvani, over the timeline, with two or three buttons (the first is what you would do). Use it for a choice that comes up while you work there, ' +
        'such as credits for a retake: say the cost in the question. Waits up to waitSeconds for the answer (default 50); state waiting: go on with other work that does not hang on it, ' +
        'then call again with the askId. The answer is the user\'s own. state gone: they closed it without answering, so do not do it. One question at a time. Free.',
      inputSchema: {
        projectId,
        question: z.string().max(240).optional(),
        choices: z.array(z.string().max(28)).min(2).max(3).optional(),
        line: z.number().int().min(1).optional().describe('The script line it is about.'),
        dubLine: z.number().int().min(1).optional().describe('Instead: the dub line it is about.'),
        at: z.number().min(0).optional(),
        askId: z.string().optional().describe('A question already asked: only waits for its answer.'),
        waitSeconds: z.number().int().min(0).max(100).default(50),
      },
      annotations: SHOWN,
    },
    tool(async ({ projectId: id, question, choices, line, dubLine, at, askId, waitSeconds = 50 }, extra) => {
      if (!askId && !question) throw new Error('Give a question and its choices, or the askId of one already asked.');
      const asked = askId ? { askId } : await inApp('ask', { projectId: id, question, choices, line, dubLine, at });
      const until = Date.now() + waitSeconds * 1000;
      for (;;) {
        const now = await inApp('ask_state', { projectId: id, askId: asked.askId });
        if (now.state !== 'waiting' || Date.now() >= until || extra?.signal?.aborted) {
          return text({
            askId: asked.askId,
            ...now,
            next: now.state === 'answered' ? 'Do what they chose.' : now.state === 'gone' ? 'They closed it without an answer: do not do it, and say so at the end.' : 'No answer yet. Go on with other work, then call again with this askId.',
          });
        }
        await sleep(stepMs);
      }
    })
  );
}
