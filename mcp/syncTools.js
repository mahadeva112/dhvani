/*
 * Sync for AI apps, past the report and Auto-fix: read and set the sync
 * settings, find the best ones on the dub's real takes, and divide the
 * script over the lines so sentences end where lines do. The window does the
 * work (services/agentSync.ts, services/lineBalance.ts). None of them voices
 * a line or changes a word.
 */
import { z } from 'zod';

export function registerSyncTools(server, { tool, text, inApp, CHANGE, PAID }) {
  const projectId = z.string().optional().describe('Leave out for the open project.');

  server.registerTool(
    'dhvani_app_sync_settings',
    {
      title: 'Read or set the sync settings',
      description:
        'The settings the next Dub & sync places the lines with, as Sync settings in Dhvani shows them. Without set: reads them, with what each number may be. ' +
        'set {preset: auto|short|natural|long|vlong, precision: lipsync|phrase|loose, voicing: lines|continuous, join: {any setting by name}} changes them: the preset goes in first (auto, the default, has Sync measure each video and pick the settings itself before a dub), ' +
        'join on top of it. It returns what changed, from and to: keep that to put them back. voicedAnewAtNextSync says the change makes the next Dub & sync voice lines again (credits): tell the user. ' +
        'To find good settings for a finished dub use dhvani_app_tune_sync, never guesses. Settings that have lines read again on every Sync (speedFit, bestTakes) are the user\'s to set. Free.',
      inputSchema: {
        projectId,
        set: z
          .object({
            preset: z.enum(['auto', 'short', 'natural', 'long', 'vlong']).optional(),
            precision: z.enum(['lipsync', 'phrase', 'loose']).optional(),
            voicing: z.enum(['lines', 'continuous']).optional(),
            join: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
          })
          .optional(),
      },
      annotations: CHANGE,
    },
    tool(async (args) => text(await inApp('sync_settings', args)))
  );

  server.registerTool(
    'dhvani_app_tune_sync',
    {
      title: 'Find the best sync settings',
      description:
        'Tries sync settings on a finished dub\'s own takes, up to about a hundred ways, and measures every cue inside every line against the original each time, not only each line\'s first word. ' +
        'Nothing is voiced. Without apply it only says what the best settings are and what they win; apply: true also puts them in the project and places the dub again from the same takes; as after every Sync, Dhvani then times its captions on the new dub (one ElevenLabs forced alignment). ' +
        'The dub before comes back by itself if the new one does not come out better. Settings that would make lines overlap, lose a line, put fewer cues on time or run past the video are never chosen, ' +
        'and the sound of the voice is not touched. A dub made before this existed needs refresh: true once: it places the dub again and times its words with ElevenLabs forced alignment, a small cost: ask the user first. ' +
        'Not run over lines the user placed by hand, or changed since the dub. Returns at once; follow dhvani_app_project_status until task.state is done (minutes for a long dub), then read task.result.',
      inputSchema: {
        projectId,
        apply: z.boolean().optional().describe('Put the best settings in and place the dub again with them. No line is voiced.'),
        refresh: z.boolean().optional().describe('For a dub made before Best sync. Small ElevenLabs cost: ask first.'),
      },
      annotations: PAID,
    },
    tool(async (args) => text(await inApp('tune_sync', args)))
  );

  server.registerTool(
    'dhvani_app_balance_lines',
    {
      title: 'Divide the script over the lines',
      description:
        'Moves words between neighbouring lines so a sentence, a clause or a phrase ends where its line does (Sync goes back to the original\'s time there) and a line too full for its time gives words to one with room. The script stays the same, word for word, and in the same order; ' +
        'that is checked, and nothing is changed if it would not. Words never move past another speaker, an empty line, a pause mark, a tag, a line in keep or one placed by hand, nor far from the moment they are said. ' +
        'Without apply it only shows the edits. apply: true makes them, as one undo step. Best before the first Dub & sync; on a finished dub the changed lines need Dub & sync again (credits: ask first). ' +
        'Then dhvani_app_mark_pauses. Free.',
      inputSchema: {
        projectId,
        apply: z.boolean().optional(),
        from: z.number().int().min(1).optional().describe('First line looked at.'),
        to: z.number().int().min(1).optional().describe('Last line looked at.'),
        keep: z.array(z.number().int().min(1)).max(2000).optional().describe('Lines the user divided themselves: left exactly as they are.'),
      },
      annotations: CHANGE,
    },
    tool(async (args) => text(await inApp('balance_lines', args)))
  );
}
