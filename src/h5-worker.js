importScripts('vendor/h5/h5wasm.js');
function h5ReaderWorker(){
 let module,fs,h5,answer;
 const fail=message=>{throw Object.assign(new Error(message),{display:true})};
 const requireValue=(ok,message)=>{if(!ok)fail(message)};
 const choose=(title,options)=>new Promise(resolve=>{
  answer=resolve;self.postMessage({kind:'choice',title,options});
 });
 const progress=text=>self.postMessage({kind:'progress',text});
 const canonical=key=>key.toLowerCase().replace(/[^a-z0-9]/g,'');
 const product=shape=>shape.reduce((a,b)=>a*b,1);
 const seq=v=>v==null?[]:ArrayBuffer.isView(v)||Array.isArray(v)?Array.from(v):[v];
 const numeric=v=>seq(v).flatMap(x=>typeof x==='string'?x.trim().split(/[\s,;\\]+/):x).map(Number);
 const labels=v=>seq(v).flatMap(x=>String(x).toUpperCase().replace(/\0/g,'').trim().split(/[\s,;\\]+/)).filter(Boolean);
 const validDirs=values=>values.length===3&&values.map(x=>x.split('').sort().join('')).sort().join(',')==='AP,FH,LR';
 const positive=x=>Number.isFinite(x)&&x>0;
 const small=obj=>{
  const m=obj?.metadata;
  if(!m||!Array.isArray(m.shape)||m.total_size>4096||m.size*m.total_size>65536||m.virtual_sources?.length)return null;
  if(![0,1,3,8].includes(m.type))return null;
  return obj.value;
 };
 function scope(group){
  const names=new Map(),attrs=new Map();
  for(const name of group.keys())names.set(canonical(name),name);
  for(const [name,attr]of Object.entries(group.attrs))attrs.set(canonical(name),attr);
  const dataset=key=>{
   const name=names.get(canonical(key));if(!name)return null;
   const node=group.get(name);
   return node?.type==='Dataset'?node:null;
  };
  return {group,names,attrs,dataset};
 }
 function discover(){
  const root=scope(h5),queue=[root],choices=[];
  let visits=0;
  for(let k=0;k<queue.length;k++){
   const current=queue[k],{group,names}=current;
   const mag=current.dataset('mag'),flow=current.dataset('flow');
   if(mag&&flow)choices.push({scope:current,root,mag,flow,desc:'mag + flow',dims:flow.shape});
   else{
    const img=current.dataset('img_complex')||current.dataset('img');
    if(img)choices.push({scope:current,root,img,desc:img.path.split('/').pop(),dims:img.shape});
   }
   for(const name of names.values()){
    if(++visits>8192||queue.length>512||group.path.split('/').length>18)fail('The H5 hierarchy is excessively large or recursive.');
    const obj=group.get(name);
    if(obj?.type==='Group')queue.push(scope(obj));
   }
  }
  return choices.filter(q=>q.dims);
 }
 function lookup(sources,...names){
  for(const source of sources)for(const name of names){
   const node=source.dataset?.(name)||source.attrs.get(canonical(name));
   if(node)return small(node);
  }
  return null;
 }
 function readGeometry(get,swap){
  const order=swap?[1,0,2]:[0,1,2];
  const reorder=v=>order.map(i=>v[i]);
  const rot=numeric(get('RotationMatrix')),iop=numeric(get('ImageOrientationPatient'));
  const normal=numeric(get('SliceDirectionLPS')),aff=numeric(get('StoredAffineRAS'));
  let spacing=numeric(get('Resolution','VoxelSpacing','Spacing')),axes=null;
  if(spacing.length===1)spacing=Array(3).fill(spacing[0]);
  const close=(u,v)=>u.length===v.length&&u.every((a,i)=>Math.abs(a-v[i])<=.002*Math.max(1,Math.abs(a)));
  function setAxes(v){
   requireValue(v.length===3&&v.every(u=>u.length===3&&u.every(Number.isFinite)),'Invalid H5 image direction vectors.');
   for(const [i,u]of v.entries())for(const [j,w]of v.entries()){
    const dot=u[0]*w[0]+u[1]*w[1]+u[2]*w[2];
    requireValue(Math.abs(dot-(i===j?1:0))<.002,'The H5 image basis is not orthonormal.');
   }
   if(axes)requireValue(close(v.flat(),axes.flat()),'Conflicting H5 image orientation fields.');
   axes=v;
  }

  if(rot.length){
   requireValue(rot.length===9,'RotationMatrix must be 3 × 3.');
   setAxes(reorder([0,1,2].map(j=>[rot[j],rot[j+3],rot[j+6]])));
  }
  if(iop.length===6&&normal.length===3)setAxes([iop.slice(0,3),iop.slice(3),normal]);
  if(aff.length){
   requireValue(aff.length===16,'StoredAffineRAS must be 4 × 4.');
   const cols=[0,1,2].map(i=>[-aff[i],-aff[4+i],aff[8+i]]);
   const pitch=cols.map(u=>Math.hypot(...u));
   if(spacing.length)requireValue(close(spacing,pitch),'StoredAffineRAS conflicts with Resolution.');
   spacing=pitch;setAxes(reorder(cols.map((u,i)=>u.map(v=>v/pitch[i]))));
  }
  requireValue(spacing.length===3&&spacing.every(x=>positive(x)&&x>=1e-4&&x<=1e5),'Expected three positive Resolution values in mm.');
  const spatial=labels(get('SpatialOrder')),phase=labels(get('VENCOrder'));
  let axesHint=validDirs(spatial)?reorder(spatial):[];
  if(axes){
   const tags=[['LR','RL'],['PA','AP'],['HF','FH']];
   const dominant=axes.map(v=>{
    const k=v.map(Math.abs),j=k.indexOf(Math.max(...k));return tags[j][+(v[j]>0)];
   });
   if(validDirs(dominant))axesHint=dominant;
  }
  return {gridLPS:axes,spacing:reorder(spacing),spatialOrder:spatial,axesHint,phaseHint:validDirs(phase)?phase:[]};
 }
 function dataType(ds){
  const m=ds.metadata;
  requireValue(!m.virtual_sources?.length&&!m.vlen,'Expected an ordinary H5 image dataset.');
  const unsupported=ds.filters.find(f=>![1,2,3,4,5,6].includes(f.id));
  if(unsupported)fail('Unsupported HDF5 filter '+Number(unsupported.id)+'. Re-export this dataset with gzip or without compression.');
  if(m.type===6){

   const pair=m.compound_type?.members;
   requireValue(pair?.length===2&&pair.map(x=>x.name).join(',')==='r,i'&&pair.every((x,i)=>x.type===1&&x.size===m.size/2&&x.offset===i*x.size&&x.littleEndian)&&[8,16].includes(m.size),'Unsupported compound H5 image dtype.');
   return {complex:true,ArrayType:m.size===8?Float32Array:Float64Array};
  }
  if(m.type===11&&[8,16].includes(m.size))return {complex:true,ArrayType:m.size===8?Float32Array:Float64Array};
  requireValue((m.type===0&&[1,2,4].includes(m.size))||(m.type===1&&[4,8].includes(m.size)),'Use real integer (8/16/32-bit), float32, float64 or supported complex image samples.');
  return {complex:false};
 }

 function block(ds,type,ranges){
  const count=ds.shape.map((n,i)=>BigInt((ranges[i]?.[1]??n)-(ranges[i]?.[0]??0)));
  const size=product(count.map(Number));
  if(!type.complex){
   const values=ds.slice(ranges);
   requireValue(ArrayBuffer.isView(values)&&values.length===size,'Invalid HDF5 data slab.');
   return values;
  }

  const ptr=module._malloc(size*ds.metadata.size);
  requireValue(ptr>0,'Not enough browser memory to read this H5 block.');
  try{
   const offset=count.map((_,i)=>BigInt(ranges[i]?.[0]??0));
   const status=module.get_dataset_data(ds.file_id,ds.path,count,offset,count.map(()=>1n),BigInt(ptr));
   requireValue(status>=0,'Could not read complex H5 samples.');
   return new type.ArrayType(module.HEAPU8.buffer,ptr,2*size).slice();
  }finally{module._free(ptr)}
 }
 async function decode(choice){
  const {mag,flow,img,root,scope:group}=choice;
  const image=flow||img,type=dataType(image);
  const attrs=new Map(Object.entries(image.attrs).map(([k,v])=>[canonical(k),v]));
  const get=(...keys)=>lookup([group,{attrs},root],...keys);
  const dims=image.shape;
  requireValue(dims.every(v=>Number.isInteger(v)&&v>0&&v<=1024),'Each H5 image dimension must be in 1–1024.');
  let first=false,layout,ny,nx,nz,nt,magType;
  if(flow){
   requireValue(!type.complex&&[4,5].includes(dims.length)&&dims.at(-1)===3,'Expected three real-valued velocity channels in flow.');
   [ny,nx,nz]=dims;nt=dims.length===5?dims[3]:1;
   magType=dataType(mag);
   requireValue(!magType.complex&&[3,4].includes(mag.shape?.length)&&mag.shape.slice(0,3).every((n,i)=>n===dims[i])&&[1,nt].includes(mag.shape[3]??1),'Magnitude and velocity grids do not match.');
   layout='mag + flow · row, column, slice, time';
  }else{
   requireValue(dims.length===5&&(dims[0]===4||dims[4]===4),'A single VENC img dataset requires four channels, first or last.');
   first=dims[4]!==4;
   if(dims[0]===4&&dims[4]===4)first=(await choose('Which axis holds the four image channels?',['Last axis · row, column, slice, time, channel','First axis · channel, time, slice, row, column']))===1;
   if(first)[,nt,nz,ny,nx]=dims;else [ny,nx,nz,nt]=dims;
   layout=first?'img · channel, time, slice, row, column':'img · row, column, slice, time, channel';
  }
  const total=nx*ny*nz*nt;
  requireValue(total*20<=1536*1024*1024,'Decoded H5 volume and preview exceed the 1.5 GiB browser memory budget. Select a smaller acquisition.');
  const vencs=numeric(get('VENC'));
  requireValue([1,3].includes(vencs.length)&&vencs.every(v=>positive(v)&&Math.abs(v-vencs[0])<=1e-5*v),'Expected one positive VENC shared by all three velocity channels.');
  const venc=vencs[0],geometry=readGeometry(get,!first);
  const rr=numeric(get('RR'))[0];
  const timeKey=['TriggerTimes','TriggerTimeMs','FrameTimesMs','CardiacPhaseTimesMs'].find(key=>get(key)!=null);
  const times=timeKey?numeric(get(timeKey)):[];
  let unit=String(get('VelocityUnit','VelocityUnits','FlowUnit','FlowUnits','Units')??'').toLowerCase().replace(/\s/g,'');
  if(type.complex)unit='complex';
  else if(!unit&&flow)unit='cm/s';
  else if(!unit&&img){
   const j=await choose('What do the three real-valued img channels contain?',['Velocity · cm/s','Wrapped phase · radians','Velocity · m/s','Velocity · mm/s']);
   unit=['cm/s','rad','m/s','mm/s'][j];
  }
  const scale=new Map([['cm/s',1],['cm/sec',1],['cms-1',1],['m/s',100],['mm/s',.1],['rad',venc/Math.PI],['radians',venc/Math.PI],['radian',venc/Math.PI],['complex',venc/Math.PI]]).get(unit);
  requireValue(positive(scale),'Unsupported H5 velocity unit. Expected cm/s, mm/s, m/s or radians.');
  const h={version:1,format:'H5-F32',velocityScale:1,nx,ny,nz,nt,venc,
   source:flow?'dicom2h5':'AutoFlow',name:'Local H5',rr:positive(rr)?rr:null,verified:false,
   axes:['X','Y','Z'],...geometry,layout,sourceUnit:unit};
  if(times.length===nt&&times.every((v,i)=>Number.isFinite(v)&&v>=0&&(!i||v>times[i-1]))){h.times=times;h.timeSource='H5_'+timeKey}
  else if(timeKey)h.invalidTimes=true;
  const raw=new Float32Array(total*4);
  let lastProgress=-1;
  function update(progressValue){
   const q=Math.floor(progressValue*100);
   if(q!==lastProgress){lastProgress=q;progress('Reading H5 · '+q+'%')}
  }
  if(first){
   const plane=nx*ny,slab=Math.max(1,Math.floor(1048576/plane));
   for(let t=0;t<nt;t++)for(let z=0;z<nz;z+=slab){
    const last=Math.min(nz,z+slab),offset=(t*nz+z)*plane*4,len=(last-z)*plane;
    let reference;
    for(let ch=0;ch<4;ch++){
     const x=block(img,type,[[ch,ch+1],[t,t+1],[z,last],[],[]]);
     if(type.complex&&!ch)reference=x;
     for(let j=0,p=offset+ch;j<len;j++,p+=4){
      if(!type.complex)raw[p]=ch?x[j]*scale:x[j];
      else{
       const a=x[2*j],b=x[2*j+1],c=reference[2*j],d=reference[2*j+1];
       raw[p]=ch?phase(a,b,c,d)*scale:Math.hypot(a,b);
      }
     }
    }
    update((t*nz+last)/(nt*nz));
   }
  }else{
   const step=Math.max(1,Math.floor(524288/(nx*nz*nt)));
   for(let row=0;row<ny;row+=step){
    const end=Math.min(ny,row+step),r=[[row,end]];
    const v=block(image,type,r),m=flow?block(mag,magType,r):null;
    const staticMag=mag&&(mag.shape[3]??1)===1;
    for(let y=row,j=0;y<end;y++)for(let x=0;x<nx;x++)for(let z=0;z<nz;z++)for(let t=0;t<nt;t++,j++){
     const p=((t*nz+z)*ny*nx+y*nx+x)*4;
     if(type.complex){
      const k=j*8,a=v[k],b=v[k+1];raw[p]=Math.hypot(a,b);
      for(let c=1;c<4;c++)raw[p+c]=phase(v[k+2*c],v[k+2*c+1],a,b)*scale;
     }else{
      const k=flow?j*3:j*4+1;
      raw[p]=flow?m[staticMag?Math.floor(j/nt):j]:v[k-1];
      raw[p+1]=v[k]*scale;raw[p+2]=v[k+1]*scale;raw[p+3]=v[k+2]*scale;
     }
    }
    update(end/ny);
   }
  }
  function phase(a,b,c,d){
   return (!c&&!d)||(!a&&!b)?0:Math.atan2(b*c-a*d,a*c+b*d);
  }
  let maxMag=0,peak=venc;
  for(let k=0;k<raw.length;k+=4){
   requireValue(raw[k]>=0,'Negative or invalid H5 magnitude values.');
   maxMag=Math.max(maxMag,raw[k]);
   peak=Math.max(peak,Math.abs(raw[k+1]),Math.abs(raw[k+2]),Math.abs(raw[k+3]));
  }
  requireValue(positive(maxMag)&&positive(peak),'H5 contains non-finite velocities or an empty magnitude image.');
  h.magMax=maxMag;h.scale=peak/127;
  const data=new Uint8Array(raw.length);
  for(let k=0;k<raw.length;k+=4){
   data[k]=Math.round(raw[k]*255/maxMag);
   for(let j=1;j<4;j++)data[k+j]=Math.max(1,Math.min(255,Math.round(128+raw[k+j]/h.scale)));
  }
  const rows=[];
  function add(name,value,kind=''){
   rows.push({tag:'H5',name,path:'Selected acquisition',value:String(value).slice(0,2048),vr:kind});
  }
  add('Layout',layout);add('Velocity representation',unit==='complex'?'Phase difference to complex channel 0':unit);
  for(const node of [mag,flow,img].filter(Boolean))add(node.path.split('/').pop(),node.shape.join(' × '),node.metadata.type===6?'Complex':String(node.dtype));

  for(const name of ['VENC','VENCOrder','Resolution','RR','SpatialOrder','ImageOrientationPatient','SliceDirectionLPS','RotationMatrix','StoredAffineRAS','Origin','VelocityUnit','TriggerTimes','TriggerTimeMs','FrameTimesMs','CardiacPhaseTimesMs']){
   const value=get(name);if(value!=null)add(name,seq(value).join(' / '));
  }
  return {h,data,raw,rows};
 }
 async function open(file){
  module=await h5wasm.ready;fs=module.FS;
  fs.mkdir('/input');
  fs.mount(fs.filesystems.WORKERFS,{blobs:[{name:'acquisition.h5',data:file}]},'/input');
  try{
   h5=new h5wasm.File('/input/acquisition.h5','r');
   const options=discover();
   requireValue(options.length,'No supported acquisition found. Expected mag + flow or a four-channel img dataset.');
   const selected=options.length===1?0:await choose('Choose a flow acquisition',options.map((q,i)=>'Group '+(i+1)+' · '+q.scope.group.path+' · '+q.desc+' · '+q.dims.join(' × ')));
   const result=await decode(options[selected]);
   self.postMessage({kind:'complete',...result},[result.data.buffer,result.raw.buffer]);
  }finally{
   try{h5?.close()}finally{fs.unmount('/input')}
  }
 }
 self.onmessage=e=>{
  if(e.data.kind==='choice'&&answer){const resolve=answer;answer=null;resolve(e.data.index);return}
  if(e.data.kind!=='open')return;
  open(e.data.file).catch(error=>self.postMessage({kind:'error',message:error?.display?error.message:'Cannot decode the selected H5. Check the dataset types, compression and file integrity.'}));
 };
}

h5ReaderWorker();
