function toast(text){
 clearTimeout(toastTimer);$('toast').hidden=false;$('toast').textContent=text;toastTimer=setTimeout(()=>$('toast').hidden=true,5000);
}
function busy(message){$('loading').hidden=!message;if(message)$('loading').querySelector('span').textContent=message}
function stop(){
 const wasPlaying=playing;clearInterval(playing);playing=0;$('play').innerHTML=ico('Play');$('play').setAttribute('aria-label','Play');
 if(wasPlaying&&!$('inspector').hidden&&!rawMode()&&linkedFrames())refreshTags(true);
 if(wasPlaying&&rawMode()&&(R.img?.preview||mpl.volume?.preview))loadRaw();
 if(wasPlaying&&s.mode==='review'&&s.sourcePhase){s.phaseRequest=null;queueMicrotask(queueSourceFrames)}
}

function stepTo(t,manual=true){
 if(manual)stop();cancelDraft();
 const n=rawMode()?source.series[R.i].count:nt;
 if(rawMode()){
  if(linkedFrames())R.j=((t+nt)%nt)*nz+(R.j%nz);else R.j=(t+n)%n;
  return loadRaw()
 }
 T=(t+n)%n;frame();
}
const current=()=>rawMode()?(linkedFrames()?Math.floor(R.j/nz):R.j):T;
function browse(dir){
 stop();cancelDraft();
 if(rawMode())sourceStep(currentCoord().z+dir);
 else if(measuring())plane3D.moveAlong(dir*plane3D.range().step);
 else reviewStep(reviewIndex()+dir);
}
function start(){
 if($('play').disabled)return;
 stop();cancelDraft();const dt=1000/+$('rate').value;
 let waiting=false;
 playing=setInterval(async()=>{
  if(waiting)return;waiting=true;
  try{await stepTo(current()+1,false)}finally{waiting=false}
 },dt);
 $('play').innerHTML=ico('Pause');$('play').setAttribute('aria-label','Pause');
}
function panel(title,id){
 stop();cancelDraft();$('dialogTitle').textContent=title;$('body').replaceChildren();$('body').classList.remove('rolesChanged');
 if(id)$('body').append($(id).content.cloneNode(true));$('modal').showModal();
}
function actions(title,items){
 panel(title);
 const container=document.createElement('div');container.className='actions';
 for(const [name,func]of items){
  if(!func)continue;const b=textElement('button',name);b.onclick=()=>{$('modal').close();func()};container.append(b);
 }
 $('body').append(container);
}
function adjust(title,fields){
 panel(title);
 $('modal').classList.add('tuning');$('modal').classList.toggle('upper',!rawMode()&&s.z<(nz-1)*.5);
 const ranges=[];
 for(const [name,unit,value,lo,hi,step,onChange,initial] of fields){
  const l=textElement('label',name),v=document.createElement('output'),r=document.createElement('input');
  r.type='range';r.id='adj'+ranges.length;r.step=step;r.min=lo;r.max=hi;r.value=value;l.htmlFor=r.id;
  l.append(v);$('body').append(l,r);
  const show=()=>{v.textContent=Number((+r.value).toFixed(3))+unit;track(r.id,+r.value)};show();
  r.oninput=()=>{show();onChange(+r.value);all()};ranges.push([r,initial]);
 }
 const row=document.createElement('div');row.className='group';row.style.marginTop='14px';
 const ok=textElement('button','Done');ok.className='primary';ok.onclick=()=>$('modal').close();
 const reset=textElement('button','Reset');reset.onclick=()=>ranges.forEach(([r,val])=>{r.value=val;r.oninput()});
 row.append(ok,reset);$('body').append(row);
}
function windows(){
 if(rawMode()){
  if(!R.img)return;const m=R.img.meta,span=Math.max(m.ww,1);
  adjust('Window & Level',[['Width','',R.ww,.1,Math.max(span*4,R.ww),.1,v=>R.ww=v,m.ww],['Level','',R.wc,m.wc-span*2,m.wc+span*2,.1,v=>R.wc=v,m.wc]]);
 }else adjust('Window & Level',[
  ['Image width','',s.mwin,.01,4,.01,v=>s.mwin=v,1],
  ['Image level','',s.mlevel,-1,2,.01,v=>s.mlevel=v,.5],
  ['Velocity range',' cm/s',s.vwin,.5,Math.max(200,vol.venc*3),.5,v=>s.vwin=v,vol.venc],
  ['Velocity center',' cm/s',s.vlevel,-vol.venc*4,vol.venc*4,.5,v=>s.vlevel=v,0],
  ['PC-MRA black point','%',(s.floor||0)*100,0,69,1,v=>s.floor=v/100,0],
  ['PC-MRA white point','%',(s.ceiling||1)*100,70,145,1,v=>s.ceiling=v/100,100],
  ...(s.axis==='Y'?[['Slab half-width · 0 for full volume',' slices',s.slab||0,0,Math.floor(nz/2),1,v=>s.slab=v,0]]:[]),
  ...(!s.sourcePhase||measuring()?[['Magnitude weighting · 0 for off','',s.weight||0,0,12,.5,v=>s.weight=v,0]]:[])
 ]);
}
function info(){
 panel('Study Details');
 const msgs=hasFlow?[
  source?.kind==='h5'?'H5 · In-memory volume':'Dicom2H5 · Local study',
  nx+' × '+ny+' × '+nz+' voxels · '+nt+' phases · VENC '+vol.venc+' cm/s',
  vol.verified?'Plane flow is the area integral of through-plane velocity.':'Verify axes, velocity units and polarity in Orientation. Flow measurements are previews until confirmed.',
  vol.pcMRA?'This study supplies PC-MRA directly. No extra velocity weighting is applied.':'Cine projects magnitude × √speed for the selected phase. Mean averages that quantity across phases before projection. Colors show relative intensity. Projection previews can be downsampled.',
  nativePixels?((vol.format==='GE-I16'?'Native velocity step 0.1 cm/s.':'Native floating-point velocities.')+' Projection uses a separate display cache.'):
  'Velocity step '+sc.toFixed(3)+' cm/s. The 8-bit preview is for research and software testing only.'
 ]:['DICOM source browser · '+source.series.length+' series','Measurements use the supplied pixel spacing. If spacing is missing, lengths and areas are in pixels.'];
 if(source?.kind==='dicom'&&nativePixels)msgs[0]='Dicom2H5 · '+vol.manufacturer+' · '+vol.reader+' · VENCOrder '+vol.phaseHint.join(' / ')+'. SpatialOrder (row, column, slice) '+vol.spatialOrder.join(' / ')+'.';
 msgs.forEach(t=>$('body').append(textElement('p',t)));
 const details=document.createElement('details');details.innerHTML='<summary>Sources and licenses</summary><pre></pre>';details.lastChild.textContent=$('licences').textContent;$('body').append(details);
}
function download(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
function csv(){
 if(!curve||!measuring())return;
 const first='phase,time_ms,time_source,flow_ml_s,contour,area_cm2,cx_vox,cy_vox,cz_vox,nx,ny,nz,velocity_step_cm_s,source,phase_peak_velocity_cm_s,net_flow_ml_beat,peak_flow_ml_s,peak_velocity_cm_s,rr_ms,integration,direction_status,valid_phases,total_phases';
 const f=flowStats,num=v=>Number.isFinite(v)?v.toFixed(4):'';
 const summary=[num(f.net),num(f.peakFlow),num(f.peakVelocity),num(f.rr),f.net==null?'unavailable':f.estimated?'estimated_uniform':'phase_times',f.preview?'unverified_preview':'confirmed',f.count,nt];
 const B=basis(),n=B[2].map(a=>(a*s.sign).toFixed(6));
 const vals=curve.map((q,i)=>{
  const shape=activeROI(i),c=shape?world(...centerOf(shape),B).map(v=>v.toFixed(4)):['','',''];
  return [i+1,stepTime(i)?.toFixed(4)??'',vol.invalidTimes?'invalid':vol.times?(vol.timeSource||'DICOM_TriggerTime'):vol.rr?'estimated':'unknown',q==null?'':q.toFixed(4),shape?.type||'none',shape?(area(shape)*.01).toFixed(4):'',...c,...n,nativePixels?(vol.format==='GE-I16'?'0.100000':''):sc.toFixed(6),nativePixels?vol.format:vol.verified?'mapped_preview':'source_preview',num(f.velocity[i]),...summary].join(',');
 });
 download(new Blob([[first,...vals].join('\r\n')],{type:'text/csv'}),f.preview?'flow_rate_preview.csv':'flow_rate.csv');
}
function exportShape(){
 const obj={version:1,coordinates:rawMode()?'Relative to image center':'Relative to plane anchor',units:rawMode()&&!R.img?.meta.spacing?'pixels':'mm',plane:rawMode()?{series:R.i,frame:R.j,spacing:R.img.meta.spacing}:{anchor:[s.x,s.y,s.z],basis:basis(),normalSign:s.sign,spacing:vol.spacing},...sheet()};
 if(!rawMode()){if(measuring()&&obj.roi===undefined)obj.roi=null;
 obj.orientation={axes:s.grid,channels:s.dirs,vectorMap:s.vectorMap,gridLPS:s.useLPS?vol.gridLPS:null,channelToImage:velocityMatrix(),verified:vol.verified,
   sourcePhases:s.sourceSeries?.map(q=>({series:q.number,channel:q.flowChannel,sourceDirection:q.flowGain<0?revDir(s.dirs[q.flowChannel-1]):s.dirs[q.flowChannel-1],gain:q.flowGain}))};}
 download(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}),'contours.json');
}
function png(c,name){c.toBlob(b=>b&&download(b,name+'.png'))}
function exportMenu(){
 const raw=rawMode();
 actions('Export',[
  [vol?.verified?'Flow rate · CSV':'Flow rate · Preview CSV',measuring()&&curve&&csv],
  ['Contours & measurements · JSON',(!raw||R.img)&&exportShape],
  [measuring()?planeImages[planeImage(0)]+' · PNG':'Current image · PNG',(!raw||R.img)&&(()=>png(raw?$('raw'):canvasList[0],measuring()?planeImage(0):'image'))],
  [measuring()?planeImages[planeImage(1)]+' · PNG':'Velocity image · PNG',!raw&&(()=>png(canvasList[1],measuring()?planeImage(1):'velocity'))],
  ['PC-MRA projection · PNG',!raw&&(()=>png($('projection'),'angiogram'))],

 ]);
}
function drag(el,begin,move){
 let state=null;
 el.addEventListener('pointerdown',e=>{if(e.button!==0||!hasFlow)return;el.setPointerCapture(e.pointerId);state=begin(e);if(state)move(e,state)});
 el.addEventListener('pointermove',e=>{if(state&&el.hasPointerCapture(e.pointerId))move(e,state)});
 el.addEventListener('lostpointercapture',()=>{state=null});
}

