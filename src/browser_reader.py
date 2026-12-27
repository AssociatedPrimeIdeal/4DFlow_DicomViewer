import concurrent.futures, io, json, re, sys, types, warnings
from collections import defaultdict
import numpy as np, pydicom, tqdm
from js import acceptPlane
warnings.filterwarnings("ignore")
tqdm.tqdm.monitor_interval=0
headers, classified, decoded, frame_meta, templates = {}, {}, {}, {}, {}
guesses,problems={},[]
count=0
manual_venc=None

def reset_reader():
    global count, manual_venc
    for state in (headers,classified,decoded,frame_meta,templates,guesses,problems):state.clear()
    count=0
    manual_venc=None

class InWorker:
    def __init__(self, **kwargs): pass
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def map(self, fn, ids, vendors):
        cache=classified if fn is co.check_file_core else decoded
        return (cache.get(i) for i in ids)

sys.modules["h5py"]=types.ModuleType("h5py")
concurrent.futures.ProcessPoolExecutor=InWorker
import converter as co
co.tqdm=lambda it,**kw:it
co.pydicom=types.SimpleNamespace(dcmread=lambda x,**kw:headers[x])

def finite(x,default=None):
    try:
        y=float(x)
        return y if np.isfinite(y) else default
    except (ValueError,TypeError,OverflowError):
        return default

def first(x,default):
    if isinstance(x,pydicom.multival.MultiValue):x=x[0]
    return finite(x,default)

def array(v,n):
    if v is None or len(v)!=n:return None
    a=[finite(x) for x in v]
    return a if None not in a else None

def note(text):
    if len(problems)<10 and text not in problems:problems.append(text)

def require(ok,text):
    if not ok:raise ValueError(text)

def suggest(guess,record,pcmra,reverse=False):
    label=record.get('direction_label') or ''
    guess.update(suggestedRole=4 if pcmra else record['axis'],venc=record['venc'],
                 sourceDirection=label[::-1] if reverse else label)

def manual_record(ds,record,vendor,role,slope,offset):
    axis=0 if role==4 else role
    if record and record['axis']==axis and (not axis or record['venc'] and not manual_venc):return record
    pixels=ds.pixel_array
    data=pixels*slope+offset
    venc,sign=None,None
    if axis:
        venc=manual_venc or (record and record['venc'])
        if not venc or venc<=0:raise ValueError('Set the missing VENC in cm/s.')
        if record and record['axis']==axis:sign=record.get('direction_label')
        if 'siemens' in vendor:
            data=co.scale_phase_data(pixels,slope,offset,venc)
        elif vendor.startswith('ge'):
            data=pixels*.1
        elif not ('uih' in vendor or 'philips' in vendor):
            raise ValueError('The source velocity scale is unsupported.')
    return co.make_record(axis,venc,data,co.extract_rr_interval(ds),co.get_resolution_from_ds(ds),
        co.get_image_orientation_patient(ds),record['slice'] if record else ds.get('SliceLocation'),
        record['time'] if record else ds.get('TriggerTime'),sign,'Manual assignment' if sign else None)

