import { spawnVideo, videoRuntime } from './videoRuntime.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const file = z.string().min(1).describe('Absolute local media file path');
const sec = z.number().nonnegative();
const unit = z.number().min(0).max(1);
const gain = z.number().min(-90).max(18);
const time = { start: sec, end: sec };
const pose = { zoom: z.number().min(1).max(8).optional(), x: unit.optional(), y: unit.optional() };
const shot = z.object({
  file, from: sec.optional(), to: sec.optional(), speed: z.number().min(.25).max(4).optional(),
  crop: z.object({x:unit,y:unit,width:unit.positive(),height:unit.positive()}).strict().optional(),
  ...pose, keys: z.array(z.object({ at: sec, ...pose }).strict()).max(32).optional(),
  transition: z.enum(['fade','wipeleft','wiperight','slideleft','slideright','circleopen','fadeblack','fadewhite']).optional(),
  overlap: z.number().min(.05).max(5).optional(), gainDb: gain.optional(), mute: z.boolean().optional()
}).strict();
const track = { file, start: sec, from: sec.optional(), duration: sec.positive().optional() };
const cue = z.object({ ...time, text: z.string().min(1).max(2000), speaker: z.string().nullable().optional(),
  position: z.enum(['auto','top','bottom','middle']).optional(), title: z.boolean().optional(),
  wordStarts: z.array(sec).optional() }).strict();
const even = z.number().int().min(128).max(4096).multipleOf(2);
const edit = {
  clips: z.array(shot).min(1).max(100).describe('Ordered kept ranges in source seconds. Repeat file to split or ripple delete. Transition on incoming clip. Keys in local playback seconds, x/y normalized crop anchors.'),
  layers: z.array(z.object({ ...track, x: unit, y: unit, width: unit.min(.01), opacity: unit.optional() }).strict()).max(32).optional(),
  music: z.array(z.object({ ...track, gainDb: gain.optional(), fade: sec.optional(), loop: z.boolean().optional() }).strict()).max(16).optional(),
  dialogueShiftMs: z.number().int().min(-2000).max(2000).optional().describe('Shift dialogue before music. Negative advances, positive delays. Edge samples are trimmed or padded with silence.'),
  autoDialogue:z.boolean().optional().describe('Automatically fit the timed dialogue stem to visible speech before mixing. Default on. Disable for already aligned or mixed audio.'),
  maxSpeedPercent:z.union([z.literal(100),z.literal(105),z.literal(110)]).optional(),
  allowVoiceTrim: z.boolean().optional(), voiceFile: file.optional().describe('Replace assembled audio with a timed dialogue stem'),
  duck: z.boolean().optional(), denoise: z.boolean().optional(), lufs: z.number().min(-30).max(-10).optional(),
  captions: z.array(cue).max(5000).optional(), projectId: z.string().optional().describe('Append project transcript only when its timestamps match the edited timeline'),
  language: z.enum(['original','dub']).optional(), font: z.string().regex(/^[\p{L}\p{N} _-]+$/u).max(80).optional(),
  highlight: z.boolean().optional(), safeMargin: unit.min(.03).max(.2).optional(),
  preset: z.enum(['source','youtube','reels','square']).optional(), width: even.optional(), height: even.optional(),
  fps: z.number().int().min(12).max(60).optional(), bitrateKbps: z.number().int().min(250).max(100000).optional(),
  codec: z.enum(['h264','hevc']).optional(), preview: z.boolean().optional(),
  folder: z.string().optional(), name: z.string().regex(/^[\p{L}\p{N} _-]{1,80}$/u).optional(),
};
const jobs = new Map();
let api = null;

// Desktop builds download the video tools on first use; the app does the download.
async function needTools() {
  const runtime = videoRuntime();
  if (!runtime.managed || runtime.ready) return;
  const status = await api('/video-tools/install', { method: 'POST' });
  if (status.state === 'ready' || status.state === 'unmanaged') return;
  const mb = Math.round((status.size || 0) / 1e6);
  if (status.state === 'failed') throw Error('The video tools download failed: ' + status.error + ' Call this tool again to retry.');
  throw Error(`Dhvani is downloading its video tools, once (${mb} MB, ${Math.round((status.progress || 0) * 100)}% done` +
    `${status.state === 'installing' ? ', setting up' : ''}). Call this tool again in a minute.`);
}

