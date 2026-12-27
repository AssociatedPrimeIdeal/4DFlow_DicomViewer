const schemes={gray:'Gray',jet:'Jet',turbo:'Turbo',viridis:'Viridis',plasma:'Plasma',inferno:'Inferno',hot:'Hot',signed:'Blue / Red'};
const directions=['RL','LR','AP','PA','FH','HF'],ends={R:'Right',L:'Left',A:'Anterior',P:'Posterior',H:'Head',F:'Feet'};
const revDir=d=>d?.split('').reverse().join('')||'';
const groupOf=d=>Math.floor(directions.indexOf(d)/2);
const goodDirs=v=>Array.isArray(v)&&v.length===3&&v.every(d=>directions.includes(d))&&new Set(v.map(groupOf)).size===3;
const detailDir=d=>directions.includes(d)?d+'   ·   '+ends[d[0]]+' → '+ends[d[1]]:'Unassigned';
function signedAxes(grid,labels){
 if(!goodDirs(grid)||!goodDirs(labels))return null;
 return grid.map(axis=>{const i=labels.findIndex(v=>groupOf(v)===groupOf(axis));return (i+1)*(labels[i]===axis?1:-1)});
}
function phaseName(j){
 const d=s.dirs?.[j];
 return d?'Phase '+d:'Phase · unset';
}
function seriesTitle(q){
 if(!q)return '';
 if(hasFlow&&vol.pcMRA&&q.flowChannel===0)return 'PC-MRA';

 if(!hasFlow&&q.encDir)return 'Phase '+q.encDir;
 if(q.flowChannel>0&&s.dirs?.[q.flowChannel-1]){
  const d=s.dirs[q.flowChannel-1];
  return 'Phase '+(q.flowGain<0?revDir(d):d);
 }

 return q.title;
}
function fillStudyMeta(){
 const v=hasFlow?vol:null,q=source?.series?.[R.i];
 const scanner=v?v.manufacturer||'4D Flow MRI':(q?.modality||'DICOM')+(q?.manufacturer?' · '+q.manufacturer:'');
 const dim=v?[nx,ny,nz].join(' × '):q?q.cols+' × '+q.rows:'';
 const stat=v?nt+' phases · VENC '+(+v.venc.toFixed(2))+' cm/s':q?q.count+(q.count===1?' image':' images'):'';
 $('caseName').textContent=scanner;
 const cell=$('studyMeta');cell.replaceChildren();
 if(source||hasFlow){
  cell.append(textElement('b',scanner),textElement('small',dim+' · '+stat));
  cell.title=scanner+' · '+dim+' · '+stat;
 }
 refreshOrientationStatus();
 $('mapping').disabled=!hasFlow&&!source;

}
function axisName(v){
 if(!v||v.length!==3)return '';
 const k=v.map(Math.abs),j=k.indexOf(Math.max(...k));
 return k[j]>.998?(v[j]>0?['RL','AP','FH']:['LR','PA','HF'])[j]:'';
}
function rawAxes(){
 const v=R.img?.meta?.iop;if(!v)return ['','',''];
 const [a,b,c,d,e,f]=v;
 return [v.slice(0,3),v.slice(3),[b*f-c*e,c*d-a*f,a*e-b*d]].map(axisName);
}
function configureDirections(){

 let grid=goodDirs(vol.axesHint)?vol.axesHint.slice():['','',''];
 let labels=goodDirs(vol.phaseHint)?vol.phaseHint.slice():['','',''];
 let note='No complete signed direction metadata. Set the grid and each encoding before rendering vectors.';
 if(goodDirs(grid)&&goodDirs(labels)){note='Imported direction labels. Verify the assignment against the acquisition.'}
 else if(vol.verified){grid=vol.axes?.join('')==='LPS'?['RL','AP','FH']:grid;labels=grid.slice();note='The packer maps the components to image axes. No additional anatomical labels are inferred.'}
 s.originalMapping={grid,labels,note,confirmed:vol.verified};s.grid=grid.slice();s.dirs=labels.slice();s.vectorMap=signedAxes(grid,labels)||(vol.verified?[1,2,3]:null);
 if(nativePixels&&vol.gridLPS){
  s.useLPS=true;s.vectorMap=signedAxes(['RL','AP','FH'],s.dirs);
  s.originalMapping.note=(source?.kind==='h5'?'H5':'Dicom2H5')+' · Image axes use the stored direction cosines. '+(goodDirs(s.dirs)?'Phase directions follow VENCOrder. Verify polarity before measuring flow.':'Assign the three velocity directions before displaying streamlines.');
 }
 s.velocityBasis=velocityMatrix();setupPhasePanels();
}
function openOrientation(){
 const rawOnly=rawMode()&&!hasFlow;
 panel('Orientation');
 const initial=rawOnly?R.grid||rawAxes():s.grid;
 const base=rawOnly?{grid:rawAxes(),note:'These labels are display overrides for this series. They do not change DICOM tags.'}:s.originalMapping;
 const body=$('body'),selectors=[];
 addSeriesMapping(body,rawOnly);
 body.append(textElement('p',base.note));
 function buildGroup(title,names,values){
  const row=document.createElement('section');row.className='dirGrid';
  row.append(textElement('h3',title));
  names.forEach((name,j)=>{
   const field=document.createElement('div'),label=textElement('span',name),sel=document.createElement('select'),flip=textElement('button','⇄');
   sel.setAttribute('aria-label',title+' '+name);
   sel.add(new Option('Unassigned',''));
   directions.forEach(v=>sel.add(new Option(detailDir(v),v)));
   sel.value=values[j]||'';flip.title='Reverse direction';flip.setAttribute('aria-label','Reverse '+name);
   let previous=sel.value;
   flip.onclick=()=>{sel.value=revDir(sel.value);previous=sel.value;refresh()};
   sel.onchange=()=>{
    const group=selectors.slice(Math.floor(selectors.indexOf(sel)/3)*3,Math.floor(selectors.indexOf(sel)/3)*3+3);
    const other=group.find(q=>q!==sel&&q.value&&groupOf(q.value)===groupOf(sel.value));
    if(other){other.value=previous;other.sync()}
    previous=sel.value;refresh();
   };
   sel.sync=()=>previous=sel.value;
   selectors.push(sel);field.append(label,sel,flip);row.append(field);
  });body.append(row);
 }
 const oblique=!rawOnly&&!!vol?.gridLPS,useLPS=document.createElement('input');
 if(oblique){
  useLPS.type='checkbox';useLPS.checked=s.useLPS;
  const l=textElement('label','');l.className='checkBox';l.append(useLPS,'Use DICOM geometry (LPS)');body.append(l);
  const info=textElement('pre',vol.gridLPS.map((a,j)=>['Column','Row   ','Slice '][j]+'   '+a.map(v=>(v<0?'−':' ')+Math.abs(v).toFixed(5)).join('   ')).join('\n'));
  info.style.cssText='margin:8px 0;font:12px/1.65 Consolas,monospace;white-space:pre-wrap';body.append(info);
 }
 buildGroup('Image axes',['Column +','Row +','Slice +'],initial);
 const gridControls=selectors[0].closest('section');
 let rawPhase;
 if(rawOnly&&!source.importFiles){
  rawPhase=document.createElement('select');rawPhase.setAttribute('aria-label','Source phase direction');
  rawPhase.add(new Option('No phase label',''));
  for(const v of directions)rawPhase.add(new Option(detailDir(v),v));
  rawPhase.value=source.series[R.i].encDir||'';
  const l=textElement('label','Source phase');l.append(rawPhase);body.append(l);
 }
 const fromSource=!rawOnly&&s.sourceSeries;
 const labelsOf=labels=>fromSource?fromSource.map(q=>q.flowGain<0?revDir(labels[q.flowChannel-1]):labels[q.flowChannel-1]):labels;
 const toVelocity=labels=>{
  if(!fromSource)return labels;
  const mapped=[];
  fromSource.forEach((q,i)=>mapped[q.flowChannel-1]=q.flowGain<0?revDir(labels[i]):labels[i]);
  return mapped;
 };
 if(!rawOnly)buildGroup(fromSource?'Source phase · positive direction':'Velocity encoding',
  fromSource?fromSource.map(q=>'S'+q.number+(oblique&&vol.format==='GE-I16'?' · '+q.title.split(' ')[0]:'')):['First input','Second input','Third input'],labelsOf(s.dirs));
 const status=textElement('p',''),confirmRow=document.createElement('label'),verified=document.createElement('input');
 verified.type='checkbox';confirmRow.className='checkBox';confirmRow.append(verified,'I verified geometry, velocity units and polarity for signed flow.');
 const actions=document.createElement('div'),done=textElement('button','Apply'),cancel=textElement('button','Cancel'),restore=textElement('button','Reset');
 actions.className='group modalActions';done.className='primary';actions.append(restore,cancel,done);
 body.append(status);if(!rawOnly)body.append(confirmRow);body.append(actions);
 function refresh(){
  verified.checked=false;
  gridControls.hidden=oblique&&useLPS.checked;
  const v=selectors.map(q=>q.value),map=signedAxes(oblique&&useLPS.checked?['RL','AP','FH']:v.slice(0,3),toVelocity(v.slice(3)));
  done.disabled=rawOnly?false:!map;
  status.textContent=rawOnly?'The header remains unchanged.':!map?'Choose each axis once per group.':fromSource?
   (oblique&&useLPS.checked?'L / P / S  =  ':'Image X / Y / Z  =  ')+map.map(a=>{const q=fromSource.find(v=>v.flowChannel===Math.abs(a));return (a*q.flowGain>0?'+':'−')+'S'+q.number}).join('   /   '):
   (oblique&&useLPS.checked?'L / P / S  =  ':'Image X / Y / Z  =  ')+map.map(a=>(a>0?'+':'−')+'V'+Math.abs(a)).join('   /   ');
 }
 useLPS.onchange=refresh;
 restore.onclick=()=>{useLPS.checked=oblique;const v=base.grid.concat(labelsOf(base.labels||[]));selectors.forEach((sel,j)=>{sel.value=v[j];sel.sync()});refresh();verified.checked=!!base.confirmed};
 cancel.onclick=()=>$('modal').close();
 done.onclick=()=>{
  const g=selectors.slice(0,3).map(q=>q.value);
  if(rawOnly){
   const q=source.series[R.i];if(rawPhase)q.encDir=rawPhase.value;
   q.grid=R.grid=goodDirs(g)?g:null;libraryFor=null;
   $('modal').close();library();$('sourceName').textContent=seriesTitle(q);
   if(!$('inspector').hidden)refreshTags(true);paintRaw();paintMpr();return
  }
  s.useLPS=oblique&&useLPS.checked;s.grid=s.useLPS?base.grid.slice():g;s.dirs=toVelocity(selectors.slice(3).map(q=>q.value));s.vectorMap=signedAxes(s.useLPS?['RL','AP','FH']:s.grid,s.dirs);
  if(!s.vectorMap)return;
  vol.verified=verified.checked;s.customAxes=!s.useLPS;s.velocityBasis=velocityMatrix();
  resetSliceCache();labelMetrics();flow3D.clear();libraryFor=null;
  $('modal').close();if(rawMode())library();
  if(!$('inspector').hidden)refreshTags(true);
  setMode(s.mode);
 };
 refresh();verified.checked=!!vol?.verified;
 if(rawOnly&&source.importFiles){
  const fold=document.createElement('details');fold.append(textElement('summary','Image axes for the selected series'));
  for(const child of Array.from(body.children))if(child.id!=='assignSeries'&&!child.classList.contains('mappingProblem'))fold.append(child);
  body.append(fold);
 }
}
function labelMetrics(){
 $('reverse').hidden=!s.vectorMap;
 $('modeName').textContent='Measurements';
}
function axisMarkers(g,f,grid){
 if(!goodDirs(grid))return;
 const x=f.fx<0?revDir(grid[0]):grid[0],y=f.fy<0?revDir(grid[1]):grid[1];
 const a=f.c!==0?(f.c>0?x:revDir(x)):(f.d>0?revDir(y):y);
 const b=f.c!==0?(f.c>0?y:revDir(y)):(f.d>0?x:revDir(x));
 g.save();g.font='500 11px system-ui';g.shadowColor='#000';g.shadowBlur=3;
 for(const [t,i,j]of [[a[0],12,f.h/2],[a[1],f.w-12,f.h/2],[b[0],f.w/2,s.lines2d?38:15],[b[1],f.w/2,f.h-34]])label(g,t,i,j,'#ececed','center');
 g.restore();
}
const hasLines=()=>['mraLines','magLines','lines'].includes(s.render3d);
const fillScheme=(el,selected,signed=false)=>{
 el.replaceChildren();
 for(const [value,name]of Object.entries(schemes))if(signed||value!=='signed')el.add(new Option(name,value));
 el.value=selected;
};
function defaults3d(){
 planeLines.reset();plane3D.reset();
 Object.assign(s,{render3d:'mraLines',mipMap:'gray',phaseMap:'gray',lineMap:'jet',lineCount:90,lineLength:135,lineWidth:1.3,lineMin:8,lineMax:Math.min(500,Math.round(vol.venc)),lineMag:.15,lineAlpha:.94,bgAlpha:.34,lineSeed:'volume',lineStep:1.2,elev:0,slab:0,ceiling:1,floor:0,mipZoom:1,gray:false});
 fillScheme($('phaseMap'),'gray',true);

 $('renderType').querySelector('[value=mag]').hidden=!!vol.pcMRA;
 $('renderType').value='mra';$('renderSheet').hidden=true;
}
function syncRender(proj){
 s.visible3D=proj.count||0;
 syncOverlays();
 const lines=hasLines(),only=s.render3d==='lines';
 $('axis').textContent=s.axis;$('degrees').textContent=Math.round(((s.ang%360)+360)%360)+'° / '+Math.round(s.elev||0)+'°';
 $('overlay').setAttribute('aria-pressed',lines);$('overlay').disabled=only;
 $('mapRead').textContent=schemes[lines?s.lineMap:s.mipMap];
 $('mean').disabled=only;
 for(const key of ['cine','mean'])$(key).setAttribute('aria-pressed',s.temporal===key);
 $('mipNote').textContent=(s.slab&&s.axis==='Y'?'Slab '+(Math.max(0,Math.round(s.z)-s.slab)+1)+'–'+Math.min(nz,Math.round(s.z)+s.slab+1)+'  ·  ':'')+(s.temporal==='mean'?'Mean':'Phase '+(T+1)+' / '+nt);
 const bar=$('bar'),stops=lines?lineStops(s.lineMap):angioStops(false,s.mipMap);
 bar.querySelector('i').style.background='linear-gradient(to top,'+stops.join(',')+')';
 bar.firstElementChild.textContent=lines?s.lineMax+'':'High';bar.lastElementChild.textContent=lines?'0 cm/s':'Low';
 const note=$('vectorStatus');note.hidden=!lines;
 note.textContent=proj.blocked?'Set phase directions in Orientation':proj.noROI?'Draw a contour in Measurements':!proj.count?'No paths · Lower the thresholds':proj.count+' lines'+(vol.verified?'':' · Direction unverified');
}
function change3d(){
 const type=$('renderType').value;
 s.render3d=type==='lines'?'lines':type+($('overlay').getAttribute('aria-pressed')==='true'?'Lines':'');
 if(type==='lines')s.temporal='cine';
 project();renderControls();
}
function renderControls(){
 if($('renderSheet').hidden)return;
 const sheet=$('renderInputs'),top=sheet.scrollTop;
 sheet.replaceChildren();lineControls(sheet);
 let target=sheet,scheduled;
 const draw=()=>{
  cancelAnimationFrame(scheduled);
  scheduled=requestAnimationFrame(()=>{if(hasFlow&&!rawMode()){project();sliceRender()}});
 };
 function select(name,key,options,palette=false){
  const row=textElement('label',name),el=document.createElement('select');
  el.setAttribute('aria-label',name);el.id='opt-'+key;
  for(const [v,t]of Object.entries(options))el.add(new Option(t,v));
  el.value=s[key];
  const swatch=document.createElement('i');
  const update=()=>{if(palette)swatch.style.background='linear-gradient(to right,'+getPalette(s[key]).map(rgb=>'rgb('+rgb.join(',')+')').join(',')+')'};
  if(palette){row.className='colorChoice';row.append(swatch);update()}
  el.onchange=()=>{
   s[key]=el.value;update();
   if(key==='phaseMap')$('phaseMap').value=el.value;
   if(key==='lineSeed'){s.lineAuto=false;lineReadout()}
   draw();
  };
  row.append(el);target.append(row);
 }
 function range(name,key,a,b,step,unit,mult=1){
  const row=document.createElement('div'),r=document.createElement('input'),l=textElement('label',name),out=document.createElement('output');
  r.type='range';r.min=a;r.max=b;r.step=step;r.id='opt-'+key;l.htmlFor=r.id;
  l.append(out);row.append(l,r);target.append(row);
  const sync=()=>{r.value=+((s[key]??0)*mult).toFixed(3);track(r.id,+r.value);out.textContent=+r.value+unit};
  r.oninput=()=>{s[key]=+r.value/mult;sync();draw()};sync();
 }
 function check(name,key){
  const label=textElement('label',name),input=document.createElement('input');
  input.type='checkbox';input.checked=!!s[key];input.id='opt-'+key;
  input.onchange=()=>{
   s[key]=input.checked;
   if(!s.planePhase&&!s.planeMag)s.lines2d=false;
   else if(key!=='planeArrows'&&input.checked)s.lines2d=true;
   syncOverlays();draw();
  };
  label.prepend(input);target.append(label);
 }
 const palettes={...schemes};delete palettes.signed;
 const title=textElement('div','Color maps');title.className='lineHeading';sheet.append(title);
 select('Projection','mipMap',palettes,true);
 select('Streamlines','lineMap',palettes,true);
 select('Phase','phaseMap',schemes,true);
 const more=document.createElement('details'),tabs=document.createElement('div'),content=document.createElement('div');
 more.id='advancedRender';tabs.className='seg';content.className='renderDetail';
 more.append(textElement('summary','Advanced'),tabs,content);
 sheet.append(more);target=content;
 const tab=s.renderTab||'3D';
 for(const name of ['3D','2D','View']){
  const b=textElement('button',name);b.type='button';b.setAttribute('aria-pressed',name===tab);
  b.onclick=()=>{s.renderTab=name;s.expandRender=true;renderControls()};tabs.append(b);
 }
 more.open=!!s.expandRender;
 more.ontoggle=()=>{if(more.isConnected)s.expandRender=more.open};
 if(tab==='3D'){
  select('Seed region','lineSeed',{volume:'Volume',plane:'Plane',roi:'Contour'});
  range('Min speed','lineMin',0,100,1,' cm/s');
  range('Min intensity','lineMag',0,100,.5,'%',100);
  range('Color maximum','lineMax',10,500,5,' cm/s');
  range('Max path length','lineLength',10,350,5,' mm');
  range('Integration step','lineStep',.25,4,.05,' mm');
  range('Line width','lineWidth',.4,4,.1,' px');
  range('Line opacity','lineAlpha',0,100,1,'%',100);
  range('Background opacity','bgAlpha',0,100,1,'%',100);
 }else if(tab==='2D'){
  check(measuring()?'Left image':s.speed?'Speed':vol.pcMRA?'PC-MRA':'Magnitude','planeMag');
  check(measuring()?'Right image':'Phase images','planePhase');
  check('Direction arrows','planeArrows');
  range('Min in-plane speed','planeMin',0,100,1,' cm/s');
  range('Min intensity','planeMagMin',0,100,.5,'%',100);
  range('Color maximum','planeMax',5,300,5,' cm/s');
  range('Max path length','planeLength',5,180,1,' mm');
  range('Line width','planeWidth',.5,4,.05,' px');
  range('Line opacity','planeAlpha',5,100,1,'%',100);
 }else{
  range('Black point','floor',0,69,1,'%',100);
  range('White point','ceiling',70,145,1,'%',100);
  if(s.axis==='Y'&&!measuring())range('Slab half-width · 0 = all','slab',0,Math.floor(nz/2),1,' slices');
  range('Zoom','mipZoom',.4,4,.05,'×');
  range('Elevation','elev',-80,80,1,'°');
 }
 sheet.scrollTop=top;
}
function syncOverlays(){
 for(const key of ['planeMag','planePhase','planeArrows']){const box=$('opt-'+key);if(box)box.checked=s[key]}
 $('lines2D').setAttribute('aria-pressed',!!s.lines2d);
 lineReadout();
}
document.addEventListener('lineschange',syncOverlays);
$('lines2D').onclick=()=>planeLines.toggle2D();
function openRender(){
 if(!$('inspector').hidden)showTags();
 $('renderSheet').hidden=!$('renderSheet').hidden;s.expandRender=false;renderControls();$('renderInputs').scrollTop=0;
}
$('renderOptions').onclick=openRender;$('palette').onclick=openRender;$('close3d').onclick=openRender;
$('renderType').onchange=change3d;
$('overlay').onclick=()=>{$('overlay').setAttribute('aria-pressed',!hasLines());change3d()};
$('phaseMap').onchange=()=>{s.phaseMap=$('phaseMap').value;renderControls();sliceRender()};
$('mapping').onclick=openOrientation;
$('reset3d').onclick=()=>{Object.assign(s,{elev:0,ang:0,shiftX:0,shiftY:0,mipZoom:1});project();renderControls()};
function projectionPaint(g,w,h,proj){
 const C=Math.cos(rad(s.ang)),S=Math.sin(rad(s.ang)),aroundY=s.axis==='Y',height=proj.height;
 const k=Math.max(.001,Math.min((h-34)/height,(w-42)/proj.width))*(s.mipZoom||1),cx=w*.5+(s.shiftX||0),cy=h/2+(s.shiftY||0);
 const pt=(x,y,z)=>{const [u,v]=proj.point(x,y,z);return [cx+u*k,cy+v*k]};
 const W=proj.width*k,H=proj.height*k;
 g.imageSmoothingQuality='high';g.drawImage(proj.off,cx-W/2,cy-H/2,W,H);
 projectInfo={k,cx,cy,C,S,proj};
 if(measuring()){plane3D.draw(g,w,h,proj,pt,k);syncRender(proj);return}
 const B=basis(),shape=activeROI(),pt0=shape?centerOf(shape):[0,0];
 const [px,py]=pt(...world(...pt0,B)),n=B[2],len=Math.min(38,w*.085);
 const [na,nb]=proj.vector(...n).map(v=>v*s.sign);
 if(!aroundY&&!reformatting()&&!s.elev)line(g,12,py,w-14,py,'#fdf0cd99',1,[4,5]);

 if(shape){
  g.beginPath();
  outline(shape).forEach(([u,v],i)=>{const a=pt(...world(u,v,B));i?g.lineTo(...a):g.moveTo(...a)});
  g.closePath();g.fillStyle='#ffce721f';g.fill();g.strokeStyle='#1b130cb3';g.lineWidth=4;g.stroke();g.strokeStyle=amber;g.lineWidth=1.8;g.stroke();
  if(vol.verified&&Math.hypot(na,nb)>.05){g.save();g.translate(px,py);g.rotate(Math.atan2(nb,na));
  g.beginPath();g.moveTo(0,0);g.lineTo(len,0);g.lineTo(len-6,-4);g.moveTo(len,0);g.lineTo(len-6,4);
  g.lineCap='round';g.lineJoin='round';g.strokeStyle='#211b13';g.lineWidth=4.2;g.stroke();g.strokeStyle=amber;g.lineWidth=2;g.stroke();g.restore()}
 }else{line(g,px,py-13,px,py+13,amber,1.3);line(g,px-13,py,px+13,py,amber,1.3)}
 g.fillStyle=amber;g.beginPath();g.arc(px,py,3,0,tau);g.fill();
  syncRender(proj);
}
