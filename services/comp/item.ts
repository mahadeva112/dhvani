/** A motion comp on the picture: carried by a text (TextItem.comp), fitted to the picture at the text's place. */
import { normalizeComp, type Comp } from './model.ts';
import { renderComp, compReady } from './render.ts';
import {makeCanvas,type Ctx2D,type AnyCanvas} from './canvas.ts';
const ids=new WeakMap<Comp,number>()
let seq=0,bytes=0
const frames=new Map<string,AnyCanvas>()
const limit=96*1024*1024
export function clearPreviewCache(){frames.clear();bytes=0}
function preview(ctx:Ctx2D,c:Comp,ms:number,w:number,h:number){
 if(!('isConnected' in ctx.canvas && ctx.canvas.isConnected)||document.fonts.status!=='loaded'||c.assets||c.layers.some(l=>l.type==='image'))return false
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
 * Returns the box it covers.
 */
export const drawCompItem = (ctx: Ctx2D, comp: Comp, width: number, height: number, ms: number, x = 0.5, y = 0.5, scale = 1, errors?: Set<string>) => {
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

/** Every comp the texts carry, ready (images and fonts loaded) before an MP4 draws frames. */
export const compsReady = (items: { comp?: Comp }[]) => Promise.all(items.filter((t) => t.comp).map((t) => compReady(t.comp!))).then(() => undefined);