function selectProjection(x,y){
 const {k,cx,cy,proj}=projectInfo;
 const a=(x-cx)/k,b=(y-cy)/k,P=[(nx-1)/2,(ny-1)/2,(nz-1)/2],pitch=[dx,dy,dz];
 const start=proj.U.map((u,j)=>P[j]+(a*u+b*proj.V[j])/pitch[j]);
 const ray=proj.W.map((v,j)=>v/pitch[j]);
 const lo=[0,0,0],hi=[nx-1,ny-1,nz-1];
 if(s.slab&&s.axis==='Y'){lo[2]=Math.max(0,s.z-s.slab);hi[2]=Math.min(nz-1,s.z+s.slab)}
 let first=-Infinity,last=Infinity;
 for(let j=0;j<3;j++){
  if(Math.abs(ray[j])<1e-10){if(start[j]<lo[j]||start[j]>hi[j])return;continue}
  const p=(lo[j]-start[j])/ray[j],q=(hi[j]-start[j])/ray[j];
  first=Math.max(first,Math.min(p,q));last=Math.min(last,Math.max(p,q));
 }
 if(first>last)return;
 const values=[0,0,0,0],steps=Math.max(1,Math.ceil((last-first)*Math.hypot(...ray)*2));
 const original=vol.pcMRA||s.render3d.startsWith('mag');
 let best=null,max=0;
 for(let i=0;i<=steps;i++){
  const p=start.map((v,j)=>v+ray[j]*mix(first,last,i/steps));
  let score=0;
  for(let t=s.temporal==='mean'?0:T;t<(s.temporal==='mean'?nt:T+1);t++){
   if(interp(t,...p,values))score+=values[0]*(original?1:Math.sqrt(Math.hypot(values[1],values[2],values[3])));
  }
  if(score>max){max=score;best=p}
 }
 if(!best)return;
 if(measuring()){if(plane3D.place(best,s.a,s.b,!s.fitPlane))all()}
 else{if(!reformatting())best[2]=Math.round(best[2]);selectStudyPoint(best)}
}
const mipCanvas=$('projection');
let mipGesture=null,projectionUpdate;
mipCanvas.onauxclick=e=>e.preventDefault();
mipCanvas.onpointerdown=e=>{
 if(e.button>1||!projectInfo)return;
 e.preventDefault();stop();mipCanvas.setPointerCapture(e.pointerId);
 mipGesture={kind:e.button===1?'window':e.shiftKey?'pan':'rotate',x:e.offsetX,y:e.offsetY,
  a:s.ang,b:s.elev,px:s.shiftX||0,py:s.shiftY||0,floor:s.floor,ceiling:s.ceiling,max:s.lineMax};
};
mipCanvas.onpointermove=e=>{
 const d=mipGesture;if(!d)return;
 const x=e.offsetX-d.x,y=e.offsetY-d.y;
 if(!d.moved&&Math.hypot(x,y)<3)return;
 d.moved=true;
 if(d.kind==='pan'){s.shiftX=d.px+x;s.shiftY=d.py+y}
 else if(d.kind==='window'){
  if(s.render3d==='lines')s.lineMax=clamp(d.max*Math.exp(x/160),10,500);
  else{
   const half=(d.ceiling-d.floor)*Math.exp(x/180)*.5,center=(d.ceiling+d.floor)*.5+y/300;
   s.floor=clamp(center-half,0,.69);s.ceiling=clamp(center+half,.7,1.45);
  }
 }else{s.ang=d.a+x*.54;s.elev=clamp(d.b-y*.43,-80,80)}
 cancelAnimationFrame(projectionUpdate);projectionUpdate=requestAnimationFrame(project);
};
mipCanvas.onpointerup=e=>{
 const d=mipGesture;mipGesture=null;
 if(d?.kind==='rotate'&&!d.moved)selectProjection(e.offsetX,e.offsetY);
 if(d?.kind==='window')renderControls();
};
mipCanvas.onlostpointercapture=mipCanvas.onpointercancel=()=>{mipGesture=null};
drag($('chart'),()=>({}),e=>chooseChartPhase(e.offsetX));
$('projection').onwheel=e=>{e.preventDefault();if(e.ctrlKey||e.metaKey){const old=s.mipZoom||1;s.mipZoom=clamp(old*Math.exp(-Math.sign(e.deltaY)*.12),.4,4);if(projectInfo){s.shiftX=(s.shiftX||0)+(1-s.mipZoom/old)*(e.offsetX-projectInfo.cx);s.shiftY=(s.shiftY||0)+(1-s.mipZoom/old)*(e.offsetY-projectInfo.cy)}project()}else browse(Math.sign(e.deltaY))};
canvasList.forEach(setupImage);setupImage($('raw'),-1);
$('play').onclick=()=>playing?stop():start();
$('prev').onclick=()=>stepTo(current()-1);$('next').onclick=()=>stepTo(current()+1);
$('time').oninput=e=>stepTo(+e.target.value);$('layer').oninput=e=>measuring()?plane3D.setOffset(+e.target.value):reviewStep(+e.target.value);
$('prevZ').onclick=()=>browse(-1);$('nextZ').onclick=()=>browse(1);
$('rate').onchange=()=>{if(playing)start()};

