function orientationIssue(){
 if(!source&&!hasFlow)return '';
 const issues=[];
 if(source?.importReport?.text)issues.push(source.importReport.text);
 if(!hasFlow&&source?.kind==='dicom'&&!issues.length)issues.push('No complete 4D flow group. Assign one anatomy or PC-MRA series and three velocity axes.');
 if(hasFlow&&!s.vectorMap){
  if(!s.useLPS&&!goodDirs(s.grid))issues.push('Image orientation is missing or inconsistent.');
  if(!goodDirs(s.dirs))issues.push('Missing or duplicate velocity axes. Assign one direction for each axis.');
 }
 return issues.join(' ');
}
function refreshOrientationStatus(){
 const reason=orientationIssue();
 $('mappingAlert').hidden=!reason;
 $('mapping').classList.toggle('problem',!!reason);
 $('mapping').title=reason||(hasFlow?'Image axes and phase encoding':'Source image orientation');
}
const roleId=value=>directions.includes(value)?groupOf(value)+1:Number(value);
function addSeriesMapping(body,rawOnly){
 const src=source,files=src?.importFiles,reason=orientationIssue();
 const problem=textElement('p',reason);problem.className='mappingProblem';problem.setAttribute('role','alert');
 problem.hidden=!reason;body.append(problem);
 if(!files?.length)return;
 const block=document.createElement('details');
 block.id='assignSeries';block.open=rawOnly||!!reason;
 const head=textElement('summary',rawOnly?'Suggested series roles':'Series roles');
 const rows=document.createElement('div');rows.className='roleRows';block.append(head,rows);
 const hints=src.importReport?.guesses||[],lookup=new Map(files.map((f,i)=>[f,i]));
 const choices=[['-1','Unassigned'],['0','Anatomy'],['4','PC-MRA'],...directions.map(d=>[d,'Phase · '+d]),['1','R/L · sign unknown'],['2','A/P · sign unknown'],['3','H/F · sign unknown']];
 const entries=src.series.map((q,i)=>{
  const indices=q.sources?Array.from(new Set(q.sources.map(pair=>pair[0]))):Array.from(new Set(Array.from({length:q.count},(_,j)=>lookup.get(src.file(i,j)))));
  const ids=new Set(indices),hint=hints.find(g=>ids.has(g.file));
  const preset=hint?.role>=0?hint.role:hint?.suggestedRole??-1;
  let role=q.flowChannel??preset;
  const dir=q.flowChannel>0?(q.flowGain<0?revDir(s.dirs[q.flowChannel-1]):s.dirs[q.flowChannel-1]):hint?.sourceDirection||q.encDir;
  if(role===-1&&directions.includes(dir))role=roleId(dir);
  if(role===0&&vol?.pcMRA)role=4;
  const sel=document.createElement('select');
  for(const [v,t] of choices)if(!['1','2','3'].includes(v)||(+v===role&&!directions.includes(dir)))sel.add(new Option(t,v));
  sel.value=directions.includes(dir)&&roleId(dir)===role?dir:String(role);
  const item=document.createElement('div'),label=document.createElement('label'),name=textElement('b','S'+q.number);
  const text=textElement('span',q.sequence||hint?.sequence||q.title||'Untitled series');text.title=q.title||text.textContent;
  sel.id='role-'+i;label.htmlFor=sel.id;
  sel.setAttribute('aria-label','Series '+q.number+' role');
  label.append(name,text,textElement('small',q.count.toLocaleString()+' frames'));
  item.append(label,sel);rows.append(item);
  return {sel,indices,q,hint,initial:sel.value};
 });
 const bar=document.createElement('div'),field=document.createElement('input'),label=textElement('label','VENC (cm/s)');
 const values=new Set(entries.map(e=>e.hint?.venc).filter(v=>Number(v)>0));
 field.id='assignVenc';field.type='number';field.min='0.01';field.max='10000';field.step='any';field.placeholder='Auto';
 field.value=vol?.venc??(values.size===1?[...values][0]:'');
 const initialVenc=field.value;
 label.htmlFor=field.id;label.append(field);
 const rebuild=textElement('button','Build 4D Flow');rebuild.id='rebuildFlow';rebuild.className='primary';
 bar.className='mapBar';bar.append(label,rebuild);
 const note=textElement('p','');note.className='mappingProblem';note.setAttribute('aria-live','polite');
 block.append(bar,note);body.append(block);
 const changed=()=>entries.some(e=>e.sel.value!==e.initial)||field.value!==initialVenc;
 const signOnly=()=>!rawOnly&&field.value===initialVenc&&entries.every(e=>roleId(e.sel.value)===roleId(e.initial));
 function validate(){
  const missing=[],duplicate=[];
  for(const [id,desc]of [[0,'Anatomy or PC-MRA'],[1,'R/L'],[2,'A/P'],[3,'H/F']]){
   const n=entries.filter(e=>roleId(e.sel.value)===id||(id===0&&e.sel.value==='4')).length;
   if(!n)missing.push(desc);if(n>1)duplicate.push(desc);
  }
  const msg=[];
  if(missing.length)msg.push('Missing '+missing.join(', ')+'.');
  if(duplicate.length)msg.push('Duplicate assignment for '+duplicate.join(', ')+'.');
  if(!field.validity.valid)msg.push('Enter a positive VENC in cm/s.');
  note.textContent=msg.join(' ');note.hidden=!msg.length;
  rebuild.disabled=!!msg.length||(!rawOnly&&!changed());
  rebuild.textContent=signOnly()?'Apply directions':'Build 4D Flow';
  body.classList.toggle('rolesChanged',changed());
 }
 block.oninput=validate;validate();
 const encode=(q,d)=>q.flowGain<0?revDir(d):d;
 rebuild.onclick=async()=>{
  if(rebuild.disabled||src!==source)return;
  const signed=entries.filter(e=>directions.includes(e.sel.value));
  if(signOnly()){
   for(const e of signed)s.dirs[e.q.flowChannel-1]=encode(e.q,e.sel.value);
   s.vectorMap=signedAxes(s.useLPS?['RL','AP','FH']:s.grid,s.dirs);
   s.velocityBasis=velocityMatrix();vol.verified=false;labelMetrics();resetSliceCache();flow3D.clear();libraryFor=null;
   $('modal').close();setMode(s.mode);return;
  }
  if(historyEdits.length&&!confirm('Rebuilding will discard the current annotations. Continue?'))return;
  const roles=Array(files.length).fill(-1);
  for(const e of entries)for(const i of e.indices)roles[i]=roleId(e.sel.value);
  const options={roles};
  if(field.value&&(!initialVenc||field.value!==initialVenc||entries.some(e=>roleId(e.sel.value)>0&&roleId(e.sel.value)<4&&!e.hint?.venc)))options.venc=+field.value;
  $('modal').close();$('cancelRead').hidden=false;busy('Rebuilding 4D Flow…');
  let error;
  try{
   const result=await readWithDicom2H5(files,options);
   if(src!==source)return;
   if(result.kind==='ready'){
    for(const q of result.series){
     const e=signed.find(e=>e.indices.includes(q.sources[0][0]));
     if(e&&q.flowChannel>0)result.h.phaseHint[q.flowChannel-1]=encode(q,e.sel.value);
    }
    installBrowserFlow(result,files);return;
   }
   error=result.text||'The selected series do not form a complete acquisition.';
  }catch(e){if(e.name!=='AbortError')error=e.message}
  finally{
   if(!cancelDicomRead){busy(null);$('cancelRead').hidden=true}
   if(error&&src===source){
    src.importReport.text=error;problem.textContent=error;problem.hidden=false;
    refreshOrientationStatus();$('modal').showModal();$('modal').scrollTop=0;
   }
  }
 };
}
