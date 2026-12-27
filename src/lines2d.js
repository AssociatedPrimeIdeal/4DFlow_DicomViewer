const planeLines=(()=>{
 const actual=[0,0,0,0];
 let lastCount=0,queued=false;
 function count(){
  if(!s.lines2d||!hasFlow||rawMode())return 0;
  let highest=0;
  for(let i=0;i<(s.mode==='review'?4:2);i++){
   if(!(i?s.planePhase:s.planeMag))continue;
   if(canvasList[i]&&!(canvasList[i].clientWidth&&canvasList[i].clientHeight))continue;
   highest=Math.max(highest,actual[i]);
  }
  return highest;
 }
 function record(i,n){
  actual[i]=n;
  if(queued)return;
  queued=true;queueMicrotask(()=>{
   queued=false;const value=count();
   if(value!==lastCount){lastCount=value;notify()}
  });
 }
 const planes=new Map();
 let imageBytes=0,pending=0;
 const redraw=()=>{
  if(!hasFlow||rawMode()||pending)return;
  pending=requestAnimationFrame(()=>{
   pending=0;
   if(hasFlow&&!rawMode()){project();sliceRender()}
  });
 };
 function notify(){
  document.dispatchEvent(new CustomEvent('lineschange'));
 }
 function reset(){
  for(const obj of planes.values())obj.off.width=0;
  planes.clear();imageBytes=0;actual.fill(0);lastCount=0;
  Object.assign(s,{lines2d:true,planeMag:true,planePhase:true,
   planeMin:4,planeMagMin:.12,planeMax:80,planeCount:48,planeLength:55,
   planeWidth:1.65,planeArrows:true,planeAlpha:.96});
  notify();
 }
 function toggle2D(){
  s.lines2d=!s.lines2d;
  if(s.lines2d&&!s.planeMag&&!s.planePhase)s.planeMag=s.planePhase=true;
  notify();redraw();
 }
 function canvas(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
 }

 function inPlane(f,map){
  const B=f.B,U=B[0],V=B[1],q=[0,0,0,0];

  const project=row=>[0,1,2].map(j=>row[0]*map[0][j]+row[1]*map[1][j]+row[2]*map[2][j]);
  const a=project(U),b=project(V);
  const minimum=s.planeMin,amp=s.planeMagMin*255;
  const ux=U[0]/dx,uy=U[1]/dy,uz=U[2]/dz,vx=V[0]/dx,vy=V[1]/dy,vz=V[2]/dz;
  const width=f.w,height=f.h,k=f.k;
  const xu=f.fx*f.c*k,xv=-f.fy*f.d*k,yu=f.fx*f.d*k,yv=f.fy*f.c*k;
  function evaluate(u,v,out){
   const x=s.x+u*ux+v*vx,y=s.y+u*uy+v*vy,z=s.z+u*uz+v*vz;
   if(!interp(T,x,y,z,q)||q[0]<amp)return false;
   const du=a[0]*q[1]+a[1]*q[2]+a[2]*q[3],dv=b[0]*q[1]+b[1]*q[2]+b[2]*q[3];
   const speed=Math.sqrt(du*du+dv*dv);
   if(speed<minimum||speed<1e-5)return false;
   out[0]=du/speed;out[1]=dv/speed;out[2]=speed;
   return true;
  }
  const k1=new Float64Array(3),k2=new Float64Array(3);
  const step=clamp(Math.min(dx,dy,dz)*.5,.25,1.25);
  const target=Math.round(clamp(s.planeCount,1,500));
  const gap=clamp(Math.sqrt(width*height/target)*.18,2,16);
  const columns=Math.ceil(width/gap),rows=Math.ceil(height/gap);
  const used=new Uint8Array(columns*rows),paths=[],seeds=[];
  const stride=clamp(Math.max(width,height)/Math.max(78,Math.sqrt(target)*7),2,10);
  let random=81231;
  function jitter(){random=(Math.imul(random,1664525)+1013904223)>>>0;return random/4294967296}
  for(let py=0;py<height;py+=stride)for(let px=0;px<width;px+=stride){
   const [u,v]=f.uv(px+stride*jitter(),py+stride*jitter()),r=jitter();
   if(!evaluate(u,v,k1))continue;
   seeds.push({u,v,rank:r*q[0]*q[0]*k1[2]});
  }
  seeds.sort((a,b)=>b.rank-a.rank);
  function trace(seed,sign,budget){
   let {u,v}=seed;
   const path=[],dt=sign*step;
   for(let j=0;j<=budget;j++){
    const X=f.mx+u*xu+v*xv,Y=f.my+u*yu+v*yv;
    if(X<0||Y<0||X>=width||Y>=height)break;
    const cell=(X/gap|0)+columns*(Y/gap|0);
    if(used[cell]||!evaluate(u,v,k1))break;
    path.push({x:X,y:Y,v:k1[2],cell});
    if(j===budget||!evaluate(u+dt*.5*k1[0],v+dt*.5*k1[1],k2))break;
    if(k1[0]*k2[0]+k1[1]*k2[1]<.35)break;
    u+=dt*k2[0];v+=dt*k2[1];
    if(j>5&&((u-seed.u)**2+(v-seed.v)**2)<step*step)break;
   }
   return path;
  }
  const budget=Math.min(400,Math.floor(s.planeLength/step));
  for(const seed of seeds){
   const back=trace(seed,-1,budget>>1);
   if(!back.length)continue;
   back.pop();
   const forward=trace(seed,1,budget-back.length),all=back.reverse().concat(forward);
   if(all.length<3||(all.length-1)*step*k<8)continue;
   for(const p of all)used[p.cell]=1;
   paths.push(all);
   if(paths.length>=target)break;
  }
  return paths;
 }
 function drawPaths(g,paths){
  const palette=lineStops(s.lineMap||'jet').map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
  const lut=Array.from({length:256},(_,k)=>{
   const u=(palette.length-1)*k/255,j=Math.min(palette.length-2,u|0);
   return 'rgb('+palette[j].map((x,i)=>Math.round(mix(x,palette[j+1][i],u-j))).join(',')+')';
  });
  const color=v=>lut[Math.min(255,Math.round(v*255/s.planeMax))];
  g.save();g.lineJoin='round';g.lineCap='round';g.globalAlpha=s.planeAlpha;
  for(const line of paths){
   g.beginPath();g.moveTo(line[0].x,line[0].y);
   for(let j=1;j<line.length;j++)g.lineTo(line[j].x,line[j].y);
   g.lineWidth=s.planeWidth+1.7;g.strokeStyle='rgba(4,7,11,.81)';g.stroke();
   g.lineWidth=s.planeWidth;
   let arc=0;
   for(let j=1;j<line.length;j++){
    const a=line[j-1],b=line[j];
    arc+=Math.hypot(b.x-a.x,b.y-a.y);
    g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);
    g.strokeStyle=color((a.v+b.v)*.5);g.stroke();
   }
   if(!s.planeArrows)continue;
   const index=Math.min(line.length-1,Math.ceil((line.length-1)*.65));
   const tip=line[index],before=line[Math.max(0,index-2)];
   const a=Math.atan2(tip.y-before.y,tip.x-before.x);
   const size=Math.min(5.6+s.planeWidth,arc*.37);
   g.save();g.translate(tip.x,tip.y);g.rotate(a);
   g.beginPath();g.moveTo(size*.38,0);g.lineTo(-size*.72,size*.53);
   g.lineTo(-size*.47,0);g.lineTo(-size*.72,-size*.53);g.closePath();
   g.strokeStyle='#08101b';g.lineWidth=2.2;g.stroke();
   g.fillStyle=color(tip.v);g.fill();
   g.lineWidth=.7;g.strokeStyle='rgba(255,255,255,.94)';g.stroke();g.restore();
  }
  g.restore();
 }
 function draw(g,f,i,mag){
  const show=s.lines2d&&(i===0?s.planeMag:s.planePhase);
  if(!show){record(i,0);return}
  const map=flow3D.matrix(),valid=!!map;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  const key=[show?T:'',show?map:'',flow3D.raw()?vol.magMax:'',vol.velocityScale,f.B,s.x,s.y,s.z,s.a,s.b,s.roll||0,f.w,f.h,f.k,f.mx,f.my,f.c,f.d,f.fx,f.fy,dpr,
   s.lineMap,s.planeMin,s.planeMagMin,s.planeMax,
   s.planeCount,s.planeLength,s.planeWidth,s.planeArrows,s.planeAlpha,show].join('|');
  let cached=planes.get(key);
  if(cached)planes.delete(key);
  else{
   const off=canvas(Math.ceil(f.w*dpr),Math.ceil(f.h*dpr)),ctx=off.getContext('2d');
   ctx.scale(dpr,dpr);
   const paths=show&&valid?inPlane(f,map):[];
   if(paths.length)drawPaths(ctx,paths);
   cached={off,count:paths.length,size:4*off.width*off.height};
   imageBytes+=cached.size;
  }
  planes.set(key,cached);
  while(planes.size>1&&(imageBytes>30*1024*1024||planes.size>64)){
   const k=planes.keys().next().value,old=planes.get(k);imageBytes-=old.size;
   old.off.width=0;planes.delete(k);
  }
  record(i,cached.count);
  g.drawImage(cached.off,0,0,f.w,f.h);
  if(show&&i===(s.planeMag?0:1)){
   const note=!valid?'Set image and velocity directions':!cached.count?'No in-plane paths':!vol.verified?'2D · Direction unverified':'2D · '+cached.count+' paths';
   g.save();g.font='11px system-ui';g.textBaseline='top';g.textAlign='left';
   g.fillStyle='rgba(6,10,16,.71)';g.fillRect(7,6,g.measureText(note).width+12,18);
   g.fillStyle=!valid||!vol.verified?'#ffd595':'#edf3fa';g.fillText(note,13,8);g.restore();
  }
 }
 return {reset,draw,toggle2D,count};
})();
