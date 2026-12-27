let activeH5Reader=null;
window.cancelH5Read=()=>activeH5Reader?.cancel();
async function openH5File(file){
 window.cancelH5Read();
 if(location.protocol==='file:')throw Error('Serve the viewer over HTTP or HTTPS to import H5 studies.');
 if(!file?.size)throw Error('Select a non-empty H5 file.');
 stop();busy('Reading H5…');
 let worker,dialog=null,settled=false;
 try{
  worker=new Worker('h5-worker.js');
  const result=await new Promise((resolve,reject)=>{
   const cancel=()=>{settled=true;worker.terminate();dialog?.remove();resolve(null)};
   activeH5Reader={cancel,worker};
   worker.onerror=e=>{e.preventDefault();reject(Error('The browser could not run the local HDF5 reader. Check WebAssembly support.'))};
   worker.onmessageerror=()=>reject(Error('Could not receive the H5 volume from the worker.'));
   worker.onmessage=event=>{
    if(settled)return;
    const m=event.data;
    if(m.kind==='progress'){busy(m.text);return}
    if(m.kind==='error'){reject(Error(m.message));return}
    if(m.kind==='complete'){resolve(m);return}
    if(m.kind!=='choice')return;
    busy(null);
    dialog=document.createElement('dialog');dialog.className='h5-choice';
    dialog.style.cssText='border:0;border-radius:16px;padding:22px;width:min(460px,92vw);max-height:85vh;overflow:auto;box-shadow:0 16px 90px #0003';
    const title=document.createElement('h2');title.textContent=m.title;title.style.cssText='margin:0 0 14px;font-size:17px';
    const select=document.createElement('select');select.setAttribute('aria-label',m.title);
    select.style.cssText='width:100%;max-width:100%;height:38px';
    m.options.forEach((option,i)=>select.add(new Option(option,String(i))));
    const buttons=document.createElement('div');buttons.style.cssText='display:flex;justify-content:flex-end;gap:10px;margin-top:16px';
    const open=document.createElement('button'),back=document.createElement('button');
    open.type=back.type='button';open.textContent='Open';open.className='primary';back.textContent='Cancel';
    open.onclick=()=>{
     dialog.close();dialog.remove();dialog=null;busy('Reading H5…');
     worker.postMessage({kind:'choice',index:Number(select.value)});
    };
    back.onclick=cancel;dialog.oncancel=cancel;
    buttons.append(back,open);dialog.append(title,select,buttons);document.body.append(dialog);dialog.showModal();
   };
   worker.postMessage({kind:'open',file});
  });
  if(!result||activeH5Reader?.worker!==worker)return false;
  const {h,raw,data,rows}=result;
  const linked={kind:'h5',series:[{id:0,number:1,title:'H5 metadata',modality:'H5',count:1,rows:h.ny,cols:h.nx}],
   async tags(){return {rows,truncated:false}}};
  busy('Preparing H5 image planes…');await new Promise(requestAnimationFrame);
  if(settled||activeH5Reader?.worker!==worker)return false;
  install({h,raw,data},linked);
  return true;
 }finally{
  settled=true;dialog?.remove();worker?.terminate();
  if(!worker||activeH5Reader?.worker===worker){activeH5Reader=null;busy(null)}
 }
}
