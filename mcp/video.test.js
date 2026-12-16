import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dhvani-check-'));
const file=path.resolve('public/samples/dhvani-sample.mp4');
const client=new Client({name:'video-test',version:'1'});
await client.connect(new StdioClientTransport({command:process.env.TEST_HOST||process.execPath,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},args:[process.argv[2]||'mcp/server.js']}));
async function run(name,args) {
  let result=await client.callTool({name:'dhvani_video_'+name,arguments:args});
  assert.ok(!result.isError,result.content[0].text);
  let data=JSON.parse(result.content[0].text);
  if(data.state==='running')return run('status',{id:data.id,wait:30});
  console.log(data);
  if(name==='frames'||result.content.length>1){
    const frames=result.content.filter(c=>c.type==='image');
    assert.equal(frames.length,3);
    frames.forEach((f,i)=>fs.writeFileSync(path.join(dir,i+'.jpg'),Buffer.from(f.data,'base64')));
  }
  return data;
}
try {
  console.log(dir);
  const all=(await client.listTools()).tools;
  const tools=all.filter(t=>t.name.startsWith('dhvani_video_'));
  for (const name of ['dhvani_app_video_timeline','dhvani_app_edit_video_timeline']) assert.ok(all.some(t=>t.name===name));
  assert.equal(tools.length,7);
  const plan={clips:[{file,to:2,keys:[{at:1,zoom:1.2,x:.3}]},
    {file,from:7,to:10,speed:1.25,transition:'fade',overlap:.4},{file,from:13,to:14}],
    layers:[{file,start:1,duration:2,width:.12,x:.99,y:.98,opacity:.85}],
    music:[{file,start:0,loop:true,gainDb:-22}],duck:true,denoise:true,highlight:true,
    captions:[{start:0,end:2,text:'বাংলা ভাষায় স্বাগতম'},{start:1,end:3,text:'नमस्ते दुनिया',title:true},
      {start:3,end:4.9,text:'Welcome back'}],preview:true,folder:dir,fps:25};
  const out=await run('render',plan);
  assert.equal(out.qa.media.width,854);
  assert.ok(Math.abs(out.qa.media.duration-5)<.1);
  assert.ok(out.qa.lufs>-40);
  assert.equal(out.layoutWarnings.length,0);
  assert.ok(fs.existsSync(out.plan));
  await run('frames',{file:out.path,times:[.5,1.5,4]});
  await run('inspect',{file:out.path});
  const square=await run('revise',{id:out.id,changes:{preview:false,folder:dir,captions:[],music:[],layers:[],clips:[{file,to:1.5,crop:{x:.1,y:0,width:.8,height:1}}],voiceFile:file,allowVoiceTrim:true,
    width:320,height:320,codec:'hevc',bitrateKbps:600}});
  assert.equal(square.qa.media.video,'hevc');
  assert.equal(square.qa.media.width,320);
  for (const [preset,width,height] of [['reels',480,854],['square',854,854]]) {
    const short=await run('render',{folder:dir,clips:[{file,to:2,x:.17}],preset,preview:true});
    assert.deepEqual([short.qa.media.width,short.qa.media.height],[width,height]);
    assert.ok(Math.abs(short.qa.lufs+16)<=.5);
    assert.ok(short.qa.truePeakDb<=-1);
    assert.ok(Math.abs(short.qa.media.durationDeltaSec)<.025);
    assert.deepEqual(short.qa.review,[]);
  }
  const fixture=path.join(dir,'qa.mp4');
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=black:s=320x240:d=2',
    '-f','lavfi','-i','color=white:s=320x240:d=2','-f','lavfi','-i','anullsrc=d=4',
    '-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-map','2:a',fixture],{windowsHide:true});
  const qa=await run('inspect',{file:fixture});
  for(const key of ['blackSeconds','freezeSeconds','silenceSeconds','cutsSeconds']) assert.ok(qa[key].length,key);
  if (process.env.DHVANI_SPEECH_TEST) {
    const reference=process.env.DHVANI_SPEECH_TEST;
    for(const delay of [320,-240]){
      const shifted=path.join(dir,'shift'+delay+'.mp4');
      const audio=delay>0?'adelay=320:all=1':'atrim=start=0.24,asetpts=PTS-STARTPTS,apad';
      execFileSync('ffmpeg',['-loglevel','error','-i',reference,'-af',audio,'-t','12','-c:v','copy','-c:a','aac',shifted],{windowsHide:true});
      const before=await run('lip_sync',{file:shifted,reference,duration:12});
      assert.equal(before.relativeTiming.audioDelayChangeMs,delay);
      assert.ok(before.singleFaceFrames>=240);
      const fixed=await run('render',{clips:[{file:shifted}],dialogueShiftMs:-delay,fps:25,folder:dir});
      const after=await run('lip_sync',{file:fixed.path,reference,duration:12});
      assert.ok(Math.abs(after.relativeTiming.audioDelayChangeMs)<5);
    }
  }
  if (process.env.DHVANI_DUB_VIDEO && process.env.DHVANI_DUB_STEM) {
    const aligned=await run('align_dub',{file:process.env.DHVANI_DUB_VIDEO,
      voiceFile:process.env.DHVANI_DUB_STEM,folder:dir});
    assert.ok(fs.existsSync(aligned.path) && fs.existsSync(aligned.voicePath));
    const automatic=await run('render',{clips:[{file:process.env.DHVANI_DUB_VIDEO}],
      voiceFile:process.env.DHVANI_DUB_STEM,preview:true,folder:dir});
    assert.ok(['adjusted','unchanged'].includes(automatic.autoDialogue.state));
    assert.ok(automatic.autoDialogue.peakSpeedPercent<=110);
    assert.ok(automatic.autoDialogue.dialogues.every(d=>[100,105,110].includes(d.speedPercent)));
    assert.ok(automatic.autoDialogue.dialogues.every(d=>Math.abs(d.shiftMs)<=320));
    assert.ok(aligned.maxShiftMs<=320);
    assert.equal(aligned.maxSpeedPercent,110);
    assert.ok(aligned.edits.every(e=>e.speedPercent>=100 && e.speedPercent<=110));
    assert.ok(Math.abs(aligned.qa.media.durationDeltaSec)<.1);
  }
  const bad=await client.callTool({name:'dhvani_video_render',arguments:{clips:[{file,from:10,to:1}]}});
  assert.ok(bad.isError);
} finally {await client.close()}