def read_one(blob,i,role,fast=False):
    global count
    number=None
    try:
        ds=pydicom.dcmread(io.BytesIO(blob.to_py()))
        vendor=str(ds.get("Manufacturer",""))
        maker=vendor.lower()
        h,w=int(ds.get('Rows',0)),int(ds.get('Columns',0))
        frames=int(ds.get('NumberOfFrames',1))
        if not h or not w or h*w*frames>128*1024**2:return
        number=int(ds.get('SeriesNumber',0) or 0)
        title=str(ds.get('SeriesDescription','')).strip()[:256]
        study=str(ds.get('StudyInstanceUID',''))
        uid=str(ds.get('SeriesInstanceUID',''))
        ref=str(ds.get('FrameOfReferenceUID',''))
        sequence=str(ds.get('SequenceName',''))[:128]
        guess=guesses.setdefault((study,uid or number),dict(file=i,role=-1,venc=None,number=number,title=title,
                                  sequence=sequence,suggestedRole=-1,sourceDirection=''))
        headers[i]=ds
        result=co.check_file_core(i,vendor)
        manual=role>=0
        if result is not None:
            _,key,kind=result
        elif frames==1 and manual:
            kind=0
        else:
            if frames==1 and 'siemens' in maker and 'flow' not in str(ds.get('ProtocolName','')).lower():
                note('Dicom2H5 skipped Siemens series because ProtocolName does not contain “flow”. Review the suggested roles and signs before building.')
                if guess['file']==i and sequence and len(ds.get('ImageType',[]))>=3:
                    component=ds.ImageType[2]
                    if component in ('P','M'):
                        hint=co.check_flow_file_core(i,vendor)
                        if hint and (component=='M' or hint['axis'] and hint['direction_label'] and hint['venc']):
                            suggest(guess,hint,component=='M' and bool(re.search(r'pc[- _]?mra',title,re.I)),
                                    finite(ds.get('RescaleIntercept'),0)<0)
            else:
                note(f'S{number} was not recognized by Dicom2H5. Check the series roles and VENC.')
            return
        if manual:key='manual'
        fn=[co.check_flow_file_core,co.check_flow_file_core_group_dcm,co.check_flow_file_core_group_dcm2][kind]
        slope=finite(ds.get('RescaleSlope'),1)
        offset=finite(ds.get('RescaleIntercept'),0)
        if fast:
            stored=int(ds.BitsStored)
            codes=np.arange(65536,dtype=np.uint16).reshape(256,256)
            if ds.PixelRepresentation:codes=((codes.view(np.int16)<<(16-stored))>>(16-stored))
            elif stored<16:codes&=(1<<stored)-1
            ds.Rows=ds.Columns=256
            ds.PixelData=codes.tobytes()
        try:record=fn(i,vendor)
        except (KeyError,TypeError,ValueError,AttributeError,IndexError):
            if not manual or kind:raise
            record=None
        if manual and not kind:record=manual_record(ds,record,maker,role,slope,offset)
        if record is None:return
        ch=record['axis']
        if manual and kind and (0 if role==4 else role)!=ch:
            raise ValueError('Encoded multiframe data cannot be relabelled as a different component.')
        if not manual and 'siemens' in maker and not kind and ds.ImageType[2]=='P' and not ch:
            raise ValueError('Phase axis missing from SequenceName. Assign it in Orientation.')
        pcmra=role==4 or (not manual and not ch and bool(re.search(r'pc[- _]?mra',title,re.I)))
        guess['role']=4 if pcmra else ch
        data=record['data']
        if data.ndim!=(2,3,4)[kind] or not np.isfinite(data).all():raise ValueError('Unreadable source pixels.')
        ge=maker.startswith('ge') and kind==0
        factor=10 if ge and ch else 1
        if 'siemens' in maker and ch and offset and record['venc']:factor=offset/record['venc']
        suggest(guess,record,pcmra,factor<0)
        wide=ge and slope==1 and offset==0
        if wide:
            v=np.rint(data*factor)
            wide=bool(v.min()>=-32768 and v.max()<=32767 and np.array_equal(v,ds.pixel_array))
        raw=np.ascontiguousarray(v if wide else data,dtype='<i2' if wide else '<f4')
        info=dict(file=i,number=number,title=title,sequence=sequence,shape=[h,w],series=uid,
                  instance=int(ds.get('InstanceNumber',1)),time=finite(ds.get('TriggerTime')),
                  ww=first(ds.get('WindowWidth'),0),wc=first(ds.get('WindowCenter'),0),
                  wide=wide,gain=float(factor),vendor=vendor,kind=kind,study=study,
                  ipp=array(ds.get('ImagePositionPatient'),3),iop=array(ds.get('ImageOrientationPatient'),6),
                  spacing=array(ds.get('PixelSpacing'),2),ref=ref,manual=manual,pcMRA=pcmra,
                  invert=str(ds.get('PhotometricInterpretation',''))=='MONOCHROME1')
        if fast:
            head=dict(Manufacturer=vendor,ImageType=ds.get('ImageType',[]),Rows=h,Columns=w,
                      ImageOrientationPatient=info['iop'])
            record.pop('data')
            templates[i]=(record,info,key,head)
            acceptPlane(-i-1,raw,1,wide)
            return True
        planes=raw.reshape(-1,*raw.shape[-2:])
        if info['ww']<1:
            mn,mx=float(raw.min()),float(raw.max())
            if not wide:mn,mx=sorted((mn*factor,mx*factor))
            info.update(wc=(mn+mx)*.5,ww=max(1,mx-mn))
        start=count+1
        begin=(2*len(planes) if kind==2 and ch else 0)
        acceptPlane(start,raw,len(planes),wide)
        count+=len(planes)
        for p in range(len(planes)):
            frame_meta[start+p]=dict(info,part=p+begin)
        record['data']=np.arange(start,count+1,dtype=np.int32).reshape(*data.shape[:-2],1,1)
        classified[i]=(i,key,kind)
        decoded[i]=record
        keep=pydicom.dataset.Dataset()
        for keyword in ('Manufacturer','ImageType','Rows','Columns','NumberOfFrames','SOPInstanceUID',
                        'ImageOrientationPatient','ImagePositionPatient','SliceLocation'):
            if keyword in ds:setattr(keep,keyword,ds.get(keyword))
        for tag in [(0x2001,0x100A),(0x5601,0x1110)]:
            if tag in ds:keep.add(ds[tag])
        headers[i]=keep
    except Exception as exc:
        if number is not None:
            detail=str(exc) if isinstance(exc,ValueError) and str(exc).startswith(('Set the','Encoded multi','Phase axis','The source','Unreadable')) else 'Cannot decode velocity or position metadata.'
            note(f'S{number} · {detail}')
    finally:
        if i not in decoded:headers.pop(i,None)

