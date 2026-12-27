const flow3D=(()=>{
 const colors={
  jet:['#000080','#0000ff','#0080ff','#00ffff','#80ff80','#ffff00','#ff8000','#ff0000','#800000'],
  turbo:['#30123b','#466be3','#28bbec','#32f298','#a4fc3c','#edd034','#fb8022','#d52b06','#7a0403'],
  viridis:['#440154','#472d7b','#3b528b','#2c728e','#21918c','#27ad81','#5ec962','#aadc32','#fde725'],
  plasma:['#0d0887','#4c02a1','#7e03a8','#aa2395','#cc4778','#e66c5c','#f89540','#fdc527','#f0f921'],
  inferno:['#000004','#210c4a','#57106e','#8a226a','#bc3754','#e45a31','#f98e09','#f9c932','#fcffa4'],
  hot:['#000000','#690000','#ca0c00','#ff5900','#ffaa08','#ffed5c','#fffff1'],
  gray:['#000000','#ffffff']
 };
 const stops=name=>(Object.hasOwn(colors,name)?colors[name]:colors.jet).slice();
 function rampOf(name){
  const points=stops(name).map(s=>[1,3,5].map(k=>parseInt(s.slice(k,k+2),16)));
  const lut=new Uint8ClampedArray(3*1024);
  for(let j=0;j<1024;j++){
   const t=j/1023*(points.length-1),i=Math.min(points.length-2,t|0);
   for(let k=0;k<3;k++)lut[j*3+k]=mix(points[i][k],points[i+1][k],t-i);
  }
  return lut;
 }

 function camera(){
  const y=s.axis==='Y',angle=rad(s.ang||0),C=Math.cos(angle),S=Math.sin(angle);
  const elevation=clamp(s.elev||0,-80,80),E=Math.sin(rad(elevation)),F=Math.cos(rad(elevation));
  const width=Math.hypot(nx*dx,y?nz*dz:ny*dy),vertical=y?ny*dy:nz*dz;
  const height=F*vertical+Math.abs(E)*width,depth=F*width+Math.abs(E)*vertical;
  const U=y?[C,0,S]:[C,S,0],V=y?[-S*E,F,C*E]:[-S*E,C*E,-F];
  const W=y?[-S*F,-E,C*F]:[-S*F,C*F,E];
  function vector(x,y,z){
   return [x*U[0]+y*U[1]+z*U[2],x*V[0]+y*V[1]+z*V[2],x*W[0]+y*W[1]+z*W[2]];
  }
  const point=(x,y,z)=>vector((x-(nx-1)/2)*dx,(y-(ny-1)/2)*dy,(z-(nz-1)/2)*dz);
  return {width,height,depth,elevation,C,S,E,F,U,V,W,point,vector};
 }
 const raw=()=>typeof nativePixels==='undefined'?null:nativePixels;
 function matrix(){
  const map=s.vectorMap??(vol.verified?[1,2,3]:null);
  if(!Array.isArray(map)||map.length!==3||!map.every(i=>Number.isInteger(i)&&Math.abs(i)>=1&&Math.abs(i)<=3)||new Set(map.map(Math.abs)).size!==3)return null;

  const m=typeof velocityMatrix==='function'?velocityMatrix():map.map(i=>[1,2,3].map(j=>Math.abs(i)===j?Math.sign(i):0));
  return m?.length===3&&m.every(v=>v?.length===3&&v.every(Number.isFinite))?m:null;
 }
 function settings(){
  const native=raw();
  const seed=s.lineSeed||'volume',roi=seed==='roi'?activeROI(T):null;
  return {
   map:matrix(),native,seed,roi,step:clamp(s.lineStep??1.2,.25,4),
   min:clamp(s.lineMin??8,0,100),max:clamp(s.lineMax??vol.venc,10,500),
   mag:clamp(s.lineMag??.15,0,1)*255,count:Math.round(clamp(s.lineCount??90,1,500)),
   len:clamp(s.lineLength??135,10,350),stroke:clamp(s.lineWidth??1.3,.4,4),
   palette:s.lineMap||'jet',alpha:clamp(s.lineAlpha??.9,0,1),
   slab:s.axis==='Y'?(s.slab||0):0
  };
 }

 function candidates(opt){
  let rng=917943;
  function random(){
   rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;
   return ((rng>>>0)+.5)/4294967296;
  }
  const input=opt.native||D,base=T*N,scale=opt.native?(vol.velocityScale??0.1):sc,minimum=(opt.min/scale)**2,mag=opt.mag;
  const zero=opt.native?0:128,gain=opt.native?255/vol.magMax:1,[a,b,c]=opt.map;
  const bottom=opt.slab?Math.max(0,Math.round(s.z)-opt.slab):0;
  const top=opt.slab?Math.min(nz-1,Math.round(s.z)+opt.slab):nz-1;
  const target=opt.count*8,heap=[];
  function offer(x,y,z){
   const r=random();
   if(x<0||x>nx-1||y<0||y>ny-1||z<bottom||z>top)return;

   const p=(base+Math.round(z)*nx*ny+Math.round(y)*nx+Math.round(x))*4;
   const m=input[p]*gain;if(m<mag||!m)return;
   const x0=input[p+1]-zero,y0=input[p+2]-zero,z0=input[p+3]-zero;
   const vx=a[0]*x0+a[1]*y0+a[2]*z0,vy=b[0]*x0+b[1]*y0+b[2]*z0,vz=c[0]*x0+c[1]*y0+c[2]*z0;
   const q=vx*vx+vy*vy+vz*vz;
   if(q<minimum||!q)return;
   const rank=-Math.log(r)/(m*m*Math.sqrt(q));
   let pos=heap.length;
   if(pos===target){
    if(rank>=heap[0].rank)return;
    pos=0;
    while(2*pos+1<target){
     let k=pos*2+1;
     if(k+1<target&&heap[k+1].rank>heap[k].rank)k++;
     if(heap[k].rank<=rank)break;
     heap[pos]=heap[k];pos=k;
    }
   }else{
    while(pos>0){
     const parent=(pos-1)>>1;
     if(heap[parent].rank>=rank)break;
     heap[pos]=heap[parent];pos=parent;
    }
   }
   heap[pos]={x,y,z,rank};
  }
  if(opt.seed==='volume'){
   const grid=Math.max(.75,Math.cbrt(nx*ny*(top-bottom+1)/85000));
   for(let z=bottom;z<top+1;z+=grid)for(let y=0;y<ny;y+=grid)for(let x=0;x<nx;x+=grid){
    offer(x+grid*random()-.5,y+grid*random()-.5,z+grid*random()-.5);
   }
  }else{
   const B=basis();
   if(opt.roi){
    for(const [u,v]of sampleArea(opt.roi,Math.min(dx,dy,dz),74))offer(...world(u,v,B));
   }else{

    const ext=[nx*dx,ny*dy,nz*dz],center=[s.x*dx,s.y*dy,s.z*dz],delta=[dx,dy,dz];
    const spans=B.slice(0,2).map(row=>{
     let a=0,b=0;
     for(let k=0;k<3;k++){
      const p=-row[k]*center[k],q=row[k]*(ext[k]-delta[k]-center[k]);
      a+=Math.min(p,q);b+=Math.max(p,q);
     }
     return [a,b];
    });
    const [[u0,u1],[v0,v1]]=spans;
    const cols=clamp(Math.ceil(1.7*(u1-u0)/Math.min(...delta)),50,220);
    const rows=clamp(Math.ceil(1.7*(v1-v0)/Math.min(...delta)),50,220);
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
     offer(...world(mix(u0,u1,(i+random())/cols),mix(v0,v1,(j+random())/rows),B));
    }
   }
  }
  return heap.sort((a,b)=>a.rank-b.rank);
 }
 function integrate(opt){
  const seeds=candidates(opt),input=D,base=T*N*4,W=nx,H=ny,L=nz,plane=W*H*4;
  const [rowX,rowY,rowZ]=opt.map,native=!!opt.native;
  const ax=1/dx,ay=1/dy,az=1/dz;
  const threshold=opt.mag,limit=opt.min;
  const z0=opt.slab?Math.max(0,Math.round(s.z)-opt.slab-.5):0;
  const z1=opt.slab?Math.min(L-1,Math.round(s.z)+opt.slab+.5):L-1;
  const tmp=new Float64Array(4),k1=new Float64Array(4),k2=new Float64Array(4);

  function sample(x,y,z,out){
   if(x<0||x>=W-1||y<0||y>=H-1||z<z0||z>z1||z>=L-1)return false;

   if(native){
    if(!interp(T,x,y,z,tmp)||tmp[0]<threshold)return false;
   }else{
    const X=x|0,Y=y|0,Z=z|0,tx=x-X,ty=y-Y,tz=z-Z;
    const p=base+Z*plane+4*(Y*W+X),q=p+4*W,r=p+plane,k=q+plane;
    for(let c=0;c<4;c++){
     const a=input[p+c]+tx*(input[p+4+c]-input[p+c]);
     const b=input[q+c]+tx*(input[q+4+c]-input[q+c]);
     const d=input[r+c]+tx*(input[r+4+c]-input[r+c]);
     const e=input[k+c]+tx*(input[k+4+c]-input[k+c]);
     const low=a+ty*(b-a),high=d+ty*(e-d),v=low+tz*(high-low);
     tmp[c]=c?(v-128)*sc:v;
     if(!c&&v<threshold)return false;
    }
   }
   const vx=rowX[0]*tmp[1]+rowX[1]*tmp[2]+rowX[2]*tmp[3];
   const vy=rowY[0]*tmp[1]+rowY[1]*tmp[2]+rowY[2]*tmp[3];
   const vz=rowZ[0]*tmp[1]+rowZ[1]*tmp[2]+rowZ[2]*tmp[3];
   const speed=Math.sqrt(vx*vx+vy*vy+vz*vz);
   if(speed<limit||speed<1e-5)return false;
   out[0]=vx/speed;out[1]=vy/speed;out[2]=vz/speed;out[3]=speed;
   return true;
  }
  const steps=Math.floor(opt.len/opt.step),mid=steps*4,work=new Float32Array((2*steps+1)*4);

  function trace(start,sign,budget){
   let {x,y,z}=start,j=mid,n=0,last=0;
   const step=opt.step*sign;
   for(;n<=budget;n++){
    if(!sample(x,y,z,k1))break;
    if(n>10&&n%5===0&&((start.x-x)*dx)**2+((start.y-y)*dy)**2+((start.z-z)*dz)**2<opt.step**2)break;
    work[j]=(x-(W-1)/2)*dx;work[j+1]=(y-(H-1)/2)*dy;work[j+2]=(z-(L-1)/2)*dz;
    work[j+3]=k1[3];last=n;
    if(n===budget)break;
    if(!sample(x+step*.5*k1[0]*ax,y+step*.5*k1[1]*ay,z+step*.5*k1[2]*az,k2))break;
    if(k1[0]*k2[0]+k1[1]*k2[1]+k1[2]*k2[2]<.25)break;
    const X=x+step*k2[0]*ax,Y=y+step*k2[1]*ay,Z=z+step*k2[2]*az;

    x=X;y=Y;z=Z;
    j+=4*sign;
   }
   return last;
  }
  const paths=[];
  for(const start of seeds){
   const back=trace(start,-1,steps>>1),forward=trace(start,1,steps-back);
   if((back+forward)*opt.step<Math.min(opt.len*.26,11))continue;
   paths.push(work.slice(mid-4*back,mid+4*(forward+1)));
   if(paths.length>=opt.count)break;
  }
  return paths;
 }

 let target=null;
 function dimensions(camera){

  const edge=Math.min(800,Math.floor(Math.sqrt(46*1024*1024/(4*Math.min(40,nt)))));
  const resolution=edge/Math.max(camera.width,camera.height);
  return [Math.max(2,Math.round(camera.width*resolution)),Math.max(2,Math.round(camera.height*resolution))];
 }
 function makeCanvas(width,height){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  return canvas;
 }
 function raster(paths,cam,opt){
  const [w,h]=dimensions(cam);
  if(target?.w!==w||target?.h!==h){
   const off=makeCanvas(w,h),ctx=off.getContext('2d');
   target={w,h,off,ctx,im:ctx.createImageData(w,h),z:new Float32Array(w*h)};
  }
  const {im,z}=target,rgba=im.data,table=rampOf(opt.palette);
  z.fill(Infinity);rgba.fill(0);
  const scale=w/cam.width,scaleY=h/cam.height;
  const U=cam.U,V=cam.V,W=cam.W;
  const radius=Math.max(.45,opt.stroke*Math.max(w,h)/900),reach=radius+.55,r2=reach*reach;
  const vmax=1023/opt.max;
  for(const path of paths){
   let x0,y0,d0,s0;
   for(let j=0;j<path.length;j+=4){
    const x=path[j],y=path[j+1],v=path[j+2],s1=path[j+3];
    const x1=(x*U[0]+y*U[1]+v*U[2])*scale+(w-1)*.5;
    const y1=(x*V[0]+y*V[1]+v*V[2])*scaleY+(h-1)*.5;
    const d1=x*W[0]+y*W[1]+v*W[2];
    if(j){
     const u=x1-x0,t=y1-y0,dd=d1-d0,ds=s1-s0;
     const a=Math.max(0,Math.ceil(Math.min(x1,x0)-reach)),b=Math.min(w-1,Math.floor(Math.max(x1,x0)+reach));
     const c=Math.max(0,Math.ceil(Math.min(y1,y0)-reach)),d=Math.min(h-1,Math.floor(Math.max(y1,y0)+reach));
     const inv=1/(u*u+t*t+1e-10);
     for(let py=c;py<=d;py++)for(let px=a,k=py*w+a;px<=b;px++,k++){
      const rx=px-x0,ry=py-y0,frac=clamp((u*rx+t*ry)*inv,0,1);
      const ex=rx-u*frac,ey=ry-t*frac,dist2=ex*ex+ey*ey;
      if(dist2>=r2)continue;
      const dep=d0+frac*dd,offset=k*4;
      if(dep>z[k]+1)continue;
      const opacity=clamp(reach-Math.sqrt(dist2),0,1);
      if(dep>=z[k]-1&&opacity*255<=rgba[offset+3])continue;
      const ci=3*Math.min(1023,Math.round((s0+frac*ds)*vmax));
      const shade=clamp(1.03-.28*dep/cam.depth-.31*dist2/r2,.55,1.08);
      const a0=rgba[offset+3]/255,alpha=dep<z[k]-1?opacity+(1-opacity)*a0:opacity;
      const weight=opacity/alpha;
      rgba[offset]=table[ci]*shade*weight+rgba[offset]*(1-weight);
      rgba[offset+1]=table[ci+1]*shade*weight+rgba[offset+1]*(1-weight);
      rgba[offset+2]=table[ci+2]*shade*weight+rgba[offset+2]*(1-weight);
      rgba[offset+3]=255*alpha;z[k]=dep;
     }
    }
    x0=x1;y0=y1;d0=d1;s0=s1;
   }
  }
  target.ctx.putImageData(im,0,0);
  return target.off;
 }
 const geometry=new Map(),layers=new Map();
 let geometrySize=0,layerSize=0,output=null;
 function clear(){
  if(!D)planeLines.reset();
  for(const layer of layers.values())layer.off.width=0;
  geometry.clear();layers.clear();geometrySize=layerSize=0;target=output=null;
 }
 function cacheGet(cache,key){
  const v=cache.get(key);if(v){cache.delete(key);cache.set(key,v)}
  return v;
 }
 function render(){
  const cam=camera(),kind=s.render3d||'mra';
  const lines=kind==='lines'||kind==='magLines'||kind==='mraLines';
  const background=kind!=='lines'?angioRenderer.render(kind==='mag'||kind==='magLines',cam):null;
  if(!lines)return {...cam,off:background.off,count:0,blocked:false};
  const opt=settings(),blocked=lines&&!opt.map,noROI=lines&&opt.seed==='roi'&&!opt.roi;
  const [w,h]=dimensions(cam);
  if(output?.width!==w||output?.height!==h)output=makeCanvas(w,h);
  const g=output.getContext('2d');
  g.clearRect(0,0,w,h);
  if(background){
   g.globalAlpha=!lines||blocked||noROI?1:clamp(s.bgAlpha??.3,0,1);
   g.imageSmoothingEnabled=true;g.drawImage(background.off,0,0,w,h);
  }
  let count=0;
  if(lines&&!blocked&&!noROI){
   const key=JSON.stringify([T,opt.map,opt.native?vol.magMax:null,vol.velocityScale,opt.seed,opt.count,opt.mag,opt.min,opt.step,opt.len,
    opt.slab,opt.slab?Math.round(s.z):null,opt.seed==='volume'?null:[basis(),s.x,s.y,s.z,s.a,s.b,s.roll||0,opt.roi]]);
   const style=JSON.stringify([key,s.axis,s.ang%360,cam.elevation,opt.max,opt.stroke,opt.palette]);
   let layer=cacheGet(layers,style);
   if(!layer){
    let dataset=cacheGet(geometry,key);
    if(!dataset){
     const paths=integrate(opt);
     dataset={paths,size:paths.reduce((total,path)=>total+path.byteLength+64,0)};
     geometry.set(key,dataset);geometrySize+=dataset.size;
     while(geometry.size>1&&(geometrySize>24*1024*1024||geometry.size>48)){
      const old=geometry.keys().next().value;
      geometrySize-=geometry.get(old).size;geometry.delete(old);
     }
    }
    const image=raster(dataset.paths,cam,opt);
    const off=makeCanvas(w,h);off.getContext('2d').drawImage(image,0,0);
    layer={off,count:dataset.paths.length,size:4*w*h};
    layers.set(style,layer);layerSize+=layer.size;
    while(layers.size>1&&(layerSize>46*1024*1024||layers.size>32)){
     const old=layers.keys().next().value;
     const oldLayer=layers.get(old);layerSize-=oldLayer.size;oldLayer.off.width=0;layers.delete(old);
    }
   }
   count=layer.count;g.globalAlpha=opt.alpha;g.drawImage(layer.off,0,0);
  }
  g.globalAlpha=1;
  return {...cam,off:output,count,blocked,noROI};
 }
 return {render,clear,stops,matrix,raw};
})();
function lineStops(name='jet'){return flow3D.stops(name)}
