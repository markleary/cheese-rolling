"""Bake MakeHuman CC0 assets into one athletic rig with interchangeable hair meshes.

Run from the project root with python tools/racers.py /path/to/source
using Python 3.12 and numpy, then run racers-atlas.mjs.
"""
import io, json, re, struct, sys, zipfile
from pathlib import Path
import numpy as np

source = Path(sys.argv[1])
archive = zipfile.ZipFile(source / 'mh.zip')
output = Path('public/racers')

def read(folder, suffix):
    return archive.read(next(s for s in archive.namelist()
                             if s.startswith(folder+'/') and s.endswith(suffix)))

def obj(data):
    vs, uvs, faces = [], [], []
    for row in data.splitlines():
        if row.startswith('v '): vs.append([float(x) for x in row.split()[1:4]])
        if row.startswith('vt '): uvs.append([float(x) for x in row.split()[1:3]])
        if row.startswith('f '):
            faces.append([[int(x)-1 for x in p.split('/')[:2]] for p in row.split()[1:]])
        if row.startswith('g ') and row!='g body' and len(faces)>0: break
    return np.array(vs), np.array(uvs), faces

v, uv, faces = obj((source/'base.obj').read_text())
for target, mix in [('caucasian-male-young',.75), ('asian-male-young',.12),
                    ('african-male-young',.13), ('universal-male-young-maxmuscle-averageweight',.76)]:
    rows = np.loadtxt(source/(target+'.target'))
    v[rows[:,0].astype(int)] += mix * rows[:,1:]

rig = json.loads((source/'default.mhskel').read_text())
names = ['root','spine05','spine02','neck01','head']
for side in ['.L','.R']:
    names += [name+side for name in ('upperleg01','lowerleg01','foot','upperarm01','lowerarm01','wrist')]

def collapse(bone):
    while bone not in names: bone = rig['bones'][bone]['parent']
    return names.index(bone)

weights = np.zeros((len(v),len(names)))
default_weights=json.loads((source/'default_weights.mhw').read_text())['weights']
for bone, entries in default_weights.items():
    if entries:
        arr = np.array(entries)
        weights[arr[:,0].astype(int),collapse(bone)] += arr[:,1]

joints = np.array([v[rig['joints'][rig['bones'][name]['head']]].mean(axis=0) for name in names])
joints[0] = (joints[5]+joints[11])/2

# Curl fingers around an imaginary baton for a relaxed running fist.
curl = np.zeros_like(v)
for sign, side in [(1,'.L'),(-1,'.R')]:
    for finger in range(2,6):
        name = f'finger{finger}-1'+side
        origin = v[rig['joints'][rig['bones'][name]['head']]].mean(axis=0)
        influence = np.zeros(len(v))
        for i in range(1,4):
            for j,w in default_weights[f'finger{finger}-{i}'+side]:
                influence[j]+=w
        idx = np.flatnonzero(influence)
        diff = v[idx]-origin
        ang = np.minimum(1.52, np.linalg.norm(diff,axis=1)*1.62)
        axis = np.array([.32*sign,-.34,-.66])
        axis /= np.linalg.norm(axis)
        # A small inward curl still leaves a gap between thumb and forefinger.
        rotated = (diff*np.cos(ang)[:,None] + np.cross(axis*sign,diff)*np.sin(ang)[:,None]
                   + np.outer((diff@axis)*(1-np.cos(ang)),axis))
        curl[idx] += (rotated-diff)*influence[idx,None]
v += curl

def fit(folder):
    _, uv, faces = obj(read(folder,'.obj').decode())
    header, *deletion = read(folder,'.mhclo').decode().split('delete_verts')
    hide = set()
    if deletion:
        for lo,hi in re.findall(r'(\d+)(?:\s*-\s*(\d+))?',deletion[0]):
            hide.update(range(int(lo),int(hi or lo)+1))
    scales = np.ones(3)
    for axis,start,end,baseline in re.findall(r'([xyz])_scale (\d+) (\d+) ([.\d]+)',header):
        i='xyz'.index(axis)
        scales[i] = abs(v[int(start),i]-v[int(end),i])/float(baseline)
    data = np.loadtxt(io.StringIO('\n'.join(s for s in header.split('verts 0')[1].splitlines() if re.match(r'^\s*\d',s))), ndmin=2)
    if data.shape[1]==1:
        indices = data[:,0].astype(int)
        return v[indices],uv,faces,weights[indices],hide
    indices,coeff = data[:,:3].astype(int),data[:,3:6,None]
    return ((v[indices]*coeff).sum(axis=1)+data[:,6:9]*scales,
            uv, faces, (weights[indices]*coeff).sum(axis=1),hide)

kit = fit('clothes/male_casualsuit06')
shoes = fit('clothes/shoes05')
hide = {i for i in kit[4] if v[i,1]>-1.0} | shoes[4]
skin = (v,uv,[f for f in faces if not any(i in hide for i,t in f)],weights,None)
origin = np.array([0,shoes[0][:,1].min(),0])
scale = 1.78 / (v[:,1].max() - origin[1] + .1)
joints=(joints-origin)*scale
buffers, views, accessors, nodes = bytearray(), [], [], []
def store(arr, kind, normalized=False):
    arr=np.ascontiguousarray(arr)
    dt=arr.dtype
    views.append(dict(buffer=0,byteOffset=len(buffers),byteLength=arr.nbytes))
    if kind!='MAT4':
        views[-1]['target']=34963 if kind=='SCALAR' and dt.name=='uint16' else 34962
    accessor=dict(bufferView=len(views)-1,componentType={'uint8':5121,'uint16':5123,'float32':5126}[dt.name],count=len(arr),type=kind)
    if kind=='VEC3' and dt.name=='float32':
        accessor.update(min=arr.min(axis=0).tolist(),max=arr.max(axis=0).tolist())
    if normalized: accessor['normalized']=True
    accessors.append(accessor)
    buffers.extend(arr.tobytes())
    buffers.extend(b'\0'*(-len(buffers)%4))
    return len(accessors)-1

