'use strict';
const base=new URL('vendor/pyodide/',self.location.href).href;
const planes=new Map(),templates=new Map(),pending=[];
let resident=0,groups,guesses,overflow=false;
const progress=text=>postMessage({kind:'progress',text});
function check(ok,text){if(!ok)throw new Error(text)}
function retain(id,frame){
 resident+=frame.src.length*(frame.lut||frame.src).BYTES_PER_ELEMENT;
 if(resident>1200*1024**2){overflow=true;throw Error('Size limit')}
 planes.set(id,frame);
}
self.acceptPlane=(start,array,count,wide)=>{
 const view=array.getBuffer('u8');
 try{
  const n=view.data.byteLength/count;
  for(let i=0;i<count;i++){
   const b=view.data.slice(i*n,(i+1)*n);
   const pixels=wide?new Int16Array(b.buffer):new Float32Array(b.buffer);
   if(start<0)planes.set(start,pixels);
   else{
    let lo=Infinity,hi=-Infinity;
    for(let p=0;p<pixels.length;p++){
     const v=pixels[p];if(v<lo)lo=v;if(v>hi)hi=v;
    }
    retain(start+i,{src:pixels,lo,hi});
   }
  }
 }finally{view.release()}
};
async function resource(path){
 const r=await fetch(path,{credentials:'omit',redirect:'error'});
 if(!r.ok)throw Error('Reader unavailable');
 return r.text();
}
async function runtime(){
 importScripts(base+'pyodide.js','dicomParser.min.js');
 const [py,converter,adapter]=await Promise.all([
  loadPyodide({indexURL:base,packages:['numpy','pydicom','tqdm'],stdout:()=>{},stderr:()=>{}}),
  resource('vendor/dicom2h5/converter.py'),resource('browser_reader.py')]);
 
 py.FS.writeFile('converter.py',converter);py.runPython(adapter);
 return py;
}
function field(ds,k){
 const value=ds.string('x'+k);
 if(!value)return null;
 const n=Number(value.split('\\')[0]);
 return Number.isFinite(n)?n:null;
}
const tags=['00080008','00080031','00080070','0008103e','00180024','00180050','00181030','00181088','001910cc','0020000d','0020000e','00200011','00200037','00200052','00211060','00211129','00280004','00280030','00281052','00281053','00651012'].map(k=>'x'+k);
function classic(bytes,i,role,read){
 let ds;
 try{ds=dicomParser.parseDicom(bytes,{untilTag:'x7fe00010'})}catch{return false}
 const ts=ds.string('x00020010'),maker=ds.string('x00080070')||'',pix=ds.elements.x7fe00010;
 if(!pix||!/^1\.2\.840\.10008\.1\.2(?:\.1)?$/.test(ts)||!/^(?:GE|SIEMENS|UIH)/i.test(maker))return false;
 const h=ds.uint16('x00280010'),w=ds.uint16('x00280011'),bits=ds.uint16('x00280101'),sign=ds.uint16('x00280103');
 const where=field(ds,'00201041'),time=field(ds,'00181060'),uid=ds.string('x00080018');
 if(where==null||time==null||!uid||!ds.string('x0020000e')||ds.uint16('x00280002')!==1||
  ds.uint16('x00280100')!==16||!(bits>0&&bits<=16)||ds.uint16('x00280102')!==bits-1||
  (field(ds,'00280008')??1)!==1||pix.length!==h*w*2||!pix.length||pix.dataOffset%2||pix.dataOffset+pix.length>bytes.length)return false;
 const position=ds.string('x00200032')?.split('\\').map(Number);
 if(position?.length!==3||!position.every(Number.isFinite))return false;
 const key=JSON.stringify([h,w,bits,sign,role,...tags.map(k=>k==='x001910cc'?ds.uint16(k):ds.string(k))]);
 let t=templates.get(key);
 if(t===undefined){
  if(templates.size>=128)return false;
  if(!read(bytes,i,role,true)){
   templates.set(key,null);return true;
  }
  t={index:i,lut:planes.get(-i-1)};
  planes.delete(-i-1);templates.set(key,t);
 }
 if(!t)return true;
 const values=new Uint16Array(bytes.buffer,bytes.byteOffset+pix.dataOffset,h*w),lut=t.lut;
 const src=bytes.length>values.byteLength+65536?values.slice():values;
 let lo=Infinity,hi=-Infinity;
 for(let p=0;p<src.length;p++){
  const v=lut[src[p]];if(v<lo)lo=v;if(v>hi)hi=v;
 }
 let ww=field(ds,'00281051'),wc=field(ds,'00281050');
 const slope=field(ds,'00281053')??1,offset=field(ds,'00281052')??0;
 if(!sign&&ww===2**bits&&wc===ww/2&&slope>0&&offset<0&&slope*wc===-offset){
  ww*=slope;wc=0;
 }
 if(!(ww>=1)||wc==null){
  let lo=Infinity,hi=-Infinity;
  const shift=32-bits;
  for(const code of src){
   const value=(sign?code<<shift>>shift:code<<shift>>>shift)*slope+offset;
   lo=Math.min(lo,value);hi=Math.max(hi,value);
  }
  ww=Math.max(1,hi-lo);wc=(hi+lo)*.5;
 }
 pending.push({row:[i,t.index,uid,field(ds,'00200013')??1,where,time,position,ww,wc],out:{src,lut,lo,hi}});
 return true;
}
function flush(add){
 if(!pending.length)return;
 const start=add(JSON.stringify(pending.map(p=>p.row)));
 for(let i=0;i<pending.length;i++)retain(start+i,pending[i].out);
 pending.length=0;
}
let engine;
async function run({files,roles,venc}){
 progress('Starting Dicom2H5…');
 const cached=Array(files.length).fill(null);
 let next=0,loaded=0,unreadable=0,budget=384*1024**2;
 const ready=engine??=runtime();
 const queue=[];
 async function load(i){
  const f=files[i];
  if(f.cachedBytes)return new Uint8Array(f.cachedBytes);
  for(let attempt=0;attempt<3;attempt++)try{
   const file=f.kind==='file'&&typeof f.getFile==='function'?await f.getFile():f;
   if(file.size<128||file.size>384*1024**2)return null;
   const buf=await file.arrayBuffer();
   if(buf.byteLength<=budget){cached[i]=buf;budget-=buf.byteLength}
   return new Uint8Array(buf);
  }catch{
   if(attempt<2)await new Promise(resolve=>setTimeout(resolve,100*(attempt+1)));
  }
  unreadable++;
  return null;
 }
 function prefetch(){
  let size=0;
  while(next<files.length&&queue.length<72){
   const i=next++,n=files[i].size||262144;
   queue.push({i,n,promise:roles&&roles[i]===-1?null:load(i)});
   size+=n;
   if(size>24*1024**2)break;
  }
 }
 prefetch();
 const py=await ready;
 if(Number.isFinite(venc)&&venc>0)py.globals.set('manual_venc',venc);
 const read=py.globals.get('read_one'),add=py.globals.get('add_frames');
 try{
  while(queue.length){
   const selected=queue.splice(0,Math.min(24,queue.length));
   prefetch();
   const bytes=await Promise.all(selected.map(item=>item.promise));
   for(let j=0;j<selected.length;j++){
    const i=selected[j].i,role=roles?.[i]??-1;
    if(!bytes[j])continue;
    if(!classic(bytes[j],i,role,read))read(bytes[j],i,role);
    if(overflow)throw Error('Size limit');
   }
   if(pending.length>=256)flush(add);
   loaded+=selected.length;
   progress('Dicom2H5 · '+loaded+' / '+files.length);
  }
  flush(add);
 }finally{read.destroy();add.destroy()}
 progress('Checking geometry, phases and VENC…');
 const result=JSON.parse(py.runPython('finish()'));groups=result.groups;guesses=result.guesses;
 if(unreadable)result.text=unreadable+' files could not be read. Check folder access. '+result.text;
 if(!groups.length){
  planes.clear();templates.clear();pending.length=0;resident=0;overflow=false;
  py.runPython('reset_reader()');
  postMessage({kind:'raw',found:result.found,text:result.text,guesses,cached},cached.filter(Boolean));
  groups=guesses=null;return;
 }
 cached.fill(null);templates.clear();
 if(groups.length===1)return select(0);
 postMessage({kind:'groups',items:groups.map(({h,series})=>({manufacturer:h.manufacturer,nz:h.nz,nt:h.nt,venc:h.venc,number:series[0].number}))});
}
function select(i){
 const {h,series,order}=groups[i],n=h.nx*h.ny,length=n*h.nz*h.nt;
 const type=h.format==='GE-I16'?Int16Array:Float32Array;
 check(length*4*type.BYTES_PER_ELEMENT<=1200*1024**2,'Size limit');
 progress('Assembling velocity channels…');
 let peak=0,maxV=h.venc,scale=h.velocityScale;
 const channels=order.map((ids,c)=>ids.map(k=>{
  const frame=planes.get(k);
  check(frame&&frame.src.length===n,'Incomplete grid');
  if(c)maxV=Math.max(maxV,Math.max(-frame.lo,frame.hi)*scale);
  else peak=Math.max(peak,frame.hi);
  return frame;
 }));
 planes.clear();
 check(peak>0&&maxV>0,'Empty group');
 h.magMax=peak;h.scale=maxV/127;
 const raw=new type(4*length),data=new Uint8Array(raw.length),m=255/peak,v=scale/h.scale;
 const colors=new Map();
 for(let c=0;c<4;c++)for(const frame of channels[c]){
  const {lut}=frame;
  if(!lut)continue;
  if(!colors.has(lut)){
   const table=new Uint8Array(lut.length);
   if(c)for(let p=0;p<table.length;p++)table[p]=Math.round(128+v*lut[p]);
   else for(let p=0;p<table.length;p++)table[p]=Math.max(0,Math.round(m*lut[p]));
   colors.set(lut,table);
  }
  frame.preview=colors.get(lut);
 }
 for(let j=0;j<channels[0].length;j++){
  const a=channels[0][j],b=channels[1][j],c=channels[2][j],d=channels[3][j];
  if(a.lut&&b.lut&&c.lut&&d.lut){
   const A=a.src,B=b.src,C=c.src,D=d.src;
   const la=a.lut,lb=b.lut,lc=c.lut,ld=d.lut;
   const ma=a.preview,mb=b.preview,mc=c.preview,md=d.preview;
   for(let p=0,k=j*n*4;p<n;p++,k+=4){
    const w=A[p],x=B[p],y=C[p],z=D[p];
    raw[k]=la[w];raw[k+1]=lb[x];raw[k+2]=lc[y];raw[k+3]=ld[z];
    data[k]=ma[w];data[k+1]=mb[x];data[k+2]=mc[y];data[k+3]=md[z];
   }
  }else{
   for(let ch=0;ch<4;ch++){
    const {lut,src}=channels[ch][j];
    for(let p=0,k=j*n*4+ch;p<n;p++,k+=4){
     const value=lut?lut[src[p]]:src[p];
     raw[k]=value;
     data[k]=ch?Math.round(128+v*value):Math.max(0,Math.round(m*value));
    }
   }
  }
 }
 postMessage({kind:'ready',h,raw,data,series,guesses},[raw.buffer,data.buffer]);
}
self.onmessage=async({data:q})=>{
 try{
  if(q.warm){engine=runtime();engine.catch(()=>{});return}
  if(q.files)await run(q);else select(q.index);
 }catch(e){
  postMessage({kind:'error',text:overflow||e.message==='Size limit'?'The selected study exceeds this browser’s memory budget. Select one acquisition.':'Dicom2H5 could not finish reading this study. Check the browser runtime and file format.'});
 }
};
