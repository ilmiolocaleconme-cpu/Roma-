from glb import G;import json,base64,numpy as np,io,re,os,tempfile
import pathlib; R=str(pathlib.Path(__file__).resolve().parent.parent)+'/'; bin_=bytearray(); M={}; T=[]; seen={}
def put(a):
    while len(bin_)%4: bin_.append(0)
    o=len(bin_); bin_.extend(a.tobytes()); return [o,a.size]
def tex(g,f,mi):
    m=g.j['materials'][mi]; p=m.get('pbrMetallicRoughness',{}); t=p.get('baseColorTexture'); k=(f,mi)
    if k in seen:return seen[k]
    if t:
        im=g.img(t['index']); im=im.convert('RGBA' if m.get('alphaMode') in('MASK','BLEND') else 'RGB'); b=io.BytesIO()
        im.save(b,'webp',quality=88,method=6,exact=True); e={'d':base64.b64encode(b.getvalue()).decode(),'a':m.get('alphaMode')in('MASK','BLEND')}
    else:
        c=p.get('baseColorFactor',[.5]*4)[:3]; e={'c':[round(x**(1/2.2)*255) for x in c]}
    T.append(e); seen[k]=len(T)-1; return seen[k]
def add(name,f,nodi,clip=None,mano=''):
    g=G(f); L=[]; bones=None; info={}
    for lod in nodi:
        parts=[]
        for n in lod:
            i=[k for k,x in enumerate(g.j['nodes']) if x.get('name')==n and 'mesh' in x][0]; x=g.j['nodes'][i]
            if 'skin' in x:
                for p in g.j['meshes'][x['mesh']]['primitives']:
                    A=p['attributes']; P=g.acc(A['POSITION']).astype(np.float32);N=g.acc(A['NORMAL']);U=g.acc(A['TEXCOORD_0']).astype(np.float32)
                    k=g.j['materials'][p['material']]['pbrMetallicRoughness'].get('baseColorTexture',{}).get('extensions',{}).get('KHR_texture_transform')
                    if k:U=(U*np.array(k.get('scale',[1,1]))+np.array(k.get('offset',[0,0]))).astype(np.float32)
                    J=g.acc(A['JOINTS_0']).astype(np.uint8);w=g.acc(A['WEIGHTS_0']).astype(float);w=(w/w.sum(1,keepdims=True)*255).round().astype(np.uint8)
                    I=g.acc(p['indices'])[:,0].astype(np.uint16)
                    parts.append(dict(p=put(P),n=put((np.c_[N,N[:,0]*0]*127).round().astype(np.int8)),u=put(U),j=put(J),w=put(w),i=put(I),t=tex(g,f,p['material'])))
                if bones is None:
                    sk=g.j['skins'][x['skin']];IB=g.acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float); rows=[]
                    for c in clip:
                        F=24; info[c]=[len(rows),F]
                        for q in range(F):
                            an=g.pose(c,q/F); rows.append(np.stack([(g.glo(j,an)@IB[k])[:3] for k,j in enumerate(sk['joints'])]).reshape(-1,4))
                    B=np.stack(rows).astype(np.float32); bones=dict(b=put(B),w=B.shape[1],h=B.shape[0])
            else:
                for P,N,U,I,m in g.mesh(i):
                    parts.append(dict(p=put(P.astype(np.float32)),n=put((np.c_[N,N[:,0]*0]*127).round().astype(np.int8)),u=put(U.astype(np.float32)),i=put(I.astype(np.uint16)),t=tex(g,f,m),f=int('foglie' in n)))
        L.append(parts)
    M[name]={'l':L}; 
    if bones: M[name]['b']=bones; M[name]['c']=info
for s in 'quercia leccio olmo pioppo salice corniolo olivo vite fico'.split():
    add(s,R+f'prova-alberi/asset/trees/{s}.glb',[[f'{s}_adulto_LOD{l}_foglie',f'{s}_adulto_LOD{l}_legno'] for l in(0,1,2)])
for s in 'capanna_ovale capanna_grande capanna_rettangolare granaio_pali fienile stazzo fornace fucina aia pozzo falo legnaia stalla_buoi'.split():
    add(s,R+f'prova-edifici/asset/props/{s}.glb',[[f'{s}_LOD{l}'] for l in(0,1,2)])
for s in 'dolio cesto carro legno_duro_catasta farro_sacco'.split():
    add(s,R+f'prova-grafica/asset/props/{s}.glb',[[f'{s}_LOD{l}'] for l in(0,1,2)])
for s in 'pecora bue capra maiale cavallo cane'.split():
    add(s,R+f'prova-animali/asset/animals/{s}.glb',[[f'{s}_LOD{l}'] for l in(0,1,2)],['fermo','pascolo','passo'])
for s,c in dict(contadino='fermo passo lavoro porta mietitura',donna='fermo passo lavoro porta mietitura',anziano='fermo passo',bambino='fermo passo corsa',bambina='fermo passo corsa',pastore='fermo passo',boscaiolo='fermo passo taglio',guerriero_leva='fermo passo').items():
    b=base64.b64decode(json.load(open(R+f'public/persone/{s}.json'))['glb']); f=f'/tmp/{s}.glb'; open(f,'wb').write(b); g=G(f)
    nn=[x.get('name') for x in g.j['nodes'] if 'mesh' in x]; print(s,nn)
    add(s,f,[[f'{s}_LOD{l}'] for l in(0,1,2)],c.split())
open('pagina/modelli.json','w').write(json.dumps({'m':M,'t':T,'b':base64.b64encode(bytes(bin_)).decode()},separators=(',',':')))
print(len(bin_),os.path.getsize('pagina/modelli.json'),len(T)); print({k:[sum(p['i'][1]//3 for p in l) for l in v['l']] for k,v in M.items()})
