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
