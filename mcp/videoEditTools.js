/*
 * Video edit and Edit timing for AI apps, inside the open Dhvani window:
 * clips and the Media bin, V1's Blade cuts, video tracks, the lead-in, Looks,
 * generated clips, the Screen page, dub lines, levels, captions, saved
 * caption looks, markers, frames to look at, the DaVinci export and a smaller video. Each call
 * is one step the user can undo in Dhvani (dhvani_app_undo too).
 */

import { z } from 'zod';
import { VIDEO_EFFECT_HELP, withMade } from './compTools.js';

export function registerVideoEditTools(server, { tool, text, inApp, api, FREE, CHANGE }) {
  const projectId = z.string().optional().describe('Leave out for the open project.');
  const reg = (name, title, description, inputSchema, annotations, call) =>
    server.registerTool(name, { title, description, inputSchema, annotations }, tool(async (args) => text(await call(args))));

  reg(
    'dhvani_app_clips',
    'Video clips on the timeline',
    'Reads or changes the clips on V2, V3… and other files on V1 (track 1: over the video there, whose sound and dub play on, or in an empty stretch of it) in Video edit, as its own buttons do (their own sound follows them). Without change: the clips (id, file, track, ' +
      'start, end, from, speed…), the Media bin, V1\'s pieces and cuts, and the video tracks. change.op is one of: move {clipId, start?, track?}, ' +
      'trim {clipId, edge: start|end, at}, split {clipId, at}, join {clipId} (with the touching piece after it), speed {clipId, speed 0.25-4}, ' +
      'freeze {clipId, at} (a 2 s freeze frame there), delete {clipId, ripple?}, set {clipId, fadeIn?, fadeOut?, blend?: normal|screen|multiply|overlay|add, ' +
      'stabilise?, ownColor? (a logo keeps its colour under a picture look), detached? (its sound no longer follows), blur?, box? {w,h} for a blur box, mask? {shape: ellipse|rect, x, y, w, h (shares of the clip\'s ' +
      'picture), feather 0-0.5, invert?} or null, masks? (drawn masks, any number, all of them in place of those it had, null off: [{id? (one it has: what is left out stays), ' +
      'shape: ellipse|rect with x, y, w, h, or points [[x, y]…], or path {v, i, o} with bezier arms or {k: [{t, v, e}]} keyframes, shares of the clip\'s picture; mode: add|subtract|intersect|difference|none, ' +
      'feather, expansion (px of a 1080 picture) and opacity 0-100, each a number or {k: [{t, v}]}, inverted?}]), transform? {zoom, x, y, rotation, tiltX, tiltY (3D tilt, degrees -80..80)}, crop? {left,right,top,bottom}, ' +
      'keys? {zoom|x|y|rotation|tiltX|tiltY|opacity|crop…: [{t, v, e}]} (seconds from where its file\'s start would be), ' +
      'ramp? [{t (seconds into the clip), v (speed 0.1-8)}] (speed ramp; its sound goes silent), chroma? {color (#00ff00 green screen), strength 0-1, spill 0-1}, ' +
      'glitch? {amount 0-1, every (seconds), seed}, motionBlur? 0-1 (null takes any of these off), effects? (Motion\'s and your own, on its picture: below), shake? {kind: handheld|walk|earthquake|impact, strength 0-2, from?, to?} ' +
      '(camera shake as keyframes), split? {slot: top|bottom|left|right|top3|middle3|bottom3|topLeft|topRight|bottomLeft|bottomRight, clipAspect, frameAspect} ' +
      '(fills that part of the frame: split screen)}, stickMask {clipId, maskId, stick {x, y, w, h (the box round a thing in that clip, shares of the frame), at (second), size?, turn?, smooth?, flat?}} ' +
      '(the mask goes with the thing, frame by frame). Transitions: dhvani_app_edit_video_timeline. ' + VIDEO_EFFECT_HELP + ' Free.',
    { projectId, change: z.record(z.string(), z.any()).optional() },
    CHANGE,
    async (a) => inApp('clips', a.change ? { ...a, change: await withMade(a.change, inApp) } : a)
  );
  server.registerTool(
    'dhvani_app_frames',
    {
      title: 'See the open project\'s picture',
      description:
        'Shows frames of the project as its MP4 will have them, drawn by the MP4\'s own maker: V1 and its effects, clips, transitions, looks, texts, motion comps and captions. ' +
        'Look after every change to the picture and before saying it is done; no MP4 has to be exported first. times: up to 8 moments in seconds of the timeline. ' +
        'For an animation ask for its start, a few moments on the way (0.1-0.2 s apart) and its end; for a transition, just before, on and after the cut. ' +
        'Check that no letter, matra or conjunct is cut or shown as a box, that nothing covers a face or a caption, and that it reads against the picture. ' +
        'With each frame: the caption, texts, comps and clips on screen then, by the ids the other tools take. Stabilise is not in these pictures. ' +
        'The first look at a large video takes longer. Free; changes nothing (Video edit opens in Dhvani).',
      inputSchema: {
        projectId,
        times: z.array(z.number().min(0)).min(1).max(8),
        size: z.enum(['normal', 'large']).optional().describe('normal: 1024 px on the long side. large: 1568, for small letters.'),
      },
      annotations: FREE,
    },
    tool(async (args) => {
      const { frames, ...rest } = await inApp('frames', args);
      const answer = text({
        ...rest,
        ...(rest.leadIn && { leadInNote: `The MP4 starts with ${rest.leadIn} s of black, so each moment comes that much later there.` }),
      });
      for (const { jpeg, ...about } of frames) answer.content.push(...text(about).content, { type: 'image', mimeType: 'image/jpeg', data: jpeg });
      return answer;
    })
  );
  reg(
    'dhvani_app_add_clip',
    'Put a clip on the timeline',
    'Audio files go on a new track in a synced project; several sounds, or pickup lines, go side by side on one track with dhvani_app_track_clips. Puts a video, a picture (logo, still) or a made clip on a video track over the main video, from start seconds on the dub\'s clock: filePath (a file), ' +
      'mediaId (from the Media bin), or still "solid" (a colour, color #rrggbb) / "blur" (a blur box). track 1 is V1 (it covers the video there, or fills an empty stretch), 2 is V2 (the first free one above it is used when ' +
      'it is taken). from and length select part of a video or audio file; seconds sets how long a picture shows (5 by default). A video\'s own sound goes on a track of its own. Free.',
    {
      projectId,
      start: z.number().min(0),
      filePath: z.string().optional().describe('Absolute path of a video, audio file or picture.'),
      mediaId: z.string().optional(),
      still: z.enum(['solid', 'blur']).optional(),
      color: z.string().optional(),
      track: z.number().int().min(1).optional(),
      from: z.number().min(0).optional(),
      length: z.number().positive().optional(),
      seconds: z.number().positive().optional(),
    },
    CHANGE,
    (a) => inApp('add_clip', a)
  );
  reg(
    'dhvani_app_add_media',
    'Bring a file into the Media bin',
    'Brings a video, sound or picture into Video edit\'s Media bin (not onto the timeline): dhvani_app_add_clip with its mediaId puts it there. Free.',
    { projectId, filePath: z.string().describe('Absolute path of the file.') },
    CHANGE,
    (a) => inApp('add_media', a)
  );
  reg(
    'dhvani_app_v1_cut',
    'Cut the main video (V1)',
    'The Blade on V1, the main video: split cuts it at "at"; remove leaves the piece at "at" out of the MP4 and DaVinci (the dub, captions and clips keep ' +
      'their times; the exports close the gap); restore puts it back; join takes away the cut at "at". Returns V1\'s pieces. Free.',
    { projectId, action: z.enum(['split', 'remove', 'restore', 'join']), at: z.number().min(0) },
    CHANGE,
    (a) => inApp('v1_cut', a)
  );
  reg(
    'dhvani_app_video_tracks',
    'Video tracks',
    'Changes Video edit\'s video tracks: change {hide: [track numbers], show, lock, unlock, v1Off (true: V1\'s picture off, black under the clips; its sound and ' +
      'the dub stay), names {"2": "Logos"}, count (lanes shown)}. A hidden track is not in the MP4 or Resolve; a locked one cannot be changed. Free.',
    { projectId, change: z.record(z.string(), z.any()) },
    CHANGE,
    (a) => inApp('video_tracks', a)
  );
  reg(
    'dhvani_app_cut_effects',
    'Effects on the video\'s own cuts',
    'Transitions on V1\'s cuts, where two shots of the one video meet (clips on V2 and up use dhvani_app_edit_video_timeline insert.transition instead). ' +
      'kind: whip (smeared sideways like a fast pan), zoomBlur (rushes in big and soft), lightLeak (warm burst of light), flash (white), dip (to black); ' +
      'smooth (Smooth Cut: hides a jump cut by blending the picture across it). Or transition: the name of one drawn from both pictures (Cube, Ripple, Swirl, Blocks, Burn, Ink, Broken glass, Stretch push, and those made with dhvani_app_effects; read lists them with their settings), with p {setting: value}; 0.8 s is usual. They are strongest on the cut, gone seconds/2 either side (0.1-3, default 0.5). action read (the effects, V1\'s cuts and the kinds), set {at, kind or null ' +
      'to take it off, or transition and p, seconds?} (any time, cut or not), all {kind or transition, seconds?} (on every V1 cut). Free.',
    { projectId, action: z.enum(['read', 'set', 'all']).optional(), at: z.number().min(0).optional(), kind: z.string().nullable().optional(), transition: z.string().max(80).optional(), p: z.record(z.string(), z.any()).optional(), seconds: z.number().min(0.1).max(3).optional() },
    CHANGE,
    (a) => inApp('cut_effects', a)
  );
  reg(
    'dhvani_app_new_project',
    'Start an empty project',
    'Starts a new project from nothing, with no video or sound file: an empty picture of one colour, open in Video edit with nothing to transcribe or dub. ' +
      'For an animation, a title, a chart or a film of clips that stands on its own. shape: 16:9 (1920×1080, the first), 9:16, 1:1 or 4:5; or width and height in px. ' +
      'seconds: how long it is (10; 600 at most): give what the whole animation takes, as the MP4 is this long (longer only where a clip or sound runs on past it). Then dhvani_app_add_comp and dhvani_app_add_clip. ' +
      'To make an animation, read dhvani_app_comp_presets {guide: true} first. Free.',
    {
      name: z.string().max(60).optional().describe('The project\'s name, and the MP4\'s.'),
      shape: z.enum(['16:9', '9:16', '1:1', '4:5']).optional(),
      width: z.number().int().min(128).max(3840).optional(),
      height: z.number().int().min(128).max(3840).optional(),
      seconds: z.number().min(1).max(600).optional(),
      fps: z.number().min(12).max(60).optional().describe('30 when left out.'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('The empty picture\'s colour, #rrggbb; black when left out.'),
    },
    CHANGE,
    (a) => inApp('new_project', a)
  );
  reg(
    'dhvani_app_edit_only',
    'Edit a video with no dub',
    'Turns a video project with no transcript and no dub into Edit only: Video edit opens on the Dub step with the video\'s own sound, and texts, clips, ' +
      'transitions, looks and dhvani_app_export_video all work, with nothing transcribed or voiced. Transcribing and dubbing later still work. Free.',
    { projectId },
    CHANGE,
    (a) => inApp('edit_only', a)
  );
  reg(
    'dhvani_app_lead_in',
    'Lead-in or cut the start',
    'leadIn: seconds of black and silence before everything (the dub, video and captions all start that much later, in the MP4 and DaVinci). ' +
      'cutStart: instead cut that many seconds off the video\'s start. One or the other; leadIn 0 takes the lead-in away. Free.',
    { projectId, leadIn: z.number().min(0).optional(), cutStart: z.number().min(0).optional() },
    CHANGE,
    (a) => inApp('lead_in', a)
  );
  reg(
    'dhvani_app_looks',
    'Colour looks',
    'Colour grades over stretches of the video (shown in Video edit and the MP4). Without change: the looks and the ones on offer (warm, cool, tealOrange, golden, ' +
      'vivid, faded, mono, sepia, night, grade). change: {action: add, look, start, end?, strength 0-1?, grade?, only?, fx?, noise?} | {action: edit, id, look?, start?, end?, strength?, grade?, only?, fx?, noise?} ' +
      '| {action: remove, id}. grade (look "grade" only): lift/gamma/gain/offset {master, color}, contrast 0-2, saturation 0-2, hue -180..180, temperature and tint -100..100; camera (filmed in log: applelog, slog3, vlog, clog2, clog3, logc3, logc4, bmdfilm5, dlog, flog, flog2, nlog, log3g10), log {shadow, mid, high, offset: {master -1..1, color}, low, top} (each part by itself), ' +
      'hdr {zones: {black, dark, shadow, light, highlight, specular: {exposure (stops), color, sat 0-2, range (stops from mid-grey), fall 0-1}}, global: {exposure, color, sat}}, ' +
      'mix (RGB Mixer) {rows: [red out of r, g, b, then green\'s three, then blue\'s; -2..2], mono (a grey picture of the first row), keepLight}, pull [{from: "#rrggbb", to: "#rrggbb"}] (Color Warper: that colour of the picture brought to another, the rest left alone; warp: null takes all of it off). ' +
      'graph (add, or edit; null takes it off): nodes {nodes: [{id, kind: node|parallel|layer, look, grade, strength, name?, off?, pick? {hue, range 1-180, sat [from, to], light [from, to], soft, invert} (only that colour), window? {x, y, w, h (shares of the picture), shape: oval, soft 0-1, outside}}], ' +
      'links: [{from, to}]} from "in" to "out"; a mixer (parallel adds up, layer lays over) takes several links. edit with node: an id changes that node\'s look and grade. ' +
      'only: person or background (the look touches only the person, or only what is behind them; null is all of it). fx, each 0-1: {sharpen, vignette, grain, grainSize, halation, halationSpread, bloom, bloomSpread, blur (behind the person)}: halation is a red glow round lamps as on film, bloom a soft one. ' +
      'noise: {time, space, colour (each 0-1), frames: 5|9} takes a camera\'s noise off V1: time over the frames beside (best where the camera stands still, start at 0.5), space in the picture (makes the MP4 slower), colour its specks; null takes it off. Free.',
    { projectId, change: z.record(z.string(), z.any()).optional() },
    CHANGE,
    (a) => inApp('looks', a)
  );
  reg(
    'dhvani_app_generate_clip',
    'Make a clip with an image or video model',
    'Makes a picture or a short video from a prompt with the image/video model set in Dhvani\'s API settings (or model: another the gateway lists, ' +
      'see dhvani_app_generation_models), and puts it on a video track at start. ' +
      'It may cost on that model\'s account: ask the user first. Returns at once; follow dhvani_app_project_status until task.state is done.',
    { projectId, prompt: z.string(), kind: z.enum(['image', 'video']).optional(), model: z.string().optional(), start: z.number().min(0), seconds: z.number().min(0.5).max(30).optional(), track: z.number().int().min(2).optional() },
    { ...CHANGE, openWorldHint: true },
    (a) => inApp('generate_clip', a)
  );
  reg(
    'dhvani_app_generation_models',
    'Image and video models on offer',
    'The models the image (profile image) or video (profile video) gateway in Dhvani\'s API settings lists, and the one saved there. ' +
      'Pass one as model to dhvani_app_generate_clip to make that clip with it. Free.',
    { profile: z.enum(['image', 'video']).optional() },
    { ...FREE, openWorldHint: true },
    (a) => api(`/media-generation/models?profile=${a.profile === 'video' ? 'video' : 'image'}`)
  );
  reg(
    'dhvani_app_screen_text',
    'Words burned into the video',
    'The Screen page\'s finds (words seen in the video) and their replacements. action find reads the picture and finds them (returns at once; follow ' +
      'dhvani_app_project_status until task.state is done; it may use the AI models set in Dhvani); read lists them; set {findId, replace (the new words) or skip true/false}; apply {findIds?} puts the replacements over the video as texts, ' +
      'hiding the old words with a band of the colour behind them. Free.',
    { projectId, action: z.enum(['read', 'find', 'set', 'apply']).optional(), findId: z.string().optional(), replace: z.string().optional(), skip: z.boolean().optional(), findIds: z.array(z.string()).optional() },
    CHANGE,
    (a) => inApp('screen_text', a)
  );
  reg(
    'dhvani_app_copy_animation',
    'Copy a text animation from a reference',
    'Copies how a text comes in on a reference video (a video in the Media bin, brought in with dhvani_app_add_media) or on this video, onto your ' +
      'own texts, as Video edit\'s Copy animation does. action look {ref?: the reference file name, or leave out for this video; watch?: true by ' +
      'default} finds the texts in that video and watches each one come in, frame by frame (it reads the picture in Video edit; returns at once, follow ' +
      'dhvani_app_project_status until task.state is done). action list {ref?} gives each text found (id, words, when, box) and the animations most like ' +
      'it (key, name, score 0-100; kind exact = its own motion copied as keyframes). action copy {ref?, lang, items: [{findId, text, match?}], at?, hide?} ' +
      'puts each one on a lane of its own language with your words, moving as the reference does: match is a key from list (left out: its own exact ' +
      'motion, else the best match); at "same" (default) keeps the reference\'s times, a number starts the first there and keeps the spacing; hide covers ' +
      'the old words (this video only). The words are never translated here: give them. Copying the same text again in the same language updates it. ' +
      'One undo step. Free.',
    {
      projectId,
      action: z.enum(['look', 'list', 'copy']).optional(),
      ref: z.string().optional().describe('The reference video\'s file name (or key from list); leave out for this video.'),
      watch: z.boolean().optional(),
      lang: z.string().optional().describe('The language the words are in: the lane they go on.'),
      items: z.array(z.object({ findId: z.string(), text: z.string(), match: z.string().optional() })).optional(),
      at: z.union([z.literal('same'), z.number().min(0)]).optional(),
      hide: z.boolean().optional(),
    },
    CHANGE,
    (a) => inApp('copy_animation', a)
  );
  reg(
    'dhvani_app_dub_lines',
    'Dub lines in Audio edit',
    'Reads or changes where dub lines play, as Audio edit does. Without change: each line\'s pieces (start, end, rate, gainDb, fades, muted), the audio tracks ' +
      'and speaker levels (from: first line, 200 at a time). change.op: move {line, to | by}, split {line, at}, trim {line, edge: start|end, at}, ' +
      'set {line, gainDb -24..12?, fadeIn?, fadeOut?, rate 0.7-1.3?, muted?}, remove {line}, reset {line} (back to as Sync placed it), useOriginal {line} ' +
      '(the original voice plays there instead), useDub {line}. Clips on the sound tracks: dhvani_app_track_clips. The words never change. The dub is made again after each change. Free.',
    { projectId, from: z.number().int().min(1).optional(), change: z.record(z.string(), z.any()).optional() },
    CHANGE,
    (a) => inApp('dub_lines', a)
  );
  reg(
    'dhvani_app_track_clips',
    'Clips on the sound tracks',
    'The sound tracks under the dub in Audio edit (A2, A3…: pickups, music, effects). Without add or changes: the tracks and their clips (clipId, file, start, end, fileFrom, fileTo, ' +
      'rate, gainDb, fades, muted), 200 a track; trackId, from and to keep to a part of it. ' +
      'add [{filePath, start, from?, length?, gainDb?}] lays files on one track, each a clip of its own the user can move: on trackId, or on the track called trackName (made when there is none). ' +
      'Lay pickup lines this way, one file a line at its own start; never join them into one long file with silence between, which nobody can edit line by line. ' +
      'changes [{op, …}], up to 200 done in order as one step to undo, none of them if one cannot be done: move {clipId, to | by, trackId?}, trim {clipId, edge: start|end, at}, split {clipId, at}, ' +
      'splitAtPauses {clipId, minPause? (seconds, 0.6), keepSilence?} (a long file becomes a clip for each stretch of sound, each where it was; the silence goes unless kept), ' +
      'fitMusic {clipId, seconds | until (where it should end), version? (2, 3… join it elsewhere)} (a song made that long on its beats, with its own beginning and end; nothing is stretched), ' +
      'set {clipId, gainDb -24..12?, fadeIn?, fadeOut?, rate 0.7-1.3?, muted?}, remove {clipId}, renameTrack {trackId, name}, removeTrack {trackId} (with its clips). ' +
      'Times are seconds of the timeline. It says where clips play over each other. A clip here has no line of the script: a line itself is voiced again with dhvani_app_retake_lines. Free.',
    {
      projectId,
      trackId: z.string().optional().describe('A track\'s id or name.'),
      trackName: z.string().max(60).optional().describe('For add: the track to lay them on, made when there is none of that name.'),
      from: z.number().min(0).optional(),
      to: z.number().min(0).optional(),
      add: z
        .array(
          z.object({
            filePath: z.string().describe('Absolute path of an audio file.'),
            start: z.number().min(0),
            from: z.number().min(0).optional(),
            length: z.number().positive().optional(),
            gainDb: z.number().optional(),
          })
        )
        .min(1)
        .max(200)
        .optional(),
      changes: z.array(z.object({ op: z.string() }).passthrough()).min(1).max(200).optional(),
    },
    CHANGE,
    (a) => inApp('track_clips', a)
  );
  reg(
    'dhvani_app_audio_levels',
    'Track and speaker levels',
    'Sets a level: speaker + gainDb (that speaker\'s dub, -24 to 12 dB; the dub is made again), or trackId (an id or name from dhvani_app_dub_lines) + gainDb ' +
      '(music, sound and clip tracks), or trackId + muted (a video clip\'s own sound only). Free.',
    { projectId, speaker: z.string().optional(), trackId: z.string().optional(), gainDb: z.number().optional(), muted: z.boolean().optional() },
    CHANGE,
    (a) => inApp('audio_levels', a)
  );
  reg(
    'dhvani_app_captions',
    'Captions in Video edit',
    'action read lists the captions (index, start, end, text). cut {texts, from?, to?}: the captions (or from..to of them) cut again into these phrases, one caption each; the words must stay the very same and in order (punctuation may differ), ' +
      'and each is timed on the dub\'s own words: the way to make every caption a phrase with a meaning of its own. join {index, to?}: that one and the next (or up to `to`) as one; split {index, words}: two, the first with that many words. ' +
      'look {indexes | spans: [{from, to}] in seconds, look: {place: bottom|middle|top, margin (% from that edge, 0-40), offsetX, size, font, color…} | null}: a place and look for these captions only, over the style for all ' +
      '(null takes it off): for two people one over the other, give dhvani_app_shots\' splitScreen and captionLook; trim true (with spans) ends each caption there, and those beside, with its shot, so none shows over a change of picture. ' +
      'move {index, by}, trim {index, edge: start|end, at} (lands on the dub\'s word edges; exact true: right there, as at a shot change), ' +
      'text {index, text} (other words), reset (back to the automatic cuts: every cut and look made here is lost; the size of those is dhvani_app_export_srt\'s). ' +
      'The numbers move after cut, join and split. Only the captions change, not the dub. linked true/false: whether captions move with their dub lines (Link). Free.',
    {
      projectId,
      action: z.enum(['read', 'cut', 'join', 'split', 'look', 'move', 'trim', 'text', 'reset']).optional(),
      index: z.number().int().min(1).optional(),
      texts: z.array(z.string().max(400)).min(1).max(3000).optional(),
      from: z.number().int().min(1).optional(),
      to: z.number().int().min(1).optional(),
      words: z.number().int().min(1).optional(),
      indexes: z.array(z.number().int().min(1)).min(1).optional(),
      spans: z.array(z.object({ from: z.number().min(0), to: z.number().min(0) })).min(1).optional(),
      look: z.record(z.string(), z.any()).nullable().optional(),
      trim: z.boolean().optional(),
      by: z.number().optional(),
      edge: z.enum(['start', 'end']).optional(),
      at: z.number().min(0).optional(),
      exact: z.boolean().optional(),
      text: z.string().optional(),
      linked: z.boolean().optional(),
    },
    CHANGE,
    (a) => inApp('captions', a)
  );
  reg(
    'dhvani_app_caption_looks',
    'Saved caption looks',
    'action list: the caption looks saved on this computer and the built-in ones; save {name}: keep the project\'s caption look under a name; ' +
      'apply {name}: give the project that look. Free.',
    { projectId, action: z.enum(['list', 'save', 'apply']).optional(), name: z.string().optional() },
    CHANGE,
    (a) => inApp('caption_looks', a)
  );
  reg(
    'dhvani_app_markers',
    'Timeline markers',
    'The editor\'s notes on the timeline (nothing renders or exports them except DaVinci\'s markers). Without change: the markers. change: {add: {time, note?}} ' +
      '| {id, note} | {id, remove: true}. Free.',
    { projectId, change: z.record(z.string(), z.any()).optional() },
    CHANGE,
    (a) => inApp('markers', a)
  );
  reg(
    'dhvani_app_export_davinci',
    'Export for DaVinci Resolve',
    'Exports the project for DaVinci Resolve as its DaVinci window does with its saved settings: an FCPXML timeline, the video, the dub (and stems), ' +
      'the clips and the subtitles, into folder (or the project\'s DaVinci folder). Returns at once; follow dhvani_app_project_status until task.state is done. Free.',
    { projectId, folder: z.string().optional().describe('Absolute folder; leave out for the default.') },
    CHANGE,
    (a) => inApp('export_davinci', a)
  );
  reg(
    'dhvani_app_make_smaller',
    'Make the project\'s video smaller',
    'Makes a smaller copy (720, 480 or 360 lines high) of the project\'s video on this computer and uses it in place of the big one, for a lighter project. ' +
      'Runs in the background; dhvani_app_project_status shows smallerVideo. Free.',
    { projectId, height: z.union([z.literal(720), z.literal(480), z.literal(360)]).optional() },
    CHANGE,
    (a) => inApp('make_smaller', a)
  );
  void FREE;
}
