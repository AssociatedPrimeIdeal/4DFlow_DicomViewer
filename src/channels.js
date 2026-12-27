function setupPhasePanels(){
 const phases=source?.series?.filter(q=>q.flowChannel>0&&q.flowChannel<4&&q.flowGain)
  .sort((a,b)=>a.number-b.number);
 s.sourceSeries=phases?.length===3&&new Set(phases.map(q=>q.flowChannel)).size===3?phases:null;
 s.sourcePhase=!!(s.sourceSeries&&(nativePixels));
 if(s.sourceSeries&&source.assembled&&s.sourceSeries.every(q=>q.flowGain<0))s.sourcePhase=true;
 s.phaseRequest=null;
 $('phaseStyle').hidden=!s.sourceSeries;
 $('phaseStyle').value=s.sourcePhase?'source':'velocity';
 if(s.sourcePhase)s.weight=0;
}
function phaseOrder(slot){
 return s.sourceSeries?.[slot-1]?.flowChannel??slot;
}
function displaySign(slot){
 return s.sourcePhase&&s.sourceSeries?.[slot-1]?.flowGain<0?-1:1;
}
function phaseTitle(slot){
 const q=s.sourceSeries?.[slot-1];
 if(!q)return phaseName(slot-1);
 return (s.sourcePhase?seriesTitle(q):phaseName(q.flowChannel-1))+' · '+q.number;
}
function sourceFrame(slot){
 if(!s.sourcePhase||!s.sourceSeries||s.mode!=='review'||reformatting()||!Number.isInteger(s.z))return null;
 const q=slot?s.sourceSeries[slot-1]:source.series.find(q=>q.flowChannel===0);
 if(!q||q.count!==nz*nt||q.rows!==ny||q.cols!==nx)return null;
 const id=rawId(source.series.indexOf(q),T*nz+s.z);
 return resident.get(id)||rawCache.get(id)||(source.nativeFrame?stampFrame(id,source.nativeFrame(source.series.indexOf(q),T*nz+s.z)):null);
}

function queueSourceFrames(){
 if(nativePixels||!s.sourcePhase||s.mode!=='review'||reformatting()||!Number.isInteger(s.z)||!s.sourceSeries||playing)return;
 const src=source,j=T*nz+s.z,state=s;
 if(state.phaseRequest===j)return;
 state.phaseRequest=j;
 const tasks=[0,1,2,3].map(slot=>{
  if(sourceFrame(slot))return null;
  const i=src.series.findIndex(q=>q.flowChannel===phaseOrder(slot));
  if(i<0)return null;
  return readFrameCached(src,i,j);
 }).filter(Boolean);
 if(tasks.length)Promise.allSettled(tasks).then(()=>{
  if(s===state&&src===source&&s.mode==='review'&&s.sourcePhase&&T*nz+s.z===j)sliceRender();
 });
}
const nativeTextures=new Map();
function sourceTexture(slot,img,mag){
 const m=img.meta,ww=m.ww*(mag?s.mwin:s.vwin/vol.venc),wc=m.wc+(mag?(s.mlevel-.5)*m.ww:(s.vlevel||0)*Math.abs(s.sourceSeries[slot-1].flowGain));
 const key=[ww,wc,s.invert,s.phaseMap].join(',');
 const old=nativeTextures.get(img);
 if(old?.key===key)return old;
 const off=grayPix(img,ww,wc,!!m.invert!==!!s.invert,old?.off);
 if(!mag&&s.phaseMap!=='gray'){
  const ctx=off.getContext('2d'),buf=ctx.getImageData(0,0,off.width,off.height),rgb=buf.data;
  const ramp=getPalette(s.phaseMap),lut=Array.from({length:256},(_,i)=>colorAt(i/255,ramp));
  for(let j=0;j<rgb.length;j+=4){const c=lut[rgb[j]];rgb[j]=c[0];rgb[j+1]=c[1];rgb[j+2]=c[2]}
  ctx.putImageData(buf,0,0);
 }
 const gain=mag?1:Math.abs(s.sourceSeries[slot-1].flowGain);
 const texture={native:true,off,key,low:(wc-ww/2)/gain,high:(wc+ww/2-1)/gain};
 nativeTextures.set(img,texture);
 while(nativeTextures.size>44)nativeTextures.delete(nativeTextures.keys().next().value);
 return texture;
}
function originalSample(img,slot){
 const x=Math.round(s.x),y=Math.round(s.y);
 return img.pixels[y*nx+x]/(slot?Math.abs(s.sourceSeries[slot-1].flowGain):1);
}
$('phaseStyle').onchange=()=>{
 s.sourcePhase=$('phaseStyle').value==='source';s.phaseRequest=null;
 s.weight=0;s.mwin=1;s.mlevel=.5;s.vwin=vol.venc;s.vlevel=0;
 resetSliceCache();sliceRender();
};

function bindNativeFrames(src){
 if(!src.series.every(q=>q.windows?.length===nt*nz&&Number.isInteger(q.flowChannel)))return;
 src.assembled=true;src.bulk=false;
 src.nativeFrame=(i,j)=>{
  if(source!==src||!nativePixels)throw Error('Study changed.');
  const q=src.series[i],pixels=vol.format==='GE-I16'?new Int16Array(nx*ny):new Float32Array(nx*ny),t=Math.floor(j/nz);
  for(let p=0,b=4*nx*ny*j+q.flowChannel;p<pixels.length;p++,b+=4)pixels[p]=nativePixels[b]*(vol.format==='GE-I16'||!q.flowChannel?1:q.flowGain);
  const [ww,wc,instance]=q.windows[j];
  return {pixels,meta:{rows:ny,cols:nx,spacing:[dx,dy],ww,wc,instance,invert:!!q.invert,unit:'',
   totalFrames:1,frame:1,trigger:vol.times?.[t],sliceSpacing:dz,iop:vol.gridLPS?.slice(0,2).flat()}};
 };
 src.frame=async(i,j)=>src.nativeFrame(i,j);
}
function velocityMatrix(){
 const map=s.vectorMap||[1,2,3];
 const rows=map.map(v=>[1,2,3].map(i=>Math.abs(v)===i?Math.sign(v):0));
 if(!s.useLPS)return rows;
 return vol.gridLPS.map(b=>[0,1,2].map(j=>b[0]*rows[0][j]+b[1]*rows[1][j]+b[2]*rows[2][j]));
}
function normalWeights(normal){
 const rows=s.velocityBasis||velocityMatrix();
 return [0,1,2].map(j=>normal[0]*rows[0][j]+normal[1]*rows[1][j]+normal[2]*rows[2][j]);
}
