import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchJob } from '../types.ts';
import { timelinePatch, videoState } from './agentVideo.ts';

const file = new File([], 'b-roll.mp4');
const project = { id:'a', videoMix:{original:true}, videoInserts:[
  {id:'v2',file,duration:4,start:0},{id:'v3',file,duration:5,start:4}
]} as BatchJob;

test('Native edit preserves existing fields, normalizes key order and leaves source untouched',()=>{
  const patch = timelinePatch(project,{
    mix:{duckDb:-8}, trim:{start:0,end:7}, frame:{ratio:'9:16'},
    transform:{keys:{zoom:[{t:3,v:2},{t:0,v:1}]}},
    insert:{id:'v3',transition:'wipeRight',seconds:.4,opacity:.8}
  });
  const state = videoState({...project,...patch});
  assert.equal(state.mix.original,true);
  assert.equal(state.mix.duckDb,-8);
  assert.equal(state.transform.keys?.zoom?.[0].t,0);
  assert.equal(state.frame.ratio,'9:16');
  assert.equal(state.inserts[1].wipe,'wipeRight');
  assert.equal(state.inserts[1].dissolve,.4);
  assert.equal(patch.videoInserts?.[1].file,file);
  assert.equal(project.videoInserts?.[1].wipe,undefined);
  assert.ok(!('file' in state.inserts[0]));
});

test('Reject unknown inserts, short trim and empty changes',()=>{
  assert.throws(()=>timelinePatch(project,{insert:{id:'missing'}}));
  assert.throws(()=>timelinePatch(project,{trim:{start:1,end:1.5}}));
  assert.throws(()=>timelinePatch(project,{}));
});

test('An AI app turns the dip under speech on and off on both tracks, and it is off until then',()=>{
  const at = (edit: Parameters<typeof timelinePatch>[1], job = project) => ({...job,...timelinePatch(job,edit)}) as BatchJob;
  assert.equal(videoState(project).mix.duck,false);
  assert.equal(videoState(at({mix:{originalDb:-6}} as never)).mix.duck,false);
  const on = at({mix:{duck:true}} as never);
  assert.deepEqual([videoState(on).mix.duck,on.videoMix?.sound?.music?.duck],[true,true]);
  assert.equal(videoState(at({mix:{duck:false}} as never,on)).mix.duck,false);
});