def add_frames(rows):
    global count
    start=count+1
    rows=json.loads(rows)
    indices=np.arange(start,start+len(rows),dtype=np.int32).reshape((-1,1,1))
    for j,(i,template,uid,instance,loc,t,ipp,ww,wc) in enumerate(rows):
        record,info,key,head=templates[template]
        count+=1
        headers[i]=types.SimpleNamespace(**head,SOPInstanceUID=uid,ImagePositionPatient=ipp,SliceLocation=loc)
        classified[i]=(i,key,0)
        decoded[i]=dict(record,slice=loc,time=t,data=indices[j])
        frame_meta[count]=dict(info,file=i,instance=instance,time=t,ww=ww,wc=wc,ipp=ipp,part=0)
    return start

def grid(ids,vendor,mode):
    per_axis=defaultdict(list)
    for i in ids:per_axis[decoded[i]['axis']].append(i)
    names=['Anatomy or PC-MRA','LR phase','AP phase','HF phase']
    missing=[names[j] for j in range(4) if j not in per_axis]
    require(not missing,'Missing '+', '.join(missing)+'. Check the selected folders and series roles.')
    for axis,files in per_axis.items():
        if mode==0:
            pairs={(decoded[i]['slice'],decoded[i]['time']) for i in files}
            require(len(pairs)==len(files),names[axis]+' contains duplicate slice/phase positions. Select one series.')
            dims=len({s for s,t in pairs})*len({t for s,t in pairs})
            require(dims==len(files),f'{names[axis]} is missing {dims-len(files)} slice/phase frames.')
    if mode==0:
        ref={(decoded[i]['slice'],decoded[i]['time']) for i in per_axis[0]}
        for axis in (1,2,3):
            cur={(decoded[i]['slice'],decoded[i]['time']) for i in per_axis[axis]}
            require(cur==ref,names[axis]+' has different slice positions or trigger times from Anatomy.')
    vencs={decoded[i]['venc'] for i in ids if decoded[i]['axis']}
    require(len(vencs)==1 and None not in vencs and min(vencs)>0,'Expected one positive VENC shared by all three velocity axes.')
    ordered,rr,res,venc,vm=co.get_flow_data(ids,vendor,mode,return_metadata=True)
    require(ordered.ndim==5 and ordered.shape[-1]==4,'Expected four channels with matching grids.')
    _,_,nz,nt,_=ordered.shape
    require(nz>=2 and nt>=2,'At least two slices and two phases are required. Check slice location and trigger time.')
    rows=ordered[0,0].transpose(2,1,0).reshape(4,-1)
    require(not np.any(rows<=0) and np.unique(rows).size==rows.size and sum(decoded[i]['data'].size for i in ids)==rows.size,
            'Some slice/phase frames are missing or repeated.')
    seq=[[frame_meta[int(n)] for n in channel] for channel in rows]
    flat=[v for ch in seq for v in ch]
    f=seq[0][0]
    require(all(v['shape']==f['shape'] for v in flat),'Image matrix sizes do not match.')
    require(all(v['ref']==f['ref'] for v in flat),'FrameOfReferenceUID differs across the selected series.')
    indices=list(dict.fromkeys(v['file'] for v in seq[0]))
    spatial=co.derive_spatial_metadata([indices[0],indices[-1],*indices[1:-1]])
    step=np.array(res,dtype=float)[[1,0,2]]
    mat=np.array(spatial['RotationMatrix'],dtype=float).T[[1,0,2]]
    iop=f['iop']
    if mode==0 and iop is not None and f['ipp']:
        origin=np.array(f['ipp'])
        dz=(np.array(seq[0][nz-1]['ipp'])-origin)/(nz-1)
        step[2]=np.linalg.norm(dz)
        require(step[2]>0,'Slice spacing is zero.')
        mat[2]=dz/step[2]
        require(all(v['ipp'] and v['iop'] and v['spacing'] for v in flat),'Image position, orientation or spacing is missing.')
        positions=np.array([v['ipp'] for v in flat]).reshape(4,nt,nz,3)
        require(np.max(np.linalg.norm(positions-origin-np.arange(nz)[:,None]*dz,axis=-1))<=.12,'Image positions are inconsistent across channels or phases.')
        require(np.allclose(np.array([v['iop'] for v in flat]),iop,atol=.0002),'Image orientation differs across channels or phases.')
        require(np.allclose(np.array([v['spacing'] for v in flat]),f['spacing'],atol=.0002),'Pixel spacing differs across channels or phases.')
    require(np.isfinite(step).all() and np.min(step)>0,'Invalid voxel spacing.')
    valid_basis=iop is not None and np.allclose(mat@mat.T,np.eye(3),atol=.001)
    if valid_basis:mat/=np.linalg.norm(mat,axis=1,keepdims=True)
    axes=[co._dominant_patient_direction(x) for x in mat] if valid_basis else ['','','']
    times=[seq[0][j*nz]['time'] for j in range(nt)]
    missing_times=all(x is None for x in times)
    invalid_times=not missing_times and (None in times or times[0]<0 or not all(x<y for x,y in zip(times,times[1:])))
    if missing_times or invalid_times:times=None
    wide=all(item['wide'] for item in flat)
    require(wide or not any(item['wide'] for item in flat),'Mixed velocity storage types.')
    height,width=f['shape']
    desc=[]
    for ch,frames in enumerate(seq):
        r=frames[0]
        require(len(set(q['gain'] for q in frames))==1,'Velocity scale changes within a series.')
        desc.append(dict(number=r['number'],title=r['title'],sequence=r['sequence'],flowChannel=ch,flowGain=r['gain'],
                         windows=[[q['ww'],q['wc'],q['instance']] for q in frames],
                         sources=[[q['file'],q['part']] for q in frames],invert=r['invert']))
    man='GE' if vendor.upper().startswith('GE') else vendor[:32]
    issues=[]
    if f['pcMRA'] and not f['manual']:issues.append(f'S{f["number"]} is marked PC-MRA, not raw magnitude.')
    if not all(vm['VelocityDirectionPolarityKnown']):issues.append('Some phase polarities are unknown. Verify the signs.')
    if not valid_basis:issues.append('Incomplete image orientation. Assign the image axes.')
    h=dict(version=1,nx=width,ny=height,nz=nz,nt=nt,spacing=step.tolist(),venc=float(venc[0]),
           rr=finite(rr),times=times,invalidTimes=invalid_times,source='Dicom2H5',manufacturer=man,reader='GroupDCM '+str(mode),
           axesHint=axes,spatialOrder=[axes[1],axes[0],axes[2]],phaseHint=vm['VENCOrder'],
           gridLPS=mat.tolist() if valid_basis else None,format='GE-I16' if wide else 'DCM-F32',
           velocityScale=.1 if wide else 1,verified=False,warning=' '.join(issues),pcMRA=f['pcMRA'])
    return dict(h=h,series=desc,order=rows.tolist())

