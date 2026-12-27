let cancelDicomRead=null,waitingReader,readerTimer;
function warmReader(){
 if(waitingReader||location.protocol==='file:')return;
 const worker=new Worker('dicom-worker.js');reserveReader(worker);worker.postMessage({warm:true});
}
function reserveReader(worker){
 waitingReader=worker;worker.onmessage=null;
 function discard(){if(waitingReader===worker){worker.terminate();waitingReader=null}}
 worker.onerror=discard;
 readerTimer=setTimeout(discard,120000);
}
function showWelcome(){
 document.body.classList.add('empty');busy(null);
 if(!navigator.connection?.saveData&&typeof Worker!=='undefined')setTimeout(()=>{if(!source&&!hasFlow&&!cancelDicomRead&&!activeH5Reader&&document.visibilityState==='visible')warmReader()},150);
}
$('quickOpen').append($('openPanel').content.cloneNode(true));
document.addEventListener('click',e=>{
 const id=e.target.closest('button[data-input]')?.dataset.input;if(!id)return;
 $('modal').close();
 if(id==='folder')chooseBrowserFolder();else $(id).click();
});
$('clearStudy').onclick=()=>{
 if(historyEdits.length&&!confirm('Close this study and discard unsaved annotations?'))return;
 history.replaceState(null,'',location.pathname);location.reload();
};
$('cancelRead').onclick=()=>browserImport.cancel();
function readWithDicom2H5(files,options={}){
 if(location.protocol==='file:')throw Error('Open this page over HTTP or HTTPS to use the local Dicom2H5 worker.');
 return new Promise((resolve,reject)=>{
  const worker=waitingReader||new Worker('dicom-worker.js');waitingReader=null;clearTimeout(readerTimer);let closed=false,dialog;
  function finish(result,error){
   if(closed)return;closed=true;
   if(result?.kind==='raw'&&!waitingReader)reserveReader(worker);else worker.terminate();
   dialog?.remove();cancelDicomRead=null;
   if(error)reject(error);else resolve(result);
  }
  cancelDicomRead=()=>finish(null,new DOMException('Canceled','AbortError'));
  worker.onerror=e=>{e.preventDefault();finish(null,Error('Could not start Dicom2H5. Check the self-hosted reader files.'))};
  worker.onmessage=({data:r})=>{
   if(r.kind==='progress')return busy(r.text);
   if(r.kind==='error')return finish(null,Error(r.text));
   if(r.kind==='groups'){
    busy(null);dialog=document.createElement('dialog');
    dialog.append(textElement('h2','Select an acquisition'));
    for(const [index,q]of r.items.entries()){
     const b=textElement('button',q.manufacturer+' · S'+q.number+' · '+q.nz+' slices · '+q.nt+' phases · '+q.venc+' cm/s');
     b.style.display='block';b.onclick=()=>{dialog.close();busy('Preparing volume…');worker.postMessage({index})};dialog.append(b);
    }
    const close=textElement('button','Cancel');close.onclick=cancelDicomRead;dialog.oncancel=cancelDicomRead;dialog.append(close);document.body.append(dialog);dialog.showModal();return;
   }
   finish(r);
  };
  worker.postMessage({files,...options});
 });
}
function installBrowserFlow(result,files){
 const {h,raw,data,series}=result;
 for(const [i,q]of series.entries()){
  q.id=i;q.modality='MR';q.title||=h.format==='GE-I16'?['Anatomy','LR Flow','AP Flow','SI Flow'][i]:i?'Phase':'Magnitude';
  q.count=h.nt*h.nz;q.rows=h.ny;q.cols=h.nx;q.phases=h.nt;q.slices=h.nz;
 }
 const src={kind:'dicom',assembled:true,series,importFiles:files,importReport:{guesses:result.guesses,text:h.warning},
  async tags(i,j){
   const [id,frame]=series[i].sources[j],file=files[id];
   const ds=await localDicomReader.header(file.kind==='file'?await file.getFile():file);
   return getLocalTags(ds,frame);
  }};
 install({h,raw,data},src);
}
