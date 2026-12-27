const angioRenderer=(()=>{
 const hot=['#060607','#72452d','#a85530','#d67a38','#ffad4c','#ffd88b','#fffdf6'];
 const gray=['#060606','#393939','#606060','#808080','#a0a0a0','#cccccc','#ffffff'];
 let current;
 function stops(mono){return (mono?gray:hot).slice()}
 function palette(mono,map){
  const table=new Uint32Array(4096),bytes=new Uint8ClampedArray(table.buffer);
  const colors=angioStops(mono,map).map(v=>[1,3,5].map(i=>parseInt(v.slice(i,i+2),16)));
  for(let i=1;i<table.length;i++){
   const u=(colors.length-1)*i/4095,k=Math.min(colors.length-2,u|0);
   for(let c=0;c<3;c++)bytes[i*4+c]=mix(colors[k][c],colors[k+1][c],u-k);
   bytes[i*4+3]=Math.min(255,3*i);
  }
  return table;
 }

 function windowTop(hist,step){
  let total=0;
  for(let i=1;i<hist.length;i++)total+=hist[i];
  for(let i=hist.length-1,n=0;i>0;i--){
   n+=hist[i];
   if(n>total*.0001)return i*step;
  }
  return 1;
 }
 function prepare(){
  current=null;

  const compact=N>2500000,side=compact?160:208;
  const X=Math.min(side,nx),Y=Math.min(side,ny),Z=Math.min(256,nz);
  const input=D;
  const ix=Int32Array.from({length:nx},(_,i)=>Math.floor((i+.5)*X/nx));
  const iy=Int32Array.from({length:ny},(_,i)=>Math.floor((i+.5)*Y/ny));
  const iz=Int32Array.from({length:nz},(_,i)=>Math.floor((i+.5)*Z/nz));
  const mean=new Float32Array(X*Y*Z),meanMag=new Uint8Array(mean.length);
  const cineHist=new Uint32Array(4096),avgHist=new Uint32Array(4096);

  const slots=mean.length*nt;
  const cine=compact&&slots<=32*1024*1024?new Uint16Array(slots):null;
  const step=vol.pcMRA?255/4095:255*Math.sqrt(128*Math.sqrt(3)*sc)/4095;

  const mag=new Float32Array(3*128*128+1);
  for(let i=0;i<mag.length;i++)mag[i]=vol.pcMRA?1:Math.sqrt(sc*Math.sqrt(i));

  const plane=nx*ny,avg=new Float32Array(plane),magSum=new Uint32Array(plane),inv=1/step;
  for(let z=0;z<nz;z++){
   avg.fill(0);magSum.fill(0);
   for(let t=0;t<nt;t++){
    let p=4*(t*N+z*plane);
    for(let y=0,i=0;y<ny;y++){
     const base=t*mean.length+(iz[z]*Y+iy[y])*X;
     for(let x=0;x<nx;x++,i++,p+=4){
      const m=input[p];if(!m)continue;
      magSum[i]+=m;
      const vx=input[p+1]-128,vy=input[p+2]-128,vz=input[p+3]-128;
      const v=m*mag[vx*vx+vy*vy+vz*vz];
      avg[i]+=v;
      const b=v*inv;
      if(v>0)cineHist[Math.max(1,(b+.5)|0)]++;
      if(cine){
       const loc=base+ix[x],u=(b*16+.5)|0;
       if(u>cine[loc])cine[loc]=u;
      }
     }
    }
   }
   for(let y=0,i=0;y<ny;y++){
    const a=(iz[z]*Y+iy[y])*X;
    for(let x=0;x<nx;x++,i++){
     const v=avg[i]/nt,j=a+ix[x];
     if(v>0)avgHist[Math.max(1,Math.round(v/step))]++;
     if(v>mean[j])mean[j]=v;
     const vm=magSum[i]/nt;
     if(vm>meanMag[j])meanMag[j]=Math.round(vm);
    }
   }
  }
  current={X,Y,Z,ix,iy,iz,mag,mean,meanMag,cine,signal:new Float32Array(mean.length),
   luts:new Map(),cineTop:windowTop(cineHist,cine?16:step),
   meanTop:windowTop(avgHist,step),view:null};
  vol.mraTop=current.cineTop*(cine?step/16:1);
 }
 function orient(parent,aboutY){

  const {X,ix,iy,iz,mag,mean,signal,cine}=parent,input=D;
  const Y=aboutY?parent.Z:parent.Y,Z=aboutY?parent.Y:parent.Z;
  const span=aboutY?nz*dz:ny*dy,width=Math.hypot(nx*dx,span);
  const sx=nx*dx/X,sy=span/Y;
  const large=mean.length>1500000;
  const w=clamp(Math.ceil(width/Math.min(sx,sy)*4),160,large?344:640);
  const h=clamp(4*Z,96,large?416:768);
  const first=new Uint16Array(X*Y),end=new Uint16Array(X*Y);
  const field={data:signal,first,end};

  let lastT=-2;
  function volume(t,magnitude){
   const slab=aboutY&&s.slab;
   const low=slab?Math.max(0,Math.round(s.z)-s.slab):0;
   const high=slab?Math.min(nz,Math.round(s.z)+s.slab+1):nz;
   const key=[t,magnitude,low,high].join('|');
   if(lastT===key)return field;
   if(!magnitude&&cine&&t>=0){

    const u=aboutY?X*parent.Y:X,v=aboutY?-X:X*parent.Y;
    const offset=t*mean.length+(aboutY?X*(Z-1):0);
    if(slab){signal.fill(0);first.fill(Z);end.fill(0)}
    const a=Math.floor(low*Y/nz),b=Math.ceil(high*Y/nz);
    for(let j=a,o=a*X;j<b;j++)for(let i=0;i<X;i++,o++){
     const base=offset+j*u+i,write=o*Z;
     let lo=Z,hi=0;
     for(let k=0;k<Z;k++){
      const q=cine[base+k*v];
      signal[write+k]=q;
      if(q){if(k<lo)lo=k;hi=k+1}
     }
     first[o]=lo;end[o]=hi;
    }
    lastT=key;
    return field;
   }
   signal.fill(0);first.fill(Z);end.fill(0);
   const averaged=t===-1,meanSource=magnitude?parent.meanMag:mean;
   const sx=averaged?X:nx,sy=averaged?parent.Y:ny,sz=averaged?parent.Z:nz;
   let p=averaged?0:4*t*N;
   const a=Math.floor(low*sz/nz),b=Math.ceil(high*sz/nz);
   p+=a*sx*sy*(averaged?1:4);
   for(let z=a;z<b;z++)for(let y=0;y<sy;y++){
    const zz=averaged?z:iz[z],yy=averaged?y:iy[y];
    const a=X*(aboutY?zz:yy),row=aboutY?Z-1-yy:zz;
    for(let x=0;x<sx;x++){
     let v;
     if(averaged)v=meanSource[p++];
     else{
      const m=input[p];p+=4;if(!m)continue;
      const vx=input[p-3]-128,vy=input[p-2]-128,vz=input[p-1]-128;
      v=magnitude?m:m*mag[vx*vx+vy*vy+vz*vz];
     }
     const i=a+(averaged?x:ix[x]),index=i*Z+row;
     if(v>signal[index]){
      signal[index]=v;
      if(row<first[i])first[i]=row;
      if(row>=end[i])end[i]=row+1;
     }
    }
   }
   lastT=key;
   return field;
  }
  const off=document.createElement('canvas');off.width=w;off.height=h;
  const ctx=off.getContext('2d'),img=ctx.createImageData(w,h);
  return {aboutY,width,X,Y,Z,sx,sy,w,h,volume,off,ctx,img,
   pixels:new Uint32Array(img.data.buffer),luts:parent.luts,
   cineTop:parent.cineTop,meanTop:parent.meanTop,
   cache:new Map(),limit:Math.max(1,Math.min(nt+1,Math.floor(40*1024*1024/(2*w*h)))),
   projected:new Float32Array(w*Z),filtered:new Float32Array(w*Z)};
 }

 function sweep(buf,volume,w,nz,width,n,m,a,b,stride,line){
  const {data,first,end:limit}=volume;
  if(Math.abs(a)<1e-10*width)return;
  const step=width/(a*w),center=(n-1)/2;
  for(let j=0;j<m;j++){
   const mid=((j-(m-1)/2)*b/width+.5)*w-.5;
   const start=Math.max(0,Math.ceil(mid-.5*n/Math.abs(step)));
   const end=Math.min(w-1,Math.floor(mid+.5*n/Math.abs(step)));
   const base=j*line;
   for(let col=start;col<=end;col++){
    const u=clamp((col-mid)*step+center,0,n-1),i=u|0,k=u-i;
    const p=base+i*stride,q=i+1<n?stride:0;

    const low=Math.min(first[p],first[p+q]),high=Math.max(limit[p],limit[p+q]);
    const l=p*nz,r=(p+q)*nz,o=col*nz;
    for(let z=low;z<high;z++){
     const v=data[l+z]+k*(data[r+z]-data[l+z]);
     if(v>buf[o+z])buf[o+z]=v;
    }
   }
  }
 }

 function tiltedMIP(g,field,top,cam){
  const {X,Y,Z,sx,sy,w,h,width,aboutY}=g,vertical=aboutY?ny*dy:nz*dz;
  const {height,C,S,E,F}=cam,spacing=[sx,sy,vertical/Z],size=[X,Y,Z],stride=[Z,X*Z,1];
  const U=[C,S,0],V=[-S*E,C*E,-F],W=[-S*F,C*F,E];
  const lo=[0,0,0],hi=[X-1,Y-1,Z-1];
  if(aboutY&&s.slab){
   lo[1]=Math.floor(Math.max(0,Math.round(s.z)-s.slab)*Y/nz);
   hi[1]=Math.ceil(Math.min(nz,Math.round(s.z)+s.slab+1)*Y/nz)-1;
  }
  let major=0;
  for(let i=0;i<3;i++){
   U[i]/=spacing[i];V[i]/=spacing[i];W[i]/=spacing[i];
   if(Math.abs(W[i])>Math.abs(W[major]))major=i;
  }
  const a=(major+1)%3,b=(major+2)%3,da=W[a]/W[major],db=W[b]/W[major];
  const ax=U[a]-da*U[major],ay=V[a]-da*V[major],bx=U[b]-db*U[major],by=V[b]-db*V[major];
  const start=lo[major],last=hi[major],origin=start-(size[major]-1)/2;
  const A=(size[a]-1)/2+da*origin,B=(size[b]-1)/2+db*origin;
  const x1=lo[a],x2=hi[a],y1=lo[b],y2=hi[b];
  const di=stride[major],dj=stride[a],dk=stride[b],data=field.data;
  const maxSide=field.data.length>1500000?245:300;
  const pitch=Math.max(Math.min(...spacing)*.67,width/maxSide,height/maxSide);
  const cols=Math.max(1,Math.ceil(width/pitch)),rows=Math.max(1,Math.ceil(height/pitch));
  const tmp=new Float32Array(cols*rows),gain=4095/top;
  for(let j=0,r=0;j<rows;j++){
   const v=((j+.5)/rows-.5)*height;
   for(let i=0;i<cols;i++,r++){
    const u=((i+.5)/cols-.5)*width;
    let x=A+ax*u+ay*v,y=B+bx*u+by*v,peak=0;
    for(let k=start;k<=last;k++,x+=da,y+=db){
     if(x<x1||x>x2||y<y1||y>y2)continue;
     const xi=x|0,yi=y|0,p=k*di+xi*dj+yi*dk;
     const ix=xi===x2?0:dj,iy=yi===y2?0:dk;
     const p0=data[p]+(x-xi)*(data[p+ix]-data[p]);
     const p1=data[p+iy]+(x-xi)*(data[p+ix+iy]-data[p+iy]);
     const value=p0+(y-yi)*(p1-p0);
     if(value>peak)peak=value;
    }
    tmp[r]=peak*gain;
   }
  }
  const out=new Uint16Array(w*h);
  for(let j=0,p=0;j<h;j++){
   const y=clamp((j+.5)*rows/h-.5,0,rows-1),y0=y|0,delta=y0===rows-1?0:cols;
   for(let i=0;i<w;i++,p++){
    const x=clamp((i+.5)*cols/w-.5,0,cols-1),x0=x|0,index=y0*cols+x0;
    const next=index+(x0===cols-1?0:1);
    const v=mix(mix(tmp[index],tmp[next],x-x0),mix(tmp[index+delta],tmp[next+delta],x-x0),y-y0);
    out[p]=Math.min(4095,Math.round(v));
   }
  }
  return out;
 }
 function projectVolume(g,angle,avg,magnitude,camera){
  const {w,h,X,Y,Z,width,sx,sy,projected:p,filtered:f}=g;
  const field=g.volume(avg?-1:T,magnitude),top=magnitude?255:avg?g.meanTop:g.cineTop;
  if(camera.elevation)return tiltedMIP(g,field,top,camera);
  const source=field;
  const c=Math.cos(rad(angle))*sx,b=Math.sin(rad(angle))*sy;
  p.fill(0);
  sweep(p,source,w,Z,width,X,Y,c,b,1,X);
  sweep(p,source,w,Z,width,Y,X,b,c,X,1);

  for(let z=0;z<Z;z++)for(let x=0;x<w;x++){
   const k=x*Z+Z-1-z;
   f[z*w+x]=x<2||x>=w-2?p[k]:(p[k]*6+(p[k-Z]+p[k+Z])*4+p[k-Z*2]+p[k+Z*2])/16;
  }
  const out=new Uint16Array(w*h),gain=4095/top;
  for(let y=0,k=0;y<h;y++){
   const row=clamp((y+.5)*Z/h-.5,0,Z-1),z=row|0,u=row-z;
   const a=Math.max(z-1,0)*w,b=z*w,c=Math.min(z+1,Z-1)*w,d=Math.min(z+2,Z-1)*w;
   for(let x=0;x<w;x++,k++){

    const A=f[a+x],B=f[b+x],C=f[c+x],D=f[d+x];
    const value=B+.5*u*(C-A+u*(2*A-5*B+4*C-D+u*(3*(B-C)+D-A)));
    out[k]=Math.min(4095,Math.round(gain*clamp(value,Math.min(B,C),Math.max(B,C))));
   }
  }
  return out;
 }
 function render(magnitude=false,camera){
  const aboutY=s.axis==='Y';
  if(current.view?.aboutY!==aboutY)current.view=orient(current,aboutY);
  const g=current.view,angle=((s.ang%360)+360)%360,avg=s.temporal==='mean';
  const key=angle+'|'+camera.elevation+'|'+magnitude+'|'+(avg?'mean':T)+(aboutY&&s.slab?'|'+Math.round(s.z)+'|'+s.slab:''),mono=!!s.gray;
  const floor=s.floor||0,ceiling=s.ceiling||1,map=mono?'gray':s.mipMap||'gray';
  if(g.key===key&&g.map===map&&g.floor===floor&&g.ceiling===ceiling)return {off:g.off,width:g.width};
  let intensity=g.cache.get(key);
  if(intensity)g.cache.delete(key);
  else{
   intensity=projectVolume(g,angle,avg,magnitude,camera);
   if(g.cache.size>=g.limit)g.cache.delete(g.cache.keys().next().value);
  }
  g.cache.set(key,intensity);
  if(!g.luts.has(map))g.luts.set(map,palette(mono,map));
  const lut=g.luts.get(map),pixels=g.pixels;
  const off=4095*floor,gain=1/Math.max(.01,ceiling-floor);
  for(let i=0;i<intensity.length;i++)pixels[i]=lut[clamp(Math.round((intensity[i]-off)*gain),0,4095)];
  g.floor=floor;g.ceiling=ceiling;
  g.ctx.putImageData(g.img,0,0);g.key=key;g.map=map;
  return {off:g.off,width:g.width};
 }
 return {prepare,render,stops,clear(){current=null}};
})();
function prepareAngio(){angioRenderer.prepare();flow3D.clear()}
function renderAngio(){return flow3D.render()}
function angioStops(gray,map=s.mipMap){
 if(gray||map==='gray')return angioRenderer.stops(true);
 return !map||map==='hot'?angioRenderer.stops(false):lineStops(map);
}