async function launch(mode, args) {
  await needTools();
  const id = randomUUID();
  const proc = spawnVideo(mode);
  let output = '', err = '';
  const result = new Promise((resolve,reject) => {
    proc.stdout.setEncoding('utf8').on('data', chunk => output += chunk);
    proc.stderr.setEncoding('utf8').on('data', chunk => err = (err+chunk).slice(-3000));
    proc.stdin.on('error',()=>{});
    proc.on('error',reject);
    proc.on('close',code=>{
      if (code) return reject(new Error(err || 'Video worker exited '+code));
      try { resolve(JSON.parse(output)); } catch(e) { reject(e); }
    });
    proc.stdin.end(JSON.stringify(args));
  });
  const job = {id,state:'running',plan:mode==='render'?args:null};
  job.done = result.then(data=>Object.assign(job,{state:'done',data}),e=>Object.assign(job,{state:'failed',error:e.message}));
  jobs.set(id,job);
  for (const [key,value] of jobs) if (jobs.size>40 && value.state!=='running') jobs.delete(key);
  return job;
}
async function read(job,seconds,text) {
  if (!job) throw Error('Unknown or expired video job');
  let timer;
  await Promise.race([job.done,new Promise(r=>timer=setTimeout(r,seconds*1000))]);
  clearTimeout(timer);
  const {id,state,error,data} = job;
  if (error) throw Error(error);
  const { frames=[], ...report } = data || {};
  const answer = text({id,state,...report});
  for (const f of frames) answer.content.push(...text(f.info).content,{type:'image',mimeType:'image/jpeg',data:f.jpeg});
  return answer;
}

