'use strict';
const $=id=>document.getElementById(id), list=q=>Array.from(document.querySelectorAll(q)), clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const tau=2*Math.PI,rad=a=>a*Math.PI/180, mix=(a,b,t)=>a+(b-a)*t, ico=k=>$('icons').content.querySelector('#ico'+k).innerHTML;
const canvasList=list('.slice canvas'), ink='#eb602f',amber='#fdd069', mono='12px Consolas, monospace';

let nativePixels=null;
let vol,D,nx,ny,nz,nt,dx,dy,dz,N,sc,projectInfo,screens=[],s={},T=0,curve,playing=0,toastTimer;
let source=null, hasFlow=false, tool='cursor', marks={},undone=[],historyEdits=[],draft=null;
const rview=()=>({zoom:1,panU:0,panV:0,rotation:0,flipX:false,flipY:false,invert:false});
let R={i:0,j:0,img:null,...rview()},rawGeom=null;
const measuring=()=>s.mode==='measure',rawMode=()=>s.mode==='dicom',view=()=>rawMode()?R:s;
function install(d,linked=null){
 resetSliceCache();
 stop();vol=d.h;D=d.data;nativePixels=d.raw||null;hasFlow=true;
 ({nx,ny,nz,nt}=vol);[dx,dy,dz]=vol.spacing;N=nx*ny*nz;sc=vol.scale;
 $('caseName').textContent='4D Flow · Single VENC';
 $('layer').max=nz-1;
 prepareAngio();T=0;
 s={x:(nx-1)/2,y:(ny-1)/2,z:Math.floor(nz/2),r:Math.min(10,Math.min(nx*dx,ny*dy)*.22),sign:1,
  mode:'review',axis:nz*dz>ny*dy*1.4?'Z':'Y',ang:0,a:0,b:0,gray:false,temporal:'cine',mwin:1,mlevel:.5,vwin:vol.venc,vlevel:0,speed:false,...rview(),panV:0};

 switchSource(linked);
 if(nativePixels&&linked?.series?.length===4)bindNativeFrames(linked);
 defaults3d();configureDirections();labelMetrics();fillStudyMeta();
 setMode('review');autoLines(true);all();
}
function reset(){
 stop();cancelDraft();focusView();
 Object.assign(view(),rview());
 if(rawMode()){mpl.view=null;R.pick=null;if(R.img){R.wc=R.img.meta.wc;R.ww=R.img.meta.ww}}
 else{Object.assign(s,{ang:0,axis:nz*dz>ny*dy*1.4?'Z':'Y',mipZoom:1,shiftX:0,shiftY:0,gray:false,temporal:'cine',mwin:1,mlevel:.5,vwin:vol.venc,vlevel:0,panV:0,speed:false,slab:0,floor:0,ceiling:1})}
 if(measuring())plane2D.resetView();
 chooseTool(measuring()?'pen':'cursor');all();
}
function setMode(mode){
 if(mode!=='dicom'&&!hasFlow)return toast('Open a 4D Flow acquisition first.');
 if(mode==='dicom'&&source?.kind!=='dicom')return toast('This volume has no original DICOM images. Open its source series separately.');
 stop();cancelDraft();focusView();
 if(mode==='dicom')$('renderSheet').hidden=true;
 if(mode==='dicom'&&linkedFrames()&&s.mode!=='dicom')R.j=T*nz+Math.round(s.z);
 if(mode!=='dicom'&&linkedFrames()&&s.mode==='dicom'){T=Math.floor(R.j/nz);if(Math.round(s.z)!==R.j%nz)s.z=R.j%nz}
 if(mode==='measure'&&!s.openedPlane){
  s.openedPlane=true;
  if(!s.elev)s.elev=s.axis==='Z'?16:12;
  if(s.slab){s.reviewSlab=s.slab;s.slab=0}
 }
 if(s.mode==='measure'&&mode!=='measure'&&s.reviewSlab!=null){s.slab=s.reviewSlab;s.reviewSlab=null}
 if(mode==='measure'&&s.slab){s.reviewSlab=s.slab;s.slab=0}
 s.phaseRequest=null;
 const entering=mode==='measure'&&!measuring();
 plane2D.switchMode(mode);s.mode=mode;enterPlane(mode);
 if(entering)plane2D.resetView();
 $('flowSpace').hidden=rawMode();$('rawSpace').hidden=!rawMode();
 $('right').classList.toggle('review',mode==='review');
 list('nav button').forEach(b=>{
  b.setAttribute('aria-pressed',b.dataset.mode===mode);
  b.disabled=b.dataset.mode==='dicom'?source?.kind!=='dicom':!hasFlow
 });
 $('timeLabel').textContent=rawMode()?'Image':'Phase';
 $('sampling').textContent=rawMode()?'DICOM · Local only':('VENC '+Number(vol.venc.toFixed(2))+' cm/s   ·   '+vol.spacing.map(v=>+v.toFixed(3)).join(' × ')+' mm   ·   '+(!vol.verified?'Direction unverified':vol.rr?'Est. RR '+Math.round(vol.rr)+' ms':'No timing'));
 chooseTool('cursor');
 fillStudyMeta();
 if(rawMode()){library();if(mpl.on){mpl.volume=null;mpl.job=null}loadRaw(true)}else{
   if(measuring())chooseTool('pen');
   if($('renderSheet').hidden===false)renderControls();all();
 }
 if(!$('inspector').hidden)refreshTags(true);
}
function focusView(i=-1){
 const a=$('flowSpace');a.classList.remove('focus','full');
 list('.slice').forEach((p,j)=>p.classList.toggle('active',i===j));
 if(i===4)a.classList.add('full');else if(i>=0)a.classList.add('focus');
 $('expand').innerHTML=ico(i===4?'Min':'Max');
}
function basis(ax=s.a,ay=s.b,roll=s.roll||0){
 if(!arguments.length&&s.mode==='review')return s.reformat?.axes||[[1,0,0],[0,1,0],[0,0,1]];
 const a=rad(ax),b=rad(ay),ca=Math.cos(a),cb=Math.cos(b),sa=Math.sin(a),sb=Math.sin(b);
 const u=[cb,0,-sb],v=[sa*sb,ca,sa*cb],n=[sb*ca,-sa,ca*cb];
 if(!roll)return [u,v,n];
 const c=Math.cos(rad(roll)),d=Math.sin(rad(roll));
 return [u.map((x,i)=>x*c+v[i]*d),v.map((x,i)=>x*c-u[i]*d),n];
}
function world(u,v,B){
 return [s.x+(u*B[0][0]+v*B[1][0])/dx,s.y+(u*B[0][1]+v*B[1][1])/dy,s.z+(u*B[0][2]+v*B[1][2])/dz];
}
function interp(t,x,y,z,out){
 if(x<0||y<0||z<0||x>nx-1||y>ny-1||z>nz-1){out[0]=-1;out[1]=out[2]=out[3]=0;return false}
 const X=x|0,Y=y|0,Z=z|0,fx=x-X,fy=y-Y,fz=z-Z,src=nativePixels||D;
 const i=4*(t*N+Z*nx*ny+Y*nx+X),ix=X===nx-1?0:4,iy=Y===ny-1?0:4*nx,iz=Z===nz-1?0:4*nx*ny;
 for(let k=0;k<4;k++){
  const p=i+k,q=p+iy,r=p+iz,w=r+iy;
  const a=mix(mix(src[p],src[p+ix],fx),mix(src[q],src[q+ix],fx),fy);
  const v=fz?mix(a,mix(mix(src[r],src[r+ix],fx),mix(src[w],src[w+ix],fx),fy),fz):a;
  out[k]=nativePixels?(k?v*(vol.velocityScale??.1):v*255/vol.magMax):(k?(v-128)*sc:v);
 }
 return true;
}

