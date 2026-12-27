let loadToken=0,tagToken=0,tagData=[],tagClip=false,lastTagKey='',libraryFor=null,tagTimer;
function linkedFrames(){return !!((source?.assembled)&&source.series[0].count===nt*nz)}
function switchSource(newSource){
 document.body.classList.remove('empty');

 ++loadToken;++tagToken;source=newSource;rawGeom=null;
 R={i:0,j:0,img:null,...rview()};marks={};undone=[];historyEdits=[];libraryFor=null;
 $('inspector').hidden=true;$('tags').setAttribute('aria-pressed',false);
 $('tagRows').replaceChildren();$('search').value='';$('privateOnly').checked=false;tagData=[];lastTagKey='';
 $('seriesList').replaceChildren();$('tagSeries').replaceChildren();$('tagIndex').value='1';
 $('scope').value='phase';resetFrames();$('renderSheet').hidden=true;
}
function standalone(info){
 stop();hasFlow=false;
 D=vol=curve=projectInfo=nativePixels=null;resetSliceCache();angioRenderer.clear();flow3D.clear();plane3D.reset();
 switchSource(info);
 R.i=info.selectedSeries??0;R.j=info.selectedFrame??0;

 $('caseName').textContent='DICOM · '+source.series.length+(source.series.length===1?' series':' series');
 setMode('dicom');

 if(source.skipped)toast(source.skipped+' unsupported files skipped.');
}
function textElement(tag,text){
 const el=document.createElement(tag);el.textContent=String(text??'');return el;
}
function grayPix(img,ww,wc,invert,canvas){
 const {cols,rows}=img.meta;
 const out=canvas||document.createElement('canvas');
 if(out.width!==cols||out.height!==rows){out.width=cols;out.height=rows}
 const g=out.getContext('2d'),raw=g.createImageData(cols,rows);
 const w=Math.max(ww-1,.000001),c=wc-.5;
 for(let i=0,j=0;i<img.pixels.length;i++,j+=4){
  const v=255*((img.pixels[i]-c)/w+.5);raw.data[j]=raw.data[j+1]=raw.data[j+2]=invert?255-v:v;raw.data[j+3]=255;
 }
 g.putImageData(raw,0,0);return out;
}
function library(){
 describePreload();
 if(libraryFor===source)return;
 const src=source;libraryFor=src;
 $('seriesList').replaceChildren();
 for(const [i,q] of src.series.entries()){
  const img=document.createElement('img'),btn=document.createElement('button'),label=document.createElement('span');
  img.alt='';label.append(textElement('b',seriesTitle(q)),textElement('small',(q.number?'Series '+q.number:q.modality||'Image')+' · '+q.count+(q.count===1?' frame':' frames')));
  btn.append(img,label);btn.onclick=()=>{stop();R.pick=null;R.i=i;if(!linkedFrames())R.j=0;Object.assign(R,rview());loadRaw(true)};
  $('seriesList').append(btn);
  if(i<16)setTimeout(()=>{if(src!==source)return;(hasPreview(i)?Promise.resolve(previewFrame(i,R.j)):readFrameCached(src,i,Math.floor(q.count/2))).then(a=>{
   if(src!==source)return;
   const c=document.createElement('canvas');c.width=c.height=95;
   c.getContext('2d').drawImage(grayPix(a,a.meta.ww,a.meta.wc,a.meta.invert),0,0,95,95);
   img.src=c.toDataURL();
  }).catch(()=>{img.hidden=true})},0);
 }
}
function probeRaw(x,y){
 if(!rawGeom||!R.img)return;
 const m=R.img.meta,[sx,sy]=m.spacing||[1,1],[u,v]=rawGeom.uv(x,y);
 const a=Math.round(u/sx+(m.cols-1)/2),b=Math.round(v/sy+(m.rows-1)/2);
 $('rawProbe').textContent=a>=0&&b>=0&&a<m.cols&&b<m.rows?'X '+a+'   Y '+b+'   ·   '+Number(R.img.pixels[a+m.cols*b].toFixed(3))+' '+(m.unit||''):'';
}
function paintRaw(){
 if(!R.img||R.pending||!rawMode())return;
 const ctx=prepare($('raw'));if(!ctx)return;
 const {g,w,h}=ctx,m=R.img.meta,[sx,sy]=m.spacing||[1,1];
 const W=m.cols*sx,H=m.rows*sy,swap=R.rotation%180!==0;
 const k=Math.min((w-15)/(swap?H:W),(h-10)/(swap?W:H))*R.zoom;
 const f=rawGeom=geom(w,h,k,0,0,null,R);
 const key=[R.ww,R.wc,R.invert].join('|');
 if(!R.canvas||R.map!==key){R.canvas=grayPix(R.img,R.ww,R.wc,!!m.invert!==R.invert,R.canvas);R.map=key}
 g.save();g.translate(f.mx,f.my);g.rotate(rad(R.rotation));g.scale(f.fx,f.fy);g.imageSmoothingEnabled=R.zoom<5;g.drawImage(R.canvas,-W*k/2,-H*k/2,W*k,H*k);g.restore();
 if(R.grid||(s.customAxes)&&hasFlow)axisMarkers(g,f,hasFlow&&s.customAxes?s.grid:R.grid||s.grid);
 else if(m.iop?.length===6){
  const axis=(a,b)=>{
   const u=f.uv(f.mx+a,f.my+b),vec=m.iop.slice(0,3).map((q,i)=>q*u[0]+m.iop[i+3]*u[1]),i=vec.map(Math.abs).indexOf(Math.max(...vec.map(Math.abs)));
   return (vec[i]>0?'LPS':'RAI')[i];
  };
  for(const [a,b]of [[1,0],[-1,0],[0,1],[0,-1]])label(g,axis(a,b),w/2+a*(w/2-13),h/2+b*(h/2-15),'#f4d48b','center');
 }
 if(R.pick&&!mpl.on){const [x,y]=f.xy((R.pick[0]-(m.cols-1)/2)*sx,(R.pick[1]-(m.rows-1)/2)*sy);mprCross(g,w,h,x,y,amber)}
 mainCross(g,f);overlays(g,f);
 $('rawWindow').textContent='W '+Number(R.ww.toFixed(2))+'   L '+Number(R.wc.toFixed(2))+'   ·   '+Math.round(R.zoom*100)+'%';
}
function showTags(){
 $('renderSheet').hidden=true;
 stop();$('inspector').hidden=!$('inspector').hidden;
 $('tags').setAttribute('aria-pressed',!$('inspector').hidden);
 if(!$('inspector').hidden)refreshTags(true);
}
async function refreshTags(init=false){
 if($('inspector').hidden)return;
 const src=source,dicom=src?.kind==='dicom',h5=src?.kind==='h5';
 $('tagSource').hidden=!dicom;$('privateOnly').parentElement.hidden=!dicom;
 $('tagHeading').textContent=dicom?'DICOM Tags':h5?'H5 Metadata':'Volume Metadata';
 if(init){
  $('tagSeries').replaceChildren();src?.series.forEach((v,j)=>$('tagSeries').add(new Option(seriesTitle(v),j)));
  $('tagSeries').value=R.i;
 }
 if(rawMode()||init)$('tagSeries').value=R.i;
 const i=dicom?+$('tagSeries').value:0;
 $('tagIndex').max=src?.series[i]?.count||1;
 if(rawMode()||init)$('tagIndex').value=R.j+1;
 if(linkedFrames()&&!rawMode())$('tagIndex').value=T*nz+Math.round(s.z)+1;
 if(h5)$('tagIndex').value=1;
 const j=clamp((parseInt($('tagIndex').value)||1)-1,0,+$('tagIndex').max-1);
 $('tagIndex').value=j+1;
 $('tagNote').textContent=h5?'Source datasets and attributes. Original DICOM tags are not stored.':!src?'This .flow file contains a volume header only.':rawMode()?'Source frame '+(j+1)+' of '+src.series[i].count:'Source selection is independent of the reconstructed plane.';
 if(src?.assembled||src?.nativeFrame)$('tagNote').textContent=(reformatting()||measuring()?'Nearest source slice · ':'')+'Phase '+(Math.floor(j/nz)+1)+' · Slice '+(j%nz+1)+' · '+(src.nativeFrame?'Instance '+src.series[i].windows[j][2]:'Source image '+(j+1));
 const key=i+'/'+j;
 if(!init&&lastTagKey===key)return;
 const token=++tagToken;lastTagKey=key;tagData=[];$('tagRows').replaceChildren();$('tagCount').textContent='Loading…';
 try{
  const r=src?await src.tags(i,j):{rows:Object.entries(vol).map(([name,value])=>({tag:'FLOW',vr:'',name,value:String(value)}))};
  if(token!==tagToken)return;tagData=r.rows;tagClip=r.truncated;filterTags();
 }catch(e){if(token!==tagToken)return;tagData=[];lastTagKey='';$('tagCount').textContent='Unavailable';$('tagNote').textContent=e.message}
}
function filterTags(){
 const q=$('search').value.trim().toLowerCase(),compact=q.replace(/[^a-f0-9]/g,'');
 const rows=tagData.filter(r=>{
  const k=r.tag.replace(/[^0-9a-f]/ig,'');
  if(source?.kind==='dicom'&&$('privateOnly').checked&&!(parseInt(k.slice(0,4),16)%2))return false;
  return !q||[r.tag,r.name,r.value,r.path,r.vr].join(' ').toLowerCase().includes(q)||(/^[a-f0-9(), ]+$/i.test(q)&&compact.length>0&&k.toLowerCase().includes(compact))
 });
 $('tagCount').textContent=rows.length+' / '+tagData.length+(tagClip?' · Truncated':'');
 const frag=document.createDocumentFragment();
 for(const r of rows){
  const tr=document.createElement('tr'),cell=textElement('td',r.name);
  if(r.path&&r.path!=='Dataset'&&r.path!=='File Meta'&&r.path!=='File Meta Information'&&r.path!=='File metadata'){cell.append(textElement('span',r.path));cell.title=r.path}
  cell.append(textElement('span',r.value||'—'));tr.append(textElement('td',r.tag),textElement('td',r.vr),cell);frag.append(tr);
 }
 $('tagRows').replaceChildren(frag);
}
