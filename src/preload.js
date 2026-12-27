const resident=new Map();let preloadToken=null;
const amount=n=>n>=1024**3?(n/1024**3).toFixed(2)+' GiB':Math.ceil(n/1024**2)+' MiB';
function forgetPixels(){
 preloadToken=null;resident.clear();
 if($('loadStudy')){$('loadStudy').textContent='Load full study';$('preProgress').textContent='';$('preProgress').title=''}
}
function showFullCache(message){
 const bytes=Array.from(resident.values()).reduce((n,f)=>n+f.pixels.byteLength,0);
 $('loadStudy').textContent='Release full cache';
 $('preProgress').textContent=resident.size+' frames · '+amount(bytes);
 $('preProgress').title=message;
 describePreload();
}
function describePreload(){
 const btn=$('loadStudy');
 btn.hidden=source?.kind!=='dicom';
 if(btn.hidden)return;
 btn.disabled=!!source.nativeFrame;
 if(source.nativeFrame){
  btn.textContent='Full study loaded';btn.title='All source samples are already in memory';
  $('preProgress').textContent=(nt*nz*4)+' frames · '+amount(nativePixels.byteLength);return;
 }
 const bytes=source.series.reduce((a,v)=>a+4*v.count*v.rows*v.cols,0);
 btn.title=preloadToken?'Stop loading and release the full cache':resident.size?'Release the in-memory copy':'Read all series and phases into memory · approx. '+amount(bytes);
}
async function entireStudy(){
 const btn=$('loadStudy'),label=$('preProgress');
 if(preloadToken||resident.size){
  const cancel=!!preloadToken;forgetPixels();describePreload();
  toast(cancel?'Loading canceled. Normal browsing is available.':'Full cache released. Normal browsing is available.');return;
 }
 const src=source,bytes=src.series.reduce((a,v)=>a+4*v.count*v.rows*v.cols,0);
 if(bytes>(512*1024*1024)&&!confirm('Read all original frames into memory? Decoded pixels need about '+amount(bytes)+' plus browser overhead. You can continue browsing while they load.')){return}
 $('toast').hidden=true;
 const token=preloadToken={};const time=performance.now(),jobs=[];let frameCount=0,done=0,next=0;

 btn.textContent='Cancel';describePreload();
 const order=src.series.map((_,i)=>i).sort((a,b)=>(a===R.i?-1:b===R.i?1:a-b));
 for(const i of order){
  const q=src.series[i],step=clamp(Math.floor(12*1024*1024/(4*q.rows*q.cols)),1,48);
  frameCount+=q.count;
  for(let j=0;j<q.count;j+=step)jobs.push([i,j,Math.min(q.count,j+step)]);
 }
 const current=()=>src===source&&preloadToken===token;
 const progress=()=>{label.textContent=done+' / '+frameCount+' · '+Math.floor(100*done/frameCount)+'%';label.title='Decoded original frames in memory'};
 async function loader(){
  while(current()&&next<jobs.length){
   const [i,a,b]=jobs[next++];
   const frames=await fetchSpan(src,i,a,b,4,current);
   if(!current())return;
   for(let k=0;k<frames.length;k++){
    if(!frames[k]?.pixels)throw Error('Missing frame');
    resident.set(rawId(i,a+k),frames[k]);done++;
   }
   progress();await new Promise(r=>setTimeout(r,0));
  }
 }
 progress();
 try{
  await Promise.all(Array.from({length:src.bulk?3:2},loader));
  if(!current())return;
  if(done!==frameCount)throw Error('Incomplete stack');
  preloadToken=null;showFullCache('Full source cache · '+((performance.now()-time)/1000).toFixed(1)+' s');
  if(rawMode())await loadRaw();
 }catch(e){if(!current())return;forgetPixels();describePreload();toast('Full load stopped at '+done+' / '+frameCount+'. Check the source and memory. On-demand browsing remains available.')}
}
$('loadStudy').onclick=entireStudy;
