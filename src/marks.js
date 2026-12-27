const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const isRoi=a=>a&&['circle','pen'].includes(a.type);
const nil=()=>({lines:[],phases:{}});
const asKey=()=>rawMode()?'D'+R.i+'/'+R.j:[measuring()?'M':s.reformat?.kind||'native',s.x,s.y,s.z,...measuring()?[s.a,s.b,s.roll||0]:[]].map(v=>typeof v==='number'?v.toFixed(4):v).join('/');
const sheet=()=>marks[asKey()]||nil();
function activeROI(t=T){
 const m=sheet();
 if(m.phases[t]!==undefined)return m.phases[t];
 if(m.roi!==undefined)return m.roi;
 return null;
}
function outline(o){
 if(o.type==='circle')return Array.from({length:96},(_,j)=>[o.pts[0][0]+o.r*Math.cos(j*tau/96),o.pts[0][1]+o.r*Math.sin(j*tau/96)]);
 return o.pts;
}
function area(o){
 if(o.type==='circle')return Math.PI*o.r**2;
 const p=o.pts;let a=0;
 for(let i=0,j=p.length-1;i<p.length;j=i++)a+=p[j][0]*p[i][1]-p[j][1]*p[i][0];
 return Math.abs(a)*.5-(o.holes||[]).reduce((sum,pts)=>sum+area({pts}),0);
}
function movedROI(o,x,y){
 const shift=p=>p.map(([u,v])=>[u+x,v+y]);
 return {...o,pts:shift(o.pts),...(o.holes?{holes:o.holes.map(shift)}:{})};
}
function centerOf(o){
 if(o.type==='circle')return o.pts[0];
 let x=0,y=0;
 for(const [u,v]of o.pts){x+=u;y+=v}
 return [x/o.pts.length,y/o.pts.length];
}
function inside(o,x,y){
 if(o.type==='circle')return (x-o.pts[0][0])**2+(y-o.pts[0][1])**2<=o.r**2;
 const p=o.pts;let yes=false;
 for(let i=0,j=p.length-1;i<p.length;j=i++){
  const [a,b]=p[i],[c,d]=p[j];
  if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)yes=!yes;
 }
 return yes&&!(o.holes||[]).some(pts=>inside({pts},x,y));
}
function sampleArea(shape,pitch,cap){
 const pts=outline(shape),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 const n=clamp(Math.ceil(3*(x1-x0)/pitch),24,cap),m=clamp(Math.ceil(3*(y1-y0)/pitch),24,cap),out=[];
 for(let j=0;j<m;j++){
  const y=mix(y0,y1,(j+.5)/m);
  let cuts=[];
  for(const ring of [pts,...shape.holes||[]])for(let i=0,q=ring.length-1;i<ring.length;q=i++){
   const [a,b]=ring[i],[c,d]=ring[q];if((b>y)!==(d>y))cuts.push(a+(y-b)*(c-a)/(d-b))
  }
  cuts.sort((a,b)=>a-b);
  for(let i=0,k=0;i<n;i++){
   const x=mix(x0,x1,(i+.5)/n);while(k<cuts.length&&cuts[k]<x)k++;if(k%2)out.push([x,y]);
  }
 }
 return out;
}
function intersects(p){
 const sign=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 for(let i=0;i<p.length;i++)for(let j=i+2;j<p.length;j++){
  if(i===0&&j===p.length-1)continue;
  const a=p[i],b=p[(i+1)%p.length],c=p[j],d=p[(j+1)%p.length];
  if(sign(a,b,c)*sign(a,b,d)<0&&sign(c,d,a)*sign(c,d,b)<0)return true;
 }
 return false;
}
function histButtons(){
 $('undo').disabled=!historyEdits.some(x=>x.key===asKey());$('redo').disabled=!undone.some(x=>x.key===asKey());
 if(measuring())roiOps.update();else roiOps.cancelTrack();
}
function commit(change,track=false){
 roiOps.cancelTrack();
 const key=asKey(),before=sheet(),after=structuredClone(before);change(after);
 const edit={key,before,after};
 historyEdits.push(edit);if(historyEdits.length>100)historyEdits.shift();
 undone=undone.filter(a=>a.key!==key);marks[key]=after;all();
 if(track)roiOps.afterEdit(edit);
}
function undo(redo=false){
 roiOps.cancelTrack();cancelDraft();const from=redo?undone:historyEdits,to=redo?historyEdits:undone;
 const i=from.findLastIndex(a=>a.key===asKey());if(i<0)return;
 const a=from.splice(i,1)[0];to.push(a);marks[a.key]=redo?a.after:a.before;all();
}
function saveROI(o,origin='manual'){
 if(o&&(area(o)<1e-6||o.type==='pen'&&(o.pts.length<3||intersects(o.pts))))return toast('Trace a closed boundary without crossing the stroke.');
 if(o)o={...o,origin};
 const shared=measuring()&&$('scope').value==='all';
 if(shared&&Object.values(sheet().phases).some(Boolean)&&!confirm('Replace individual phase contours with this shared contour?'))return;
 commit(m=>{
  if(!rawMode()&&!shared)m.phases[T]=o;
  else{m.roi=o;m.phases={}}
 },!!o&&measuring()&&!shared);
 return true;
}
function localMeasure(shape){
 const unit=rawMode()&&!R.img?.meta.spacing?'px':'mm';
 const [a,b,c]=shape.pts;
 if(shape.type==='ruler')return dist(a,b).toFixed(1)+' '+unit;
 if(shape.type==='angle'){
  if(!c)return 'Select end point';
  const cos=((a[0]-b[0])*(c[0]-b[0])+(a[1]-b[1])*(c[1]-b[1]))/Math.max(1e-12,dist(a,b)*dist(b,c));
  return (Math.acos(clamp(cos,-1,1))*180/Math.PI).toFixed(1)+'°';
 }
 let text=area(shape).toFixed(1)+' '+unit+'²';
 if(rawMode()&&R.img&&shape!==draft?.o){
  const {cols,rows,spacing}=R.img.meta,[sx,sy]=spacing||[1,1];
  const xy=sampleArea(shape,Math.min(sx,sy),100);
  let n=0,sum=0;
  for(const [x,y]of xy){
   const i=Math.round(x/sx+(cols-1)/2),j=Math.round(y/sy+(rows-1)/2);
   if(i>=0&&i<cols&&j>=0&&j<rows){sum+=R.img.pixels[i+j*cols];n++}
  }
  if(n)text+='  ·  μ '+(sum/n).toFixed(1);
 }
 return text;
}
function geom(w,h,k,u,v,basis,state){
 const c=Math.round(Math.cos(rad(state.rotation))),d=Math.round(Math.sin(rad(state.rotation))),fx=state.flipX?-1:1,fy=state.flipY?-1:1;
 const mx=w/2+(fx*c*(u-state.panU)-fy*d*(v-state.panV))*k,my=h/2+(fx*d*(u-state.panU)+fy*c*(v-state.panV))*k;
 return {w,h,mx,my,k,u,v,B:basis,c,d,fx,fy,
  xy:(a,b)=>[mx+(fx*c*a-fy*d*b)*k,my+(fx*d*a+fy*c*b)*k],
  uv:(x,y)=>[fx*(c*(x-mx)+d*(y-my))/k,fy*(-d*(x-mx)+c*(y-my))/k]};
}
function overlays(g,f){
 const roi=draft?.o&&isRoi(draft.o)?draft.o:activeROI();
 function draw(o){
  if(!o?.pts?.length)return;
  const p=outline(o).map(a=>f.xy(...a)),[a,b]=p[0],color=isRoi(o)?amber:'#93edcf';
  g.beginPath();p.forEach(([x,y],j)=>j?g.lineTo(x,y):g.moveTo(x,y));
  if(isRoi(o)&&!(draft?.o===o&&draft.drawing)){
   g.closePath();
   for(const ring of o.holes||[]){ring.forEach((a,j)=>j?g.lineTo(...f.xy(...a)):g.moveTo(...f.xy(...a)));g.closePath()}
   g.fillStyle='#ffbf5314';g.fill('evenodd')
  }
  g.lineWidth=3.5;g.strokeStyle='#0007';g.stroke();g.lineWidth=1.65;g.strokeStyle=color;g.stroke();
  const dots=o.type==='circle'?[p[0]]:o.type==='pen'?[]:p;
  for(const [x,y]of dots){g.fillStyle=color;g.beginPath();g.arc(x,y,3,0,tau);g.fill()}
  if(!isRoi(o)||!measuring()){
   const text=localMeasure(o);g.font='12px system-ui';const w=g.measureText(text).width;
   const x=clamp(a+5,6,f.w-w-9),y=clamp(b-17,15,f.h-28);
   g.fillStyle='#151517e0';g.fillRect(x-4,y-10,w+8,20);label(g,text,x,y,color);
  }
 }
 if(roi)draw(roi);
 if(!rawMode()){
  const [x,y]=roi&&!draft?.drawing?f.xy(...centerOf(roi)):[f.mx,f.my];
  for(const l of [-1,1]){const len=roi?5:17;line(g,x+2*l,y,x+len*l,y,'#10090099',3);line(g,x,y+2*l,x,y+len*l,'#10090099',3);line(g,x+2*l,y,x+len*l,y,amber);line(g,x,y+2*l,x,y+len*l,amber)}
 }
 const obj=sheet();obj.lines.forEach(draw);
 if(draft?.o&&!isRoi(draft.o))draw(draft.o);
 if(measuring()){plane3D.anchor(g,f);roiOps.preview(g,f)}
}
function drawAgain(){if(rawMode())paintRaw();else sliceRender()}
function cancelDraft(){draft=null;roiOps.hide()}
function chooseTool(name){
 tool=name;cancelDraft();
 list('[data-tool]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.tool===tool));
 for(const c of [...canvasList,$('raw')])c.style.cursor='crosshair';
 $('tips').textContent=({cursor:rawMode()?'Click to select an image point':'Drag the projection to rotate · Space to play',angle:'Click three points. The second point is the vertex.',ruler:'Drag between two points to measure length',circle:'Drag from the center to the edge of the ROI',pen:'Trace one boundary, then release to close the contour'})[name]||'';
 if(measuring()&&['brush','erase','cursor'].includes(name))$('tips').textContent=roiOps.hint(name);
 if(measuring()&&name==='cursor')$('tips').textContent='Drag a cyan center to move · Orange tips tilt · Drag the background to orbit';
 if(measuring()&&name==='pen')$('tips').textContent='Cyan centers move · Orange tips tilt · Drag to trace the vessel';
}
function zoomAt(f,p,z){
 const v=view(),before=v.zoom;v.zoom=clamp(z,.24,12);
 if(f){const xy=f.uv(...p);v.panU+=(xy[0]+f.u-v.panU)*(1-before/v.zoom);v.panV+=(xy[1]+f.v-v.panV)*(1-before/v.zoom)}
}

function selectStudyPoint(p){
 if(!p.every((v,j)=>v>=-1e-6&&v<=[nx,ny,nz][j]-1+1e-6))return;
 const next=p.map((v,i)=>clamp(v,0,[nx,ny,nz][i]-1));
 const delta=next.map((v,i)=>(v-[s.x,s.y,s.z][i])*[dx,dy,dz][i]);
 const B=basis(),before=asKey(),saved=marks[before];
 const u=dot3(delta,B[0]),v=dot3(delta,B[1]);
 [s.x,s.y,s.z]=next;
 const after=asKey();
 if(before!==after&&saved&&Math.abs(dot3(delta,B[2]))<1e-4&&!marks[after]){
  const move=o=>o?movedROI(o,-u,-v):o;
  const relocate=m=>({...m,roi:move(m.roi),lines:m.lines.map(move),phases:Object.fromEntries(Object.entries(m.phases).map(([t,o])=>[t,move(o)]))});
  marks[after]=relocate(saved);delete marks[before];
  for(const edit of [...historyEdits,...undone])if(edit.key===before){
   edit.key=after;edit.before=relocate(edit.before);edit.after=relocate(edit.after);
  }
 }
 all();
}
function selectRawPoint(f,xy){
 if(!R.img)return;
 const {rows,cols,spacing}=R.img.meta,[sx,sy]=spacing||[1,1];
 const x=Math.round(xy[0]/sx+(cols-1)/2),y=Math.round(xy[1]/sy+(rows-1)/2);
 if(x<0||x>=cols||y<0||y>=rows)return;
 R.pick=[x,y];
 if(hasFlow&&linkedFrames()){s.x=x;s.y=y;s.z=R.j%nz}
 if(mpl.on){mpl.pos[0]=x;mpl.pos[1]=y;paintMpr()}
 const p=f.xy(...xy);probeRaw(...p);paintRaw();
}
function changeWindow(i,v,du,dv){
 if(rawMode()){R.ww=Math.max(.01,v.ww*Math.exp(du/160));R.wc=v.wc+dv*v.ww/240}
 else if(usesIntensityWindow(i)){s.mwin=clamp(v.mwin*Math.exp(du/160),.01,4);s.mlevel=clamp(v.mlevel+dv/300,-1,2)}
 else{s.vwin=clamp(v.vwin*Math.exp(du/160),.1,vol.venc*5);s.vlevel=clamp(v.vlevel+dv*v.vwin/150,-vol.venc*4,vol.venc*4)}
 drawAgain();
 if(rawMode())paintMpr();
}

function setupImage(c,i){
 const get=()=>i===-1?rawGeom:screens[i];let down=null;
 c.oncontextmenu=e=>e.preventDefault();c.onauxclick=e=>e.preventDefault();
 c.onpointerdown=e=>{
  if(i===-1&&(!R.img||R.pending)||e.button>1||!get())return;
  e.preventDefault();stop();const f=get(),xy=f.uv(e.offsetX,e.offsetY),v=view(),kind=e.button===1?'window':e.shiftKey?'pan':tool;
  if(kind==='angle'){
   const o=draft?.o?.type==='angle'?draft.o:{type:'angle',pts:[]};o.pts.push(xy);
   if(o.pts.length===3){draft=null;commit(m=>m.lines.push(o))}else{draft={o};drawAgain()}return;
  }
  c.setPointerCapture(e.pointerId);
  down={f,xy,kind,view:{...v},x:e.offsetX,y:e.offsetY,roi:activeROI(),sx:s.x,sy:s.y,sz:s.z,key:asKey(),phase:T};
  if(kind==='brush'||kind==='erase'){
   draft={stroke:[xy],erase:kind==='erase',r:roiOps.radius()};
   roiOps.hover(c,e,f);drawAgain();return;
  }
  if((kind==='cursor'||kind==='pen')&&down.roi){
   const o=down.roi;
   if(o.type==='circle'&&Math.abs(dist(xy,o.pts[0])-o.r)*f.k<7)down.kind='edge';
   else if(inside(o,...xy))down.kind='move';
  }
  if(['pen','circle','ruler'].includes(down.kind))draft={o:{type:kind,pts:[xy],r:0},drawing:kind==='pen'};
 };
 c.onpointermove=e=>{
  const f=get();if(!f)return;
  if(measuring()&&(tool==='brush'||tool==='erase'))roiOps.hover(c,e,f);
  if(!down){if(i===-1)probeRaw(e.offsetX,e.offsetY);return}
  const {kind,xy,view:v,x,y,roi}=down,u=e.offsetX-x,b=e.offsetY-y,q=down.f.uv(e.offsetX,e.offsetY),a=view();
  if(kind==='brush'||kind==='erase'){
   if(draft?.stroke&&dist(q,draft.stroke.at(-1))*f.k>=1){draft.stroke.push(q);drawAgain()}
   return;
  }
  if(kind==='pan'){a.panU=v.panU-q[0]+xy[0];a.panV=v.panV-q[1]+xy[1]}
  else if(kind==='window')return changeWindow(i,v,u,b);
  else if(kind==='move'||kind==='edge'){
   const o=kind==='move'?movedROI(roi,q[0]-xy[0],q[1]-xy[1]):{...roi,r:dist(roi.pts[0],q)};
   draft={o};
  }else if(kind==='cursor')return;
  else if(draft){
   const o=draft.o;if(!o)return;
   if(kind==='pen'){if(dist(o.pts.at(-1),q)*f.k>1.8&&o.pts.length<1600)o.pts.push(q)}
   else if(kind==='circle')o.r=dist(xy,q);
   else if(kind==='ruler')o.pts[1]=q;
  }
  drawAgain();
 };
 c.onpointerup=e=>{
  if(!down)return;
  const d=down;down=null;const o=draft?.o,stroke=draft?.stroke?draft:null;cancelDraft();
  if(d.key!==asKey()||d.phase!==T)return drawAgain();
  if(['pen','cursor','move','edge','circle','ruler'].includes(d.kind)&&Math.hypot(e.offsetX-d.x,e.offsetY-d.y)<3&&(!o?.pts||o.pts.length<=2)){
   if(rawMode())selectRawPoint(d.f,d.xy);else selectStudyPoint(world(...d.xy,d.f.B));
   return;
  }
  if(stroke){stroke.stroke.push(d.f.uv(e.offsetX,e.offsetY));roiOps.apply(d.roi,stroke);return drawAgain()}
  if(o&&isRoi(o)&&!(o.type==='circle'&&!o.r))saveROI(o);
  else if(o?.type==='ruler'&&o.pts.length===2)commit(m=>m.lines.push(o));
  else if(d.kind==='cursor'&&!rawMode())selectStudyPoint(world(...d.xy,d.f.B));
  drawAgain();
 };
 c.onpointercancel=()=>{down=null;cancelDraft();drawAgain()};
 c.onpointerleave=()=>roiOps.hide();
 c.onwheel=e=>{e.preventDefault();if(down)return;
  if(e.ctrlKey||e.metaKey){zoomAt(get(),[e.offsetX,e.offsetY],view().zoom*Math.exp(-Math.sign(e.deltaY)*.16));drawAgain()}
  else browse(Math.sign(e.deltaY))};
 c.ondblclick=()=>{if(tool==='brush'||tool==='erase')return;if(rawMode())$('fitRaw').click();else{focusView($('flowSpace').classList.contains('focus')?-1:i);all()}};
}
