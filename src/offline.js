const localDicomReader=(()=>{
 const pixel='x7fe00010',syntax='x00020010',prefix='1.2.840.10008.1.2';
 const known=new Set([prefix,prefix+'.1',prefix+'.2']);
 const key=k=>k.slice(1).toUpperCase(),dict=k=>dcmDict[key(k)]||[];
 const asTag=k=>'('+key(k).slice(0,4)+','+key(k).slice(4)+')';
 const item=(ds,k,index=0)=>ds?.elements[k]?.items?.[index]?.dataSet;
 const num=(v,fallback=null)=>{
  const s=String(v??'').split('\\')[0].trim(),n=Number(s);
  return s&&Number.isFinite(n)?n:fallback;
 };
 const vec=(v,n)=>{
  const a=String(v??'').split('\\').map(x=>num(x));
  return a.length===n&&a.every(Number.isFinite)?a:null;
 };
 function parse(bytes){
  const v=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  try{
   return dicomParser.parseDicom(v,{untilTag:pixel,vrCallback:k=>dict(k)[0]});
  }catch(_){

   try{
    const meta=dicomParser.readPart10Header(v);
    if(meta.string(syntax)===prefix+'.1.99')return meta;
   }catch(_){}
   throw Error('Cannot read this DICOM Part 10 header.');
  }
 }
 async function header(file){
  if(file.cachedBytes)return parse(file.cachedBytes);
  if(file.size<132)throw Error('Not a DICOM Part 10 file.');

  for(let size=65536;;size*=4){
   const v=new Uint8Array(await file.slice(0,size).arrayBuffer());
   if(v[128]!==68||v[129]!==73||v[130]!==67||v[131]!==77)throw Error('Missing DICOM Part 10 signature.');
   try{
    const ds=parse(v);
    if(ds.elements[pixel]||v.length>=file.size||ds.string(syntax)===prefix+'.1.99')return ds;
   }catch(e){if(v.length>=file.size)throw e}
   if(size>=64*1024*1024)throw Error('Header exceeds the 64 MiB offline limit.');
  }
 }
 function charset(ds,base='utf-8'){
  const id=ds.string('x00080005')?.trim();
  return ({'ISO_IR 192':'utf-8','ISO_IR 100':'windows-1252','GB18030':'gb18030','GBK':'gbk',
   'ISO_IR 101':'iso-8859-2','ISO_IR 144':'iso-8859-5','ISO_IR 127':'iso-8859-6',
   'ISO_IR 126':'iso-8859-7','ISO_IR 138':'iso-8859-8','ISO_IR 148':'iso-8859-9',
   'ISO_IR 166':'windows-874','ISO_IR 13':'shift_jis','ISO 2022 IR 149':'euc-kr'})[id]||
   (id?.includes('IR 87')?'iso-2022-jp':base);
 }
 function string(ds,k,encoding){
  const e=ds.elements[k];
  if(!e)return '';
  return new TextDecoder(encoding).decode(ds.byteArray.subarray(e.dataOffset,e.dataOffset+Math.min(e.length,8192))).replace(/[\0 ]+$/g,'');
 }
 function tags(ds,frameIndex=0){
  const rows=[];
  let truncated=false;
  function visit(set,path,depth,encoding){
   if(!set||depth>12){truncated=true;return}
   encoding=charset(set,encoding);
   for(const k of Object.keys(set.elements).sort()){
    if(rows.length>=4096){truncated=true;break}
    if(/^x7fe0(0001|0002|0008|0009|0010)$|^x60..3000$/i.test(k))continue;
    const e=set.elements[k],entry=dict(k);
    let vr=e.vr||entry[0]||'UN';
    const name=entry[1]||(parseInt(k.slice(1,5),16)%2?'Private element':'Unknown element');
    const row={tag:asTag(k),vr,name,value:'',path:k.startsWith('x0002')?'File metadata':path};
    rows.push(row);
    try{
     if(e.items||vr==='SQ'){
      const items=e.items||[],perFrame=k==='x52009230';
      row.vr='SQ';row.value=items.length+' item(s)'+(perFrame?' (showing frame '+(frameIndex+1)+')':'');
      for(let i=perFrame?frameIndex:0;i<items.length;i++){
       if(rows.length>=4096){truncated=true;break}
       visit(items[i].dataSet,path+' / '+name+' ['+(i+1)+']',depth+1,encoding);
       if(perFrame)break;
      }
      continue;
     }
     if(!e.length)continue;
     if(vr==='US or SS')vr=row.vr=ds.uint16('x00280103')?'SS':'US';
     const method={US:['uint16',2],SS:['int16',2],UL:['uint32',4],SL:['int32',4],FL:['float',4],FD:['double',8],AT:['attributeTag',4]}[vr];
     let val='';
     if(method){
      const n=e.length/method[1],values=[];
      for(let i=0;i<Math.min(2049,n);i++){
       if(vr==='AT'){
        const part=j=>set.uint16(k,2*i+j).toString(16).padStart(4,'0');
        values.push(asTag('x'+part(0)+part(1)));
       }else values.push(String(set[method[0]](k,i)));
      }
      val=values.join('\\');
     }else if(/^(OB|OF|OD|OL|OV|OW|UN|US or OW|OB or OW)/.test(vr)){
      const buf=set.byteArray.subarray(e.dataOffset,e.dataOffset+Math.min(e.length,64));
      val=Array.from(buf,v=>v.toString(16).padStart(2,'0')).join(' ');
      if(e.length>64){val+=' … ['+e.length+' bytes]';truncated=true}
     }else val=string(set,k,encoding);
     if(val.length>2048){val=val.slice(0,2048)+' … [truncated]';truncated=true}
     row.value=val;
    }catch(_){row.value='[decoding failed]'}
   }
  }
  visit(ds,'Dataset',0,'utf-8');
  if(truncated)rows.push({tag:'—',vr:'',name:'Truncated metadata',value:'Up to 4096 rows, 2048 characters per value, 12 nested levels and 64 bytes per binary sample.',path:''});
  return {rows,truncated};
 }
 function field(ds,f,seq,k){
  for(const entry of [item(ds,'x52009230',f),item(ds,'x52009229')]){
   const v=item(entry,seq)?.string(k);if(v!==undefined)return v;
  }
  return ds.string(k);
 }
 function geometry(ds,f){
  const iop=vec(field(ds,f,'x00209116','x00200037'),6),ipp=vec(field(ds,f,'x00209113','x00200032'),3);
  let pos=null;
  if(iop&&ipp){
   const [a,b,c,d,e,g]=iop;
   pos=(b*g-c*e)*ipp[0]+(c*d-a*g)*ipp[1]+(a*e-b*d)*ipp[2];
  }
  return {iop,ipp,pos};
 }
 function timing(ds,f){
  const temporalIndex=item(item(ds,'x52009230',f),'x00209111')?.uint32('x00209128');
  const step=vec(field(ds,f,'x00289110','x00280030'),2);
  return {...geometry(ds,f),
   trigger:num(ds.string('x00181060')),temporal:temporalIndex??num(ds.string('x00200100')),
   location:num(ds.string('x00201041')),frameUID:ds.string('x00200052')||'',
   studyUID:ds.string('x0020000d')||'',seriesUID:ds.string('x0020000e')||'',sopUID:ds.string('x00080018')||'',
   spacing:step&&Math.min(...step)>0?step.reverse():null,
   sliceSpacing:num(field(ds,f,'x00289110','x00180088')),
   sliceThickness:num(field(ds,f,'x00289110','x00180050'))
  };
 }
 async function readFrame(ds,record,f){
  const {file,rows,cols,instance,frames}=record;
  const ts=ds.string(syntax);
  if(!known.has(ts))throw Error('Unsupported transfer syntax. Inspect the tags or open an uncompressed copy.');
  const photo=ds.string('x00280004');
  if((photo!=='MONOCHROME1'&&photo!=='MONOCHROME2')||ds.uint16('x00280002')!==1)
   throw Error('Only monochrome images are supported offline. The DICOM tags remain available.');
  const e=ds.elements[pixel],n=rows*cols;
  if(!e||!n||n>16777216)throw Error('Expected a grayscale image up to 16 megapixels.');
  if(ds.elements.x00283000)throw Error('This browser decoder does not support Modality LUT sequences.');
  const bits=ds.uint16('x00280100'),stored=ds.uint16('x00280101')??bits;
  const high=ds.uint16('x00280102')??(stored-1),shift=high+1-stored,signed=ds.uint16('x00280103');
  if(![8,16].includes(bits)||stored<1||stored>bits||high>=bits||shift<0||![0,1].includes(signed))
   throw Error('Expected an 8-bit or 16-bit grayscale DICOM image with valid stored bits.');
  const size=n*(bits/8),start=e.dataOffset+f*size;
  if(e.hadUndefinedLength||size*frames>e.length||start+size>file.size)throw Error('Pixel data is truncated or unsupported.');

  const swap=bits===8&&ts===prefix+'.2'&&e.vr==='OW',pad=swap?(f*size)%2:0;
  const length=swap?2*Math.ceil((size+pad)/2):size;
  const bytes=start-pad+length<=ds.byteArray.byteLength
   ?new DataView(ds.byteArray.buffer,ds.byteArray.byteOffset+start-pad,length)
   :new DataView(file.cachedBytes?file.cachedBytes.slice(start-pad,start-pad+length):await file.slice(start-pad,start-pad+length).arrayBuffer());
  if(bytes.byteLength!==length)throw Error('The selected pixel frame is truncated.');
  const slope=num(field(ds,f,'x00289145','x00281053'),1),offset=num(field(ds,f,'x00289145','x00281052'),0);
  const pixels=new Float32Array(n),little=ts!==prefix+'.2',range=1<<stored,mask=range-1,half=range>>1;
  let lo=Infinity,hi=-Infinity;
  for(let k=0;k<n;k++){
   let p=((bits===8?bytes.getUint8(swap?((k+pad)^1):k):bytes.getUint16(k*2,little))>>>shift)&mask;
   if(signed&&p>=half)p-=range;
   pixels[k]=p*slope+offset;lo=Math.min(lo,pixels[k]);hi=Math.max(hi,pixels[k]);
  }
  if(!Number.isFinite(lo)||!Number.isFinite(hi))throw Error('Non-finite rescaled pixel values.');
  let wc=num(field(ds,f,'x00289132','x00281050')),ww=num(field(ds,f,'x00289132','x00281051'));
  if(wc===null||ww===null||ww<1){wc=(lo+hi)/2;ww=Math.max(1,hi-lo)}
  const meta={...(!f?record.meta:timing(ds,f)),rows,cols,wc,ww,invert:photo==='MONOCHROME1',instance,
   frame:f+1,totalFrames:frames,unit:field(ds,f,'x00289145','x00281054')||''};
  return {meta,pixels};
 }
 async function open(files,{onProgress=null}={}){
  const groups=new Map();
  let skipped=0,lastError,next=0,done=0;
  async function indexFile(file){
   try{
    const ds=await header(file),number=num(ds.string('x00200011'),0),rows=ds.uint16('x00280010')||0,cols=ds.uint16('x00280011')||0;
    const metadata=timing(ds,0);
    if(!rows||!cols||!ds.elements[pixel]){skipped++;return}
    const path=file.webkitRelativePath||'',uid=ds.string('x0020000e')||path.slice(0,path.lastIndexOf('/')+1)+'#'+number;
    const groupKey=JSON.stringify([ds.string('x0020000d')||'',uid]);
    const frames=num(ds.string('x00280008'),1);
    if(!Number.isSafeInteger(frames)||frames<1||frames>1000000)throw Error('Invalid frame count.');
    const enc=charset(ds);
    const title=(string(ds,'x0008103e',enc)||string(ds,'x00181030',enc)||'Untitled series').slice(0,256);
    const extra=[ds.string('x00180024'),ds.string('x00511014'),ds.string('x00651012')].filter(Boolean).join(' ');
    const dir=extra.match(/v\d+(?:[_-](?:inplane|through)[_-])?(ap|pa|lr|rl|fh|hf)\b/i);
    const encDir=dir?.[1]?.toUpperCase()||null;
    if(!groups.has(groupKey))groups.set(groupKey,{title,number,rows,cols,modality:ds.string('x00080060')||'',manufacturer:string(ds,'x00080070',enc).slice(0,40),encDir,sequence:ds.string("x00180024")||"",files:[]});
    const entries=groups.get(groupKey).files;
    const instance=num(ds.string('x00200013')),pos=metadata.pos??metadata.location;
    entries.push({file,instance,pos,frames,rows,cols,meta:metadata});
   }catch(error){skipped++;lastError=error}
  }
  async function worker(){
   while(next<files.length){
    await indexFile(files[next++]);
    if(++done%64===0){onProgress?.(done,files.length);await new Promise(r=>setTimeout(r,0))}
   }
  }
  await Promise.all(Array.from({length:Math.min(8,files.length)},worker));
  if(!groups.size)throw Error(skipped===1&&lastError?.message==='Header exceeds the 64 MiB offline limit.'?lastError.message:'No readable DICOM Part 10 files were found.');

  const sorted=[...groups.values()].filter(g=>g.files.length).sort((a,b)=>a.number-b.number||a.title.localeCompare(b.title));
  const series=sorted.map((g,id)=>{
   const {title,number,rows,cols,modality,files}=g;
   const ordered=files.every(f=>f.instance!==null),positioned=files.every(f=>f.pos!==null);
   files.sort((a,b)=>(ordered?a.instance-b.instance:0)||(positioned?a.pos-b.pos:0)||a.file.name.localeCompare(b.file.name,'en',{numeric:true}));
   let count=0;
   files.forEach((record,i)=>{record.instance??=i+1;record.first=count;
    count+=record.frames});
   return {id,title,number,rows,cols,modality,count,manufacturer:g.manufacturer,sequence:g.sequence,encDir:g.encDir};
  });
  if(!series.length)throw Error('No readable DICOM Part 10 files were found.');
  function resolve(i,j){
   if(!Number.isInteger(i)||!series[i]||!Number.isInteger(j)||j<0||j>=series[i].count)throw Error('Series or frame is out of range.');
   const files=sorted[i].files;
   let a=0,b=files.length;
   while(a+1<b){const m=(a+b)>>>1;if(files[m].first>j)b=m;else a=m}
   return [files[a],j-files[a].first];
  }
  const headers=new Map(),images=new Map();
  let bytes=0;
  function load(record){
   if(headers.has(record))return headers.get(record);
   const parsed=record.file.cachedBytes?header(record.file):record.file.size<=1024*1024?record.file.arrayBuffer().then(parse):header(record.file);
   headers.set(record,parsed);
   while(headers.size>8)headers.delete(headers.keys().next().value);
   parsed.catch(()=>headers.delete(record));
   return parsed;
  }
  return {kind:'dicom',series,skipped,
   file(i,j){return resolve(i,j)[0].file},
   async meta(i,j){
    const [r,f]=resolve(i,j);
    return {...(f?timing(await load(r),f):r.meta),rows:r.rows,cols:r.cols,instance:r.instance,frame:f+1,totalFrames:r.frames};
   },
   async tags(i,j){const [r,f]=resolve(i,j);return tags(await load(r),f)},
   async frame(i,j){
    const [r,f]=resolve(i,j),key=i+'/'+j;

    if(images.has(key)){
     const entry=images.get(key);images.delete(key);images.set(key,entry);return entry.task;
    }
    const size=r.rows*r.cols*4;
    const task=load(r).then(ds=>readFrame(ds,r,f));
    images.set(key,{size,task});bytes+=size;
    while(bytes>32*1024*1024||images.size>256){
     const oldest=images.keys().next().value;bytes-=images.get(oldest).size;images.delete(oldest);
    }
    task.catch(()=>{if(images.get(key)?.task===task){bytes-=size;images.delete(key)}});
    return task;
   }
  };
 }
 return {open,parse,tags,header};
})();
async function offlineStudy(files,options){return localDicomReader.open(files,options)}
function getLocalTags(ds,frameIndex=0){return localDicomReader.tags(ds,frameIndex)}
