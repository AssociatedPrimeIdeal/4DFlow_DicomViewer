const plane2D=(()=>{
 const host=document.createElement('div');
 host.id='planeLocators';host.setAttribute('role','group');host.setAttribute('aria-label','Orthogonal plane locators');
 $('slices').append(host);
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const voxel=()=>[s.x,s.y,s.z],spacing=()=>[dx,dy,dz];
 const centerMM=()=>[s.x*dx,s.y*dy,s.z*dz];
 const toMM=(q,origin,h,v)=>origin.map((c,j)=>c+h[j]*q[0]+v[j]*q[1]);
 const opposite=v=>v.map(x=>-x);
 const colors=['#ef9f84','#bba5f8'],aqua='#65e1ed',orange='#ffb359';
 const orientation=()=>[s.a,s.b,s.roll||0].join('|');
 const measureBasis=()=>basis(s.a,s.b,s.roll||0);
 const hint='Click to position · Drag an orange tip to tilt · Shift + drag to pan · Middle drag to window · Scroll for slices · Ctrl + scroll to zoom';
 let refs,study,gesture,pending=0,lastOrientation='';
 const presets=document.createElement('div');
 presets.className='seg';presets.id='measureField';presets.setAttribute('role','group');presets.setAttribute('aria-label','Measurement field of view');
 $('tilt').after(presets);
 for(const [name,title]of [['Local','Center on the selected position'],['Fit','Show the full image']]){
  const b=textElement('button',name);b.title=title;
  b.onclick=()=>{stop();cancelDraft();resetView(name==='Fit');sliceRender()};
  presets.append(b);
 }
 const views=['U','V'].map((name,index)=>{
  const card=document.createElement('section'),c=document.createElement('canvas');
  card.className='scan planeLocator';c.id='plane'+name+'N';c.tabIndex=0;
  const heading=document.createElement('div'),title=textElement('span',name+' – N'),read=textElement('span','');
  heading.className='p2Heading';title.style.color=colors[index];heading.append(title,read);
  c.title=hint;c.setAttribute('aria-label',name+' and normal reference. Arrow keys move. Shift and left or right tilt.');
  card.append(c,heading);host.append(card);
  return {index,c,read,cache:document.createElement('canvas'),key:'',geometry:null,pan:[0,0],zoom:1};
 });
 function align(){
  refs=measureBasis();study=vol;lastOrientation=orientation();
  for(const v of views){v.key='';v.pan=[0,0]}
 }
 function mainScale(w,h,B){
  const size=[nx*dx,ny*dy,nz*dz];
  const span=e=>dot(e.map(Math.abs),size);
  const fit=Math.min(w/span(B[0]),h/span(B[1]));
  return s.fitPlane?fit:Math.max(fit,Math.min(w,h)/clamp(Math.min(...size)*.78,72,105));
 }
 function resetView(fit=false){
  if(!hasFlow||!vol)return;
  const offset=[(s.x-(nx-1)/2)*dx,(s.y-(ny-1)/2)*dy,(s.z-(nz-1)/2)*dz];
  s.zoom=1;s.fitPlane=fit;
  [s.panU,s.panV]=fit?[0,0]:measureBasis().slice(0,2).map(e=>dot(offset,e));
  for(const view of views)view.zoom=1;
  align();
 }
 function switchMode(mode){
  if(!hasFlow||!vol||s.mode===mode)return;
  if(mode==='measure'){
   const p=s.measureCenter;
   if(p&&!s.newReviewPlane&&s.x===p[0]&&s.y===p[1]&&s.z===Math.round(p[2]))s.z=p[2];
   s.reviewField={panU:s.panU,panV:s.panV,zoom:s.zoom};
  }else if(measuring()){
   s.measureCenter=voxel();
   if(s.reviewField)Object.assign(s,s.reviewField);
  }
 }
 function tilt(d,r){
  const {u,v,n}=d,cs=Math.cos(r),sn=Math.sin(r);
  function rotate(axis){
   const x=dot(axis,u),y=dot(axis,v);
   return toMM([x*cs-y*sn-x,x*sn+y*cs-y],axis,u,v);
  }
  return plane3D.orient(d.p,rotate(d.axisU),rotate(n));
 }
 function move(d,u,v){
  const target=toMM([u,v],d.mm,d.u,d.v),D=spacing();
  return plane3D.place(target.map((x,i)=>x/D[i]),d.a,d.b,!s.fitPlane);
 }
 function background(view,o){
  const {u,v,w,h,k,origin}=o;
  const raw=nativePixels&&source?.series?.[0]?.windows?.[T*nz+Math.round(s.z)];
  const key=[T,w,h,k,...u,...v,...origin,s.mwin,s.mlevel,raw?.[0],raw?.[1]].join('/');
  if(key===view.key)return view.cache;
  const off=view.cache,iw=off.width=Math.min(512,Math.ceil(w)),ih=off.height=Math.min(420,Math.ceil(h));
  const g=off.getContext('2d'),im=g.createImageData(iw,ih),data=new Uint32Array(im.data.buffer);
  const q=[0,0,0,0],D=spacing(),sx=w/k/iw,sy=h/k/ih;
  const du=u.map((x,i)=>x*sx/D[i]),dv=v.map((x,i)=>x*sy/D[i]);
  const start=origin.map((x,i)=>x/D[i]-.5*((iw-1)*du[i]+(ih-1)*dv[i]));
  const width=raw?s.mwin*raw[0]/vol.magMax:s.mwin;
  const level=raw?(raw[1]+(s.mlevel-.5)*raw[0])/vol.magMax:s.mlevel;
  for(let y=0,i=0;y<ih;y++){
   let a=start[0]+dv[0]*y,b=start[1]+dv[1]*y,c=start[2]+dv[2]*y;
   for(let x=0;x<iw;x++,i++,a+=du[0],b+=du[1],c+=du[2]){
    if(!interp(T,a,b,c,q))continue;
    const l=clamp((q[0]/255-level)/Math.max(width,.0001)+.5,0,1);
    data[i]=0xff000000|65793*Math.round(255*l);
   }
  }
  g.putImageData(im,0,0);view.key=key;return off;
 }
 function geometry(view,w,h){
  const u=refs[view.index],v=opposite(refs[2]),n=basis()[2];
  const span=clamp(Math.min(nx*dx,ny*dy,nz*dz)*1.12,87,154);
  const k=Math.min(w,h)/span*view.zoom;
  const held=gesture?.view===view&&gesture.kind==='move';
  const origin=held?gesture.origin:toMM(view.pan,centerMM(),u,v);
  const delta=centerMM().map((q,i)=>q-origin[i]);
  const cx=w/2+dot(delta,u)*k,cy=h/2+dot(delta,v)*k;
  const xx=dot(n,u),yy=dot(n,v),len=Math.hypot(xx,yy);
  const dir=len<1e-6?[1,0]:[-yy/len,xx/len];
  const angle=Math.atan2(dir[1],dir[0]);
  const tips=[-1,1].map(j=>{
   const ix=j*dir[0],iy=j*dir[1];
   const reach=Math.max(0,Math.min(
    Math.abs(ix)<1e-8?Infinity:((ix>0?w-13:13)-cx)/ix,
    Math.abs(iy)<1e-8?Infinity:((iy>0?h-12:24)-cy)/iy
   ));
   return [cx+ix*reach,cy+iy*reach];
  });
  return {u,v,w,h,k,cx,cy,origin,n,tips,dir,angle,len,axisU:basis()[0]};
 }
 function drawSide(view){
  const ctx=prepare(view.c);if(!ctx)return;
  const {g,w,h}=ctx;
  const f=view.geometry=geometry(view,w,h),{cx,cy,dir,tips,angle,len,k}=f;
  g.drawImage(background(view,f),0,0,w,h);
  const deg=angle*180/Math.PI;
  view.read.textContent=len<1e-5?'Parallel':(deg>.05?'+':'')+deg.toFixed(1)+'°';
  g.save();g.shadowColor='#000';g.shadowBlur=2;
  line(g,cx,22,cx,h-8,colors[1-view.index]+'ac',1,[4,4]);
  if(len>=1e-5){
   for(const [i,pos]of tips.entries()){
    const r=Math.hypot(pos[0]-cx,pos[1]-cy);
    if(r<12)continue;
    const side=i?1:-1,x=cx+side*dir[0]*10,y=cy+side*dir[1]*10;
    line(g,x,y,...pos,'#041c26ba',3.3);
    line(g,x,y,...pos,aqua,1.4);
    g.save();g.translate(...pos);g.rotate(angle+(i?0:Math.PI));g.beginPath();
    g.moveTo(4,0);g.lineTo(-7,-5.4);g.lineTo(-7,5.4);g.closePath();
    g.fillStyle=orange;g.strokeStyle='#2f1910';g.lineWidth=1.5;g.stroke();g.fill();g.restore();
   }
   g.save();g.translate(cx,cy);g.rotate(angle-Math.PI/2+(s.sign<0?Math.PI:0));
   g.beginPath();g.moveTo(8,0);g.lineTo(23,0);g.lineTo(18,-4);g.moveTo(23,0);g.lineTo(18,4);
   g.strokeStyle='#061214';g.lineWidth=3.3;g.stroke();g.strokeStyle='#f8ce78';g.lineWidth=1.5;g.stroke();g.restore();
  }
  g.beginPath();g.arc(cx,cy,4.5,0,tau);g.fillStyle='#071719af';g.fill();
  g.strokeStyle=aqua;g.lineWidth=1.8;g.stroke();
  g.font='600 10px system-ui';
  if(cx>52&&cx<w-52)label(g,'N',cx,15,'#f7cf83','center');
  const mm=[.25,.5,1,2,5,10,20,50,100,200].filter(n=>n*k<Math.min(w*.23,60)).pop();
  if(mm&&h>96){
   const y=h-13,end=12+mm*k;
   line(g,12,y,end,y,'#e6e6ea');
   for(const x of [12,end])line(g,x,y-3,x,y+3,'#e6e6ea');
   label(g,mm+' mm',end+5,y,'#e6e6ea');
  }
  g.restore();
 }
 function uvGuide(){
  const f=screens[0],canvas=canvasList[0];
  if(!f||!canvas.clientWidth||f.w<115||!s.a&&!s.b&&!s.roll&&goodDirs(s.grid))return;
  const g=canvas.getContext('2d');
  g.save();g.font='600 11px system-ui';g.shadowColor='#000';g.shadowBlur=3;

  for(let j=0;j<2;j++){
   const pt=j===0?f.xy(1,0):f.xy(0,1);
   const a=(pt[0]-f.mx)/f.k,b=(pt[1]-f.my)/f.k;
   const x=f.w*.5+a*(f.w*.5-16),y=f.h*.5+b*(f.h*.5-35);
   label(g,j?'V':'U',x,y,colors[j],'center');
  }
  g.restore();
 }
 function draw(){
  if(!measuring()||!hasFlow||!vol||!host.clientWidth)return;
  if(study!==vol){gesture=null;align()}
  if(!gesture&&lastOrientation!==orientation())align();
  for(const [i,b]of Array.from(presets.children).entries())b.setAttribute('aria-pressed',s.zoom===1&&!!s.fitPlane===!!i);
  uvGuide();views.forEach(drawSide);
 }
 function makeGesture(view,kind,e){
  const f=view.geometry;
  stop();cancelDraft();
  const [x,y]=[e.offsetX,e.offsetY];
  gesture={...f,view,kind,start:[x,y],rotAngle:Math.atan2(y-f.cy,x-f.cx),id:e.pointerId,
   p:voxel(),mm:centerMM(),a:s.a,b:s.b,roll:s.roll||0,panU:s.panU,panV:s.panV,study:vol,
   pan:view.pan.slice(),mwin:s.mwin,mlevel:s.mlevel,grab:Math.hypot(x-f.cx,y-f.cy)<=11};
  view.c.setPointerCapture(e.pointerId);
  view.c.style.cursor=kind==='window'?'move':'grabbing';
 }
 function dragKind(view,e){
  if(e.button===1)return 'window';
  if(e.shiftKey)return 'pan';
  const f=view.geometry;
  return f?.len>=1e-5&&f.tips.some(([x,y])=>Math.hypot(e.offsetX-x,e.offsetY-y)<=(e.pointerType==='touch'?18:12))?'rotate':'move';
 }
 function drag(){
  pending=0;
  const d=gesture;if(!d?.point||!measuring()||d.study!==vol)return;
  const [x,y]=d.point,du=x-d.start[0],dv=y-d.start[1];
  if(d.kind==='pan'){
   d.view.pan=[d.pan[0]-du/d.k,d.pan[1]-dv/d.k];
   drawSide(d.view);return;
  }
  if(d.kind==='window'){
   s.mwin=clamp(d.mwin*Math.exp(du/160),.01,4);
   s.mlevel=clamp(d.mlevel+dv/300,-1,2);
   sliceRender();return;
  }
  let moved;
  if(d.kind==='rotate'){
   if(Math.hypot(y-d.cy,x-d.cx)<10)return;
   moved=tilt(d,Math.atan2(y-d.cy,x-d.cx)-d.rotAngle);
  }else{
   moved=move(d,(d.grab?du:x-d.cx)/d.k,(d.grab?dv:y-d.cy)/d.k);
  }
  if(moved){lastOrientation=orientation();all()}
 }
 function finish(abort){
  if(!gesture)return;
  cancelAnimationFrame(pending);pending=0;
  const d=gesture;
  if(!abort)drag();
  gesture=null;
  if(d.view.c.hasPointerCapture(d.id))d.view.c.releasePointerCapture(d.id);
  d.view.c.style.cursor='crosshair';
  if(d.study!==vol||!measuring())return;
  if(abort){
   d.view.pan=d.pan;s.mwin=d.mwin;s.mlevel=d.mlevel;
   plane3D.place(d.p,d.a,d.b,false,d.roll);s.panU=d.panU;s.panV=d.panV;
   lastOrientation=orientation();all();return;
  }
  if(d.kind==='move'){
   const delta=d.origin.map((x,i)=>x-centerMM()[i]);
   d.view.pan=[dot(delta,d.u),dot(delta,d.v)];
   if(Math.abs(d.view.pan[0])*d.k>d.w/2-21||Math.abs(d.view.pan[1])*d.k>d.h/2-25)d.view.pan=[0,0];
  }
  if(Math.abs(dot(refs[2],basis()[2]))<.06)align();
  views.forEach(drawSide);
 }
 function block(e){e.preventDefault();e.stopImmediatePropagation()}
 function browseSide(view,dir){
  const axis=refs[1-view.index],D=spacing(),step=dir/Math.hypot(...axis.map((v,i)=>v/D[i]));
  const p=voxel().map((x,i)=>x+axis[i]*step/D[i]);
  if(plane3D.place(p,s.a,s.b,!s.fitPlane))all();
 }
 function events(view){
  const c=view.c;
  c.addEventListener('pointerdown',e=>{
   if(e.button>1||gesture||!measuring()||!hasFlow||!view.geometry)return;
   block(e);makeGesture(view,dragKind(view,e),e);
  });
  c.addEventListener('pointermove',e=>{
   if(!gesture){
    c.style.cursor=dragKind(view,e)==='move'?'crosshair':'grab';
    return;
   }
   if(gesture.view!==view||gesture.id!==e.pointerId)return;
   block(e);gesture.point=[e.offsetX,e.offsetY];if(!pending)pending=requestAnimationFrame(drag);
  });
  c.addEventListener('pointerup',e=>{
   if(gesture?.view!==view||gesture.id!==e.pointerId)return;
   block(e);gesture.point=[e.offsetX,e.offsetY];finish(false);
  });
  for(const name of ['pointercancel','lostpointercapture'])c.addEventListener(name,e=>{
   if(gesture?.view===view&&gesture.id===e.pointerId)finish(true);
  });
  c.addEventListener('auxclick',e=>{if(e.button===1)block(e)});
  c.addEventListener('wheel',e=>{
   block(e);if(gesture||!view.geometry||!e.deltaY)return;
   stop();cancelDraft();
   const dir=Math.sign(e.deltaY);
   if(e.ctrlKey||e.metaKey){
    const {w,h,k}=view.geometry,before=view.zoom;
    view.zoom=clamp(before*Math.exp(-dir*.16),.2,12);
    const delta=(1-before/view.zoom)/k;
    view.pan[0]+=(e.offsetX-w/2)*delta;
    view.pan[1]+=(e.offsetY-h/2)*delta;
    drawSide(view);
   }else browseSide(view,dir);
  },{passive:false});
  c.addEventListener('keydown',e=>{
   if(!e.key.startsWith('Arrow')||!view.geometry||!measuring())return;
   block(e);stop();cancelDraft();
   const d={...view.geometry,p:voxel(),mm:centerMM(),a:s.a,b:s.b};
   const x=+(e.key==='ArrowRight')-(e.key==='ArrowLeft'),y=+(e.key==='ArrowDown')-(e.key==='ArrowUp');
   const pitch=Math.min(dx,dy,dz);
   if(e.shiftKey?tilt(d,rad(x||y)):move(d,x*pitch,y*pitch)){
    lastOrientation=orientation();all();
   }
  });
 }
 views.forEach(events);
 document.addEventListener('keydown',e=>{if(gesture&&e.key==='Escape'){block(e);finish(true)}},true);
 return {draw,align,mainScale,switchMode,resetView};
})();
