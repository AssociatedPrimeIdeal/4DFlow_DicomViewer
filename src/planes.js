const sliceImages=new Map();
let sliceBytes=0;
function resetSliceCache(){sliceImages.clear();nativeTextures.clear();sliceBytes=0}
function colorAt(t,stops){
 const n=stops.length-1,v=clamp(t,0,1)*n,a=Math.min(n-1,v|0);
 return stops[a].map((x,j)=>mix(x,stops[a+1][j],v-a));
}
function getPalette(name){
 if(name==='signed')return [[38,112,255],[31,53,90],[7,7,8],[168,53,26],[255,198,84]];
 return lineStops(name).map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
}
const planeImages={mra:'PC-MRA',speed:'Speed',through:'Through-plane',mag:'Magnitude',ap:'Phase AP',hf:'Phase HF',rl:'Phase RL'};
const planeDescriptions={
 mra:'PC-MRA at the selected phase',mag:'Acquired magnitude',speed:'Speed · magnitude of the 3D velocity vector',
 through:'Through-plane velocity · positive along the plane normal',
 ap:'Anterior → posterior · positive toward P',hf:'Head → feet · positive toward F',rl:'Right → left · positive toward L'
};
function imageUnavailable(name){
 if(name==='mag'&&vol.pcMRA)return 'Only processed PC-MRA is available in this study.';
 if(name==='through'&&!s.vectorMap)return 'Assign the image axes and velocity directions in Orientation.';
 if(['ap','hf','rl'].includes(name)&&!goodDirs(s.dirs))return 'Assign the velocity directions in Orientation.';
 return '';
}
function planeImage(i){
 const valid=name=>Object.hasOwn(planeImages,name)&&!imageUnavailable(name);
 const left=valid(s.planeImage)?s.planeImage:s.planeReference==='mra'?'speed':'mra';
 if(!i)return left;
 if(valid(s.planeReference)&&s.planeReference!==left)return s.planeReference;
 if(vol.verified&&valid('through')&&left!=='through')return 'through';
 return left==='speed'?'mra':'speed';
}
function componentWeights(image,i,n){
 if(image==='through')return normalWeights(n).map(v=>v*s.sign);
 const position=['rl','ap','hf'].indexOf(image);
 const axis=image==='phase'?displaySign(i)*phaseOrder(i):signedAxes(['RL','AP','HF'],s.dirs)?.[position];
 if(!axis)return null;
 const sign=Math.sign(axis);
 return [1,2,3].map(j=>Math.abs(axis)===j?sign:0);
}
function velocityValue(w,x,y,z){
 return w?w[0]*x+w[1]*y+w[2]*z:Math.sqrt(x*x+y*y+z*z);
}
function usesIntensityWindow(i){
 if(!measuring())return i===0&&!s.speed;
 const image=planeImage(i);
 return image==='mra'||image==='mag';
}
function planeSelector(heading,i,image){
 let picker=heading.firstElementChild;
 const state=[!!vol.pcMRA,!!s.vectorMap,goodDirs(s.dirs)].join();
 if(!picker||picker.dataset.options!==state){
  picker=document.createElement('select');
  picker.dataset.options=state;
  picker.id=i?'planeReference':'planeImage';
  picker.setAttribute('aria-label',i?'Second measurement image':'First measurement image');
  for(const [value,label]of Object.entries(planeImages)){
   const reason=imageUnavailable(value),option=new Option(label,value);
   option.disabled=!!reason;option.title=reason||planeDescriptions[value];picker.add(option);
  }
  picker.onchange=()=>{
   const keys=['planeImage','planeReference'];
   if(picker.value===planeImage(1-i))s[keys[1-i]]=planeImage(i);
   s[keys[i]]=picker.value;
   picker.blur();sliceRender();
  };
  heading.replaceChildren(picker);
 }
 if(picker.value!==image)picker.value=image;
 picker.title=planeDescriptions[image];
}
function sliceTexture(i,mag,speed,f,B,mra,image,weights){
 const {w,h,k,mx,my,fx,fy,c,d}=f;
 const native=(measuring()?!s.a&&!s.b&&!s.roll:!reformatting())&&Number.isInteger(s.z);
 const map=speed?'turbo':s.phaseMap;
 const key=[T,s.vlevel,B,s.z,s.roll||0,image,weights,s.mode,s.sourcePhase,s.mwin,s.mlevel,s.vwin,map,s.weight,s.sign,s.vectorMap,...native?[]:[w,h,k,mx,my,s.x,s.y,c,d,fx,fy,s.a,s.b]].join(':');
 const cached=sliceImages.get(key);
 if(cached){sliceImages.delete(key);sliceImages.set(key,cached);return cached}
 const off=document.createElement('canvas'),iw=off.width=native?nx:Math.min(w,550),ih=off.height=native?ny:Math.min(h,550);
 const ctx=off.getContext('2d'),data=ctx.createImageData(iw,ih),rgb=data.data,buf=new Uint32Array(rgb.buffer);
 const q=[0,0,0,0];
 const lut=new Uint32Array(1024);
 if(!mag){
  const colors=getPalette(map);
  for(let i=0;i<1024;i++){
   const [r,g,b]=colorAt(i/1023,colors);
   lut[i]=(Math.round(r)|(Math.round(g)<<8)|(Math.round(b)<<16)|0xff000000)>>>0;
  }
 }
 const lookup=new Uint32Array(256);
 const windowRef=mag&&!mra&&nativePixels&&source?.series?.[0]?.windows?.[T*nz+Math.round(s.z)];
 const mwidth=windowRef?s.mwin*windowRef[0]/vol.magMax:s.mwin;
 const mlevel=windowRef?(windowRef[1]+(s.mlevel-.5)*windowRef[0])/vol.magMax:s.mlevel;
 if(mag)for(let a=0;a<256;a++){
  const v=clamp(Math.round((a-255*mlevel)/mwidth+127.5),0,255);lookup[a]=(v*65793)|0xff000000;
 }
 const start=4*(T*N+nx*ny*s.z);
 const velocityPixel=v=>lut[clamp(Math.round(((speed?0:.5)+(v-s.vlevel)/s.vwin*(speed?1:.5))*1023),0,1023)];
 const mraGain=mra?255/(vol.mraTop||255*Math.sqrt(vol.venc)):0;
 const mraPixel=(m,x,y,z)=>lookup[clamp(Math.round(m*mraGain*Math.sqrt(Math.sqrt(x*x+y*y+z*z))),0,255)];
 if(native&&mra){
  const src=nativePixels||D,zero=nativePixels?0:128;
  const gain=nativePixels?255*Math.sqrt(vol.velocityScale??.1)/vol.magMax:Math.sqrt(sc);
  for(let a=0,b=start;a<nx*ny;a++,b+=4)buf[a]=mraPixel(src[b]*gain,src[b+1]-zero,src[b+2]-zero,src[b+3]-zero);
 }else if(native){
  const src=nativePixels||D,zero=nativePixels?0:128,scale=nativePixels?vol.velocityScale??.1:sc;
  for(let a=0,b=start;a<nx*ny;a++,b+=4){
   if(mag)buf[a]=lookup[D[b]];
   else{
    buf[a]=velocityPixel(scale*velocityValue(weights,src[b+1]-zero,src[b+2]-zero,src[b+3]-zero));
    if(s.weight)rgb[4*a+3]=Math.min(255,D[b]*s.weight);
   }
  }
 }else for(let y=0;y<ih;y++)for(let x=0;x<iw;x++){
  const a=((x+.5)*w/iw-mx)/k,b=((y+.5)*h/ih-my)/k,u=fx*(a*c+b*d),v=fy*(-a*d+b*c);
  if(!interp(T,s.x+(u*B[0][0]+v*B[1][0])/dx,s.y+(u*B[0][1]+v*B[1][1])/dy,s.z+(u*B[0][2]+v*B[1][2])/dz,q))continue;
  const p=x+y*iw;
  if(mra)buf[p]=mraPixel(q[0],q[1],q[2],q[3]);
  else if(mag)buf[p]=lookup[clamp(Math.round(q[0]),0,255)];
  else{
   buf[p]=velocityPixel(velocityValue(weights,q[1],q[2],q[3]));
   if(s.weight)rgb[p*4+3]=Math.min(255,q[0]*s.weight);
  }
 }
 ctx.putImageData(data,0,0);
 const result={off,bytes:iw*ih*4,native};sliceImages.set(key,result);sliceBytes+=result.bytes;
 while(sliceImages.size>180||sliceBytes>48*1024*1024){
  const id=sliceImages.keys().next().value,v=sliceImages.get(id);sliceImages.delete(id);sliceBytes-=v.bytes;if(v!==result)v.off.width=0;
 }
 return result;
}
function sliceRender(){
 const B=basis(),normal=B[2],review=s.mode==='review';
 const au=(s.x-(nx-1)*.5)*dx*B[0][0]+(s.y-(ny-1)*.5)*dy*B[0][1]+(s.z-(nz-1)*.5)*dz*B[0][2];
 const av=(s.x-(nx-1)*.5)*dx*B[1][0]+(s.y-(ny-1)*.5)*dy*B[1][1]+(s.z-(nz-1)*.5)*dz*B[1][2];
 const values=[0,0,0,0],inVolume=interp(T,s.x,s.y,s.z,values);
 if(review&&s.sourcePhase)queueMicrotask(queueSourceFrames);
 if(!review)$('reverse').hidden=!s.vectorMap;
 const speed=Math.hypot(...values.slice(1));
 const maxIndex=review?4:2;
 for(let i=0;i<maxIndex;i++){
  const canvas=canvasList[i],ctx=prepare(canvas);if(!ctx)continue;
  const {w,h,g}=ctx,image=review?i?'phase':s.speed?'speed':vol.pcMRA?'mra':'mag':planeImage(i);
  const mra=image==='mra',mag=mra||image==='mag',isSpeed=image==='speed';
  const img=review&&!isSpeed&&sourceFrame(i);
  let title=planeImages[image]||phaseTitle(i);
  if(review&&mag&&nativePixels&&source?.kind==='dicom')title+=' · '+source.series[0].number;
  const synth=mra&&!vol.pcMRA;
  const intensity=values[0]*(nativePixels?vol.magMax/255:1)*(synth?Math.sqrt(speed):1);
  const weights=mag||isSpeed?null:componentWeights(image,i,normal);
  const value=img?originalSample(img,i):mag?intensity:velocityValue(weights,values[1],values[2],values[3]);
  const pane=$('v'+i),heading=pane.querySelector('h2');
  if(review)heading.textContent=title;else planeSelector(heading,i,image);
  canvas.setAttribute('aria-label',title);
  const prefix=!review&&weights&&!vol.verified?'Preview · ':review&&s.sourcePhase&&!img&&!isSpeed?(reformatting()||!Number.isInteger(s.z)?'Reformat · ':'Preview · '):'';
  const read=mag?Number(value.toPrecision(4))+' a.u.':(value>0&&!isSpeed?'+':'')+value.toFixed(1)+' cm/s';
  pane.querySelector('small').textContent=!inVolume?'—':prefix+read;
  heading.title=!review?planeDescriptions[image]:mra?synth?'Magnitude × √speed at this phase':'Original PC-MRA signal':img?'Original DICOM window and phase polarity':title;
  const swap=s.rotation%180!==0;
  const rw=s.reformat?.width||nx*dx,rh=s.reformat?.height||ny*dy;
  const k=(review?Math.min(w/(swap?rh:rw),h/(swap?rw:rh)):plane2D.mainScale(w,h,B))*s.zoom;
  const f=geom(w,h,k,au,av,B,s);screens[i]=f;
  const texture=img?sourceTexture(i,img,mag):sliceTexture(i,mag,isSpeed,f,B,synth,image,weights);
  g.imageSmoothingEnabled=true;
  if(texture.native){
    const [cx,cy]=f.xy(-au,-av);g.save();g.translate(cx,cy);g.rotate(rad(s.rotation));g.scale(f.fx,f.fy);
    g.drawImage(texture.off,-nx*dx*k/2,-ny*dy*k/2,nx*dx*k,ny*dy*k);g.restore();
  }else g.drawImage(texture.off,0,0,w,h);
  planeLines.draw(g,f,i,mag);
  if(review||!s.a&&!s.b&&!s.roll)axisMarkers(g,f,review&&s.reformat?s.reformat.labels:s.grid);
  overlays(g,f);
  if(mag){
   const unit=[.1,.2,.5,1,2,5,10,20,50,100,200].filter(mm=>mm*k<Math.min(w*.28,78)).pop()||.1;
   const y=h-16;line(g,14,y,14+unit*k,y,'#c6c6c9');line(g,14,y-3,14,y+3,'#aab9cb');line(g,14+unit*k,y-3,14+unit*k,y+3,'#aab9cb');
   label(g,unit+' mm',20+unit*k,y);
  }else{
   const L=Math.min(w*.4,138),x=(w-L)/2,y=h-16,gr=g.createLinearGradient(x,0,x+L,0);
   const stops=getPalette(isSpeed?'turbo':s.phaseMap);
   stops.forEach((rgb,j)=>gr.addColorStop(j/(stops.length-1),'rgb('+rgb.join(',')+')'));
   g.fillStyle=gr;g.fillRect(x,y-2,L,5);g.font='11px system-ui';
   const val=v=>(v>0?'+':'')+Math.round(v);
   label(g,isSpeed?String(Math.round(s.vlevel)):val(texture.low??s.vlevel-s.vwin),x-6,y,'#d4d4d7','right');label(g,isSpeed?Math.round(s.vlevel+s.vwin):val(texture.high??s.vlevel+s.vwin),x+L+6,y,'#d4d4d7');
  }
 }
 plane2D.draw();
 if(review){
  $('pixel').textContent='XYZ   '+[s.x,s.y,s.z].map(a=>a.toFixed(1)).join(' / ');
  $('vector').textContent='|v|  '+speed.toFixed(1)+' cm/s';
  $('speed').textContent=s.speed?vol.pcMRA?'PC-MRA':'Magnitude':'Show speed';
 }
}
function stepTime(t){return vol.invalidTimes?null:Array.isArray(vol.times)&&vol.times.length===nt?vol.times[t]:vol.rr?t*vol.rr/nt:null}
function timeText(t,digits=0){const ms=stepTime(t);return ms!==null?(vol.times?'':'≈')+ms.toFixed(digits)+' ms':'Frame '+(t+1)}
function phaseFraction(i){
 const times=vol.times;
 if(!vol.invalidTimes&&times?.length===nt&&nt>1&&times[nt-1]>times[0])return (times[i]-times[0])/(times[nt-1]-times[0]);
 return i/Math.max(1,nt-1);
}
function chooseChartPhase(x){
 const position=clamp((x-43)/Math.max(1,$('chart').clientWidth-57),0,1);
 let best=0;
 for(let j=1;j<nt;j++)if(Math.abs(phaseFraction(j)-position)<Math.abs(phaseFraction(best)-position))best=j;
 stepTo(best);
}
function updateMetrics(cur){
 const f=flowStats,fmt=v=>Number.isFinite(v)?(Math.abs(v)<.05?0:v).toFixed(1):'—';
 $('flowRead').textContent=fmt(cur);
 $('netFlow').textContent=(f.estimated&&f.net!=null?'≈':'')+fmt(f.net);
 $('peakFlow').textContent=fmt(f.peakFlow);
 $('peakVelocity').textContent=fmt(f.peakVelocity);
 const reason=!f.mapped?'Set image and velocity directions in Orientation.':!f.count?'Trace the vessel to measure flow.':
  f.partial?'Missing or invalid contours. Peaks cover the available phases only.':nt===1?'A single phase cannot define a cycle.':
  !f.rr?'No RR interval.':!f.timing?'Check phase times and RR interval.':
  (f.estimated?'Estimated from uniform phase spacing':'Recorded phase times')+' with supplied RR of '+f.rr.toFixed(1)+' ms.';
 $('netMetric').title='Signed volume per cardiac cycle. '+reason;
 $('flowStatus').textContent=[f.preview?'Preview':'',f.partial?'Partial':''].filter(Boolean).join(' · ');
 $('flowMeta').title=(f.preview?'Check geometry, units and polarity in Orientation. ':'')+reason;
}
function chartRender(){
 if(!measuring())return;
 const ctx=prepare($('chart'));if(!ctx)return;
 const {g,w,h}=ctx,roi=activeROI();
 $('roiArea').textContent=roi?(area(roi)*.01).toFixed(2)+' cm²':'No contour';
 $('csv').disabled=!curve;
 $('shapeText').textContent=roi?.type==='circle'?'Circle':'Contour';
 $('shape').hidden=roi?.type!=='circle';
 const cur=curve?.[T];updateMetrics(cur);
 $('startRoi').hidden=flowStats.hasContour||!flowStats.mapped;
 if(!curve){
  const message=!flowStats.mapped?'Set directions in Orientation.':flowStats.hasContour?'Check the contour and image bounds.':'';
  if(message)label(g,message,w/2,h/2,'#69696e','center');
  return;
 }
 const left=43,right=w-14,base=h-25,top=13;
 const low=Math.min(0,...curve),high=Math.max(0,...curve),delta=high-low||1;
 const step=10**Math.floor(Math.log10(delta/3)),tick=[1,2,2.5,5,10].find(q=>q*step>=delta/3)*step;
 const min=Math.min(-delta*.055,low-.04*delta),max=Math.max(delta*.06,high+.04*delta);
 const X=t=>mix(left,right,phaseFraction(t)),Y=v=>mix(base,top,(v-min)/(max-min));
 g.font='11px Consolas,monospace';
 for(let y=Math.ceil(min/tick)*tick,j=0;y<=max&&j<9;y+=tick,j++){
  const py=Y(y);line(g,left,py,right,py,Math.abs(y)<1e-6?'#cccdd2':'#e7e7e9',1,Math.abs(y)<1e-6?[]:[3,4]);
  label(g,String(+y.toFixed(2)),left-9,py,'#737378','right');
 }
 const num=Math.min(nt-1,w>500?6:3);
 for(let j=0;j<=num;j++){
  const t=Math.round((nt-1)*j/(num||1));
  label(g,stepTime(t)!==null?Math.round(stepTime(t))+(j===num?' ms':''):String(t+1),X(t),h-9,'#737378',j===num?'right':j===0?'left':'center');
 }
 const grad=g.createLinearGradient(0,top,0,base);grad.addColorStop(0,'#fd782e46');grad.addColorStop(1,'#ff985300');
 let j=0;
 while(j<nt){
  if(curve[j]==null){j++;continue}
  const start=j;while(j<nt&&curve[j]!=null)j++;
  g.beginPath();g.moveTo(X(start),Y(0));for(let i=start;i<j;i++)g.lineTo(X(i),Y(curve[i]));g.lineTo(X(j-1),Y(0));g.closePath();g.fillStyle=grad;g.fill();
  g.beginPath();for(let i=start;i<j;i++)i===start?g.moveTo(X(i),Y(curve[i])):g.lineTo(X(i),Y(curve[i]));
  g.strokeStyle=ink;g.lineWidth=2;g.lineJoin='round';g.stroke();
 }
 if(nt<=70){g.fillStyle=ink;curve.forEach((q,i)=>{if(q===null)return;g.beginPath();g.arc(X(i),Y(q),2,0,tau);g.fill()})}
 line(g,X(T),6,X(T),base+1,'#2228',1,[3,3]);
 if(cur!=null){g.beginPath();g.arc(X(T),Y(cur),5,0,tau);g.fillStyle=ink;g.fill();g.strokeStyle='white';g.lineWidth=2;g.stroke()}
}
function frame(){
 if(rawMode()){paintRaw();paintMpr();return}
 $('time').max=nt-1;track('time',T);$('frame').textContent=(T+1)+' / '+nt;
 $('ms').textContent=timeText(T);$('play').disabled=nt<=1;
 project();sliceRender();chartRender();histButtons();
 if(!$('inspector').hidden&&linkedFrames()&&!playing)refreshTags();
}
function all(){
 histButtons();
 if(rawMode()){paintRaw();paintMpr();return}
 if(!vol)return;
 $('normal').textContent=(s.sign===1?'+':'−')+(s.a||s.b?'n':'Z');
 $('tiltLabel').textContent=s.a||s.b?(+s.a.toFixed(1))+'° / '+(+s.b.toFixed(1))+'°':'Plane';
 const layer=$('layer');
 if(measuring()){
  const v=plane3D.range();
  layer.min=v.min;layer.max=v.max;layer.step='any';layer.setAttribute('aria-label','Plane offset in millimeters');
  $('locTitle').textContent='Offset';$('zRead').textContent=v.value.toFixed(1)+' mm';track('layer',v.value);
 }else{
  layer.min=0;const total=s.reformat?.count||nz,index=reviewIndex();layer.max=total-1;layer.step=1;layer.setAttribute('aria-label','Slice');
  $('locTitle').textContent='Slice';$('zRead').textContent=(index+1)+' / '+total;track('layer',index);
 }
 if(measuring())curve=flux();frame();
}
