/** A motion comp on the picture: carried by a text (TextItem.comp), fitted to the picture at the text's place. */
import { normalizeComp, type Comp, type Effect } from './model.ts';
import { heldTime } from './controls.ts';
import { renderComp, compReady } from './render.ts';
import { madeUniforms } from './effects.ts';
import { madeFault, runGpu } from './gpu.ts';
import type { MadeEffect } from './made.ts';
import {makeCanvas,type Ctx2D,type AnyCanvas} from './canvas.ts';
const ids=new WeakMap<Comp,number>()
let seq=0,bytes=0
const frames=new Map<string,AnyCanvas>()
const limit=96*1024*1024
export function clearPreviewCache(){frames.clear();bytes=0}
function preview(ctx:Ctx2D,c:Comp,ms:number,w:number,h:number){
 if(!('isConnected' in ctx.canvas && ctx.canvas.isConnected)||document.fonts.status!=='loaded'||c.assets||c.layers.some(l=>l.type==='image'||l.type==='model'))return false
 const W=Math.round(w),H=Math.round(h),size=W*H*4
 if(size<=0||size>limit)return false
 if(!ids.has(c))ids.set(c,++seq)
 const frame=Math.floor(ms*c.fps/1000),key=[ids.get(c),W,H,frame].join('/')
 let canvas=frames.get(key)
 if(canvas)frames.delete(key)
 else{
   const pic=makeCanvas(W,H)
   if(!pic)return false
   renderComp(pic.ctx,c,frame/c.fps,W,H)
   canvas=pic.canvas
   while(frames.size&&(bytes+size>limit||frames.size>=180)){
     const [old,image]=frames.entries().next().value!
     bytes-=image.width*image.height*4
     frames.delete(old)
   }
   bytes+=size
 }
 frames.set(key,canvas);ctx.drawImage(canvas,0,0)
 return true
}

export { normalizeComp, compReady };
/** The GPU path for effects: on where WebGL2 works; the app can turn it off (Settings) to draw on the CPU only. */
export { setGpuEnabled, gpuAvailable } from './gpu.ts';

/**
 * Draws `comp` at `ms` from its start, fitted inside width×height with its
 * middle at (x, y) (shares of the picture) and grown by `scale`.
 * `length` is its clip's, in ms: one with fixed ends holds its middle to fill it.
 * Returns the box it covers.
 */
export const drawCompItem = (ctx: Ctx2D, comp: Comp, width: number, height: number, at: number, x = 0.5, y = 0.5, scale = 1, errors?: Set<string>, length?: number) => {
  const ms = heldTime(comp, at, length);
  const fit = Math.min(width / comp.w, height / comp.h) * scale;
  const w = comp.w * fit;
  const h = comp.h * fit;
  const left = x * width - w / 2;
  const top = y * height - h / 2;
  ctx.save();
  ctx.translate(left, top);
  if(errors||!preview(ctx,comp,ms,w,h)) renderComp(ctx, comp, ms / 1000, w, h, { errors });
  ctx.restore();
  return { x: left, y: top, w, h };
};

/**
 * Why a made effect in these comps cannot be drawn on this computer, in words;
 * null when all can. An MP4 asks before it is made, or it would be missing
 * there without a word.
 */
export const madeTrouble=(items:{comp?:Comp}[],onVideo:Effect[]=[]):string|null=>{
 const tried=new Set<MadeEffect>()
 const look=(o:unknown)=>{
  if(!o||typeof o!=='object')return
  const e=o as {type?:unknown;made?:MadeEffect;enabled?:boolean}
  if(e.type==='custom'&&e.made&&e.enabled!==false)tried.add(e.made)
  else for(const v of Object.values(o))look(v)
 }
 look(onVideo)
 for(const t of items)if(t.comp)look([t.comp.layers.filter(l=>!l.hidden),t.comp.assets,t.comp.flow])
 for(const made of tried){
  const pic=makeCanvas(4,4)
  if(pic&&runGpu(pic,{passes:[{shader:made,uniforms:madeUniforms(made,{},{w:4,h:4,s:1,pc:{t:0}})}]},4,4))continue
  return `The effect “${made.name}” cannot be drawn on this computer: ${madeFault(made)??'it needs a graphics card with WebGL 2'}. Take it off (Motion › Effects, or the Effects tab of the video or clip it is on), or make the video on another computer.`
 }
 return null
}

/** Every comp the texts carry, ready (images and fonts loaded) before an MP4 draws frames. */
export const compsReady = (items: { comp?: Comp }[]) => Promise.all(items.filter((t) => t.comp).map((t) => compReady(t.comp!))).then(() => undefined);
