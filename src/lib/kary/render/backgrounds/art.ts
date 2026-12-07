// Shared direction of art. All geometry is a pure function of the media time.
// Canvas/OffscreenCanvas only; no DOM, external assets, clocks or random state.
import type { Ctx2D } from '../renderer'
import { parseCssColor } from '../color'
import { hash01 } from './elements'
import type { SceneFrame } from './scene'

export const TAU = Math.PI * 2
export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export const wrap = (x: number, period: number) => ((x % period) + period) % period
export const mix = (a: string, b: string, amount: number): string => {
 const x = parseCssColor(a), y = parseCssColor(b), k = clamp(amount)
 return '#' + [x.r+(y.r-x.r)*k,x.g+(y.g-x.g)*k,x.b+(y.b-x.b)*k].map(v=>Math.round(v).toString(16).padStart(2,'0')).join('')
}
const colorCache = new Map<string, ReturnType<typeof parseCssColor>>()
export function alpha(c: string, a: number): string {
 let v = colorCache.get(c)
 if (!v) { v = parseCssColor(c); if (colorCache.size >= 256) colorCache.clear(); colorCache.set(c,v) }
 return `rgba(${v.r},${v.g},${v.b},${clamp(a)*v.a})`
}
export interface Palette { dark: string; base: string; mid: string; accent: string; light: string; paper: string }
// Cache color conversions, not frames; bounded even during color-picker editing.
const palettes = new Map<string, Palette>()
export function palette(f: SceneFrame): Palette {
 const key = `${f.color1}|${f.color2}`
 const prev = palettes.get(key); if(prev) return prev
 const dark = mix('#08121d',f.color1,.52)
 const base = mix(dark,f.color1,.57)
 const accent = mix(f.color2,'#ffffff',.22)
 const p = {dark,base,mid:mix(base,accent,.38),accent,light:mix(accent,'#fff5dc',.57),paper:mix(accent,'#fff9e8',.87)}
 if(palettes.size>=32) palettes.clear()
 palettes.set(key,p); return p
}
export function scene(f: SceneFrame, paint: (c: Ctx2D,w:number,h:number,p:Palette,t:number)=>void): void {
 const c=f.ctx, s=Math.min(f.width/1600,f.height/900)
 if(!(s>0)) return
 c.save()
 try { c.scale(s,s); paint(c,f.width/s,f.height/s,palette(f),f.time*f.speed) }
 finally { c.restore() }
}
export function disk(c:Ctx2D,x:number,y:number,r:number,color:string):void {
 c.fillStyle=color;c.beginPath();c.arc(x,y,Math.max(0,r),0,TAU);c.fill()
}
export function stroke(c:Ctx2D,points:number[][],color:string,lw:number):void {
 if(!points.length)return
 c.strokeStyle=color;c.lineWidth=lw;c.lineCap='round';c.lineJoin='round';c.beginPath()
 points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke()
}
export function sky(c:Ctx2D,w:number,h:number,p:Palette,x=.78,y=.2):void {
 const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,p.dark);g.addColorStop(.63,p.base);g.addColorStop(1,p.mid)
 c.fillStyle=g;c.fillRect(0,0,w,h)
 const r=Math.max(w,h)*.54, glow=c.createRadialGradient(w*x,h*y,0,w*x,h*y,r)
 glow.addColorStop(0,alpha(p.accent,.30));glow.addColorStop(.43,alpha(p.accent,.12));glow.addColorStop(1,alpha(p.accent,0));c.fillStyle=glow;c.fillRect(0,0,w,h)
}
export function finish(c:Ctx2D,w:number,h:number,p:Palette):void {
 // Central reading field; low contrast without an obvious rectangular panel.
 const g=c.createRadialGradient(w*.50,h*.42,0,w*.50,h*.42,Math.max(w,h)*.52)
 g.addColorStop(0,alpha(p.dark,.25));g.addColorStop(.55,alpha(p.dark,.09));g.addColorStop(1,alpha(p.dark,0));c.fillStyle=g;c.fillRect(0,0,w,h)
 const edge=c.createLinearGradient(0,0,0,h);edge.addColorStop(0,alpha(p.dark,.17));edge.addColorStop(.22,alpha(p.dark,0));edge.addColorStop(.79,alpha(p.dark,0));edge.addColorStop(1,alpha(p.dark,.30));c.fillStyle=edge;c.fillRect(0,0,w,h)
}
export function moon(c:Ctx2D,x:number,y:number,r:number,p:Palette,energy:number):void {
 const glow=c.createRadialGradient(x,y,r*.3,x,y,r*2.5);glow.addColorStop(0,alpha(p.light,.22+energy*.08));glow.addColorStop(1,alpha(p.light,0));c.fillStyle=glow;c.fillRect(x-r*2.5,y-r*2.5,r*5,r*5)
 disk(c,x,y,r,alpha(p.light,.64));
 c.save();c.beginPath();c.arc(x,y,r,0,TAU);c.clip();for(let i=0;i<5;i++){c.fillStyle=alpha(p.mid,.12+i*.03);c.fillRect(x-r,y+r*(.2+i*.17),r*2,2+i*1.4)}c.restore()
}
export function dust(c:Ctx2D,w:number,h:number,f:SceneFrame,p:Palette,t:number,n=25):void {
 for(let i=0;i<n;i++){
  const x=wrap(hash01(i+809,f.seed)*w-t*(4+hash01(i+1001,f.seed)*9),w),y=h*(.045+.63*hash01(i+900,f.seed))
  const a=(.10+.22*hash01(i+123,f.seed))*(.8+.2*Math.sin(t*.55+i))
  disk(c,x,y,1+hash01(i+600,f.seed)*2,alpha(p.light,a))
 }
}
export function sprite(c:Ctx2D,img:CanvasImageSource,x:number,y:number,w:number,h:number):void {
 const source=img as {width?:number;height?:number;naturalWidth?:number;naturalHeight?:number;videoWidth?:number;videoHeight?:number}
 const sw=source.naturalWidth||source.videoWidth||source.width||1,sh=source.naturalHeight||source.videoHeight||source.height||1
 const s=Math.min(w/sw,h/sh);c.drawImage(img,x-sw*s/2,y-sh*s/2,sw*s,sh*s)
}

