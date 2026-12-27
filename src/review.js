const anatomicalPlanes={
 tra:[[1,0,0],[0,1,0],['RL','AP','FH']],
 cor:[[1,0,0],[0,0,-1],['RL','HF','AP']],
 sag:[[0,1,0],[0,0,-1],['AP','HF','LR']]
};
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross3=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const clean3=v=>v.map(x=>Math.abs(x)<1e-9?0:Math.abs(Math.abs(x)-1)<1e-9?Math.sign(x):x);
function patientFrame(){
 if(s.useLPS&&vol.gridLPS)return vol.gridLPS;
 if(!goodDirs(s.grid))return null;
 return s.grid.map(d=>[0,1,2].map(j=>groupOf(d)===j?(directions.indexOf(d)%2?-1:1):0));
}
function reformatFrame(kind){
 const frame=patientFrame(),target=anatomicalPlanes[kind];
 if(!frame||!target)return null;
 const [right,down,labels]=target;
 const toImage=v=>clean3(frame.map(axis=>dot3(axis,v)));
 const axes=[toImage(right),toImage(down),toImage(cross3(right,down))];
 const pitch=[dx,dy,dz],width=[nx*dx,ny*dy,nz*dz];
 const span=(n,ext)=>ext.reduce((t,l,i)=>t+l*Math.abs(n[i]),0);
 const n=axes[2],size=width.map((v,i)=>(v-pitch[i])/2),half=span(n,size);
 const step=1/Math.hypot(...n.map((v,i)=>v/pitch[i]));
 return {kind,axes,labels,n,pitch,size,half,step,count:Math.max(1,Math.round(2*half/step)+1),width:span(axes[0],width),height:span(axes[1],width)};
}
const reformatting=()=>s.mode==='review'&&!!s.reformat;
const centerMM=()=>[(s.x-(nx-1)/2)*dx,(s.y-(ny-1)/2)*dy,(s.z-(nz-1)/2)*dz];
function reviewIndex(){
 if(!reformatting())return Math.round(s.z);
 const {n,half,count}=s.reformat;
 return half?clamp(Math.round((dot3(centerMM(),n)+half)*(count-1)/(2*half)),0,count-1):0;
}
function reviewStep(index){
 if(!reformatting()){s.z=clamp(index,0,nz-1);all();return}
 const {n,size,half,pitch,count}=s.reformat;
 const target=count===1?0:(clamp(index,0,count-1)/(count-1)*2-1)*half;
 const origin=centerMM();
 const at=m=>origin.map((v,i)=>clamp(v+m*n[i],-size[i],size[i]));
 const shift=target-dot3(origin,n);
 if(origin.every((v,i)=>Math.abs(v+shift*n[i])<=size[i])){
  [s.x,s.y,s.z]=at(shift).map((v,i)=>(v+size[i])/pitch[i]);all();return;
 }
 let lo=-1,hi=1;
 while(lo>-1e10&&dot3(at(lo),n)>target+1e-7)lo*=2;
 while(hi<1e10&&dot3(at(hi),n)<target-1e-7)hi*=2;
 for(let i=0;i<50;i++){
  const mid=(lo+hi)/2;
  if(dot3(at(mid),n)<target)lo=mid;else hi=mid;
 }
 [s.x,s.y,s.z]=at((lo+hi)/2).map((v,i)=>clamp((v+size[i])/pitch[i],0,2*size[i]/pitch[i]));
 all();
}
function updateReviewControls(){
 const ok=!!patientFrame();
 if(!ok)s.reformat=null;
 else if(s.reformat)s.reformat=reformatFrame(s.reformat.kind);
 for(const b of list('#viewPlane button')){
  b.disabled=b.dataset.plane!=='native'&&!ok;
  b.setAttribute('aria-pressed',b.dataset.plane===(s.reformat?.kind||'native'));
  b.title=b.disabled?'Assign the image axes in Orientation first.':b.getAttribute('aria-label');
 }
}
function setReviewPlane(kind){
 if(!hasFlow||s.mode!=='review')return;
 stop();cancelDraft();
 const plane=reformatFrame(kind);
 if(!plane&&kind!=='native')return toast('Set image axes in Orientation first.');
 s.reformat=plane;s.phaseRequest=null;s.newReviewPlane=true;
 if(!plane)s.z=Math.round(s.z);
 s.zoom=1;s.panU=s.panV=0;
 resetSliceCache();updateReviewControls();all();
}
$('viewPlane').onclick=e=>{
 const b=e.target.closest('button');
 if(b)setReviewPlane(b.dataset.plane);
};
function enterPlane(mode){
 if(mode==='review'){
  updateReviewControls();
  if(!s.reformat)s.z=clamp(Math.round(s.z),0,nz-1);
 }
 if(mode==='measure'&&s.newReviewPlane){
  s.newReviewPlane=false;
  if(s.reformat){
   const [u,v]=s.reformat.axes;
   plane3D.orient([s.x,s.y,s.z],u,cross3(u,v));
  }else plane3D.tilt(0,0,true);
 }
}