$('axis').onclick=()=>{s.axis=s.axis==='Y'?'Z':'Y';s.ang=0;s.shiftX=s.shiftY=0;s.mipZoom=1;s.elev=0;project();renderControls()};
for(const key of ['mean','cine'])$(key).onclick=()=>{s.temporal=key;project()};
$('expand').onclick=()=>{focusView($('flowSpace').classList.contains('full')?-1:4);requestAnimationFrame(all)};
$('projection').ondblclick=$('expand').onclick;
$('windowBtn').onclick=windows;
function tiltPlane(a,b){
 plane3D.tilt(a,b);
}
$('tilt').onclick=()=>{
 adjust('Measurement Plane',[['X tilt','°',s.a,-180,180,1,v=>tiltPlane(v,s.b),0],['Y tilt','°',s.b,-180,180,1,v=>tiltPlane(s.a,v),0]]);
 const seg=document.createElement('div');seg.className='seg';
 for(const [label,a,b]of [['XY',0,0],['XZ',90,0],['YZ',0,90]]){
  const el=textElement('button',label);el.onclick=()=>{plane3D.tilt(a,b,true);$('adj0').value=a;$('adj1').value=b;$('adj0').oninput();$('adj1').oninput()};seg.append(el);
 }
 $('body').prepend(seg);
};
$('speed').onclick=()=>{s.speed=!s.speed;sliceRender();renderControls()};
$('reverse').onclick=()=>{s.sign*=-1;all()};
$('shape').onclick=()=>{
 const roi=activeROI();
 if(roi?.type==='circle'){
  const key=asKey(),before=sheet(),shared=$('scope').value==='all';
  if(shared&&Object.values(before.phases).some(Boolean)&&!confirm('Replace individual contours with this shared circle?'))return;
  adjust('Circular ROI',[['Radius',' mm',roi.r,.1,Math.min(200,Math.max(40,nx*dx/2)),.01,r=>{
   const m=structuredClone(before),o={...roi,r,origin:"manual"};if(shared){m.roi=o;m.phases={}}else m.phases[T]=o;marks[key]=m;
  },s.r]]);
  $('modal').addEventListener('close',()=>{if(marks[key]&&marks[key]!==before){historyEdits.push({key,before,after:marks[key]});undone=[];histButtons();roiOps.afterEdit(historyEdits.at(-1))}},{once:true})
 }else chooseTool('pen')
};
$('csv').onclick=csv;$('export').onclick=exportMenu;
$('fitRaw').onclick=()=>{Object.assign(R,{zoom:1,panU:0,panV:0});paintRaw()};
$('reset').onclick=reset;$('undo').onclick=()=>undo();$('redo').onclick=()=>undo(true);
$('clear').onclick=()=>{cancelDraft();const shared=measuring()&&$('scope').value==='all';if(shared&&Object.values(sheet().phases).some(Boolean)&&!confirm('Clear contours on every phase?'))return;commit(m=>{m.lines=[];if(!rawMode()&&!shared)m.phases[T]=null;else{m.roi=null;m.phases={}}})};
$('beginDraw').onclick=()=>{chooseTool('pen');$('tips').textContent='Hold and drag around the vessel. Release to close the contour.'};
list('nav button').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
list('[data-tool]').forEach(b=>b.onclick=()=>{stop();chooseTool(tool===b.dataset.tool?'cursor':b.dataset.tool);drawAgain()});
$('help').onclick=()=>panel('Viewer Help','manual');$('caseInfo').onclick=info;
$('tags').onclick=showTags;$('closeTags').onclick=showTags;$('search').oninput=filterTags;$('privateOnly').onchange=filterTags;
$('tagSeries').onchange=()=>{$('tagIndex').value=1;if(rawMode()){stop();R.i=+$('tagSeries').value;if(!linkedFrames())R.j=0;loadRaw(true)}else refreshTags()};
$('tagIndex').onchange=()=>{
 const j=clamp((parseInt($('tagIndex').value)||1)-1,0,+$('tagIndex').max-1);
 if(rawMode()){stop();R.j=j;loadRaw()}
 else if(linkedFrames()){s.z=j%nz;T=Math.floor(j/nz);if(reformatting())setReviewPlane('native');else all()}
 else refreshTags();
};
$('open').onclick=()=>panel('Open','openPanel');
$('close').onclick=()=>$('modal').close();
$('modal').onclose=()=>$('modal').classList.remove('tuning','upper');
$('modal').onclick=e=>{if(e.target===$('modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close()}};

document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||document.body.classList.contains('empty')||!$('loading').hidden||document.querySelector('dialog[open]')||e.altKey||e.target.matches('input:not([type=range]),textarea,[contenteditable]')||(e.target.matches('select,input[type=range]')&&e.key.startsWith('Arrow')))return;
 const k=e.key.toLowerCase();
 if(e.ctrlKey||e.metaKey){if(k==='z'||k==='y'){e.preventDefault();undo(e.shiftKey||k==='y')}return}
 if(k===' '){e.preventDefault();$('play').click()}
 else if(k==='arrowleft'||k==='arrowright'){e.preventDefault();stepTo(current()+(k==='arrowright'?1:-1))}
 else if(k==='arrowup'||k==='arrowdown'){e.preventDefault();browse(k==='arrowup'?1:-1)}
 else if(k==='escape'){cancelDraft();focusView();chooseTool(measuring()?'pen':'cursor');all()}
 else if(k==='r')reset();else if(k==='?')$('help').click();else if(k==='delete')$('clear').click();
 else if(k==='t')showTags();
 else if('flac'.includes(k)){e.preventDefault();stop();chooseTool(({f:'pen',l:'ruler',a:'angle',c:'circle'})[k]);drawAgain()}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();}});

let resizeTimer;
const resize=new ResizeObserver(()=>{cancelAnimationFrame(resizeTimer);resizeTimer=requestAnimationFrame(()=>{if(rawMode()){paintRaw();paintMpr()}else if(hasFlow){project();sliceRender();chartRender()}})});
[$('projectBox'),$('chart'),canvasList[0],$('raw'),$('xzCanvas')].forEach(e=>resize.observe(e));
showWelcome();