// Ameciclo logo motif: the white catraca can spin independently while the
// red heart can pulse independently. Paths are derived from the supplied SVG.
const AMECICLO_GEAR_RAW = new Path2D(`m -112.29526,147.65277 c -1.34915,4.98417 4.53138,2.74444 1.82962,7.14719 -2.69887,4.40275 -3.36796,-1.85443 -7.19852,1.60871 -3.83287,3.46313 2.3251,4.75864 -2.32741,7.00299 -4.65078,2.24146 -1.83193,-3.38239 -6.92627,-2.53968 -5.09434,0.84041 -0.61488,5.25873 -5.74094,4.63232 -5.12607,-0.62814 0.28609,-3.8346 -4.45467,-5.88283 -4.74307,-2.04593 -3.36161,4.09416 -7.33638,0.79311 -3.97188,-3.29817 2.31645,-3.0686 -0.56757,-7.35427 -2.88172,-4.28508 -5.04013,1.62486 -6.59923,-3.29817 -1.55737,-4.9236 3.60734,-1.33184 3.4989,-6.49597 -0.10786,-5.16183 -5.11914,-1.35895 -3.76711,-6.34255 1.34972,-4.98417 3.75384,0.82887 6.45502,-3.57157 2.69945,-4.40275 -3.57331,-3.91132 0.25898,-7.37446 3.83057,-3.46313 2.71099,2.72887 7.36119,0.48683 4.65309,-2.24435 -0.89232,-5.22297 4.20433,-6.06337 5.09434,-0.84272 0.80464,3.76076 5.93013,4.38717 5.12607,0.62814 2.07304,-4.874 6.81611,-2.82807 4.74076,2.04823 -1.35665,3.59868 2.61581,6.89916 3.97245,3.29875 4.38025,-2.98093 7.26197,1.30474 2.88172,4.28565 -3.08706,2.29395 -1.52796,7.21928 1.55969,4.92303 5.29507,-0.14016 5.40351,5.02225 0.10787,5.16413 -3.83748,0.26359 -5.18951,5.24719 z`)
const AMECICLO_HEART_RAW = new Path2D(`m -131.39962,154.37832 c -0.75677,-0.89636 -2.7825,-3.01439 -4.49677,-4.70673 -4.54465,-4.47659 -5.4012,-5.61693 -5.87418,-7.82725 -0.51393,-2.39085 0.09,-5.25642 1.43509,-6.80226 1.22802,-1.41259 3.96554,-2.46065 5.68903,-2.17859 1.08843,0.17766 2.9319,1.13112 3.73135,1.93287 0.8629,0.8629 0.94884,0.84964 2.51718,-0.37146 1.82501,-1.42413 3.48736,-1.84347 5.48599,-1.38375 2.93824,0.6737 5.19586,3.66155 5.08107,6.7215 -0.0883,2.34298 -1.11323,4.72692 -2.82346,6.5652 -0.44818,0.48221 -2.07707,2.07995 -3.6183,3.55139 -1.54122,1.46912 -3.43372,3.43833 -4.20663,4.37102 -0.77062,0.935 -1.43279,1.71254 -1.47143,1.72811 -0.0381,0.0156 -0.68928,-0.70543 -1.44894,-1.60005 z`)
const AMECICLO_CENTER = new DOMMatrix().translateSelf(132, -146)
const AMECICLO_GEAR = new Path2D(); AMECICLO_GEAR.addPath(AMECICLO_GEAR_RAW, AMECICLO_CENTER)
const AMECICLO_HEART = new Path2D(); AMECICLO_HEART.addPath(AMECICLO_HEART_RAW, AMECICLO_CENTER)
export interface AmecicloMarkOptions { x:number; y:number; size:number; palette:Palette; gearRotation?:number; heartScale?:number; gearOpacity?:number; heartOpacity?:number; glow?:number; heartColor?:string }
export function amecicloMark(c:Ctx2D,o:AmecicloMarkOptions):void {
 const size=Math.max(4,o.size), s=size/52, p=o.palette
 const gearOpacity=o.gearOpacity ?? .35, heartOpacity=o.heartOpacity ?? .95, glow=o.glow ?? 0
 c.save(); c.translate(o.x,o.y); c.scale(s,s)
 if(glow>0){
  c.save(); c.scale(1.12,1.12); c.fillStyle=alpha(p.light,.10*glow); c.fill(AMECICLO_GEAR); c.restore()
  c.save(); c.scale((o.heartScale??1)*1.12,(o.heartScale??1)*1.12); c.fillStyle=alpha(o.heartColor ?? '#ff0000', .10*glow); c.fill(AMECICLO_HEART); c.restore()
 }
 c.save(); c.rotate(o.gearRotation ?? 0); c.fillStyle=alpha(p.paper, gearOpacity); c.fill(AMECICLO_GEAR); c.restore()
 c.save(); c.scale(o.heartScale ?? 1, o.heartScale ?? 1); c.fillStyle=alpha(o.heartColor ?? '#ff0000', heartOpacity); c.fill(AMECICLO_HEART); c.restore()
 c.restore()
}
// Bicycle based on a classic diamond frame. Wheels and cranks remain independent.
export function bike(c:Ctx2D,x:number,ground:number,r:number,angle:number,p:Palette,svg:CanvasImageSource|null,energy=0):void {
 r=clamp(r,12,185)
 if(svg){sprite(c,svg,x,ground-r*1.27,r*5.8,r*2.54);return}
 c.save();c.translate(x,ground-r);c.scale(r,r)
 const back=-1.65,front=1.65,ink=p.paper,accent=p.light
 // Ground shadow and rim/tire layers.
 c.fillStyle=alpha(p.dark,.55);c.beginPath();c.ellipse(0,1.03,2.78,.15,0,0,TAU);c.fill()
 for(const wx of [back,front]){
  c.strokeStyle=alpha(p.dark,.85);c.lineWidth=.18;c.beginPath();c.arc(wx,0,1,0,TAU);c.stroke()
  c.strokeStyle=ink;c.lineWidth=.069;c.beginPath();c.arc(wx,0,1,0,TAU);c.stroke()
  c.strokeStyle=alpha(p.light,.48);c.lineWidth=.021;c.beginPath();c.arc(wx,0,.89,0,TAU);c.stroke()
  c.beginPath();for(let j=0;j<12;j++){const a=angle+j*TAU/12;c.moveTo(wx,0);c.lineTo(wx+Math.cos(a)*.89,Math.sin(a)*.89)}c.stroke()
  disk(c,wx,0,.092,ink)
 }
 const seat=[-.87,-1.36],crank=[-.23,.05],head=[.87,-1.12],fork=[1.02,-.77]
 const frame=[[back,0],seat,head,fork,crank,[back,0]]
 stroke(c,frame,alpha(p.dark,.86),.145);stroke(c,frame,accent,.085)
 stroke(c,[seat,crank],alpha(p.dark,.85),.15);stroke(c,[seat,crank],ink,.09)
 stroke(c,[fork,[front,0]],ink,.10)
 stroke(c,[head,[.73,-1.58],[1.16,-1.61],[1.35,-1.49]],ink,.084)
 stroke(c,[seat,[-.99,-1.67]],ink,.07);stroke(c,[[-1.30,-1.67],[-.73,-1.67]],ink,.13)
 stroke(c,[[back,-.10],[-.23,-.10]],alpha(p.light,.55),.035)
 stroke(c,[[back,.10],[-.23,.20]],alpha(p.light,.55),.035)
 c.strokeStyle=ink;c.lineWidth=.055;c.beginPath();c.arc(crank[0],crank[1],.27,0,TAU);c.stroke();disk(c,crank[0],crank[1],.07,ink)
 const a=angle*.42,px=crank[0]+Math.cos(a)*.39,py=crank[1]+Math.sin(a)*.39
 stroke(c,[[crank[0]-Math.cos(a)*.39,crank[1]-Math.sin(a)*.39],[px,py]],ink,.07);stroke(c,[[px-.13,py],[px+.13,py]],accent,.08)
 disk(c,1.22,-1.35,.07,alpha(p.paper,.75+.25*energy));disk(c,-1.35,-1.30,.065,'#d96a61')
 c.restore()
}
export function road(c:Ctx2D,w:number,h:number,y:number,p:Palette,t:number,speed:number):void {
 c.fillStyle=p.dark;c.fillRect(0,y,w,h-y)
 c.fillStyle=alpha(p.accent,.19);c.fillRect(0,y,w,4)
 c.fillStyle=alpha(p.light,.18);c.fillRect(0,y+12,w,1.5)
 const period=180,drift=wrap(t*speed,period);c.fillStyle=alpha(p.light,.28)
 for(let x=-drift-period;x<w;x+=period)c.fillRect(x,y+(h-y)*.58,period*.37,4)
}
export function gear(c:Ctx2D,x:number,y:number,r:number,a:number,p:Palette,opacity:number,teeth=18):void {
 c.save();c.translate(x,y);c.rotate(a);c.strokeStyle=alpha(p.light,opacity);c.lineWidth=Math.max(1.4,r*.025);c.beginPath()
 for(let i=0;i<teeth*4;i++){const q=i*TAU/(teeth*4),v=i%4===1||i%4===2?r:r*.86;const px=Math.cos(q)*v,py=Math.sin(q)*v;i?c.lineTo(px,py):c.moveTo(px,py)}
 c.closePath();c.stroke();c.beginPath();c.arc(0,0,r*.69,0,TAU);c.stroke();c.beginPath();c.arc(0,0,r*.24,0,TAU);c.stroke()
 for(let i=0;i<5;i++){const q=i*TAU/5;stroke(c,[[Math.cos(q)*r*.26,Math.sin(q)*r*.26],[Math.cos(q)*r*.65,Math.sin(q)*r*.65]],alpha(p.light,opacity),Math.max(1.5,r*.055));disk(c,Math.cos(q)*r*.42,Math.sin(q)*r*.42,r*.038,alpha(p.paper,opacity*.7))}
 c.restore()
}
export function heart(c:Ctx2D,x:number,y:number,r:number,a:number,p:Palette,opacity:number,filled=false):void {
 c.save();c.translate(x,y);c.rotate(a);c.scale(r,r);c.beginPath();c.moveTo(0,.84);c.bezierCurveTo(-.17,.66,-1.0,.16,-1,-.30);c.bezierCurveTo(-1,-.89,-.28,-1.04,0,-.47);c.bezierCurveTo(.28,-1.04,1,-.89,1,-.30);c.bezierCurveTo(1,.16,.17,.66,0,.84);c.closePath();if(filled){c.fillStyle=alpha(p.accent,opacity*.18);c.fill()}c.strokeStyle=alpha(p.light,opacity);c.lineWidth=.025;c.stroke();c.restore()
}
