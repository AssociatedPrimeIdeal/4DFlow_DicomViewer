const plane3D=(()=>{
 const canvas=$('projection'),cyan='#72dfeb',dark='#09212b',gold='#ffcf76';
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const voxel=()=>[s.x,s.y,s.z],spacing=()=>[dx,dy,dz],last=()=>[nx-1,ny-1,nz-1];
 const mm=()=>voxel().map((q,j)=>(q-last()[j]*.5)*spacing()[j]);
 const length=p=>Math.hypot(p[0],p[1]);
 const unit=p=>{const r=length(p)||1;return [p[0]/r,p[1]/r]};
 const saved=()=>({x:s.x,y:s.y,z:s.z,a:s.a,b:s.b,roll:s.roll||0,sign:s.sign,panU:s.panU,panV:s.panV});
 const hasMarks=m=>!!(m&&(m.roi||m.lines.length||Object.values(m.phases).some(Boolean)));
 let viewport=null,dragging=null,frameId=0,previous=null,blank=null;
 const planeNote='Plane moved. Use Restore annotated plane to return to the previous contours.';
 function clearNote(){if($('toast').textContent===planeNote)$('toast').hidden=true}
 const back=document.createElement('button');
 back.id='planeRestore';back.type='button';back.textContent='Restore annotated plane';back.hidden=true;
 back.title='Return to the last plane with saved contours or measurements';
 Object.assign(back.style,{position:'absolute',left:'12px',top:'10px',fontSize:'12px',
  minHeight:'27px',padding:'4px 9px',background:'#17272fe8',color:'#c1f9ff',border:'1px solid #a0efff66'});
 $('projectBox').append(back);
 function reset(){
  previous=null;blank=null;viewport=null;dragging=null;
  cancelAnimationFrame(frameId);frameId=0;
  clearNote();back.hidden=true;canvas.style.cursor='';canvas.removeAttribute('title');
 }

 function range(){
  const n=basis()[2],D=spacing(),p=voxel(),end=last();
  const value=dot(mm(),n);
  let lo=-Infinity,hi=Infinity,inv=0;
  for(let i=0;i<3;i++){
   const rate=n[i]/D[i];
   inv+=rate*rate;if(Math.abs(rate)<1e-10)continue;
   const a=-p[i]/rate,b=(end[i]-p[i])/rate;
   lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
  }
  return {min:value+lo,max:value+hi,value,step:1/Math.sqrt(inv)};
 }
 function remember(){
  const key=asKey();
  if(hasMarks(marks[key]))previous={volume:vol,key,fields:saved()};
 }
 function changed(before){
  const key=asKey();
  if(key===before)return false;

  if(blank&&blank.obj===marks[blank.key]&&blank.key!==key)delete marks[blank.key];
  blank=null;
  if(previous?.volume===vol&&previous.key!==key&&!marks[key]){
   const obj={...nil(),roi:null};marks[key]=obj;blank={obj,key};
  }
  return true;
 }
 function place(p,a,b,center=true,roll=s.roll||0){
  const before=asKey(),end=last();
  const v=p.map((x,j)=>clamp(Math.abs(x-Math.round(x))<1e-8?Math.round(x):x,0,end[j]));
  if(![...v,a,b,roll].every(Number.isFinite))return false;
  if(v.every((q,j)=>Math.abs(q-voxel()[j])<1e-8)&&s.a===a&&s.b===b&&(s.roll||0)===roll)return false;
  remember();
  [s.x,s.y,s.z]=v;s.a=a;s.b=b;s.roll=roll;
  if(center){
   const q=mm();[s.panU,s.panV]=basis().slice(0,2).map(e=>dot(q,e));
  }
  return changed(before);
 }
 function rollFor(u,a,b){
  const [x,y]=basis(a,b,0);
  return Math.round(Math.atan2(dot(u,y),dot(u,x))*180/Math.PI*1e6)/1e6;
 }

 function orient(p,u,n){
  const turn=x=>(x+540)%360-180;
  const a=Math.asin(clamp(-n[1],-1,1))*180/Math.PI;
  const b=Math.hypot(n[0],n[2])<1e-8?s.b:Math.atan2(n[0],n[2])*180/Math.PI;
  const choices=[[a,b],[turn(180-a),turn(b+180)]];
  const cost=([x,y])=>turn(x-s.a)**2+turn(y-s.b)**2;
  const [x,y]=choices.sort((p,q)=>cost(p)-cost(q))[0].map(v=>Math.round(v*1e4)/1e4);
  return place(p,x,y,true,rollFor(u,x,y));
 }
 function tilt(a,b,resetRoll=false){
  if(!hasFlow||rawMode())return false;
  a=clamp(a,-180,180);b=clamp(b,-180,180);
  if(resetRoll)return place(voxel(),a,b,true,0);
  const [u,,n]=basis(),next=basis(a,b,0)[2];
  const sum=1+dot(n,next),k=sum>1e-8?dot(u,next)/sum:0;
  const axis=u.map((v,j)=>v-k*(n[j]+next[j]));
  return place(voxel(),a,b,true,rollFor(axis,a,b));
 }
 function setOffset(value){
  if(!hasFlow||rawMode()||!Number.isFinite(value))return false;
  const bounds=range(),amount=clamp(value,bounds.min,bounds.max)-bounds.value;
  if(Math.abs(amount)<1e-8)return false;
  const n=basis()[2],D=spacing();
  stop();cancelDraft();
  const moved=place(voxel().map((v,j)=>v+amount*n[j]/D[j]),s.a,s.b,false);
  if(moved)all();return moved;
 }
 function moveAlong(mm){return hasFlow&&!rawMode()&&setOffset(range().value+mm)}
 back.onclick=()=>{
  if(!previous||previous.volume!==vol||!measuring())return;
  stop();cancelDraft();
  const old=previous;previous=null;remember();
  const before=asKey();Object.assign(s,old.fields);changed(before);
  clearNote();chooseTool('cursor');all();
 };
 function anchor(g,f){
  const roi=activeROI();
  if(!roi||length(centerOf(roi))*f.k<12)return;
  g.save();g.strokeStyle=cyan;g.lineWidth=1.3;g.shadowColor='#000';g.shadowBlur=3;
  g.strokeRect(f.mx-3.5,f.my-3.5,7,7);g.restore();
 }

 function clip(points,B){
  const origin=voxel(),D=spacing(),end=last();
  for(let j=0;j<3;j++)for(const side of [-1,1]){
   const bound=side===-1?-.5:end[j]+.5;
   const dist=p=>side*((origin[j]-bound)*D[j]+p[0]*B[0][j]+p[1]*B[1][j]);
   const result=[];
   for(let i=0;i<points.length;i++){
    const a=points[(i+points.length-1)%points.length],b=points[i],u=dist(a),v=dist(b);
    if((u>0)!==(v>0))result.push([mix(a[0],b[0],u/(u-v)),mix(a[1],b[1],u/(u-v))]);
    if(v<=0)result.push(b);
   }
   points=result;
  }
  return points;
 }
 function path(g,vertices){
  for(let i=0;i<vertices.length;i++)i?g.lineTo(...vertices[i]):g.moveTo(...vertices[i]);
  g.closePath();
 }
 function stroke(g,color,width){
  g.strokeStyle='#071419a8';g.lineWidth=width+2;g.stroke();g.strokeStyle=color;g.lineWidth=width;g.stroke();
 }
 function draw(g,w,h,proj,pt,k){
  if(viewport&&viewport.volume!==vol)reset();
  back.hidden=!previous||previous.volume!==vol||previous.key===asKey()||!!dragging;
  back.style.top=hasLines()?'38px':'10px';
  const B=basis(),roi=activeROI(),O=pt(...voxel());
  const vec=v=>proj.vector(...v).slice(0,2),X=vec(B[0]),Y=vec(B[1]),N=vec(B[2]);
  const P=([u,v])=>[O[0]+k*(u*X[0]+v*Y[0]),O[1]+k*(u*X[1]+v*Y[1])];
  const size=clamp(Math.min(nx*dx,ny*dy,nz*dz)*.29,22,54);
  const half=Math.min(size,Math.max(12,Math.min(w,h)*.34/k));
  const polygon=clip([[-half,-.74*half],[half,-.74*half],[half,.74*half],[-half,.74*half]],B);
  const rect=polygon.map(P);
  const handles=[{key:'center',at:O,tip:'Move plane in view',cursor:'move'}];
  g.save();g.lineCap='round';g.lineJoin='round';
  if(rect.length>=3){
   g.beginPath();path(g,rect);
   g.fillStyle=dragging?'#51cfed38':'#51cfed21';g.fill();stroke(g,'#88e3fbd6',1.35);
   g.save();g.clip();

   const axis=unit([B[1][2],-B[0][2]]);
   const trace=length(axis)>.5?axis:(length(X)>length(Y)?[1,0]:[0,1]);
   const to=t=>P([t*trace[0]*half*2,t*trace[1]*half*2]);
   line(g,...to(-1),...to(1),'#bcf5ffbb',1,[5,4]);g.restore();
  }
  if(roi){
   g.beginPath();for(const ring of [outline(roi),...roi.holes||[]])path(g,ring.map(P));
   g.fillStyle='#ffca6e28';g.fill('evenodd');stroke(g,gold,1.9);
  }

  const face=length(N)<.16,sign=s.sign||1;
  const arrow=face?[0,-1]:unit(N.map(v=>sign*v));
  const span=clamp(Math.min(w,h)*.12,34,56);
  const at=d=>[O[0]+arrow[0]*d,O[1]+arrow[1]*d];
  const tip=at(span);
  const depth={key:'depth',at:tip,tip:'Move along normal',cursor:'ns-resize',dir:arrow,scale:face?1:Math.max(.3,length(N))};
  handles.push(depth);
  g.beginPath();g.moveTo(...at(7));g.lineTo(...at(face?span-10:span-5));
  if(face)g.setLineDash([3,4]);
  stroke(g,gold,1.8);g.setLineDash([]);
  g.save();g.translate(...tip);g.rotate(Math.atan2(arrow[1],arrow[0]));
  g.beginPath();
  if(face){
   g.moveTo(-10,0);g.lineTo(-3,-6);g.lineTo(-3,-1.6);g.lineTo(3,-1.6);g.lineTo(3,-6);
   g.lineTo(10,0);g.lineTo(3,6);g.lineTo(3,1.6);g.lineTo(-3,1.6);g.lineTo(-3,6);g.closePath();
  }else{
   g.moveTo(5,0);g.lineTo(-7,-6);g.lineTo(-5,0);g.lineTo(-7,6);g.closePath();
  }
  g.strokeStyle=dark;g.lineWidth=2.4;g.stroke();g.fillStyle=gold;g.fill();g.restore();

  function handle(key,axis,extent,derivative){
   const candidates=[];
   for(const polarity of [1,-1]){
    const v=B[key==='a'?1:0],D=spacing(),p=voxel(),end=last();
    let reach=extent;
    for(let j=0;j<3;j++){
     const u=polarity*v[j];
     if(Math.abs(u)>1e-8)reach=Math.min(reach,((u>0?end[j]+.5:-.5)-p[j])*D[j]/u);
    }
    const edge=[O[0]+polarity*axis[0]*reach*k,O[1]+polarity*axis[1]*reach*k];
    const a=[clamp(edge[0],15,w-26),clamp(edge[1],16,h-34)];
    const gap=Math.min(...handles.map(q=>dist(q.at,a)));
    candidates.push({edge,at:a,polarity,reach,score:Math.min(gap,40)-.5*dist(a,edge)});
   }
   const chosen=candidates.sort((a,b)=>b.score-a.score)[0];
   if(chosen.score<23){
    let best=-Infinity;
    for(let i=0;i<12;i++){
     const a=i*tau/12,p=[clamp(O[0]+Math.cos(a)*39,15,w-25),clamp(O[1]+Math.sin(a)*39,15,h-34)];
     const score=Math.min(...handles.map(q=>dist(q.at,p)))-.2*dist(chosen.edge,p);
     if(score>best){best=score;chosen.at=p}
    }
   }
   if(dist(chosen.edge,chosen.at)>4)line(g,...chosen.edge,...chosen.at,'#88e3fbbb',1,[3,3]);
   const [x,y]=chosen.at,on=dragging?.key===key;
   g.fillStyle=on?cyan:dark;g.beginPath();g.arc(x,y,on?10:8.5,0,tau);g.fill();stroke(g,cyan,1.3);
   g.font='600 10px system-ui';label(g,key==='a'?'U':'V',x,y,on?dark:cyan,'center');
   const dir=length(derivative)>.24?unit(derivative.map(v=>chosen.polarity*v)):key==='a'?[0,-1]:[1,0];
   handles.push({key,at:chosen.at,dir,tip:key==='a'?'Rotate around U':'Rotate around V',cursor:'grab',
    scale:clamp(k*chosen.reach*length(derivative),42,125)});
  }
  handle('a',Y,.74*half,N);
  handle('b',X,half,N.map(x=>-x));
  g.save();g.translate(...O);
  g.fillStyle=dragging?.key==='center'?cyan:dark;g.fillRect(-5,-5,10,10);
  g.beginPath();g.rect(-5,-5,10,10);stroke(g,cyan,1.6);
  g.restore();
  if(dragging){
   const message=dragging.key==='depth'?range().value.toFixed(1)+' mm':
    dragging.key==='center'?'XYZ  '+voxel().map(n=>(n+1).toFixed(1)).join(' / '):'X '+(+s.a.toFixed(1))+'°   Y '+(+s.b.toFixed(1))+'°';
   g.font='12px system-ui';const tw=g.measureText(message).width;
   g.fillStyle='#09151de8';g.fillRect((w-tw)/2-9,7,tw+18,24);label(g,message,w/2,19,'#d8f8ff','center');
  }
  g.restore();
  viewport={handles,volume:vol,k,U:proj.U,V:proj.V};
  projectInfo.plane=Object.fromEntries(handles.map(q=>[q.key,q.at.slice()]));
 }
 function hit(e){
  if(!hasFlow||!measuring()||viewport?.volume!==vol||e.shiftKey)return null;
  const p=[e.offsetX,e.offsetY],r=e.pointerType==='touch'?19:13;
  return viewport.handles.reduce((best,h)=>{
   const d=dist(h.at,p);return d<r&&(!best||d<dist(best.at,p))?h:best;
  },null);
 }
 function block(e){e.stopImmediatePropagation();e.preventDefault()}
 function update(){
  if(!dragging)return;
  const {key,init,dx:du,dy:dv,n,bounds,k,U,V,dir,scale}=dragging;
  if(!measuring()||dragging.volume!==vol)return;
  const p=[init.x,init.y,init.z],D=spacing();
  let moved;
  if(key==='center'){
   moved=place(p.map((q,j)=>q+(du*U[j]+dv*V[j])/(k*D[j])),init.a,init.b);
  }else{
   const pixels=du*dir[0]+dv*dir[1];
   if(key==='depth'){
    const mm=clamp(pixels*init.sign/(k*scale),bounds.min-bounds.value,bounds.max-bounds.value);
    moved=place(p.map((q,j)=>q+mm*n[j]/D[j]),init.a,init.b,false);
   }else{
    const t=pixels/scale,c=Math.cos(t),sn=Math.sin(t),[u,v]=basis(init.a,init.b,init.roll);
    const normal=n.map((x,j)=>x*c+(key==='a'?-v[j]:u[j])*sn);
    const axis=key==='a'?u:u.map((x,j)=>x*c-n[j]*sn);
    moved=orient(p,axis,normal);
   }
  }
  if(moved)all();
 }
 function finish(e,canceled=false){
  if(!dragging||e.pointerId!==dragging.id)return;
  block(e);cancelAnimationFrame(frameId);frameId=0;
  const d=dragging,valid=measuring()&&d.volume===vol;
  if(valid&&!canceled){
   d.dx=e.clientX-d.x;d.dy=e.clientY-d.y;update();
  }
  dragging=null;canvas.style.cursor='';
  if(!valid)return;
  if(canceled){const key=asKey();Object.assign(s,d.init);changed(key);all()}
  else{
   project();
   if(d.annotated&&d.keyBefore!==asKey()&&!hasMarks(marks[asKey()]))toast(planeNote);
  }
 }
 canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||dragging)return;
  const h=hit(e);if(!h)return;
  block(e);stop();cancelDraft();
  dragging={...h,...viewport,init:saved(),x:e.clientX,y:e.clientY,dx:0,dy:0,id:e.pointerId,
   n:basis()[2],bounds:range(),annotated:hasMarks(marks[asKey()]),keyBefore:asKey()};
  canvas.style.cursor='grabbing';canvas.setPointerCapture(e.pointerId);
 },true);
 canvas.addEventListener('pointermove',e=>{
  if(!dragging){
   const h=hit(e);canvas.style.cursor=h?.cursor||'';
   if(h)canvas.title=h.tip;else canvas.removeAttribute('title');
   return;
  }
  if(e.pointerId!==dragging.id)return;
  block(e);dragging.dx=e.clientX-dragging.x;dragging.dy=e.clientY-dragging.y;
  if(!frameId)frameId=requestAnimationFrame(()=>{frameId=0;update()});
 },true);
 canvas.addEventListener('pointerup',e=>finish(e),true);
 canvas.addEventListener('pointercancel',e=>finish(e,true),true);
 canvas.addEventListener('lostpointercapture',e=>{if(dragging)finish(e,true)},true);
 canvas.addEventListener('dblclick',e=>{if(hit(e))block(e)},true);
 canvas.addEventListener('wheel',e=>{if(dragging)block(e)},{capture:true,passive:false});
 new MutationObserver(()=>{if(!measuring()){back.hidden=true;canvas.style.cursor='';canvas.removeAttribute('title')}})
  .observe($('right'),{attributes:true,attributeFilter:['class']});
 return {range,moveAlong,setOffset,place,orient,tilt,draw,anchor,reset};
})();
