import json,struct,io,numpy as np
from PIL import Image
def dec_attr(s,count,stride):
    assert s[0]&0xF0==0xA0 and s[0]&15==0,hex(s[0])
    out=np.zeros((count,stride),np.uint8); last=np.frombuffer(s[len(s)-stride:],np.uint8).astype(int).copy()
    mx=min((0x2000//stride)&~15,256); o=1; base=0
    while base<count:
        n=min(count-base,mx); gc=(n+15)>>4; hb=(gc+3)>>2
        for b in range(stride):
            h=o;o+=hb; d=[]
            for g in range(gc):
                m=(s[h+(g>>2)]>>((g&3)<<1))&3
                if m==0: d+= [0]*16
                elif m==3: d+=s[o:o+16]; o+=16
                else:
                    bits=2 if m==1 else 4; q=o; o+=4 if m==1 else 8; sen=(1<<bits)-1; per=8//bits
                    for i in range(16):
                        v=(s[q+i//per]>>(8-bits-(i%per)*bits))&sen
                        if v==sen: v=s[o];o+=1
                        d.append(v)
            d=np.array(d[:n],int); d=(d>>1)^-(d&1)
            c=(last[b]+np.cumsum(d))&255; out[base:base+n,b]=c; last[b]=c[-1]
        base+=n
    return out
def dec_tri(s,count):
    assert s[0]==0xE1,hex(s[0])
    T=count//3; co=1; do=1+T; aux=len(s)-16; nx=0; last=0; ef=[(0,0)]*16; vf=[0]*16; out=[]
    def leb():
        nonlocal do,last
        r=0;sh=0
        while True:
            b=s[do];do+=1;r|=(b&127)<<sh;sh+=7
            if b<128:break
        last=(last+((r>>1)^-(r&1)))&0xffffffff; return last
    pv=lambda v:(vf.insert(0,v),vf.pop()); pe=lambda a,b:(ef.insert(0,(a,b)),ef.pop())
    for t in range(T):
        c0=s[co+t]; a0=c0>>4; b1=c0&15
        if a0<15:
            a,b=ef[a0]
            if b1==0: c=nx;nx+=1;pv(c)
            elif b1<13: c=vf[b1]
            else:
                if b1==15: c=leb()
                else: last+= -1 if b1==13 else 1; c=last
                pv(c)
            pe(c,b);pe(a,c)
        else:
            if b1<14: e=s[aux+b1]
            else:
                e=s[do];do+=1
                if e==0:nx=0
            z=e>>4;w=e&15
            if b1==15: a=leb() if False else None
            else: a=nx;nx+=1
            if b1==15: a=leb()
            old=list(vf)
            if z==0: b=nx;nx+=1
            elif z==15 and b1>=14: b=leb()
            else: b=old[z-1]
            if w==0: c=nx;nx+=1
            elif w==15 and b1>=14: c=leb()
            else: c=old[w-1]
            pv(a)
            if z==0 or(z==15 and b1>=14):pv(b)
            if w==0 or(w==15 and b1>=14):pv(c)
            pe(b,a);pe(c,b);pe(a,c)
        out+=[a,b,c]
    return np.array(out,np.uint32)
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
class G:
    def __init__(s,f):
        b=open(f,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; s.j=json.loads(b[20:20+n]); s.b=b[28+n:]; s.c={}
        s.par={c:i for i,x in enumerate(s.j['nodes']) for c in x.get('children',[])}
    def bv(s,i):
        if i in s.c:return s.c[i]
        v=s.j['bufferViews'][i]; e=v.get('extensions',{}).get('EXT_meshopt_compression')
        if not e: r=(s.b[v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']],v.get('byteStride'))
        else:
            d=s.b[e.get('byteOffset',0):e.get('byteOffset',0)+e['byteLength']]; st=e['byteStride']; f=e.get('filter','NONE')
            if e['mode']=='TRIANGLES':
                a=dec_tri(d,e['count']); r=(a.astype(np.uint16 if st==2 else np.uint32).tobytes(),st)
            else:
                assert e['mode']=='ATTRIBUTES',e['mode']
                a=dec_attr(d,e['count'],st)
                if f=='OCTAHEDRAL':
                    t,mxv=(np.int8,127) if st==4 else (np.int16,32767)
                    q=a.copy().view(t).reshape(-1,4).astype(float); x,y=q[:,0].copy(),q[:,1].copy(); z=q[:,2]-abs(x)-abs(y); k=np.minimum(z,0)
                    x+=np.where(x>=0,k,-k);y+=np.where(y>=0,k,-k); l=mxv/np.maximum(np.sqrt(x*x+y*y+z*z),1e-9)
                    q[:,0],q[:,1],q[:,2]=np.round(x*l),np.round(y*l),np.round(z*l); a=q.astype(t)
                elif f=='QUATERNION':
                    q=a.copy().view(np.int16).reshape(-1,4); mxc=q[:,3]&3; sc=(1/np.sqrt(2))/(q[:,3]|3); v3=q[:,:3]*sc[:,None]; w=np.sqrt(np.maximum(0,1-(v3**2).sum(1)))
                    o=np.zeros((len(q),4)); 
                    for u_ in range(3): o[np.arange(len(q)),(mxc+1+u_)%4]=v3[:,u_]
                    o[np.arange(len(q)),mxc]=w; a=np.round(o*32767).astype(np.int16)
                elif f=='EXPONENTIAL':
                    q=a.copy().view(np.int32); ex=q>>24; m=(q<<8)>>8; a=(m*np.exp2(ex.astype(float))).astype(np.float32)
                r=(a.tobytes(),st)
        s.c[i]=r; return r
    def acc(s,i):
        a=s.j['accessors'][i]; t=CT[a['componentType']]; n=NC[a['type']]
        if 'bufferView' not in a:
            r=np.zeros((a['count'],n)); assert 'sparse' not in a; return r
        d,st=s.bv(a['bufferView']); sz=np.dtype(t).itemsize; st=st or n*sz; o=a.get('byteOffset',0)
        w=np.frombuffer(bytes(d),np.uint8); r=np.frombuffer(b''.join(w[o+k*st:o+k*st+n*sz].tobytes() for k in range(a['count'])),t).reshape(a['count'],n).copy()
        if a.get('normalized'): r=np.maximum(r.astype(float)/np.iinfo(t).max,-1)
        return r
    def img(s,tex):
        t=s.j['textures'][tex]; i=t.get('extensions',{}).get('EXT_texture_webp',{}).get('source',t.get('source')); d,_=s.bv(s.j['images'][i]['bufferView']); return Image.open(io.BytesIO(d))
    def loc(s,i,an={}):
        x=s.j['nodes'][i]
        if 'matrix' in x and i not in an:return np.array(x['matrix'],float).reshape(4,4).T
        T=an.get((i,'translation'),x.get('translation',[0,0,0]));R=an.get((i,'rotation'),x.get('rotation',[0,0,0,1]));S=an.get((i,'scale'),x.get('scale',[1,1,1]))
        a,b,c,d=np.array(R,float)/max(np.linalg.norm(R),1e-9) if np.linalg.norm(R)>1e-6 else (0,0,0,1)
        M=np.eye(4);M[:3,:3]=np.array([[1-2*(b*b+c*c),2*(a*b-c*d),2*(a*c+b*d)],[2*(a*b+c*d),1-2*(a*a+c*c),2*(b*c-a*d)],[2*(a*c-b*d),2*(b*c+a*d),1-2*(a*a+b*b)]])*np.array(S,float);M[:3,3]=T
        return M
    def glo(s,i,an={}):
        M=s.loc(i,an)
        while i in s.par: i=s.par[i];M=s.loc(i,an)@M
        return M
    def pose(s,name,t):
        r={}
        for a in s.j.get('animations',[]):
            if a['name']!=name:continue
            for c in a['channels']:
                sm=a['samplers'][c['sampler']];T=s.acc(sm['input'])[:,0].astype(float);V=s.acc(sm['output']).astype(float)
                u=T[0]+t*(T[-1]-T[0]);k=min(max(np.searchsorted(T,u)-1,0),len(T)-1);k2=min(k+1,len(T)-1);f=0 if T[k2]==T[k] else np.clip((u-T[k])/(T[k2]-T[k]),0,1)
                p,q=V[k],V[k2]
                if c['target']['path']=='rotation' and (p*q).sum()<0:q=-q
                r[(c['target']['node'],c['target']['path'])]=p*(1-f)+q*f
        return r
    def mesh(s,ni,an={}):
        """lista di (pos,nor,uv,idx,mat)"""
        x=s.j['nodes'][ni];out=[]
        for p in s.j['meshes'][x['mesh']]['primitives']:
            A=p['attributes'];P=s.acc(A['POSITION']).astype(float);N=s.acc(A['NORMAL']).astype(float);U=s.acc(A['TEXCOORD_0']).astype(float) if 'TEXCOORD_0' in A else np.zeros((len(P),2))
            m=s.j['materials'][p['material']];ti=m.get('pbrMetallicRoughness',{}).get('baseColorTexture')
            if ti:
                k=ti.get('extensions',{}).get('KHR_texture_transform')
                if k:U=U*np.array(k.get('scale',[1,1]))+np.array(k.get('offset',[0,0]))
            I=s.acc(p['indices'])[:,0]
            if 'skin' in x:
                sk=s.j['skins'][x['skin']];IB=s.acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float)
                J=np.stack([s.glo(j,an)@IB[k] for k,j in enumerate(sk['joints'])]);ji=s.acc(A['JOINTS_0']).astype(int);w=s.acc(A['WEIGHTS_0']).astype(float);w/=w.sum(1,keepdims=True)
                M=(J[ji]*w[:,:,None,None]).sum(1)
            else: M=np.broadcast_to(s.glo(ni,an),(len(P),4,4))
            P2=np.einsum('nij,nj->ni',M[:,:3,:3],P)+M[:,:3,3];N2=np.einsum('nij,nj->ni',M[:,:3,:3],N);N2/=np.maximum(np.linalg.norm(N2,axis=1,keepdims=True),1e-9)
            out.append((P2,N2,U,I,p['material']))
        return out