export function registerVideo(server,tool,text,allLines,inApp,callApi) {
  api = callApi;
  function add(key,description,inputSchema,fn,readOnlyHint=true) {
    server.registerTool('dhvani_video_'+key,{description:description+' If running, call dhvani_video_status with id.',
      inputSchema,annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false}},tool(fn));
  }
  const projectId = z.string().optional();
  const transform = {zoom:z.number().min(.05).max(8), x:z.number().min(-2).max(2),
    y:z.number().min(-2).max(2), rotation:z.number().min(-360).max(360)};
  const keys = z.object(Object.fromEntries(Object.entries(transform).map(([k,v])=>
    [k,z.array(z.object({t:sec,v})).max(200).optional()]))).strict().nullable().optional();
  const change=z.object({
    trim:z.object(time).nullable().optional(),
    frame:z.object({ratio:z.enum(['source','9:16','1:1','4:5']),x:unit,y:unit,
      keys:z.array(z.object({t:sec,x:unit,y:unit})).max(200)}).partial().strict().nullable().optional(),
    mix:z.object({tracks:z.boolean(),original:z.boolean(),originalDb:z.number().min(-40).max(0),
      duck:z.boolean(),duckDb:z.number().min(-24).max(-3)}).partial().strict().nullable().optional(),
    transform:z.object({...transform,keys}).partial().strict().nullable().optional(),
    insert:z.object({id:z.string(),transform:z.object(transform).partial().strict().optional(),opacity:unit.optional(),
      crop:z.object({left:unit.max(.45),right:unit.max(.45),top:unit.max(.45),bottom:unit.max(.45)}).partial().strict().optional(),
      keys,transition:z.enum(['dissolve','black','white','wipeLeft','wipeRight','wipeUp','wipeDown','slideLeft','slideRight','slideUp','slideDown','iris','whipLeft','whipRight','zoomBlur','lightLeak','made']).nullable().optional(),
      made:z.string().max(80).optional(),p:z.record(z.string(),z.any()).optional(),
      seconds:z.number().min(.05).max(5).optional()}).strict().optional()
  }).strict();
  server.registerTool('dhvani_app_video_timeline',{
    description:'Read native project trim, frame, mix, transform, inserts and looks. Times use the dub clock.',
    inputSchema:{projectId},annotations:{readOnlyHint:true,openWorldHint:false}
  },tool(async args=>text(await inApp('video_timeline',args))));
  server.registerTool('dhvani_app_edit_video_timeline',{
    description:'Edit native Video edit settings as one undo step. Null resets a section. Trim keeps at least 1s. Keys replace the key set, t in seconds. Insert transitions need adjacent touching clips on one track; transition "made" with made (the name of one drawn from both pictures: dhvani_app_cut_effects read lists them) and p {setting: value}. Use dhvani_app_undo with returned undoKey.',
    inputSchema:{projectId,change},annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}
  },tool(async args=>text(await inApp('edit_video_timeline',args))));
  add('frames','View JPEG frames, face boxes and optional project speaker labels at exact seconds. Use to review composition, text and cuts.',
    {file,times:z.array(sec).min(1).max(10),projectId:z.string().optional()},async a=>{
      if(a.projectId) a.lines=await allLines(a.projectId);
      return read(await launch('frames',a),12,text);
    });
  add('align_dub','Fit a timed translated dialogue stem to visible mouth motion. Both files use the same time origin. Returns a new mono WAV and dialogue-only MP4. Check the result manually. No face synthesis or translation.',
    {file,voiceFile:file,start:sec.optional(),duration:z.number().min(4).max(180).optional(),
      maxSpeedPercent:z.union([z.literal(100),z.literal(105),z.literal(110)]).optional().describe('100 for pause-only, 105 or 110 (default and hard maximum). First use pauses, then the lowest fitting speed per phrase. Read dialogues for each result.'),
      maxShiftMs:z.number().int().min(40).max(480).optional(),folder:z.string().optional()},a=>run('align',a),false);
  add('lip_sync','Estimate audio delay from visible lip opening and speech. Choose one continuous talking head. Inconclusive results need manual review. Positive ms means audio late.',
    {file,reference:file.optional().describe('Original matching video with same speech to measure a relative timing change'),start:sec.optional(),duration:z.number().min(4).max(30).optional()},a=>run('lips',a));
  add('inspect','Scan video for cuts, black/frozen frames, silence, peak level, loudness, stream sync and duration. Include caption cues to check layout and timing.',
    {file,captions:edit.captions,font:edit.font,safeMargin:edit.safeMargin,projectId:edit.projectId,language:edit.language},
    a=>run('inspect',a));
  async function run(mode,a) {
    if (a.projectId) {
      const cues=(await allLines(a.projectId)).map(l=>({start:l.start,end:l.end,speaker:l.speaker,text:l[a.language||'original']}));
      if (!cues.length || cues.some(c=>!c.text?.trim())) throw Error('Missing project transcript or translation');
      a.captions=[...a.captions||[],...cues];
    }
    return read(await launch(mode,a),6,text);
  }
  add('render','Non-destructive MP4 timeline from local files or an app export. Seconds on output clock for layers, music and captions. Fit by cover. Saves an edit plan and runs QA. Use preview first. Does not modify the open project.',edit,a=>run('render',a),false);
  add('revise','Render a fresh version from a previous render id in this session. Only supplied fields change. Arrays replace the full track. Set preview false for final export.',
    {id:z.string(),changes:z.object(edit).partial().strict()},({id,changes})=>{
      const plan=jobs.get(id)?.plan;
      if(!plan) throw Error('Unknown render. Resubmit the saved plan with dhvani_video_render.');
      const {projectId,language,...resolved}=plan;
      return run('render',{...resolved,...changes});
    },false);
  add('status','Poll a render, inspection or frame request.',{id:z.string(),wait:z.number().min(0).max(45).optional()},
    ({id,wait})=>read(jobs.get(id),wait??10,text));
}
