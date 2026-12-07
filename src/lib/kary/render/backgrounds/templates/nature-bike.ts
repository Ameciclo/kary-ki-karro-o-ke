import { hash01 } from '../elements'
import { amecicloMark, alpha, bike, disk, dust, finish, mix, moon, road, scene, sky, stroke, wrap } from '../art'
import type { SceneFrame } from '../scene'

export function paintNatureBike(f: SceneFrame): void {
 scene(f,(c,w,h,p,t)=>{
  sky(c,w,h,p,.22,.24)
  moon(c,w*.19,h*.20,Math.min(w,h)*.085,p,f.level*f.intensity)
  dust(c,w,h,f,p,t,16)
  // Long contours, like a screen-printed landscape in layered inks.
  const hills=[{y:.59,amp:.075,speed:.045,col:mix(p.base,p.accent,.36)},
   {y:.68,amp:.078,speed:.075,col:mix(p.base,p.accent,.22)},
   {y:.77,amp:.060,speed:.12,col:mix(p.dark,p.base,.79)},
   {y:.86,amp:.033,speed:.19,col:mix(p.dark,p.base,.46)}]
  hills.forEach((l,k)=>{
   const y=(x:number)=>h*(l.y+l.amp*(Math.sin(x/360+t*l.speed+k*1.8+hash01(k,f.seed)*4)*.67+Math.sin(x/153+t*l.speed*1.4+k)*.24+Math.sin(x/82+t*l.speed)*.09))
   c.beginPath();c.moveTo(0,h);for(let x=0;x<w+12;x+=12)c.lineTo(x,y(x));c.lineTo(w,h);c.closePath();c.fillStyle=l.col;c.fill()
   if(k<3){c.beginPath();for(let x=0;x<w+12;x+=12){const yy=y(x)+9;x?c.lineTo(x,yy):c.moveTo(x,yy)}c.strokeStyle=alpha(p.light,.055);c.lineWidth=2;c.stroke()}
  })
  // Quiet curved wisps rather than cartoon clouds.
  for(let i=0;i<4;i++){
   const x=wrap(hash01(i+10,f.seed)*(w+350)-t*(6+i),w+350)-175,y=h*(.19+hash01(i+21,f.seed)*.23)
   c.beginPath();c.moveTo(x-120,y);c.bezierCurveTo(x-30,y-13,x+40,y+4,x+120,y-5);c.strokeStyle=alpha(p.light,.10);c.lineWidth=2;c.stroke()
  }
  const ground=h*.89, count=Math.max(5,Math.min(25,Math.round(f.count))), period=Math.max(w+440,count*135)
  for(let i=0;i<count;i++){
   const x=wrap(i*period/count-t*83,period)-220, size=38+hash01(i+48,f.seed)*50, sway=Math.sin(t*.9+i)*size*.035*f.intensity
   c.save();c.translate(x,ground);c.scale(f.scale,f.scale)
   const ink=mix(p.dark,p.base,.20)
   stroke(c,[[0,0],[sway,-size*.7],[sway+2,-size*1.5]],ink,Math.max(3,size*.09))
   if(i%4===0){ // palm silhouette
    for(let j=0;j<5;j++){const dx=(j-2)*size*.47;c.beginPath();c.moveTo(sway,-size*1.5);c.quadraticCurveTo(dx*.5,-size*1.85,dx,-size*(1.28+Math.abs(j-2)*.03));c.strokeStyle=ink;c.lineWidth=6;c.lineCap='round';c.stroke()}
   }else{
    for(let j=0;j<5;j++){const a=j*Math.PI*2/5;disk(c,sway+Math.cos(a)*size*.29,-size*1.18+Math.sin(a)*size*.31,size*.34,ink)}
   }
   c.restore()
  }
  road(c,w,h,ground,p,t,135)
  for(let i=0;i<3;i++){ const x=w*(.18+i*.25)+Math.sin(t*.12+i)*12, y=h*(.24+.11*i); amecicloMark(c,{x,y,size:30+7*i,palette:p,gearRotation:(i%2?1:-1)*t*.22,heartScale:1+.03*f.bass+.05*f.linePulse,gearOpacity:.09,heartOpacity:.20,glow:.16}) }
  const r=Math.min(65,Math.min(w,h)*.075)*f.scale
  bike(c,w*.66+Math.sin(t*.45)*14,ground+8-Math.sin(t*2)*2,r,t*135/Math.max(12,r),p,f.svg,f.bass*f.intensity)
  // Little foreground grasses.
  for(let i=0;i<16;i++){const x=wrap(i*(w+100)/16-t*150,w+100)-50,y=h-8;stroke(c,[[x,y],[x-5,y-12],[x-8,y-17]],alpha(p.accent,.22),2)}
  finish(c,w,h,p)
 })
}
