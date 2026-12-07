import { hash01 } from '../elements'
import { amecicloMark, alpha, dust, finish, heart, scene, sky, TAU, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintHearts(f: SceneFrame): void {
 scene(f,(c,w,h,p,t)=>{
  sky(c,w,h,p,.19,.73)
  const beat=(1+Math.cos(f.beat*TAU))/2
  const pulse=1+(.035*beat+.065*f.bass+.04*f.linePulse)*f.intensity
  const s=Math.min(w,h)*f.scale
  // Nested linework and quiet central field.
  for(let i=0;i<4;i++)heart(c,w*.16,h*.76,s*(.18+i*.048)*pulse,-.16,p,.18-i*.03,i===0)
  for(let i=0;i<3;i++)heart(c,w*.91,h*.17,s*(.19+i*.057)*pulse,.18,p,.18-i*.035,i===0)
  amecicloMark(c,{x:w*.16,y:h*.76,size:s*.25*pulse,palette:p,gearRotation:t*.35,heartScale:1+.08*beat+.12*f.linePulse,gearOpacity:.28,heartOpacity:.95,glow:.9})
  amecicloMark(c,{x:w*.91,y:h*.17,size:s*.23*pulse,palette:p,gearRotation:-t*.31,heartScale:1+.06*beat,gearOpacity:.24,heartOpacity:.88,glow:.7})
  const n=Math.max(3,Math.min(32,Math.round(f.count)))
  for(let i=0;i<n;i++){
   const x=w*((i%2===0?.035:.73)+hash01(i+19,f.seed)*.23)+Math.sin(t*.55+i)*12
   const y=wrap(hash01(i+7,f.seed)*(h+160)-t*(12+hash01(i+31,f.seed)*16),h+160)-80
   const r=(13+hash01(i+45,f.seed)*29)*f.scale*pulse
   heart(c,x,y,r,Math.sin(t*.3+i)*.22,p,.10+.10*hash01(i+13,f.seed),i%3===0)
   if(i%5===0) amecicloMark(c,{x:x+6,y:y-4,size:r*1.45,palette:p,gearRotation:t*.45+i,heartScale:1+.04*beat,gearOpacity:.11+.05*hash01(i+70,f.seed),heartOpacity:.45,glow:.35})
  }
  amecicloMark(c,{x:w*.50,y:h*.43,size:s*.34*pulse,palette:p,gearRotation:t*.55,heartScale:1+.14*beat+.18*f.linePulse,gearOpacity:.72,heartOpacity:1,glow:1.2})
  dust(c,w,h,f,p,t,32);finish(c,w,h,p)
 })
}
