function autoLines(first=false){
 if(!hasFlow||!N)return;
 const hist=new Uint32Array(256),hop=Math.max(1,Math.floor(N*nt/500000));
 const pctl=(counts,f)=>{let n=counts.reduce((a,b)=>a+b,0)*f;if(!n)return 0;for(let i=0;i<counts.length;i++)if((n-=counts[i])<=0)return i;return counts.length-1};
 for(let j=0;j<N*nt;j+=hop)if(D[4*j]>1)hist[D[4*j]]++;
 const high=pctl(hist,.95)||150;
 const threshold=clamp(Math.round(high*.26/255*200)/200,.025,.18);
 const cut=255*threshold,venc=vol.venc;
 const step=Math.max(1,Math.floor(N/28000)),scores=[],speedHist=new Uint32Array(301);
 for(let t=0;t<nt;t++){
  let score=0;
  for(let n=t*N*4,end=n+N*4;n<end;n+=4*step){
   const m=D[n];if(m<cut)continue;
   const x=D[n+1]-128,y=D[n+2]-128,z=D[n+3]-128;
   const speed=Math.sqrt(x*x+y*y+z*z)*sc;
   speedHist[Math.min(300,Math.round(speed*150/venc))]++;
   if(speed>venc*.23)score+=m*Math.min(1,speed/venc);
  }
  scores.push(score);
 }
 const peak=scores.indexOf(Math.max(...scores));
 if(first&&peak>=0&&scores[peak]>0)T=peak;
 const hi=pctl(speedHist,.998)*venc/150;
 const limit=clamp(Math.round(clamp(.32*hi,.065*venc,.165*venc)),1,100);
 const z=Math.round(s.z),bottom=s.slab?Math.max(0,z-s.slab):0,top=s.slab?Math.min(nz-1,z+s.slab):nz-1;
 const occupancy=new Uint8Array(nx*ny);
 const min2=(limit/sc)**2;
 let flowPixels=0;
 for(let j=bottom;j<=top;j++){
  for(let i=0,p=4*(T*N+nx*ny*j);i<occupancy.length;i++,p+=4){
   if(occupancy[i]||D[p]<cut)continue;
   const x=D[p+1]-128,y=D[p+2]-128,w=D[p+3]-128;
   if(x*x+y*y+w*w>=min2){occupancy[i]=1;flowPixels++}
  }
 }
 const view=$('projectBox'),height=Math.max(view.clientHeight,220),width=Math.max(190,Math.round($("layout").clientWidth*.39));
 const fraction=flowPixels/occupancy.length;
 const density=Math.sqrt(Math.min(.45,fraction)*height*width);
 const lineCount=clamp(5*Math.round(density*.69/5),25,360);
 const planeCount=clamp(Math.round(lineCount*.235),12,110);
 const pitch=Math.min(dx,dy,dz);
 const length=clamp(Math.round(Math.max(nx*dx,ny*dy,nz*dz)*.85/5)*5,35,330);
 const ceiling=clamp(Math.round(Math.min(venc,Math.max(venc*.75,hi*1.30))/5)*5,10,500);
 Object.assign(s,{lineCount,planeCount,lineMin:limit,planeMin:Math.max(1,Math.round(limit*.7)),
  lineMag:threshold,planeMagMin:threshold,lineLength:length,planeLength:clamp(Math.round(length*.25),10,180),
  lineStep:clamp(Math.round(pitch*20)/20,.25,3),lineMax:ceiling,planeMax:clamp(ceiling,5,300),
  lineSeed:'volume',lineAuto:true});
 flow3D.clear();
}
function lineReadout(){
 const button=$('lineAuto');if(!button)return;
 button.setAttribute('aria-pressed',!!s.lineAuto);
 for(const [key,n,on] of [['lineCount',s.visible3D,hasLines()],['planeCount',planeLines.count(),s.lines2d]]){
  const output=$('read-'+key);
  if(output)output.textContent=on?(n||0)+' / '+s[key]:s[key]+' target';
 }
}
function lineControls(sheet){
 const box=document.createElement('section');box.className='lineControls';
 const head=document.createElement('div');head.className='lineHeading';head.textContent='Streamlines';
 const btn=textElement('button','Auto');btn.id='lineAuto';btn.title='Estimate density and thresholds for the current scan and view';head.append(btn);box.append(head);sheet.append(box);
 btn.onclick=()=>{autoLines();all();renderControls();sheet.scrollTop=0};
 for(const [key,name]of [['lineCount','3D target'],['planeCount','2D target']]){
  const label=textElement('label',name),output=document.createElement('output'),input=document.createElement('input');
  input.type='range';input.min=1;input.max=500;input.step=1;input.id='opt-'+key;input.setAttribute('aria-label',name);
  output.id='read-'+key;output.title='Visible / target';label.htmlFor=input.id;label.append(output);box.append(label,input);
  track(input.id,s[key]);
  input.oninput=()=>{s[key]=Number(input.value);s.lineAuto=false;track(input.id,s[key]);lineReadout();
   if(key==='lineCount'){if(!hasLines())s.render3d=$('renderType').value+'Lines';project()}
   else{if(!s.lines2d)planeLines.toggle2D();else sliceRender()}
  };
 }
 sheet.oninput=e=>{if(e.target.matches('input[type=range]')&&/^opt-(line|plane)/.test(e.target.id)){s.lineAuto=false;lineReadout()}};
 lineReadout();
}