def finish():
    candidates=[]
    by_study=defaultdict(list)
    for i,r in decoded.items():
        f=frame_meta[int(r['data'].flat[0])]
        by_study[f['vendor'],f['study']].append(i)
    for (vendor,_),files in by_study.items():
        groups,modes=co.get_filtered_flow_dcm_files(files,vendor)
        for key,ids in co.deduplicate_flow_files(groups).items():
            try:
                require(len(ids)==len(groups[key]),'Repeated DICOM instance IDs. Check overlapping folders.')
                candidates.append(grid(ids,vendor,modes[key]))
            except ValueError as e:
                note(str(e)[:180] if str(e).startswith(('Missing ','LR ','AP ','HF ','Anatomy ','Expected ','At least ','Some ','Image ','FrameOf','Slice ','Pixel ','Invalid ','Mixed ','Velocity ','Repeated ')) else 'Inconsistent data dimensions or velocity metadata.')
            except (AttributeError,TypeError,KeyError,IndexError,ZeroDivisionError):
                note('Cannot match the source geometry and velocity labels.')
    if not candidates and not problems:note('Dicom2H5 found no complete 4D flow acquisition. Assign the anatomy and three phase axes.')
    return json.dumps(dict(groups=candidates,found=len(decoded),guesses=list(guesses.values()),text=' '.join(problems[:3])),allow_nan=False)
