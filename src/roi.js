const roiOps=(()=>{
 const row=$('roiTools'),ring=document.createElement('div');
 ring.className='roi-pointer';ring.hidden=true;
 const paths={
  contour:'M4 14C1 5 9 1 16 4s8 12 2 15M8 19c2 2 5 2 7 1M3 16h4v4H3z',
  brush:'M9 12 18 3a2 2 0 0 1 3 3l-9 9M9 12c-7 0-3 6-7 7 7 4 12-1 10-4z',
  erase:'m3 13 10-10 8 8-10 10H7l-4-4a3 3 0 0 1 0-4Zm4-4 8 8M10 21h11',
  refine:'M3 12h6m-3-3 3 3-3 3m15-3h-6m3-3-3 3 3 3M12 3v18',
  track:'M2 8V3h5m10 0h5v5m0 8v5h-5M7 21H2v-5M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0',
  copy:'M8 8h13v13H8zM4 15H3V3h12v1'
 };
 function button(id,name,title){
  const b=document.createElement('button');b.id='roi-'+id;b.title=title;b.setAttribute('aria-label',name);
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[id]+'"/></svg><span>'+name+'</span>';
  row.append(b);return b;
 }
 const draw=button('contour','Contour','Trace a closed outline (F)');
 draw.dataset.tool='pen';
 const brush=button('brush','Brush','Paint onto the contour (B)');
 const erase=button('erase','Erase','Remove part of the contour (E)');
 brush.dataset.tool='brush';erase.dataset.tool='erase';
 const size=document.createElement('select');
 size.id='roi-size';size.title='Brush diameter';size.setAttribute('aria-label','Brush diameter');
 for(const mm of [1,2,3,4,6,8,10,12,16,20,30])size.add(new Option(mm+' mm',mm,false,mm===6));
 row.append(size,document.createElement('i'));
 const refine=button('refine','Refine','Align this contour to nearby edges');
 const trackBtn=button('track','Track','Recalculate contours across phases. Manual contours stay fixed.');
 const autoLabel=document.createElement('label'),autoTrack=document.createElement('input'),scope=$('scope');
 autoTrack.type='checkbox';autoTrack.id='autoTrack';autoTrack.checked=true;
 autoLabel.id='autoTrackLabel';autoLabel.append(autoTrack,'Auto track');scope.before(autoLabel);
 let tracking=null,autoEnabled=true;
 autoTrack.onchange=()=>{
  autoEnabled=autoTrack.checked;
  if(!autoEnabled&&tracking?.edit)cancelTrack();
  autoTrack.blur();update();
 };
 scope.addEventListener('change',()=>{cancelTrack();update()});
 const copy=button('copy','Copy','Copy the current contour without following motion');
 const status=document.createElement('button');status.className='roi-state';row.append(status);
 status.onclick=()=>{
  panel('Edit a contour');
  for(const [label,help] of [
   ['Contour','Trace the vessel on either image. Release to close the outline.'],
   ['Adjust','Drag inside the contour to move it. Press B to add and E to erase.'],
   ['Refine','Fit to nearby '+(vol.pcMRA?'PC-MRA':'magnitude')+' edges. Undo with Ctrl + Z.'],
   ['Auto track','Drawing or editing a contour updates the remaining phases. Manual contours stay fixed. Turn off Auto track to work one phase at a time.'],
   ['Track','Recalculate from the manual outlines. Check the curve and fill in missing phases.'],
   ['Copy','Reuse a contour without motion correction. Review each phase before export.']
  ]){
   const p=document.createElement('p'),b=document.createElement('b');b.textContent=label;
   p.append(b,' · '+help);$('body').append(p);
  }
 };
 let editingVolume;
 scope.value='phase';
 const radius=()=>+size.value/2;
 const generated=o=>o?.origin==='tracked'||o?.origin==='copied';
 const manual=o=>o&&!generated(o);
 const hint=k=>k==='brush'?'Drag to add to the ROI · E to erase · Ctrl + Z to undo':k==='erase'?'Drag to remove from the ROI · B to paint · Ctrl + Z to undo':
   activeROI()?'Drag to reposition · Refine this boundary or Track across phases':'Choose Contour to trace the vessel or Circle for a circular ROI.';
 function update(){
  if(editingVolume!==vol){
   editingVolume=vol;scope.value='phase';
   refine.title='Fit to nearby '+(vol.pcMRA?'PC-MRA':'magnitude')+' edges';
  }
  if(tracking&&!tracking.valid())cancelTrack();
  const shared=scope.value==='all';
  autoTrack.disabled=shared||nt<2;
  autoTrack.checked=autoEnabled&&!autoTrack.disabled;
  autoLabel.title=shared?'All phases shares a single contour. Select This phase for tracking.':'Track after each contour edit. Undo restores the full previous set.';
  const o=activeROI(),m=sheet(),p=m.phases[T];
  const label=p?({tracked:'Tracked',copied:'Copied',refined:'Refined'})[p.origin]||'Manual':o?'Shared':'';
  if(status.textContent!==label)status.textContent=label;
  const hasAuto=Object.values(m.phases).some(generated);
  status.title='Edit a contour · '+Object.values(m.phases).filter(Boolean).length+' of '+nt+' phases have individual contours.';
  status.setAttribute('aria-label',label+'. How to edit a contour');
  if(!o&&(tool==='brush'||tool==='erase'))chooseTool('pen');
  brush.disabled=erase.disabled=refine.disabled=!o;
  trackBtn.disabled=!tracking&&(!o||nt<2||shared);
  copy.disabled=(!o&&!hasAuto&&!activeROI((T+nt-1)%nt))||nt<2;
  if(tool==='cursor')$('tips').textContent=hint(tool);
 }
 function hide(){ring.hidden=true}
 function hover(canvas,e,f){
  if(canvas.parentNode!==ring.parentNode)canvas.parentNode.append(ring);
  const diameter=2*radius()*f.k;
  ring.hidden=false;ring.classList.toggle('erase',tool==='erase');
  Object.assign(ring.style,{left:e.offsetX+'px',top:e.offsetY+'px',width:diameter+'px',height:diameter+'px'});
 }
 function preview(g,f){
  if(!draft?.stroke)return;
  g.save();g.lineCap='round';g.lineJoin='round';g.lineWidth=draft.r*2*f.k;
  g.strokeStyle=draft.erase?'#ff6c61ac':'#ffda68ae';g.beginPath();
  draft.stroke.forEach((p,i)=>i?g.lineTo(...f.xy(...p)):g.moveTo(...f.xy(...p)));
  g.lineTo(...f.xy(...draft.stroke.at(-1)));g.stroke();g.restore();
 }
 function bounds(pts){
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const [u,v]of pts){l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v)}
  return [l,t,r,b];
 }
 function resample(p,n){
  const lens=[0],m=p.length;
  for(let i=0;i<m;i++)lens.push(lens[i]+dist(p[i],p[(i+1)%m]));
  let j=0;
  return Array.from({length:n},(_,i)=>{
   const pos=lens[m]*i/n;
   while(j<m-1&&lens[j+1]<=pos)j++;
   const alpha=(pos-lens[j])/Math.max(1e-9,lens[j+1]-lens[j]);
   return p[j].map((v,k)=>mix(v,p[(j+1)%m][k],alpha));
  });
 }
 function relax(points){
  const n=points.length;
  return points.map((p,i)=>p.map((x,k)=>x*.5+.25*(points[(i+n-1)%n][k]+points[(i+1)%n][k])));
 }
 function trace(mask,w,h,x0,y0,step){
  const stride=w+1,edges=new Map();
  const edge=(p,q)=>{if(edges.has(p))edges.get(p).push(q);else edges.set(p,[q])};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x,a=y*stride+x;
   if(mask[i*4+3]<128)continue;
   if(y===0||mask[(i-w)*4+3]<128)edge(a,a+1);
   if(x===w-1||mask[(i+1)*4+3]<128)edge(a+1,a+1+stride);
   if(y===h-1||mask[(i+w)*4+3]<128)edge(a+1+stride,a+stride);
   if(x===0||mask[(i-1)*4+3]<128)edge(a+stride,a);
  }
  const rings=[];
  while(edges.size){
   const start=edges.keys().next().value,points=[];
   let i=start;
   do{
    const choices=edges.get(i);if(!choices)return undefined;
    const next=choices.pop();if(!choices.length)edges.delete(i);
    points.push([x0+(i%stride)*step,y0+Math.floor(i/stride)*step]);i=next;
   }while(i!==start);
   if(points.length<8)continue;
   let signed=0;
   for(let j=0;j<points.length;j++){
    const [x,y]=points[j],[u,v]=points[(j+1)%points.length];signed+=x*v-y*u;
   }
   rings.push({signed,pts:relax(resample(points,clamp(Math.round(points.length/2),24,512)))});
  }
  if(!rings.length)return null;
  const outer=rings.filter(x=>x.signed>0).sort((a,b)=>b.signed-a.signed);
  if(!outer.length||outer.slice(1).reduce((a,b)=>a+b.signed,0)>.02*outer[0].signed)return undefined;
  if(outer.length>1)toast('Small detached fragments omitted. Undo to restore.');
  const outside={type:'pen',pts:outer[0].pts};
  return {...outside,holes:rings.filter(x=>x.signed<0&&inside(outside,...x.pts[0])).map(x=>x.pts)};
 }
 function apply(roi,{r,stroke,erase}){
  if(!roi)return;
  const path=outline(roi),[l,t,x,y]=bounds([...path,...stroke]);
  const step=Math.max(Math.min(.25,Math.min(dx,dy,dz)/4,r/7),(Math.max(x-l,y-t)+2*r)/512);
  const x0=l-r-2*step,y0=t-r-2*step,c=document.createElement('canvas');
  const w=c.width=Math.ceil((x+r-x0)/step)+2,h=c.height=Math.ceil((y+r-y0)/step)+2;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.setTransform(1/step,0,0,1/step,-x0/step,-y0/step);
  g.beginPath();
  for(const points of [path,...roi.holes||[]]){
   points.forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.closePath();
  }
  g.fill('evenodd');
  g.globalCompositeOperation=erase?'destination-out':'source-over';g.lineWidth=r*2;
  g.lineJoin='round';g.lineCap='round';g.beginPath();
  stroke.forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.stroke();
  g.beginPath();g.arc(...stroke[0],r,0,tau);g.fill();
  const o=trace(g.getImageData(0,0,w,h).data,w,h,x0,y0,step);
  if(o===undefined)return toast('Keep the ROI connected. Draw a new contour to replace it.');
  saveROI(o);
 }
 function sampler(time){
  const B=basis(),p=[0,0,0,0];
  return (u,v)=>{
   const x=s.x+(u*B[0][0]+v*B[1][0])/dx,y=s.y+(u*B[0][1]+v*B[1][1])/dy,z=s.z+(u*B[0][2]+v*B[1][2])/dz;
   return interp(time,x,y,z,p)?p[0]:NaN;
  };
 }
 function edgeFit(shape,t){
  if(shape.holes?.length)return null;
  const r=Math.sqrt(area(shape)/Math.PI),pitch=Math.min(dx,dy,dz);
  if(r<.65*pitch)return null;
  const n=clamp(Math.round(tau*r/Math.max(.4,pitch*.65)),32,128),p=resample(outline(shape),n);
  const image=sampler(t),band=Math.min(3.5,.32*r,Math.max(1.5*pitch,.22*r));
  const delta=Math.min(.32*r,pitch*.62),normals=[],samples=[];
  let lo=Infinity,hi=-Infinity;
  for(let i=0;i<n;i++){
   const a=p[(i+n-1)%n],b=p[(i+1)%n],d=dist(a,b);
   if(d<1e-6)return null;
   const du=(b[1]-a[1])/d,dv=(a[0]-b[0])/d;
   normals.push([du,dv]);
   const values=[];
   for(let j=-6;j<=6;j++){
    const q=band*j/6,u=p[i][0]+du*q,v=p[i][1]+dv*q;
    const inside=image(u-du*delta,v-dv*delta),outside=image(u+du*delta,v+dv*delta);
    if(!Number.isFinite(inside+outside))return null;
    lo=Math.min(lo,inside,outside);hi=Math.max(hi,inside,outside);
    values.push(Math.abs(inside-outside));
   }
   samples.push(values);
  }
  const span=hi-lo;if(span<3)return null;
  let reliable=0;
  let offsets=samples.map(values=>{
   let score=0,index=6;
   for(let j=0;j<values.length;j++){
    const candidate=values[j]/span-.17*((j-6)/6)**2;
    if(candidate>score){score=candidate;index=j}
   }
   if(score<.085)return 0;
   reliable++;return (index-6)*band/6;
  });
  if(reliable<.35*n)return null;
  for(let pass=0;pass<4;pass++)offsets=offsets.map((v,i)=>.5*v+.25*(offsets[(i+n-1)%n]+offsets[(i+1)%n]));
  const pts=p.map((point,i)=>point.map((v,k)=>v+normals[i][k]*offsets[i]));
  const out={type:'pen',pts},ratio=area(out)/area(shape);
  return ratio>=.62&&ratio<=1.55&&!intersects(pts)?out:null;
 }
 function align(shape,from,to){
  const a=sampler(from),b=sampler(to),[l,t,r,d]=bounds(outline(shape));
  const pitch=Math.min(dx,dy,dz),step=Math.max(pitch*.65,.45,(r-l)/20,(d-t)/20);
  const grid=[],pad=2*step;
  for(let u=l-pad;u<=r+pad;u+=step)for(let v=t-pad;v<=d+pad;v+=step){
   const p=a(u,v);if(Number.isFinite(p))grid.push([u,v,p]);
  }
  if(grid.length<25)return null;
  const n=grid.length,avg=grid.reduce((sum,item)=>sum+item[2],0)/n;
  let va=0;
  for(const pt of grid){pt[2]-=avg;va+=pt[2]*pt[2]}
  if(va<n*1.5)return null;
  const limit=Math.min(6,Math.ceil(Math.min(5,2+.13*Math.max(r-l,d-t))/step));
  function score(x,y){
   let sr=0,sr2=0,cross=0;
   for(const [u,v,z]of grid){
    const q=b(u+x,v+y);
    if(!Number.isFinite(q))return -1;
    sr+=q;sr2+=q*q;cross+=q*z;
   }
   return cross/Math.sqrt(va*Math.max(1e-6,sr2-sr*sr/n));
  }
  let best=-Infinity,X=0,Y=0;
  const tests=[];
  for(let i=-limit;i<=limit;i++)for(let j=-limit;j<=limit;j++){
   const val=score(i*step,j*step);
   tests.push([val,i,j]);if(val>best){best=val;X=i;Y=j}
  }
  if(best<.60||tests.some(([q,i,j])=>q>=best-.015&&Math.hypot(X-i,Y-j)>=Math.max(2,1.5/step)))return null;
  const peak=(a,b)=>clamp(.5*(a-b)/Math.min(-1e-8,a+b-2*best),-.5,.5);
  const x=X*step,y=Y*step;
  return movedROI(shape,x+step*peak(score(x-step,y),score(x+step,y)),y+step*peak(score(x,y-step),score(x,y+step)));
 }
 function cancelTrack(){
  if(!tracking)return;
  clearTimeout(tracking.timer);tracking=null;
  row.setAttribute('aria-busy','false');
  trackBtn.lastElementChild.textContent='Track';
  trackBtn.setAttribute('aria-label','Track');
  trackBtn.title='Recalculate contours across phases. Manual contours stay fixed.';
 }
 function afterEdit(edit){
  if(!edit||!measuring()||!autoEnabled||scope.value!=='phase'||nt<2)return;
  if(edit.key===asKey()&&marks[edit.key]===edit.after&&manual(edit.after.phases[T]))runTrack(edit);
 }
 function runTrack(edit=null){
  cancelTrack();
  if(!measuring()||nt<2||scope.value!=='phase')return;
  const seed=activeROI(),m=sheet(),start=T,key=asKey(),volume=vol;
  if(!seed)return;
  if(seed.holes?.length)return toast('Track needs a single closed boundary without holes.');
  if(!edit){stop();cancelDraft()}
  const keep=new Map(),queue=[],found={};
  for(let j=0;j<nt;j++){
   const t=(start+j)%nt,o=m.phases[t];
   if(manual(o)){
    keep.set(t,o);
    if(!o.holes?.length)queue.push(t);
   }
  }
  if(!queue.length){keep.set(start,seed);queue.push(start)}
  if(keep.size===nt){
   if(!edit)toast('All phases already have manual contours.');
   return;
  }
  const job=tracking={edit,valid:()=>measuring()&&vol===volume&&asKey()===key&&marks[key]===m&&scope.value==='phase'&&(!edit||autoEnabled&&edit.after===m)&&$('loading').hidden};
  row.setAttribute('aria-busy','true');
  trackBtn.disabled=false;trackBtn.lastElementChild.textContent='Stop';
  trackBtn.setAttribute('aria-label','Stop tracking');
  function step(){
   if(job!==tracking)return;
   if(!job.valid()){cancelTrack();return}
   if(draft?.stroke||isRoi(draft?.o)||$('modal').open){job.timer=setTimeout(step,40);return}
   const until=performance.now()+16;
   while(queue.length&&performance.now()<until){
    const prev=queue.shift(),reference=keep.get(prev);
    for(const target of [(prev+1)%nt,(prev+nt-1)%nt]){
     if(keep.has(target)||edit&&m.phases[target]===null)continue;
     const pred=align(reference,prev,target);
     const fitted=pred&&edgeFit(pred,target);
     if(!fitted)continue;
     const o={...fitted,origin:'tracked'};
     found[target]=o;keep.set(target,o);queue.push(target);
    }
   }
   if(queue.length){
    trackBtn.title='Stop tracking · '+keep.size+' / '+nt;
    job.timer=setTimeout(step,0);return;
   }
   cancelTrack();
   const count=Object.keys(found).length;
   const phases={...m.phases,...found};
   for(const [t,o]of Object.entries(phases))if(o?.origin==='tracked'&&!keep.has(+t))delete phases[t];
   if(edit){
    edit.after=marks[key]={...m,phases};all();
   }else if(count)commit(out=>{out.phases=phases});
   else update();
   if(!count)return toast('No confident matches. Draw another phase and try again.');
   const missed=Array.from({length:nt},(_,j)=>keep.has(j)?null:j+1).filter(Boolean);
   if(missed.length)toast('Review phases '+missed.slice(0,10).join(', ')+(missed.length>10?'…':'')+'. No reliable match.');
   else if(!edit)toast('Tracked '+count+' phases. Review the contours before export.');
  }
  trackBtn.title='Stop tracking';
  job.timer=setTimeout(step,edit?80:0);
 }
 refine.onclick=()=>{
  stop();cancelDraft();const roi=activeROI();if(!roi)return;
  if(roi.holes?.length)return toast('Refine needs a single closed boundary without holes.');
  const next=edgeFit(roi,T);
  if(!next)return toast('No reliable edge nearby. Move closer to the lumen or edit with Brush.');
  if(saveROI(next,'refined'))toast(scope.value==='all'?'Refined the shared contour.':'Refined phase '+(T+1)+'. Undo to restore the previous contour.');
 };
 trackBtn.onclick=()=>{if(tracking){cancelTrack();update()}else runTrack()};
 copy.onclick=()=>{
  const roi=activeROI(),next=(T+1)%nt,previous=(T+nt-1)%nt,phases=sheet().phases;
  const targets=Array.from({length:nt},(_,j)=>j).filter(j=>j!==T&&!manual(phases[j]));
  function copyTo(ids){
   commit(m=>{for(const j of ids)m.phases[j]={...structuredClone(roi),origin:'copied'}});
   if(ids.length===1)stepTo(ids[0]);
   toast('Copied to '+ids.length+(ids.length===1?' phase.':' phases.'));
  }
  const options=[
   ['Copy to phase '+(next+1),roi&&targets.includes(next)&&(()=>copyTo([next]))],
   ['Use phase '+(previous+1)+' here',!manual(phases[T])&&activeROI(previous)&&(()=>commit(m=>{
    m.phases[T]={...structuredClone(activeROI(previous)),origin:'copied'};
   }))],
   ['Copy to all unprotected phases ('+targets.length+')',roi&&targets.length&&(()=>copyTo(targets))],
   ['Remove tracked and copied contours',Object.values(phases).some(generated)&&(()=>commit(m=>{
    for(const [j,o] of Object.entries(m.phases))if(generated(o))delete m.phases[j];
   }))]
  ];
  if(options.some(p=>p[1]))actions('Copy contour',options);
  else toast('All phases have manual contours. Edit the target phase directly.');
 };
 document.addEventListener('keydown',e=>{
  if(!measuring()||!$('loading').hidden||$('modal').open||e.altKey||e.ctrlKey||e.metaKey||e.target.matches('input,select,textarea'))return;
  if(e.key.toLowerCase()==='b')brush.click();else if(e.key.toLowerCase()==='e')erase.click();
 });
 return {apply,preview,hover,hide,update,radius,hint,cancelTrack,afterEdit};
})();