for i,(name,position) in enumerate(zip(names,joints)):
    if i:
        parent=collapse(rig['bones'][name]['parent'])
        position=position-joints[parent]
        nodes[parent].setdefault('children',[]).append(i)
    nodes.append(dict(name=name.replace('.',''),translation=position.tolist()))
inverse = np.tile(np.eye(4),(len(joints),1,1))
inverse[:,3,:3] = -joints
ibm=store(inverse.astype('float32'),'MAT4')

# Parts share all attribute buffers. Hair alternatives occupy contiguous index ranges.
pos,tex,nor,part,skindex,skweight,triangles = [],[],[],[],[],[],[]
ranges = []
def append(mesh,id,x,y,width):
    p,uv,faces,w,_ = mesh
    if id==1:
        # Tailor the trousers into shorts. Level out the last ring at the hem.
        faces = [f for f in faces if np.mean([p[i,1] for i,t in f])>-1.6]
        p = p.copy()
        ring = p[:,1]<-1.17
        p[ring,1]=-1.52
        # Relax the fabric over the inner thigh. A little flare at the hem
        # keeps the exposed leg from breaking through it at high flexion.
        flare=np.clip(-p[:,1],0,1)
        p[:,0] += flare*.16*(p[:,0]-1.17*np.sign(p[:,0]))
        p[:,2] += flare*.09*(p[:,2]-.43)
    elif id==0:
        p=p.copy()
        inner=np.clip((p[:,1]+1.67)/.46,0,1) * (p[:,1]<-.6)
        p[:,0]-=inner*.14*(p[:,0]-1.2*np.sign(p[:,0]))
        p[:,2]-=inner*.12*(p[:,2]-.4)
    tris=np.array([[f[0],f[j-1],f[j]] for f in faces for j in range(2,len(f))])
    ids, reverse = np.unique(tris.reshape((-1,2)),axis=0,return_inverse=True)
    vind,tind=ids.T
    start = len(triangles)
    triangles.extend(reverse.ravel()+len(pos))
    ranges.append([start,len(triangles)-start])
    normal = np.zeros_like(p)
    a,b,c = p[tris[:,:,0]].transpose(1,0,2)
    face_normals=np.cross(b-a,c-a)
    for corner in range(3): np.add.at(normal,tris[:,corner,0],face_normals)
    normal /= np.maximum(np.linalg.norm(normal,axis=1)[:,None],1e-8)
    pos.extend((p[vind]-origin)*scale)
    nor.extend(normal[vind])
    coords=np.clip(uv[tind],0.001,0.999)
    coords[:,1]=1-coords[:,1]
    tex.extend((coords*width+[x,y])/2048.)
    part.extend([id]*len(ids))
    weight = np.maximum(w[vind],0)
    bones = np.argsort(-weight,axis=1)[:,:4]
    influences = np.take_along_axis(weight,bones,axis=1)
    influences /= np.maximum(influences.sum(axis=1,keepdims=True),0.0001)
    if id>=3:
        bones[:,0]=4
        influences[:]=[1,0,0,0]
    skindex.extend(bones)
    skweight.extend(influences)
    assert np.all(influences.sum(axis=1)>.99), 'Missing skin weights'
append(skin,0,0,0,1024)
append(kit,1,1024,0,1024)
append(shoes,2,0,1024,512)
append(fit('eyes/low-poly'),3,512,1024,256)
append(fit('eyebrows/eyebrow007'),4,768,1024,256)
for id,hair in enumerate(['short02','short04','afro01','short01']):
    append(fit('hair/'+hair),5+id,512*id,1536,512)
assert len(pos)<65536, 'Use 32-bit indices for larger meshes'
# Keep quantized weights exactly normalized, including on blended seams.
quantized = np.rint(np.array(skweight)*65535).astype('int32')
quantized[:,0] += 65535 - quantized.sum(axis=1)
joint_indices = np.array(skindex,'uint8')
joint_indices[quantized==0] = 0
attrs = dict(POSITION=store(np.asarray(pos,'float32'),'VEC3'),NORMAL=store(np.asarray(nor,'float32'),'VEC3'),
             TEXCOORD_0=store(np.rint(np.array(tex)*65535).astype('uint16'),'VEC2',True),
             JOINTS_0=store(joint_indices,'VEC4'),
             WEIGHTS_0=store(quantized.astype('uint16'),'VEC4',True),
             _PART=store(np.array(part,'float32'),'SCALAR'))
primitive = dict(attributes=attrs,indices=store(np.array(triangles,'uint16'),'SCALAR'))
nodes.append(dict(mesh=0,name='Athlete',skin=0))
document=dict(asset=dict(version='2.0',generator='Coopers Hill / MakeHuman CC0'),scene=0,
              scenes=[dict(nodes=[0,len(joints)])],nodes=nodes,accessors=accessors,bufferViews=views,
              meshes=[dict(primitives=[primitive],extras=dict(parts=ranges))],
              skins=[dict(inverseBindMatrices=ibm,joints=list(range(len(joints))),skeleton=0)],
              buffers=[dict(byteLength=len(buffers))])
header=json.dumps(document,separators=(',',':')).encode()
header+=b' '*(-len(header)%4)
(output/'runner.glb').write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(buffers),len(header),b'JSON')+header+struct.pack('<I4s',len(buffers),b'BIN\0')+buffers)
