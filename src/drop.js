const browserImport=(()=>{
 const picker=$('folder'),h5=$('h5file'),queue=[];
 const dialog=document.createElement('dialog'),list=document.createElement('div'),actions=document.createElement('div');
 const add=textElement('button','Add folder'),open=textElement('button','Open'),back=textElement('button','Cancel');
 dialog.id='folderQueue';dialog.setAttribute('aria-label','DICOM folders');dialog.onkeydown=e=>e.stopPropagation();
 open.className='primary';actions.append(add,back,open);dialog.append(textElement('h2','DICOM folders'),list,actions);
 document.body.append(dialog);
 let generation=0,depth=0;
 function cancel(){
  ++generation;cancelDicomRead?.();window.cancelH5Read?.();busy(null);$('cancelRead').hidden=true;
 }
 function check(id){if(id!==generation)throw new DOMException('Canceled','AbortError')}
 async function run(fn){
  cancel();const id=generation;stop();$('modal').close();dialog.close();$('toast').hidden=true;
  $('cancelRead').hidden=false;busy('Reading local files…');
  try{await fn(id)}
  catch(e){if(id===generation&&e.name!=='AbortError')toast(e.name==='Error'?e.message:'Cannot read this selection. Choose the folders again.')}
  finally{if(id===generation){busy(null);$('cancelRead').hidden=true}}
 }
 async function each(items,fn){
  const out=[];let i=0;
  await Promise.all(Array.from({length:Math.min(32,items.length)},async()=>{
   while(i<items.length){const j=i++;out[j]=await fn(items[j],j)}
  }));
  return out;
 }
 async function folders(dirs,id){
  const files=[],sub=[];
  await each(dirs,async dir=>{
   if(dir.kind==='directory'){
    for await(const entry of dir.values()){check(id);(entry.kind==='directory'?sub:files).push(entry)}
   }else{
    const reader=dir.createReader();
    for(;;){
     const batch=await new Promise((ok,fail)=>reader.readEntries(ok,fail));check(id);
     if(!batch.length)break;
     for(const entry of batch)(entry.isDirectory?sub:files).push(entry);
    }
   }
  });
  if(sub.length)return files.concat(await folders(sub,id));
  return files;
 }
 async function dicom(files,id){
  check(id);
  files=files.filter(f=>!/\.(h5|hdf5|nii|nii\.gz|zip|pdf|csv|txt|json|png|jpe?g|gif|mp4|exe|db)$/i.test(f.name)&&!f.name.startsWith('._'));
  if(!files.length)throw Error('No DICOM files found in these folders.');
  if(files.some(f=>f.isFile))files=await each(files,f=>{check(id);return f.isFile?new Promise((ok,fail)=>f.file(ok,fail)):f});
  check(id);
  let result;
  try{result=await readWithDicom2H5(files)}
  catch(e){if(e.name==='AbortError')throw e;result={kind:'raw',text:e.message,guesses:[]}}
  check(id);
  if(result.kind==='ready')return installBrowserFlow(result,files);
  warmReader();busy('Indexing DICOM…');
  const cached=result.cached;delete result.cached;
  if(cached||files.some(f=>f.kind==='file'))files=await each(files,(f,i)=>{
   check(id);
   if(cached?.[i])return {cachedBytes:cached[i],size:cached[i].byteLength,name:f.name,webkitRelativePath:f.webkitRelativePath};
   return f.kind==='file'?f.getFile():f;
  });
  check(id);
  const study=await offlineStudy(files,{onProgress:(n,total)=>{check(id);busy('Indexing DICOM · '+n+' / '+total)}});
  check(id);study.importFiles=files;study.importReport=result;standalone(study);
  toast((result.text||'Incomplete 4D flow acquisition.')+' Check Orientation.');
 }
 function showQueue(){
  list.replaceChildren();
  queue.forEach(({name,files},i)=>{
   const item=document.createElement('div'),remove=textElement('button','×');
   remove.setAttribute('aria-label','Remove '+name);
   remove.onclick=()=>{queue.splice(i,1);if(queue.length)showQueue();else dialog.close()};
   item.append(textElement('span',name),textElement('small',files.length.toLocaleString()+(files.length===1?' file':' files')),remove);
   list.append(item);
  });
  if(!dialog.open)dialog.showModal();
  open.focus();
 }
 function chooseFolder(){warmReader();picker.value='';picker.click()}
 add.onclick=chooseFolder;back.onclick=()=>dialog.close();
 dialog.onclose=()=>{queue.length=0;list.replaceChildren()};
 open.onclick=()=>{const files=queue.flatMap(g=>g.files);run(id=>dicom(files,id))};
 picker.onchange=()=>{
  const files=Array.from(picker.files);picker.value='';
  if(!files.length)return;
  const name=files[0].webkitRelativePath.split('/')[0]||'Folder';
  const match=queue.find(q=>q.name===name&&q.files.length===files.length&&q.files.every((f,i)=>
   f.webkitRelativePath===files[i].webkitRelativePath&&f.size===files[i].size&&f.lastModified===files[i].lastModified));
  if(!match)queue.push({name,files});
  showQueue();
 };
 h5.onchange=()=>{const file=h5.files[0];h5.value='';if(file)run(()=>openH5File(file))};
 const overlay=textElement('div','Drop DICOM folders or one H5 file');
 overlay.id='dropOverlay';overlay.hidden=true;document.body.append(overlay);
 function sink(){
  const el=picker.cloneNode(false);el.removeAttribute('id');el.hidden=false;el.tabIndex=-1;
  overlay.append(el);return el;
 }
 let target=sink();
 const dragging=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
 window.addEventListener('dragenter',e=>{if(dragging(e)){depth++;overlay.hidden=false}});
 window.addEventListener('dragleave',()=>{if(--depth<=0){depth=0;overlay.hidden=true}});
 window.ondragover=e=>{
  if(e.target!==target)e.preventDefault();
  if(dragging(e))e.dataTransfer.dropEffect='copy';
 };
 window.ondrop=e=>{
  depth=0;overlay.hidden=true;
  const items=Array.from(e.dataTransfer.items).filter(i=>i.kind==='file');
  const entries=items.map(i=>i.webkitGetAsEntry?.());
  if(e.target===target&&window.chrome&&items.length===1&&entries[0]?.isDirectory){
   warmReader();const input=target;target=sink();
   run(async id=>{
    const files=await new Promise(resolve=>input.onchange=()=>resolve(Array.from(input.files)));
    input.remove();await dicom(files,id);
   });
   return;
  }
  e.preventDefault();
  if(items.length&&entries.every(f=>f?.isDirectory)){
   warmReader();const handles=items.map(i=>i.getAsFileSystemHandle?.().catch(()=>null));
   return run(async id=>{
    const dirs=await Promise.all(handles);check(id);
    await dicom(await folders(dirs.every(Boolean)?dirs:entries,id),id);
   });
  }
  const files=Array.from(e.dataTransfer.files);
  if(files.length===1&&/\.(h5|hdf5)$/i.test(files[0].name)&&!entries[0]?.isDirectory)return run(()=>openH5File(files[0]));
  toast('Drop DICOM folders or one H5 file. Individual DICOM files are not supported.');
 };
 return {chooseFolder,cancel};
})();
function chooseBrowserFolder(){browserImport.chooseFolder()}
