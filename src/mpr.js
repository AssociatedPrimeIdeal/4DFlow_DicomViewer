const rawCache=new Map(),rawJobs=new Map(),stackCache=new Map();
let rawBytes=0,preTimer,drawTimer,rawPosition=0,scanGeneration=0;
const mpl={on:false,volume:null,pos:[0,0,0],grids:[],layout:null,building:false};
function resetFrames(){
 forgetPixels();
 clearTimeout(preTimer);clearTimeout(drawTimer);scanGeneration++;
 rawCache.clear();rawJobs.clear();stackCache.clear();rawBytes=0;
 mpl.on=false;mpl.view=null;mpl.volume=null;mpl.layout=null;mpl.job=null;mpl.building=false;mpl.grids=[];
 $('viewsBox').classList.remove('triplanar');$('mprSide').hidden=true;$('toggleMpr').setAttribute('aria-pressed','false');
 $('mprState').textContent='';$('rawLabel').hidden=true;
}
const rawId=(i,j)=>i+':'+j;
function stampFrame(key,image){
 if(!rawCache.has(key))rawBytes+=image.pixels.byteLength;
 rawCache.delete(key);rawCache.set(key,image);
 while(rawCache.size>512||rawBytes>82*1024*1024){
  const id=rawCache.keys().next().value;if(id===undefined)break;
  rawBytes-=rawCache.get(id).pixels.byteLength;rawCache.delete(id);
 }
 return image;
}
function readFrameCached(src,i,j){
 const key=rawId(i,j);
 if(src!==source)return Promise.reject(Error('Study has changed.'));
 if(resident.has(key))return Promise.resolve(resident.get(key));
 if(rawCache.has(key))return Promise.resolve(stampFrame(key,rawCache.get(key)));
 if(rawJobs.has(key))return rawJobs.get(key);
 const job=src.frame(i,j).then(image=>src===source?stampFrame(key,image):image);
 rawJobs.set(key,job);job.finally(()=>{if(rawJobs.get(key)===job)rawJobs.delete(key)}).catch(()=>{});
 return job;
}
async function fetchSpan(src,i,a,b,concurrency=4,current=()=>true){const frames=[]; for(let j=a;j<b&&current()&&src===source;j+=8){const batch=Array.from({length:Math.min(8,b-j)},(_,k)=>readFrameCached(src,i,j+k));frames.push(...await Promise.all(batch))}return frames}
function planRead(i,j){
 clearTimeout(preTimer);
 if(preloadToken||resident.size||source?.nativeFrame)return;
 const src=source,q=src.series[i];if(q.count<2)return;
 const d=Math.sign(j-rawPosition)||1;rawPosition=j;
 preTimer=setTimeout(()=>{
  if(src!==source||!rawMode()||R.i!==i||rawJobs.size>10)return;
  const span=clamp(Math.floor(6e6/(q.cols*q.rows*4)),1,18);
  const a=Math.max(0,j-(d>0?3:span)),b=Math.min(q.count,j+(d>0?span:3)+1);
  fetchSpan(src,i,a,b,2).catch(()=>{});
 },playing?5:80);
}
function hasPreview(i){
 if(source?.nativeFrame)return false;
 const q=source?.series[i];
 return linkedFrames()&&q&&Number.isInteger(q.flowChannel)&&q.flowChannel>=0&&q.flowChannel<4&&Number.isFinite(q.flowGain)&&q.cols===nx&&q.rows===ny;
}
function previewFrame(i,j){
 const q=source.series[i],c=q.flowChannel,pixels=new Float32Array(nx*ny),k=nx*ny*j*4+c;
 if(c===0){for(let p=0;p<pixels.length;p++)pixels[p]=D[k+p*4]*q.flowGain}
 else{for(let p=0;p<pixels.length;p++)pixels[p]=(D[k+p*4]-128)*sc*q.flowGain}
 const ww=Math.abs(q.flowGain)*(c?vol.venc*2:255);
 return {preview:true,pixels,meta:{cols:nx,rows:ny,ww,wc:c?0:ww/2,invert:false,spacing:[dx,dy]}};
}
function showNative(img,init){
 const m=img.meta;
 if(init||!Number.isFinite(R.wc)||R.seriesDisplayed!==R.i||R.previewWindow){
  R.ww=m.ww;R.wc=m.wc;R.previewWindow=!!img.preview;
 }
 R.seriesDisplayed=R.i;R.img=img;R.canvas=null;R.pending=false;$('rawError').hidden=true;$('rawProbe').textContent='';
 $('rawLabel').hidden=!img.preview;$('rawLabel').textContent='8-bit preview';
 $('sourceDims').textContent=m.cols+' × '+m.rows+(m.spacing?' · '+m.spacing.map(v=>+v.toFixed(3)).join(' × ')+' mm':'');
 if(!linkedFrames())$('ms').textContent=img.preview?'':m.totalFrames>1?'Frame '+m.frame:'Inst. '+(m.instance??R.j+1);
 all();
}
function currentCoord(){
 const q=source.series[R.i];
 if(linkedFrames())return {n:nz,z:R.j%nz,phase:Math.floor(R.j/nz),phases:nt};
 if(mpl.on&&mpl.volume&&mpl.volume.i===R.i){
  const idx=mpl.volume.ids.indexOf(R.j);if(idx>=0)return {n:mpl.volume.ids.length,z:idx};
 }
 return {n:q.count,z:R.j};
}
async function loadRaw(init=false){
 if(!rawMode()||!source)return;
 const seq=++loadToken,src=source,q=source.series[R.i],i=R.i,j=R.j;
 const prev=R.seriesDisplayed;
 const info=currentCoord(),linked=linkedFrames(),nn=linked?nt:q.count;
 $('timeLabel').textContent=linked?'Phase':'Image';$('time').max=nn-1;track('time',linked?info.phase:j);
 $('frame').textContent=(linked?info.phase+1:j+1)+' / '+nn;
 $('ms').textContent=linked?timeText(info.phase):'';
 $('play').disabled=nn===1;
 $('sourceName').textContent=seriesTitle(q);
 $('stackLabel').textContent='Slice '+(info.z+1)+' / '+info.n;$('stackRange').max=info.n-1;track('stackRange',info.z);
 $('toggleMpr').disabled=q.count<2;
 if(init){R.grid=q.grid||null;list('#seriesList button').forEach((b,a)=>b.setAttribute('aria-pressed',a===i));fillStudyMeta()}
 if(!$('inspector').hidden){clearTimeout(tagTimer);tagTimer=setTimeout(()=>{if(source===src&&seq===loadToken)refreshTags()},playing?250:65)}
 const cache=resident.get(rawId(i,j))||rawCache.get(rawId(i,j))||(src.nativeFrame?stampFrame(rawId(i,j),src.nativeFrame(i,j)):null);
 if(init&&prev!==i){mpl.volume=null;mpl.pos=[Math.floor(q.cols/2),Math.floor(q.rows/2),info.z]}
 if(cache)showNative(cache,init);
 else if(hasPreview(i))showNative(previewFrame(i,j),init);
 else{
  R.pending=true;const m=$('rawError');m.hidden=true;
  clearTimeout(drawTimer);
  drawTimer=setTimeout(()=>{if(seq===loadToken&&R.pending){m.hidden=false;m.textContent='Reading image…'}},150);
  if(init){const c=$('raw');c.getContext('2d').clearRect(0,0,c.width,c.height);$('rawWindow').textContent='';$('rawProbe').textContent=''}
 }
 if(linked&&mpl.on)updateMpr();
 const valid=()=>seq===loadToken&&src===source&&rawMode()&&R.i===i&&R.j===j;
 if(playing&&!cache&&hasPreview(i))return;
 if(!cache&&!init&&!playing&&src.assembled&&hasPreview(i)){
  const now=performance.now(),rapid=R.waitingSource&&now-(R.lastMove||0)<75;R.lastMove=now;
  R.waitingSource=true;
  if(rapid){await new Promise(resolve=>setTimeout(resolve,66));if(!valid())return}
 }
 if(!cache){
  try{
   const img=await readFrameCached(src,i,j);if(!valid())return;R.waitingSource=false;
   showNative(img,init&&prev!==i);
  }catch(e){
   if(!valid())return;
   if(R.img?.preview){$('rawLabel').textContent='Preview · Source unavailable';return}
   R.img=null;R.pending=false;$('rawError').hidden=false;$('rawError').textContent=e.message;
   const c=$('raw');c.getContext('2d').clearRect(0,0,c.width,c.height);return;
  }
 }
 if(!valid())return;
 planRead(i,j);
 if(mpl.on&&!linked)updateMpr();else if(!mpl.on)$('mprState').textContent=linked?'Source stack':'';
}
function sourceStep(z){
 stop();cancelDraft();const q=currentCoord();z=clamp(z,0,q.n-1);
 if(linkedFrames())R.j=q.phase*nz+z;
 else if(mpl.on&&mpl.volume?.i===R.i&&mpl.volume.ids.includes(R.j))R.j=mpl.volume.ids[z];
 else R.j=z;
 return loadRaw();
}
function orientationName(v,defaultLabel){
 if(!v||v.length!==3)return defaultLabel;
 const n=v.map(Math.abs);if(Math.max(...n)<.94)return defaultLabel;
 return ['Sagittal','Coronal','Axial'][n.indexOf(Math.max(...n))];
}
function mprToggle(on){
 if(!rawMode())return;
 if(on&&source.series[R.i].count<2)return toast('Open a series with at least two slices for MPR.');
 mpl.on=on;mpl.volume=null;mpl.job=null;mpl.building=false;
 $('viewsBox').classList.toggle('triplanar',on);$('mprSide').hidden=!on;$('toggleMpr').setAttribute('aria-pressed',on);
 $('mprState').textContent=on?'Preparing views…':'';
 const q=source.series[R.i];mpl.pos=[linkedFrames()?Math.round(s.x):Math.floor(q.cols/2),linkedFrames()?Math.round(s.y):Math.floor(q.rows/2),currentCoord().z];
 if(on){chooseTool('cursor');updateMpr()}
 else{const cur=currentCoord();$('stackRange').max=cur.n-1;track('stackRange',cur.z);$('stackLabel').textContent='Slice '+(cur.z+1)+' / '+cur.n}
 requestAnimationFrame(()=>{paintRaw();paintMpr()});
}
function mprCross(g,w,h,x,y,col){
 if(x>=0&&x<w&&y>=0&&y<h){
  for(const [color,l] of [['#18181480',2],[col,1]]){
   line(g,0,y,x-5,y,color,l);line(g,x+5,y,w,y,color,l);
   line(g,x,0,x,y-5,color,l);line(g,x,y+5,x,h,color,l);
  }
 }
}
function positionStack(frames,at){
 const a=frames[at],axis=a?.iop;
 if(!axis||!a?.ipp||!a?.spacing)throw Error('MPR needs slice positions, directions and pixel spacing.');
 const [x,y,z,u,v,w]=axis,n=[y*w-z*v,z*u-x*w,x*v-y*u];
 if(Math.abs(Math.hypot(...n)-1)>.001)throw Error('Invalid plane geometry.');
 const dot=(a,b)=>a.reduce((v,x,k)=>v+x*b[k],0);
 const timed=(k)=>frames.some(d=>d[k]!=null&&d[k]!==a[k]);
 const dim=timed('temporal')?'temporal':timed('trigger')?'trigger':null;
 const points=[];
 frames.forEach((m,j)=>{
  if(dim&&m[dim]!==a[dim])return;
  if(!m.ipp||!m.iop||!m.spacing||m.rows!==a.rows||m.cols!==a.cols||
   m.iop.some((x,k)=>Math.abs(x-axis[k])>.001)||m.spacing.some((x,k)=>Math.abs(x-a.spacing[k])>.001)||
   m.frameUID!==a.frameUID)throw Error('Mixed DICOM geometry. Open one stack for MPR.');
  const d=m.ipp.map((x,i)=>x-a.ipp[i]);
  if(Math.abs(dot(d,axis))>.15||Math.abs(dot(d,axis.slice(3)))>.15)throw Error('Shifted slices cannot be reconstructed on this grid.');
  points.push([dot(m.ipp,n),j]);
 });
 points.sort((a,b)=>a[0]-b[0]);
 if(points.length<2)throw Error('No spatial stack in this phase.');
 const step=(points.at(-1)[0]-points[0][0])/(points.length-1);
 if(step<.001||points.some((p,j)=>Math.abs(p[0]-points[0][0]-step*j)>Math.max(.05,step*.03)))throw Error('Uneven spacing or repeated positions. Select a single regular volume.');
 return {ids:points.map(p=>p[1]),spacing:[...a.spacing,step],iop:axis};
}
async function assembleMpr(src,i,j){
 const q=src.series[i],size=q.count*q.rows*q.cols;
 if(!src.meta&&size>40e6||q.count>14000)throw Error('Select one smaller 3D acquisition for MPR.');
 let records=src.meta?null:await fetchSpan(src,i,0,q.count),headers=records?.map(a=>a.meta);
 if(!headers){
  headers=[];for(let n=0;n<q.count;n+=32){
   if(src!==source)throw Error('Study changed.');
   const ar=await Promise.all(Array.from({length:Math.min(q.count-n,32)},(_,k)=>src.meta(i,n+k)));
   headers.push(...ar.map(m=>({...m,cols:m.cols||q.cols,rows:m.rows||q.rows})));
  }
 }
 const geo=positionStack(headers,j);
 if(geo.ids.length*q.rows*q.cols>50e6)throw Error('The selected MPR stack exceeds its preview limit.');
 const volume={...geo,i,nx:q.cols,ny:q.rows,planes:[]};
 for(let a=0;a<geo.ids.length;a+=8){
  if(src!==source)throw Error('Study changed.');
  const planes=await Promise.all(geo.ids.slice(a,a+8).map(async id=>(records?.[id]||await readFrameCached(src,i,id)).pixels));
  volume.planes.push(...planes);
 }
 return volume;
}
async function updateMpr(){
 if(!rawMode()||!mpl.on)return;
 const src=source,i=R.i,j=R.j,q=src.series[i],cur=currentCoord(),link=linkedFrames(),start=link?cur.phase*nz:0;
 if(mpl.volume?.i===i&&mpl.volume.ids.includes(j)&&(!mpl.volume.preview||playing&&!resident.size)){mpl.pos[2]=mpl.volume.ids.indexOf(j);paintMpr();return}
 if(mpl.job?.i===i&&mpl.job.start===start)return;
 const req={src,i,start};mpl.job=req;mpl.building=true;
 const valid=()=>mpl.on&&mpl.job===req&&src===source&&R.i===i&&rawMode();
 const key=i+'/'+start,planes=link&&hasPreview(i);
 try{
  let v=stackCache.get(key);
  if(v&&!v.ids.includes(j))v=null;
  const show=v=>{
   mpl.volume=v;mpl.pos[2]=v.ids.indexOf(R.j);
   if(mpl.pos[2]<0){mpl.job=null;updateMpr();return}
   $('stackRange').max=v.ids.length-1;track('stackRange',mpl.pos[2]);
   $('stackLabel').textContent='Slice '+(mpl.pos[2]+1)+' / '+v.ids.length;
   $('mprState').textContent=v.preview?'MPR · 8-bit preview':'MPR · Source data';
   paintMpr();paintRaw()
  };
  if(!v&&link&&(resident.size||src.nativeFrame)){
   const ids=Array.from({length:nz},(_,z)=>start+z);
   const raw=ids.map(id=>resident.get(rawId(i,id))||rawCache.get(rawId(i,id))||(src.nativeFrame?stampFrame(rawId(i,id),src.nativeFrame(i,id)):null));
   if(raw.every(Boolean))v={i,nx,ny,ids,spacing:[dx,dy,dz],planes:raw.map(r=>r.pixels),iop:raw[0].meta.iop};
  }
  if(!v&&planes){
   const temp={i,nx,ny,ids:Array.from({length:nz},(_,z)=>start+z),spacing:[dx,dy,dz],preview:true,planes:[],iop:null};
   for(let id of temp.ids)temp.planes.push(previewFrame(i,id).pixels);
   show(temp);
   if(playing)return;
  }
  if(!v){
   if(!planes)$('mprState').textContent='Building MPR…';
   if(link){
    const raw=await fetchSpan(src,i,start,start+nz);
    if(!valid())return;
    v={i,nx,ny,ids:raw.map((m,z)=>z+start),spacing:[dx,dy,dz],planes:raw.map(r=>r.pixels),iop:raw[0].meta.iop};
   }else v=await assembleMpr(src,i,j);
   if(!valid())return;
   stackCache.set(key,v);
   while(stackCache.size>2||stackCache.size>1&&Array.from(stackCache.values()).reduce((n,item)=>n+item.nx*item.ny*item.planes.length,0)>32e6)stackCache.delete(stackCache.keys().next().value);
  }
  if(valid())show(v);
 }catch(e){
  if(!valid())return;
  if(planes)$('mprState').textContent='Preview only · Source unavailable';
  else{mprToggle(false);toast(e.message)}
 }finally{if(mpl.job===req){mpl.job=null;mpl.building=false}}
}
function paintMpr(){
 if(!rawMode()||!mpl.on||!mpl.volume||!R.img||R.i!==mpl.volume.i)return;
 const v=mpl.volume,[x,y,z]=mpl.pos,[sx,sy,sz]=v.spacing;
 const nx=v.nx,ny=v.ny,n=v.planes.length;
 for(let j=0;j<2;j++){
  const id=j?'yz':'xz',ctx=prepare($(id+'Canvas'));if(!ctx)continue;
  const width=j?ny:nx,mm=j?sy:sx,pixels=new Float32Array(width*n),{g,w,h}=ctx;
  for(let k=0;k<n;k++){
   const src=v.planes[k];
   if(!j)pixels.set(src.subarray(y*nx,y*nx+nx),(n-1-k)*nx);
   else for(let r=0;r<ny;r++)pixels[(n-1-k)*ny+r]=src[r*nx+x];
  }
  const dirs=hasFlow&&(s.customAxes)?s.grid:R.grid;
  const name=dirs&&goodDirs(dirs)?['Sagittal','Coronal','Axial'][groupOf(dirs[j?0:1])]:orientationName(j?v.iop?.slice(0,3):v.iop?.slice(3),id.toUpperCase());
  $(id+'Title').textContent=name;$(id+'Index').textContent=(j?'X ':'Y ')+((j?x:y)+1)+' / '+(j?nx:ny);
  const image=grayPix({pixels,meta:{cols:width,rows:n}},R.ww,R.wc,!!R.img.meta.invert!==R.invert);
  const vstate=(mpl.view??=[{zoom:1,x:0,y:0},{zoom:1,x:0,y:0}])[j];
  const k=Math.min((w-22)/(width*mm),(h-25)/(n*sz))*vstate.zoom,W=k*mm*width,H=k*sz*n,ox=(w-W)/2+vstate.x,oy=(h-H)/2+vstate.y;
  g.drawImage(image,ox,oy,W,H);
  mprCross(g,w,h,ox+((j?y:x)+.5)*k*mm,oy+(n-.5-z)*k*sz,j?'#85eab2':'#ffbd69');
  mpl.grids[j]={ox,oy,k,mm,sz,n,width};
 }
}
function mainCross(g,f){
 if(!mpl.on||!R.img)return;
 const {rows,cols,spacing}=R.img.meta,[sx,sy]=spacing||[1,1];
 const [x,y]=f.xy((mpl.pos[0]-(cols-1)*.5)*sx,(mpl.pos[1]-(rows-1)*.5)*sy);
 mprCross(g,f.w,f.h,x,y,'#ffcd72');
}
function linkPoint(c,fn){
 let moving=false;
 c.addEventListener('pointerdown',e=>{
  if(!mpl.on||tool!=='cursor'||e.button!==0||e.shiftKey)return;
  moving=true;c.setPointerCapture(e.pointerId);fn(e);
 });
 c.addEventListener('lostpointercapture',()=>moving=false);
 c.addEventListener('pointermove',e=>{if(moving&&!e.shiftKey&&tool==='cursor'&&mpl.on&&e.buttons===1&&c.hasPointerCapture(e.pointerId))fn(e)});
}
linkPoint($('raw'),e=>{
 if(!rawGeom||!R.img)return;
 const [u,v]=rawGeom.uv(e.offsetX,e.offsetY),{cols,rows,spacing}=R.img.meta,[sx,sy]=spacing||[1,1];
 mpl.pos[0]=clamp(Math.round(u/sx+(cols-1)*.5),0,cols-1);mpl.pos[1]=clamp(Math.round(v/sy+(rows-1)*.5),0,rows-1);
 paintRaw();paintMpr();
});
['xz','yz'].forEach((id,j)=>{
 const c=$(id+'Canvas');
 linkPoint(c,e=>{
  const f=mpl.grids[j];if(!f)return;
  const {ox,oy,k,mm,sz,n,width}=f;
  mpl.pos[j]=clamp(Math.floor((e.offsetX-ox)/(k*mm)),0,width-1);
  const z=clamp(n-1-Math.floor((e.offsetY-oy)/(k*sz)),0,n-1);
  if(z!==currentCoord().z)sourceStep(z);else{paintMpr();paintRaw()}
 });

 let dragState;
 c.onauxclick=e=>e.preventDefault();
 c.onpointerdown=e=>{
  if(!mpl.view||!mpl.volume||!(e.button===1||e.button===0&&e.shiftKey))return;
  e.preventDefault();c.setPointerCapture(e.pointerId);
  dragState={kind:e.button===1?'window':'pan',u:e.offsetX,v:e.offsetY,ww:R.ww,wc:R.wc,...mpl.view[j]};
 };
 c.onpointermove=e=>{
  const d=dragState;if(!d||!mpl.view)return;
  const du=e.offsetX-d.u,dv=e.offsetY-d.v;
  if(d.kind==='window')changeWindow(-1,d,du,dv);
  else{Object.assign(mpl.view[j],{x:d.x+du,y:d.y+dv});paintMpr()}
 };
 c.onpointerup=c.onpointercancel=c.onlostpointercapture=()=>{dragState=null};
 c.onwheel=e=>{if(!mpl.volume)return;e.preventDefault();
  if(e.ctrlKey||e.metaKey){
   const q=mpl.view[j],old=q.zoom;q.zoom=clamp(old*Math.exp(-Math.sign(e.deltaY)*.16),.24,12);
   q.x+=(1-q.zoom/old)*(e.offsetX-c.clientWidth/2-q.x);
   q.y+=(1-q.zoom/old)*(e.offsetY-c.clientHeight/2-q.y);paintMpr();return;
  }
  const a=1-j;mpl.pos[a]=clamp(mpl.pos[a]+Math.sign(e.deltaY),0,(a?mpl.volume.ny:mpl.volume.nx)-1);paintRaw();paintMpr()};
});
$('stackRange').oninput=e=>sourceStep(+e.target.value);
$('stackBack').onclick=()=>sourceStep(currentCoord().z-1);$('stackNext').onclick=()=>sourceStep(currentCoord().z+1);
$('toggleMpr').onclick=()=>mprToggle(!mpl.on);
