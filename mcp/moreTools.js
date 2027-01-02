/*
 * The rest of the Dhvani app for AI apps (services/agentMore.ts does the
 * work in the window): V1's pieces and effects, sound settings, Fit to Fill,
 * takes, renders, timelines, cutting by words, Story, My style, Memory,
 * Formats, Say it, the voice changer, grammar, the transcript as a file, learned lines,
 * a dub from a link, ClickUp, the archive and a project's name.
 */

import { z } from 'zod';
import { VIDEO_EFFECT_HELP, withMade } from './compTools.js';

const FOLLOW = 'Returns at once; follow dhvani_app_project_status until task.state is done.';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The quality a link is fetched in: the one asked for, else the best up to 1080. As services/linkImport.ts startQuality has it. */
export const qualityOf = (choices, wanted) => {
  const hit = choices.find((c) => c.id === String(wanted ?? ''));
  if (hit) return hit;
  if (wanted) throw new Error(`No quality ${wanted}; there are: ${choices.map((c) => c.id).join(', ')}.`);
  const pictures = choices.filter((c) => Number(c.id) > 0);
  return pictures.find((c) => Number(c.id) <= 1080) ?? pictures[pictures.length - 1] ?? choices[0];
};

export function registerMoreTools(server, { tool, text, inApp, api, charged, budgetState, owe, settle, PAID, CHANGE }) {
  const projectId = z.string().optional().describe('Leave out for the open project.');
  const secs = z.number().min(0).optional();
  const OUTSIDE = { ...CHANGE, openWorldHint: true };
  const LOOK = { ...CHANGE, readOnlyHint: true };
  const reg = (name, title, description, inputSchema, annotations, call) =>
    server.registerTool(name, { title, description, inputSchema, annotations }, tool(async (args) => text(await call(args))));
  const plain = (name, command, title, description, inputSchema, annotations = CHANGE) => reg(name, title, description, inputSchema, annotations, (a) => inApp(command, a));

  /* ---------- Video edit ---------- */

  plain('dhvani_app_v1_pieces', 'v1_pieces', 'Move, trim and delete pieces of V1',
    'The project\'s own video (V1) as pieces between its cuts (dhvani_app_v1_cut makes cuts). action read: the pieces, numbered from 1, and the gaps. ' +
      'move {piece, to (seconds)}; swap {piece, other}; delete {piece, ripple? (close the gap)}; close_gap {at}; ' +
      'trim {piece, side: start|end|roll (the cut moves, both pieces change), by (seconds, minus is earlier), ripple?}; ' +
      'sound_trim {piece, side: start|end, by} (only its sound: J and L cuts), sound_reset {piece}, sound_meet {piece}; ' +
      'fade {piece, fadeIn?, fadeOut?} (seconds the picture comes from black and goes to it, 0 for none; V1 only, clips over it and the sound stay); ' +
      'cut_all {at} (cuts every track there); move_after {at, by} (everything from there on, on every track). ' +
      'With Link on, the dub, captions and texts over V1 go along. Read again after each change: the numbers move. Free.',
    { projectId, action: z.enum(['read', 'move', 'swap', 'delete', 'close_gap', 'trim', 'sound_trim', 'sound_reset', 'sound_meet', 'fade', 'cut_all', 'move_after']).optional(),
      piece: z.number().int().min(1).optional(), other: z.number().int().min(1).optional(), to: secs, by: z.number().optional(), at: secs, side: z.enum(['start', 'end', 'roll']).optional(), ripple: z.boolean().optional(), fadeIn: z.number().min(0).optional(), fadeOut: z.number().min(0).optional() });
  reg('dhvani_app_v1_effects', 'Effects on the project\'s own video',
    'Motion\'s effects and your own, green screen, glitch, speed ramp, motion blur and stabilising on a stretch of V1 (dhvani_app_clips does it for clips on V2 and up). Without set: what is on. ' +
      'set: {chroma {color, strength 0-1, spill 0-1}, bg {color} (what shows where the green was), glitch {amount 0-1, every (seconds), seed}, motionBlur 0-1, ' +
      'stabilise true, ramp [{t, v (speed)}], slow: blend|smooth, effects (below), masks (drawn masks, as dhvani_app_clips has them; outside them bg {color} shows, or black)}; null takes one off. start and end: the stretch, all of V1 when left out. clear: true takes all off there. stickMask {maskId, stick {x, y, w, h, at…}}: one of its masks goes with a thing in the video, as a text\'s stick does (dhvani_app_edit_text). ' + VIDEO_EFFECT_HELP + ' Free.',
    { projectId, start: secs, end: secs, set: z.record(z.string(), z.any()).optional(), clear: z.boolean().optional(), stickMask: z.object({ maskId: z.string(), stick: z.record(z.string(), z.any()) }).optional() }, CHANGE,
    async (a) => inApp('v1_effects', a.set ? { ...a, set: await withMade(a.set, inApp) } : a));
  plain('dhvani_app_sound', 'sound', 'EQ, compressor and master',
    'The Audio panel of Video edit. Without set: what is on, the buses, and every sound track with where it goes. track: dub, original, music (the bus of all sound tracks not sent elsewhere), master, a bus\'s name, or a sound track\'s id or name (its own sound, before its bus). set, for a track: {gain (dB), pan -100..100, voiceClean (0-100, AI on this computer: keeps the voice, takes out a crowd, traffic, a keyboard, music; for a noisy recording of speech, never on music or a clean dub), noise, hum, echo, deEss (0-100 each), ' +
      'lowCut (Hz), gate (dB, below 0), eq (five levels in dB: 120 Hz, 400 Hz, 1, 3 and 8 kHz), comp {threshold, ratio, attack, release, makeup}, duck and duckDb (not the dub: dips under it), line [{t, db}] (its volume line over the timeline), room {toneBy, roomBy, airBy (0-150 %), off}}; a sound track also takes bus ("music", "dub", or a bus\'s name, made when there is none). ' +
      'matchRoom true (track dub, or a track with a voice): hears the original and the voice and makes the voice sound as if said in the same place: its tone, its ring, its hush; near: only the lines round that second of the original. ' +
      'for master: {eq, comp, ceilingDb, startDb, endDb, …}; null takes one off. Nothing is ever on by itself: change it only when the user asks. Heard in Video edit and the MP4. Free.',
    { projectId, track: z.string().max(80).optional(), set: z.record(z.string(), z.any()).optional(), matchRoom: z.boolean().optional(), near: secs });
  plain('dhvani_app_fill_clip', 'fill_clip', 'Fit to Fill and Replace',
    'Puts a video exactly where a clip is, or in a gap. mode fit (default): its stretch from..to is sped up or slowed to fill the place (25-400 %). mode replace: ' +
      'takes the clip\'s place at its own speed, with the clip\'s settings. The place: clipId, or at (a moment inside a gap). The video: filePath, or mediaId from the Media bin. Free.',
    { projectId, mode: z.enum(['fit', 'replace']).optional(), clipId: z.string().optional(), at: secs, filePath: z.string().optional().describe('Absolute path.'), mediaId: z.string().optional(), from: secs, to: secs });
  plain('dhvani_app_clip_takes', 'clip_takes', 'Takes of a video clip',
    'Several versions of one clip in its place, to choose between (video takes; a dub line\'s takes are dhvani_app_list_takes). action read {clipId}; ' +
      'add {clipId, filePath or mediaId, from?, play?}; play {clipId, take} (the clip gets a new clipId: use the one in the answer); drop {clipId, take}; keep {clipId} (keeps only the one that plays). Free.',
    { projectId, action: z.enum(['read', 'add', 'play', 'drop', 'keep']).optional(), clipId: z.string(), take: z.number().int().min(1).optional(), filePath: z.string().optional(), mediaId: z.string().optional(), from: secs, play: z.boolean().optional() });
  plain('dhvani_app_reverse_clip', 'reverse_clip', 'Play a clip backwards',
    `Turns a clip on V2 or up round, sound too; once more turns it back. ${FOLLOW} Free.`, { projectId, clipId: z.string() });
  plain('dhvani_app_render_in_place', 'render_in_place', 'Render in place',
    'Makes a heavy clip, or a stretch of V1, play smoothly in the preview from a rendered copy. The MP4 and DaVinci are still made from the original. ' +
      `action read; render {clipId} or {start, end}; off {clipId} or {start, end}. ${FOLLOW} Free.`,
    { projectId, action: z.enum(['read', 'render', 'off']).optional(), clipId: z.string().optional(), start: secs, end: secs });
  plain('dhvani_app_timelines', 'timelines', 'Timelines and nested timelines',
    'The project\'s timelines. action read; switch {timelineId}; new {name?}; duplicate {name?}; rename {name, timelineId?}; delete {timelineId} (only the open one, never the last; ask the user first); ' +
      'nest {clipIds, textIds?, name?} (puts them on a timeline of their own, one clip in their place; returns at once, follow dhvani_app_project_status); ' +
      'open_nested {clipId}; back (to the timeline it is in); take_apart {clipId}. Free.',
    { projectId, action: z.enum(['read', 'switch', 'new', 'duplicate', 'rename', 'delete', 'nest', 'open_nested', 'back', 'take_apart']).optional(), timelineId: z.string().optional(), name: z.string().max(60).optional(),
      clipId: z.string().optional(), clipIds: z.array(z.string()).optional(), textIds: z.array(z.string()).optional() });
  plain('dhvani_app_script_cuts', 'script_cuts', 'Cut the video by its words',
    'The Script panel: cuts the video where words are said. action read {from?, to? (lines)}: each line\'s words numbered from 1 and what is cut, the long pauses and the filler words; ' +
      'cut {words: [{line, from, to}]}; put_back {words}; put_all_back; cut_pauses {min? (seconds, 0.8), keep? (left on each side, 0.2)}; cut_fillers. ' +
      'voice: original (default) or dub, whose words are meant. In a dubbed project the dub at those moments is cut too: say so to the user first. Nothing is lost: put_back brings it back. Free.',
    { projectId, action: z.enum(['read', 'cut', 'put_back', 'put_all_back', 'cut_pauses', 'cut_fillers']).optional(), voice: z.enum(['original', 'dub']).optional(), from: z.number().int().min(1).optional(), to: z.number().int().min(1).optional(),
      words: z.array(z.object({ line: z.number().int().min(1), from: z.number().int().min(1), to: z.number().int().min(1) })).optional(), min: z.number().min(0.2).max(10).optional(), keep: z.number().min(0).max(2).optional() });

  plain('dhvani_app_find_moments', 'find_moments', 'Find a moment by what is seen',
    'Finds where something is seen in the project\'s video and in the files of its Media bin: "a man at a blackboard", "a crowd from above". look: a few plain English words, whatever the user\'s language. ' +
      'Each moment: fileTime (seconds in the file), the stretch from-to, and timelineTime for the main video. A video is looked through once, about a second for ten seconds of it; then every search is at once. All on this computer, free.',
    { projectId, look: z.string().min(2).max(200) });

  plain('dhvani_app_shots', 'shots', 'The shots of the video and who is in them',
    'Where the picture changes in the project\'s video, and what each shot shows: people (how many), faces (x, y, w, h as shares of the picture), unread when its picture could not be read (then people says nothing: look with dhvani_app_frames), and split when it is two pictures, one over the other (at: where they meet, ' +
      'captionLook: the place for a caption just over the seam, near the upper person). splitScreen lists those stretches, ready for dhvani_app_captions {action: "look", spans, look}. Use it before placing captions or texts, ' +
      'so that none covers a face and each fits its shot; then check a few with dhvani_app_frames. from, to: a part of the timeline. look false: only the cuts. level: few, normal or many cuts. A minute of video takes some ten seconds; a long one answers working: true, and the same call again goes on. Free; changes nothing.',
    { projectId, from: secs, to: secs, look: z.boolean().optional(), level: z.enum(['few', 'normal', 'many']).optional() }, LOOK);
  plain('dhvani_app_reactions', 'reactions', 'Laughter and applause of the original',
    'The audience\'s laughter and applause in the original, which a dub leaves out. action read: each stretch found between the spoken words, how loud against the speech, how much of it is under the dub, and what is laid; ' +
      'lay {reactions? (their numbers; all when left out), gainDb?}: puts them under the dub as clips of the original, where they were, fading in and out, as one step of Undo; laying again replaces the ones laid before; ' +
      'remove: takes those off. They are found by loudness, not by listening: ask the user to hear them. Free.',
    { projectId, action: z.enum(['read', 'lay', 'remove']).optional(), reactions: z.array(z.number().int().min(1)).min(1).optional(), gainDb: z.number().min(-24).max(12).optional() });

  /* ---------- Story, My style, Memory, Say it ---------- */

  plain('dhvani_app_story', 'story', 'A story from raw footage',
    'Makes a short film from the project\'s video and the videos in its Media bin: it looks through them, hears them, plans the story and lays clips and super text on a timeline of its own, as a draft. ' +
      'action read: the footage, the options (words own|ai|none, shape source|9:16, seconds, look, language…), what making costs, and the open draft\'s parts. ' +
      'make {files? (names), options?, listen? (false: do not hear the sound), useMyStyle?}: spends AI model use, and ElevenLabs credits for the seconds heard, so read the cost and ask the user first. ' +
      `${FOLLOW} another {options?}: a new version of the open story. keep; discard; resize {partId, by (seconds)}; drop {partId}; words {partId, use} (use or leave out words the AI offered).`,
    { projectId, action: z.enum(['read', 'make', 'another', 'keep', 'discard', 'resize', 'drop', 'words']).optional(), files: z.array(z.string()).optional(), options: z.record(z.string(), z.any()).optional(),
      listen: z.boolean().optional(), useMyStyle: z.boolean().optional(), partId: z.string().optional(), by: z.number().optional(), use: z.boolean().optional() }, PAID);
  plain('dhvani_app_my_style', 'my_style', 'My style',
    'What Dhvani learned about the user\'s own way of editing from the stories they kept. action read; on, off or forget {traitId} (forget only when the user asks). Free.',
    { action: z.enum(['read', 'on', 'off', 'forget']).optional(), traitId: z.string().optional() });
  plain('dhvani_app_memory', 'memory', 'What Dhvani remembers',
    'Dhvani\'s memory of the user\'s wishes (voices, words, export settings…), used in every project. action read; tell {say} (what the user said, in their words; uses an AI model); ' +
      'on, off or forget {itemId}; use {on} (the whole memory). Remember only what the user asked to be remembered.',
    { action: z.enum(['read', 'tell', 'on', 'off', 'forget', 'use']).optional(), say: z.string().max(2000).optional(), itemId: z.string().optional(), on: z.boolean().optional() }, OUTSIDE);
  const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
  const formatSpec = z.object({
    captions: z.object({
      place: z.enum(['bottom', 'middle', 'top']).optional(), color: hex.optional(),
      keyWord: z.enum(['longest', 'last', 'numbers', 'said', 'off']).optional().describe('One word of each caption in keyColor; said: the word being said.'), keyColor: hex.optional(),
      weight: z.enum(['regular', 'bold', 'black']).optional(), size: z.number().min(2).max(15).optional().describe('% of the picture; 5 is usual.'), font: z.string().max(80).optional(), capitals: z.boolean().optional().describe('All in capital letters.'),
      behind: z.enum(['none', 'box', 'strip']).optional(), comesIn: z.enum(['none', 'fade', 'pop', 'slide', 'words']).optional(),
      words: z.number().int().min(1).max(15).optional().describe('Most words in a line.'), lines: z.number().int().min(1).max(3).optional(),
    }).nullable().optional(),
    title: z.object({ seconds: z.number().min(0.5).max(30).optional(), color: hex.optional(), size: z.number().min(2).max(30).optional(), place: z.enum(['top', 'middle', 'bottom']).optional() }).nullable().optional().describe('A title at the start; its words come with each video.'),
    fonts: z.record(z.string(), z.union([z.string().max(80), z.object({ title: z.string().max(80).nullable().optional(), captions: z.string().max(80).nullable().optional() })]).nullable()).nullable().optional()
      .describe('Fonts by dub language, only the ones the user names: {"Hindi": "Vesper Libre", "Gujarati": {"title": "Rasa"}}. Every other language gets the best font for it by itself; null puts one back to that.'),
    fit: z.boolean().nullable().optional().describe('Letter sizes, line spacing and words a line suited to each dub language.'),
    logo: z.object({ seconds: z.number().min(0.5).max(30).optional(), where: z.enum(['end', 'all']).optional(), size: z.enum(['small', 'medium', 'large', 'full']).optional(), place: z.enum(['center', 'topRight', 'topLeft', 'bottomRight', 'bottomLeft']).optional() }).nullable().optional().describe('Its picture: filePath.'),
    fade: z.object({ height: z.enum(['low', 'medium', 'high']).optional(), strength: z.enum(['soft', 'medium', 'dark']).optional() }).nullable().optional().describe('The picture going to black at the bottom, behind the captions; {} for a usual one.'),
    card: z.object({ seconds: z.number().min(0.5).max(60).optional() }).nullable().optional().describe('An end card after the video ends, a picture or a short video: cardPath.'),
    zoomCutEvery: z.number().min(1).max(30).nullable().optional().describe('Seconds between small jumps nearer and back, where lines start.'),
    look: z.enum(['warm', 'cool', 'mono', 'sepia', 'vivid', 'faded', 'tealOrange', 'golden', 'night']).nullable().optional(), lookStrength: z.number().min(0).max(1).optional(),
    musicDb: z.number().min(-48).max(12).nullable().optional().describe('Soft -20, medium -14, loud -8.'),
  });
  plain('dhvani_app_formats', 'formats', 'Formats: a whole edit under one name',
    'A format is how a whole video is edited (captions, title, logo, bottom fade, end card, zoom cuts, colour, music level, and rules in words), kept under one name in Dhvani for every chat and project. ' +
      'When the user names a format ("make this in Sadhguru Reel"), read it and use it. When they only say what kind of video it is, or ask for the right design, read them all and go by uses (which videos each is for), then by name: use it when exactly one fits, and say which and why; when none or more than one could, ask the user, naming them. Never guess. action read {format?}: all of them, or one in full (readyMade ones come with Dhvani, made for all twelve Indian dub languages: suggest them when the user has none); ' +
      'use {format, title?, sub?, projectId?}: puts it on a video as one step of Undo and answers with done, needs (ask the user) and rules (follow them yourself with the other tools); ' +
      'take_off or keep (after the user has seen it); look {projectId?}: what an edited project would give as a format, saving nothing; ' +
      'save {name, uses?, spec, rules?} from what the user said, or save {name, uses?, fromProject: true, leaveOut?, rules?} from a project (ask which videos it is for when they did not say); change {format, uses?, spec?, rules?, name?, leaveOut?} (null in spec takes a part out; a readyMade one is never changed: with name, a changed copy is saved); delete {format} (only when the user asks). ' +
      'Save or change only when the user asks, after showing them what will be saved; put in spec only what they said, and what no value holds in rules. When they ask to change something on a video that has a format, ask whether they mean this video or the format. The words and the dub never change. Free.',
    { projectId, action: z.enum(['read', 'use', 'take_off', 'keep', 'look', 'save', 'change', 'delete']).optional(), format: z.string().max(80).optional().describe('Its name or formatId.'),
      name: z.string().max(60).optional().describe('For save, or a new name for change.'), uses: z.string().max(300).optional().describe('For save and change: which videos the format is for, in the user\'s own words ("question and answer reels"). It is how the right one is found when no name is said.'), title: z.string().max(200).optional().describe('The title\'s words, from the user.'), sub: z.string().max(200).optional(),
      spec: formatSpec.optional(), rules: z.string().max(2000).optional(), fromProject: z.boolean().optional(),
      leaveOut: z.array(z.enum(['place', 'color', 'key', 'letters', 'caps', 'behind', 'motion', 'cues', 'title', 'fonts', 'fit', 'logo', 'fade', 'card', 'pace', 'look', 'music'])).optional(),
      filePath: z.string().optional().describe('Absolute path of the logo\'s picture, for save and change.'),
      cardPath: z.string().optional().describe('Absolute path of the end card\'s picture or video, for save and change.') });
  plain('dhvani_app_comp_sound', 'comp_sound', 'What is heard, to animate to',
    'The words that are said (the dub\'s, or the original\'s in a project with no dub), each with its second on the timeline, the music\'s beats, and how loud the music and the voice are each half second. ' +
      'textId: over that motion comp; else from and to (seconds; a minute from from when to is left out, ten minutes at most). ' +
      'For a layer that comes in on a word (cue) or moves with the beat or the voice (moves): dhvani_app_comp_presets {part: "sound"} says how. Changes nothing. Free.',
    { projectId, textId: z.string().optional(), from: secs, to: secs }, LOOK);
  plain('dhvani_app_say_it', 'say_it', 'Animate a text by saying it',
    'Makes or changes one text on the picture from a sentence, such as: "Inner Peace" drops in letter by letter, gold, stays 3 seconds. Words to show go in quotes. ' +
      'say with textId changes that text; without it a new one is made at at. quick (slower, faster, bigger, smaller) with textId needs no model. Otherwise it uses the AI model set in Dhvani.',
    { projectId, say: z.string().max(1000).optional(), textId: z.string().optional(), at: secs, quick: z.enum(['slower', 'faster', 'bigger', 'smaller']).optional() }, OUTSIDE);

  /* ---------- voices and words ---------- */

  const share = z.number().min(0).max(1).optional();
  reg('dhvani_app_voice_changer', 'Voice changer',
    'Changes the voice of dubbed lines while keeping how they were said, their place and length. action read {lines?, speaker?}: the lines, the ElevenLabs credits, the models and the effects; ' +
      'change {voices: {speaker: voice id}, lines?, speaker?, settings?}: spends those credits, so tell the user the number and ask first; effect {effect, lines?} (free); ' +
      `back {lines?} (the voice before); keep {lines?} (checked by ear, good). change and effect: ${FOLLOW} Its result says which lines were notChanged and why, which to listenTo, and the credits really spent.`,
    { projectId, action: z.enum(['read', 'change', 'effect', 'back', 'keep']).optional(), lines: z.array(z.number().int().min(1)).max(2000).optional(), speaker: z.string().optional(),
      voices: z.record(z.string(), z.string()).optional().describe('Voice ids from dhvani_voices, never names.'),
      effect: z.string().optional(),
      settings: z.object({
        model: z.string().optional().describe('An id from action read.'),
        similarity: share.describe('How close to the new voice.'),
        stability: share.describe('Higher is steadier.'),
        melody: share.describe('0 keeps the ups and downs of the reading, 1 takes the new voice\'s own.'),
        accent: z.enum(['', 'voice', 'indian', 'british', 'american', 'australian', 'canadian', 'scottish', 'nigerian', 'south_african']).optional().describe('"" the speaker\'s own, voice the new voice\'s.'),
        accentStrength: share, removeNoise: z.boolean().optional(), style: share, boost: z.boolean().optional(),
        seed: z.number().int().min(0).max(4294967295).optional().describe('The same seed gives about the same take.'),
      }).strict().optional().describe('The app\'s own when left out; accent and melody only for Voice Changer v2.') }, PAID,
    async (a) => {
      if (a.action !== 'change') return inApp('voice_changer', a);
      const { projectId: id, credits, lines, lastRun, userChanged, userChangedNote } = await inApp('voice_changer', { projectId: a.projectId, action: 'read', lines: a.lines, speaker: a.speaker });
      // The change before this one, when nobody asked how it went.
      if (lastRun) settle(id, lastRun.credits);
      return charged(credits, `changing the voice of ${lines.length} line(s)`, async (cost, entry) => {
        const started = await inApp('voice_changer', a);
        owe(started.projectId, entry);
        return { ...started, ...(userChanged && { userChanged, userChangedNote }), creditsCharged: cost, creditLimit: budgetState() };
      });
    });
  plain('dhvani_app_grammar', 'grammar', 'Check the grammar',
    'Checks the dub lines for grammar and spelling with the AI model set in Dhvani; it changes nothing. ' + FOLLOW + ' Show the user the fixes; send the ones they accept back as fixes: [{line, was, fixed}], ' +
      'which puts them in the script as one step to undo. A dubbed line then needs dhvani_app_retake_lines.',
    { projectId, lines: z.array(z.number().int().min(1)).optional(), fixes: z.array(z.object({ line: z.number().int().min(1), was: z.string(), fixed: z.string() })).optional() }, OUTSIDE);
  plain('dhvani_app_export_transcript', 'export_transcript', 'Save the original transcript',
    'Saves the original as it was transcribed, as text in paragraphs (txt) or as subtitles (srt), in folder (absolute) or Documents\\DHVANI. Never replaces a file. The dub\'s subtitles are dhvani_app_export_srt. Free.',
    { projectId, format: z.enum(['txt', 'srt']).optional(), folder: z.string().optional() });
  plain('dhvani_app_learned', 'learned', 'Learned from your scripts',
    'What the translation learned from the user\'s corrected scripts, by dub language (with projectId: in the translation style that project is written in). action read {language?}; check {projectId?} (what a project\'s script would teach); learn {projectId?} (only a script the user has finished); ' +
      'use {on}; forget {lineId}; word {word, say, accept} (settles a word waiting for a yes: the user decides). Free.',
    { projectId, action: z.enum(['read', 'check', 'learn', 'use', 'forget', 'word']).optional(), language: z.string().optional(), on: z.boolean().optional(), lineId: z.string().optional(), word: z.string().optional(), say: z.string().optional(), accept: z.boolean().optional() });

  /* ---------- outside the project ---------- */

  reg('dhvani_app_import_link', 'Dub from a link',
    'A YouTube or Google Drive link as a new project. action look {url}: its title, length and qualities (a Drive folder: its files). start {url, quality?}: downloads it (1080p when left out) and gives a jobId; ' +
      'status {jobId, waitSeconds?}; resume {jobId} after it was cut short; open {jobId, dubLanguage?, clickupTaskId?}: opens it in Dhvani (with clickupTaskId also tied to that ClickUp task, with its archive name and language); cancel {jobId}. ' +
      'Only links the user gave, to videos they may use. Drive files that are not shared openly cannot be read. Free.',
    { action: z.enum(['look', 'start', 'status', 'resume', 'open', 'cancel']), url: z.string().optional(), quality: z.string().optional(), jobId: z.string().optional(), waitSeconds: z.number().min(0).max(300).optional(), dubLanguage: z.string().optional(), clickupTaskId: z.string().optional() },
    OUTSIDE,
    async ({ action, url, quality, jobId, waitSeconds = 40, dubLanguage, clickupTaskId }) => {
      const post = (at, json = {}) => api(at, { method: 'POST', json });
      if (action === 'look' || action === 'start') {
        if (!url) throw new Error('Give url.');
        const info = await post('/link/info', { url });
        if (action === 'look' || info.kind === 'folder') {
          if (action === 'start') throw new Error('That is a folder: start one of its files (action look lists their links).');
          return info.kind === 'folder' ? info : { ...info, choices: info.choices.map(({ id, label, bytes }) => ({ quality: id, label, bytes })) };
        }
        const choice = qualityOf(info.choices, quality);
        const { id } = await post('/link/jobs', { url, format: choice.format, bytes: choice.bytes, title: info.title, ext: choice.ext });
        return { jobId: id, title: info.title, seconds: info.seconds, quality: choice.label, next: 'action status until state is done, then action open.' };
      }
      if (!jobId) throw new Error('Give jobId, from action start.');
      const at = `/link/jobs/${encodeURIComponent(jobId)}`;
      if (action === 'resume') await post(`${at}/resume`);
      if (action === 'cancel') {
        await api(at, { method: 'DELETE' });
        return { cancelled: true };
      }
      if (action === 'open') {
        const opened = await inApp('import_link', { jobId, dubLanguage, clickupTaskId });
        // The project has its own copy now.
        await api(at, { method: 'DELETE' }).catch(() => {});
        return opened;
      }
      const until = Date.now() + waitSeconds * 1000;
      let state = await api(at);
      while (action === 'status' && state.state === 'running' && Date.now() < until) {
        await sleep(1500);
        state = await api(at);
      }
      return state;
    });
  plain('dhvani_app_clickup', 'clickup', 'ClickUp tasks',
    'The team\'s dubbing tasks in ClickUp, through the connection the user made in Dhvani. Reading: tasks {find?, language?, status?, fresh?}, task {taskId}, comments, time. link {projectId, taskId}: ties a project to a task, in Dhvani only. ' +
      'Writing, seen by the whole team, so show the user the exact words and ask first each time: log {text, status?}, comment {text}, field {fieldId, value}, timer {timer: start|stop}. ' +
      'taskId may be left out for a project that came from a task. To open a task\'s video: dhvani_app_import_link with its video link and clickupTaskId.',
    { projectId, action: z.enum(['tasks', 'task', 'comments', 'time', 'link', 'log', 'comment', 'field', 'timer']).optional(), taskId: z.string().optional(), find: z.string().optional(), language: z.string().optional(), status: z.string().optional(), fresh: z.boolean().optional(),
      text: z.string().max(5000).optional(), fieldId: z.string().optional(), value: z.string().optional(), timer: z.enum(['start', 'stop']).optional() }, OUTSIDE);
  plain('dhvani_app_archive', 'archive', 'The archive',
    'Names and files a finished dub the way the team\'s archive wants. action read: whether it is on, its category and fields, the folder, each file\'s name and whether it is there, and the categories. ' +
      'set {on?, category?, fields?, root? (absolute folder)}. save {roles: [voice, subtitles, script, project], replace?}: writes those files there; a file already there is left alone unless replace is true, ' +
      `which needs the user's yes. save: ${FOLLOW} Free.`,
    { projectId, action: z.enum(['read', 'set', 'save']).optional(), on: z.boolean().optional(), category: z.string().optional(), fields: z.record(z.string(), z.string()).optional(), root: z.string().optional(),
      roles: z.array(z.enum(['voice', 'subtitles', 'script', 'project'])).optional(), replace: z.boolean().optional() });
  plain('dhvani_app_rename_project', 'rename_project', 'Rename a project',
    'Gives a project another name in Your projects. Its files keep theirs. Dhvani has no tool to delete a project: the user does that in the app. Free.',
    { projectId, name: z.string().min(1).max(200) });
}
