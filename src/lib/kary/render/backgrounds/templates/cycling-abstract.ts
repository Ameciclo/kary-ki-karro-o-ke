import { hash01 } from '../elements'
import { amecicloMark, alpha, bike, disk, dust, finish, gear, scene, sky, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintCyclingAbstract(f: SceneFrame): void {
 scene(f,(c,w,h,p,t)=>{
  sky(c,w,h,p,.79,.73)
  const s=Math.min(w,h)*f.scale, pulse=1+.065*f.bass*f.intensity+.035*f.linePulse*f.intensity
  // Graphic wheel arcs sweeping out from opposite corners.
  for(let i=0;i<6;i++){
   const r=s*(.29+i*.075)*pulse, a=t*.10+i*.27
   c.beginPath();c.arc(w*.99,h*.82,r,a,a+Math.PI*1.15);c.strokeStyle=alpha(p.light,.10+i*.018);c.lineWidth=i%2?2:7;c.lineCap='round';c.stroke()
   c.beginPath();c.arc(w*.03,h*.04,r*.82,-a,-a+Math.PI*.75);c.strokeStyle=alpha(p.accent,.13);c.lineWidth=2;c.stroke()
  }
  gear(c,w*.95,h*.84,s*.28*pulse,t*.14,p,.32,24)
  gear(c,w*.06,h*.07,s*.22,-t*.12,p,.29,18)
  const n=Math.max(4,Math.min(30,Math.round(f.count)))
  for(let i=0;i<n;i++){
   const x=wrap(hash01(i+28,f.seed)*(w+200)-t*(12+i%4*11),w+200)-100,y=h*(i%2?.10+hash01(i,f.seed)*.17:.74+hash01(i,f.seed)*.24)
   const r=(12+hash01(i+35,f.seed)*32)*f.scale
   if(i%4===0)gear(c,x,y,r,t*.25+i,p,.15,12)
   else {c.beginPath();c.arc(x,y,r,t*.3+i,t*.3+i+Math.PI*1.4);c.lineWidth=2;c.strokeStyle=alpha(p.light,.12);c.stroke();disk(c,x,y,2,alpha(p.light,.28))}
  }
  amecicloMark(c,{x:w*.73,y:h*.78,size:s*.23*pulse,palette:p,gearRotation:t*.95,heartScale:1+.09*f.bass+.10*f.linePulse,gearOpacity:.72,heartOpacity:1,glow:1.0})
  const orbit=t*.52, ox=w*.5+Math.cos(orbit)*s*.36, oy=h*.5+Math.sin(orbit)*s*.24
  amecicloMark(c,{x:ox,y:oy,size:s*.14*(1+.04*f.bass),palette:p,gearRotation:-orbit*2.2,heartScale:1+.04*f.linePulse,gearOpacity:.40,heartOpacity:.85,glow:.35})
  if(!f.svg) bike(c,w*.76,h*.87,36*f.scale,t*2.4,p,null,f.level)
  dust(c,w,h,f,p,t,24);finish(c,w,h,p)
 })
}