const flowStats={};
function cycleIntervals(rr,times){
 if(!rr||nt<2||vol.invalidTimes)return null;
 if(times==null)return Array(nt).fill(rr/nt);
 if(!Array.isArray(times)||times.length!==nt||!times.every(Number.isFinite)||times[0]<0)return null;
 const dt=times.map((v,t)=>(t+1<nt?times[t+1]:times[0]+rr)-v);
 return dt.every(d=>d>0)?dt:null;
}
function flowSamples(shape,B){
 const pitch=Math.min(dx,dy,dz),cap=clamp(Math.round(680/Math.sqrt(nt)),48,140);
 const points=sampleArea(shape,pitch,cap).map(([u,v])=>world(u,v,B));
 const n=points.length,center=centerOf(shape);
 if(inside(shape,...center))points.push(world(...center,B));
 const axis=B[2].findIndex(v=>Math.abs(v)>1-1e-9);
 if(axis>=0){
  const origin=[s.x,s.y,s.z],spacing=[dx,dy,dz],seen=new Set();
  for(let i=0;i<n;i++){
   const p=points[i].map(Math.round);
   p[axis]=origin[axis];
   const id=p[0]+nx*(p[1]+ny*p[2]);
   if(seen.has(id))continue;
   seen.add(id);
   const d=p.map((x,j)=>(x-origin[j])*spacing[j]);
   if(inside(shape,dot3(d,B[0]),dot3(d,B[1])))points.push(p);
  }
 }
 return {n,points,cm2:area(shape)*.01};
}
function flux(){
 const B=basis(),p=[0,0,0,0],out=Array(nt).fill(null),lookup=new Map();
 const mapped=Array.isArray(s.vectorMap)&&s.vectorMap.length===3&&[1,2,3].every(c=>s.vectorMap.some(i=>Math.abs(i)===c));
 const rr=Number.isFinite(vol.rr)&&vol.rr>0?vol.rr:null,dt=cycleIntervals(rr,vol.times);
 const timing=!dt?null:vol.times?'trigger':'uniform';
 const stats=Object.assign(flowStats,{net:null,peakFlow:null,peakVelocity:null,velocity:Array(nt).fill(null),
  estimated:timing==='uniform',partial:false,count:0,timing,rr,mapped,preview:mapped&&!vol.verified,hasContour:false,invalid:[]});
 const weights=mapped?normalWeights(B[2]):null;
 for(let t=0;t<nt;t++){
  const shape=activeROI(t);
  if(!shape)continue;
  stats.hasContour=true;
  if(!mapped)continue;
  if(!lookup.has(shape))lookup.set(shape,flowSamples(shape,B));
  const {n,points,cm2}=lookup.get(shape);
  let sum=0,peak=0;
  for(let j=0;j<points.length;j++){
   const [x,y,z]=points[j];
   if(!interp(t,x,y,z,p)){sum=NaN;break}
   const v=p[1]*weights[0]+p[2]*weights[1]+p[3]*weights[2];
   if(j<n)sum+=v;
   peak=Math.max(peak,Math.abs(v));
  }
  const rate=s.sign*sum*cm2/n;
  if(!Number.isFinite(rate)||!Number.isFinite(peak)||!(cm2>0)){stats.invalid.push(t);continue}
  stats.count++;out[t]=rate;stats.velocity[t]=peak;
  if(stats.peakFlow==null||Math.abs(rate)>Math.abs(stats.peakFlow))stats.peakFlow=rate;
  if(stats.peakVelocity==null||peak>stats.peakVelocity)stats.peakVelocity=peak;
 }
 if(!stats.count)return null;
 stats.partial=stats.count!==nt;
 if(dt&&!stats.partial)stats.net=out.reduce((sum,q,t)=>sum+(q+out[(t+1)%nt])*dt[t]/2000,0);
 return out;
}
function prepare(canvas){
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
 if(!w||!h)return null;
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
 const g=canvas.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);g.font=mono;
 return {g,w,h};
}
function line(g,x,y,x1,y1,c,l=1,dash=[]){
 g.beginPath();g.setLineDash(dash);g.moveTo(x,y);g.lineTo(x1,y1);g.strokeStyle=c;g.lineWidth=l;g.stroke();g.setLineDash([]);
}
function label(g,text,x,y,color='#a4b4c5',align='left'){
 g.fillStyle=color;g.textAlign=align;g.textBaseline='middle';g.fillText(text,x,y);
}
function track(id,v){
 const r=$(id);r.value=v;r.style.setProperty('--percent',(v-(+r.min))/(+r.max-(+r.min)||1)*100+'%');
}
const ramp=[[10,26,45],[31,106,154],[44,192,207],[90,226,213],[158,244,213],[255,225,145],[255,127,81]];

function project(){
 if(rawMode()||!hasFlow)return;
 const ctx=prepare($('projection'));if(!ctx)return;
 const proj=renderAngio();projectionPaint(ctx.g,ctx.w,ctx.h,proj);
 drawPenguin(ctx.g,ctx.w,ctx.h,proj);
}
