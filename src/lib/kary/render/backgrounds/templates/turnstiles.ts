import { hash01 } from '../elements'
import { alpha, dust, finish, gear, scene, sky, sprite, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintTurnstiles(f: SceneFrame): void {
 scene(f,(c,w,h,p,t)=>{
  sky(c,w,h,p,.85,.56)
  const pulse=1+.075*f.bass*f.intensity+.035*f.linePulse*f.intensity
  // Deliberately asymmetric poster composition: large cropped chainrings at edges.
  const size=Math.min(w,h)*f.scale
  gear(c,w*.08,h*.77,size*.36*pulse,t*.22,p,.40,26)
  gear(c,w*.93,h*.21,size*.32*pulse,-t*.24,p,.46,24)
  gear(c,w*.91,h*.91,size*.20,t*.37,p,.25,18)
  const n=Math.max(3,Math.min(18,Math.round(f.count)))
  for(let i=0;i<n;i++){
   const right=i%2===1,x=w*(right?.77+.23*hash01(i+30,f.seed):.23*hash01(i+30,f.seed)),y=wrap(hash01(i+5,f.seed)*h-t*(7+hash01(i,f.seed)*10),h)
   const r=(22+hash01(i+21,f.seed)*45)*f.scale
   gear(c,x,y,r,(i%2?1:-1)*t*.25+i,p,.09+.08*hash01(i+93,f.seed),12)
  }
  // Thin graphic arcs add rhythm, without taking over the reading field.
  for(let i=0;i<4;i++){c.beginPath();c.arc(w*.08,h*.77,size*(.41+i*.055),-1.23,-.31);c.strokeStyle=alpha(p.light,.10);c.lineWidth=1.5;c.stroke()}
  if(f.svg){c.save();c.translate(w*.84,h*.81);c.rotate(t*.15);sprite(c,f.svg,0,0,size*.22*pulse,size*.22*pulse);c.restore()}
  dust(c,w,h,f,p,t,18);finish(c,w,h,p)
 })
}
