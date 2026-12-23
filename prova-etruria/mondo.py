# Territorio di Tarquinia (8,2 x 8,2 km) e mappa regionale dell'Etruria. Forme generali da geografia nota, dettaglio inventato [Ipotesi].
import numpy as np, json, zlib, base64, heapq, math
from scipy import ndimage as nd
rs=np.random.RandomState(753)
N=1024; L=8192.; cs=L/N
ax=(np.arange(N)+.5)*cs-L/2; X,Z=np.meshgrid(ax,ax)
def noise(n,lam,seed,px):
    r=np.random.RandomState(seed).randn(n,n); f=nd.gaussian_filter(r,lam/px/4,mode='wrap'); return f/f.std()
def sm(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
nz=lambda lam,seed:noise(N,lam,seed,cs)
r2=.70710678; S=(X-Z)*r2; U=(X+Z)*r2
def spline(P,step=25):
    P=np.array(P,float); P=np.vstack([2*P[0]-P[1],P,2*P[-1]-P[-2]]); o=[]
    for i in range(1,len(P)-2):
        a,b,c,d=P[i-1:i+3]; n=max(2,int(np.linalg.norm(c-b)/step))
        for t in np.arange(n)/n: o.append(.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-3*c+d-a)*t**3))
    o.append(P[-2]); return np.array(o)
def meandri(P,amp,lam,seed):
    d=np.gradient(P,axis=0); d/=np.linalg.norm(d,axis=1,keepdims=True); n=np.c_[-d[:,1],d[:,0]]; l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]
    return P+n*(amp*np.sin(l/lam*6.283+seed)*(.6+.4*np.sin(l/lam*2.1+seed*2)))[:,None]
marta=meandri(spline([(3600,-4500),(3100,-4000),(2350,-3300),(1300,-2650),(300,-2150),(-700,-1500),(-1350,-650),(-1700,250),(-2150,1050),(-2750,1800),(-3250,2550),(-3800,3250),(-4500,3850)]),70,900,1.)
savino=meandri(spline([(3500,1250),(2700,700),(1900,250),(1100,-150),(300,-450),(-500,-600),(-1200,-620),(-1420,-480)]),28,420,2.)
fosso=meandri(spline([(4300,-2600),(3500,-2250),(2900,-2500),(2500,-3000),(2330,-3330)]),30,500,0.)
fosso2=meandri(spline([(-900,-4300),(-600,-3500),(-100,-2900),(250,-2170)]),30,500,3.)
def dist(P):
    m=np.ones((N,N),bool); par=np.zeros((N,N)); l=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]
    f=np.concatenate([np.linspace(P[i],P[i+1],8,endpoint=False) for i in range(len(P)-1)]); t=np.concatenate([np.linspace(l[i],l[i+1],8,endpoint=False) for i in range(len(P)-1)])
    from scipy.spatial import cKDTree
    d,i=cKDTree(f).query(np.c_[X.ravel(),Z.ravel()],workers=-1); return d.reshape(N,N),(t[i]/l[-1]).reshape(N,N)
dm,tm=dist(marta); ds,ts=dist(savino); d3,t3=dist(fosso); d4,t4=dist(fosso2)
# ---- quote
base=np.interp(S,[-6500,-5300,-5150,-4200,-2600,-900,500,2500,5800],[-8,-3,1.5,8,24,46,70,112,175])
up=sm(200,3200,S)
rid=1-np.abs(nz(900,3))/1.4; H=base+up*(rid*26-10+nz(420,5)*7)+nz(1500,7)*4*sm(-4600,-2500,S)+nz(260,8)*1.6*sm(-4600,-3000,S)
def pianoro(cx,cz,ang,hl,hw,top,ripa,seed,erode):
    a=math.radians(ang); u=(X-cx)*math.cos(a)+(Z-cz)*math.sin(a); v=-(X-cx)*math.sin(a)+(Z-cz)*math.cos(a)
    e=(np.maximum(np.abs(u)-hl+hw,0)**2+v**2)**.5-hw+nz(380,seed)*erode+nz(130,seed+1)*erode*.32
    return 1-sm(0,ripa,e), top+nz(700,seed+2)*3-np.abs(v)/hw*3, e
w,t,eC=pianoro(1250,-950,8,1050,330,158,190,20,48); H=H*(1-w)+np.maximum(H,t)*w
w2,t2,eM=pianoro(1350,1050,45,2250,300,132,330,30,60); H=H*(1-w2)+np.maximum(H,t2)*w2
# valli e alvei
def scava(H,d,t,f0,f1,piana,larg,sponda):
    fl=f0+(f1-f0)*t; v=fl+np.maximum(d-piana,0)*larg+np.maximum(d-piana,0)**2*larg/900+sm(sponda,sponda*2.2,d)*2.2
    k=14; return -k*np.logaddexp(-H/k,-v/k)
H=scava(H,ds,ts,86,31,45,.24,3); H=scava(H,d3,t3,118,72,20,.3,2.5); H=scava(H,d4,t4,100,52,20,.28,2.5)
H=scava(H,dm,tm,84,0.,190,.10,13)
H-=2.6*(1-sm(9,17,dm))+1.1*(1-sm(1.5,7,ds))+1.*(1-sm(1.5,6,d3))+1.*(1-sm(1.5,6,d4))
H=nd.gaussian_filter(H,.7)
gz,gx=np.gradient(H,cs); slope=np.hypot(gx,gz)
at=lambda A,x,z:A[int(np.clip((z+L/2)/cs,0,N-1)),int(np.clip((x+L/2)/cs,0,N-1))]
# ---- villaggi: (nome,x,z,raggio)
V=[('Civita',1180,-930,165),('Monterozzi',620,330,112),('Pian di Regina',2050,-800,100),('Marta',-1050,520,85),('Piana',-1900,-900,75),('Costa',-2250,2750,85),('Valle',2350,-2450,80),('Selve',-650,2400,75)]
# ---- strade: cammino minimo su griglia 32 m
g=4; hs=H[::g,::g]; n=N//g; wet=(dm[::g,::g]<30)
def via(a,b,usa):
    ix=lambda p:(int((p[1]+L/2)/cs/g),int((p[0]+L/2)/cs/g)); s,e=ix(a),ix(b); D={s:0};Q=[(0,s)];pr={}
    while Q:
        d,u=heapq.heappop(Q)
        if u==e:break
        if d>D[u]:continue
        for i,j in((0,1),(1,0),(0,-1),(-1,0),(1,1),(1,-1),(-1,1),(-1,-1),(1,2),(2,1),(-1,2),(2,-1),(1,-2),(-2,1),(-1,-2),(-2,-1)):
            v=(u[0]+i,u[1]+j)
            if not(0<=v[0]<n and 0<=v[1]<n):continue
            l=math.hypot(i,j)*cs*g; k=abs(hs[v]-hs[u])/l; c=l*(1+(k/.07)**2+(6 if wet[v] else 0))*(.45 if v in usa else 1)
            if d+c<D.get(v,1e18):D[v]=d+c;pr[v]=u;heapq.heappush(Q,(d+c,v))
    P=[e]
    while P[-1]!=s:P.append(pr[P[-1]])
    usa.update(P); P=np.array([((j+.5)*cs*g-L/2,(i+.5)*cs*g-L/2) for i,j in P[::-1]],float)
    k=np.stack([nd.gaussian_filter1d(P[:,c],1.6,mode='nearest') for c in(0,1)],1); k[0],k[-1]=P[0],P[-1]; return spline(k,40)
usa=set(); C=(1180,-930)
vie=[(C,(620,330),3.4),((620,330),(-1050,520),3.),((-1050,520),(-2250,2750),3.4),((-2250,2750),(-3300,4080),3.),(C,(2050,-800),3.),((2050,-800),(2350,-2450),2.6),((2350,-2450),(4080,-3300),3.),((-1050,520),(-1900,-900),2.4),((-1900,-900),(-4080,-1900),2.6),((620,330),(3000,2700),2.8),((3000,2700),(4080,3500),2.8),((-1050,520),(-650,2400),2.4),((-650,2400),(-2250,2750),2.2),(C,(-300,-2500),2.2),((-300,-2500),(-1700,-4080),2.4)]
strade=[(via(a,b,usa),w) for a,b,w in vie]
# spiana leggermente sotto le strade
seg=[]
def segm(P,w,k,step):
    l=0
    for a,b in zip(P[:-1],P[1:]):
        q=float(np.hypot(*(b-a)))
        if q>.01: seg.append([*a,*b,w,k,l,0]); l+=q
for P,w in strade: segm(P,w,0,0)
nstr=len(seg)
for P,w in((marta,11.,),(savino,1.9),(fosso,1.7),(fosso2,1.7)): segm(P[::1],w,1,0)
seg=np.array(seg,np.float32)
def vicino(s):
    best=np.full((N,N),1e9);idx=np.zeros((N,N),np.uint16)
    for i,(ax_,az,bx,bz,*_) in enumerate(s):
        m=44; i0,i1=[int(np.clip((v+L/2)/cs,0,N)) for v in(min(ax_,bx)-m,max(ax_,bx)+m+cs)];j0,j1=[int(np.clip((v+L/2)/cs,0,N)) for v in(min(az,bz)-m,max(az,bz)+m+cs)]
        if i0>=i1 or j0>=j1:continue
        x,z=X[j0:j1,i0:i1],Z[j0:j1,i0:i1];dx,dz=bx-ax_,bz-az;t=np.clip(((x-ax_)*dx+(z-az)*dz)/(dx*dx+dz*dz),0,1);d=np.hypot(x-ax_-t*dx,z-az-t*dz)
        B=best[j0:j1,i0:i1];q=d<np.minimum(B,m);B[q]=d[q];idx[j0:j1,i0:i1][q]=i+1
    return best,idx
dr,ir=vicino(seg[:nstr]); dw,iw=vicino(seg[nstr:]); iw=np.where(iw>0,iw+nstr,0).astype(np.uint16)
Hs=nd.gaussian_filter(H,2.2); k=1-sm(3,16,dr); H=H*(1-k)+Hs*k
# ---- particelle (stesso calcolo in JS e GLSL)
CW,CH,TH=88.,58.,math.radians(38); NI,NJ=160,240
ct,st=math.cos(TH),math.sin(TH)
def warp(x,z):
    qx=x*ct+z*st;qz=-x*st+z*ct; return qx+22*np.sin(qz/210+1.3)+9*np.sin(qz/77),qz+20*np.sin(qx/260+.4)+7*np.sin(qx/91+2)
def unwarp(a,b):
    qx,qz=a,b
    for _ in range(12): qx,qz=a-22*np.sin(qz/210+1.3)-9*np.sin(qz/77),b-20*np.sin(qx/260+.4)-7*np.sin(qx/91+2)
    return qx*ct-qz*st,qx*st+qz*ct
J,I=np.mgrid[0:NJ,0:NI]; jx=rs.randint(0,256,(NJ,NI));jz=rs.randint(0,256,(NJ,NI))
def riga(j): j=np.clip(j,0,NJ-1); return (j-NJ//2+(jz[j,0]/255-.5)*.5)*CH
def obl(j): return (jz[np.clip(j,0,NJ-1),1]/255-.5)*.5
def col(i,j): i=np.clip(i,0,NI-1);j=np.clip(j,0,NJ-1); return (i-NI//2+(j*.381966)%1+(jx[j,i]/255-.5)*.56)*CW
B=(riga(J)+np.where(J<NJ-1,riga(J+1),riga(J)+CH))/2; A=(col(I,J)+np.where(I<NI-1,col(I+1,J),col(I,J)+CW))/2; PX,PZ=unwarp(A,B)
smp=lambda F,x,z:nd.map_coordinates(F,[(np.asarray(z)+L/2)/cs-.5,(np.asarray(x)+L/2)/cs-.5],order=1,mode='nearest')
slo=smp(nd.gaussian_filter(slope,2.5),PX,PZ);sl=smp(nd.maximum_filter(slope,9),PX,PZ);h=smp(H,PX,PZ);rdw=smp(dm,PX,PZ);rds=smp(np.minimum(ds,np.minimum(d3,d4)),PX,PZ);dro=smp(np.minimum(dr,200),PX,PZ)
dv=np.min([np.hypot(PX-x,PZ-z)/(r+520*(1.6 if r>150 else .85 if r>95 else .72)) for _,x,z,r in V],0); inv=np.min([np.hypot(PX-x,PZ-z)-r for _,x,z,r in V],0)
n1=smp(nz(700,40),PX,PZ);n2=smp(nz(330,41),PX,PZ); rn=rs.rand(NJ,NI);r2n=rs.rand(NJ,NI)
s_=(PX-PZ)*r2; piana=sm(420,60,rdw)*sm(3300,1500,s_)
sc=1.25-dv+.75*piana+.33*n1+.12*n2+.25*sm(-4800,-2500,-np.abs(s_+3300))+.25*(dro<120)
ok=(slo<.15)&(sl<.42)&(rdw>32)&(rds>14)&(inv>-8)&(s_>-4950)&(np.abs(PX)<3990)&(np.abs(PZ)<3990)
colt=ok&(sc>.47)
T=np.zeros((NJ,NI),np.uint8) # 0 selvatico 1 farro maturo 2 farro verde 3 fave 4 arato 5 maggese 6 pascolo chiuso 7 vigna 8 oliveto 9 prato da fieno
c=rn+.10*n2; ty=np.select([c<.30,c<.42,c<.53,c<.64,c<.76,c<.93],[1,2,3,4,5,6],9)
T[colt]=ty[colt]
T[colt&(slo>.035)&(n2>.35)&(rn<.75)&(rdw>200)]=7
T[colt&(slo>.045)&(n2<-.75)&(rn<.7)&(rdw>200)]=8
T[colt&(rdw<120)&(rn<.55)]=9
T[colt&(inv<70)&(r2n<.4)]=3
VL=smp((nd.gaussian_filter(slope,2)),PX,PZ)
print('ettari coltivati',(T>0).sum()*CW*CH/1e4,{i:round((T==i).sum()*CW*CH/1e4) for i in range(10)})
# tipo per texel, per togliere il bosco dai campi
qx,qz=warp(X,Z)
def trova(qx,qz):
    j=np.floor(qz/CH).astype(int)+NJ//2; j=np.where(qz<riga(j),j-1,np.where(qz>=riga(j+1),j+1,j)); x=qx-obl(j)*(qz-(riga(j)+riga(j+1))/2); i=np.floor(x/CW-(j*.381966)%1).astype(int)+NI//2; i=np.where(x<col(i,j),i-1,np.where(x>=col(i+1,j),i+1,i)); return np.clip(i,0,NI-1),np.clip(j,0,NJ-1)
ti,tj=trova(qx,qz); tt=T[tj,ti]
campo=nd.gaussian_filter((tt>0).astype(float),1.); dvill=np.min([np.hypot(X-x,Z-z)-r for _,x,z,r in V],0)
# ---- vegetazione
bosco=sm(-.25,.35,.62*nz(620,50)+.3*nz(240,51)+.18*nz(90,52)+1.15*sm(900,3400,S)-.55+1.5*sm(.12,.34,nd.gaussian_filter(slope,2))-.35*sm(-3400,-4600,S)+.5*np.exp(-((S+3000)/900)**2)*(nz(800,53)>.2))
bosco*=1-sm(.0,.35,campo); bosco*=sm(-10,70,dvill)*sm(5,20,dr)*sm(17,30,dm)*sm(-5150,-4800,S)
mac=np.clip(.25+.28*nz(180,60)+.18*nz(60,61)+1.6*sm(.16,.4,slope),0,1)*(1-campo)*sm(-20,30,dvill)*(1-.6*bosco)
nudo=np.clip(1-sm(-52,14,dvill+nz(70,70)*13+nz(26,73)*9),0,1); umid=np.clip(.09+.35*np.exp(-dm/240)+.5*np.exp(-np.minimum(ds,np.minimum(d3,d4))/90)+.35+.12*nz(500,71)+.08*nz(150,72)-.1*sm(-2000,-4500,S),0,1)
q8=lambda a:np.clip(a*255+.5,0,255).astype(np.uint8)
Vm=np.stack([q8(bosco),q8(mac),q8(nudo),q8(umid)],-1)
# ---- villaggi: capanne, recinti, oggetti
O=[] # tipo,x,z,rot,scala
occ=[]
def libero(x,z,r): return all((x-a)**2+(z-b)**2>(r+c)**2 for a,b,c in occ)
def posa(t,x,z,r,rot=None,s=1.,f=False):
    if not f and (not libero(x,z,r) or at(slope,x,z)>.22 or at(dr,x,z)<r*.75+1.6): return False
    occ.append((x,z,r)); O.append([t,x,z,rot if rot is not None else rs.rand()*6.283,s]); return True
for nome,vx,vz,R in V:
    k={165:88,112:36,100:26}.get(R,11); m=0;tr=0
    piazza=20 if R>150 else 11; ang=math.atan2(0,1)
    px,pz=vx+(14 if R>150 else 8),vz+(16 if R>150 else 9); posa('falo',px,pz,3,f=True); occ.append((px,pz,piazza))
    if R>=165:
        for t,dx,dz in(('stazzo',-48,34),('stazzo',62,-30),('fornace',46,46),('fucina',-24,-44),('aia',-86,12),('stalla_buoi',88,30),('granaio_pali',30,-34),('granaio_pali',44,-40),('fienile',100,2),('pozzo',-16,18)):
            for q in range(30):
                if posa(t,vx+dx+rs.randn()*q*.8,vz+dz+rs.randn()*q*.8,{'stazzo':12,'aia':9}.get(t,6)):break
    else:
        for t in(['stazzo','granaio_pali','aia','pozzo'] if R>95 else ['stazzo','granaio_pali']):
            for q in range(60):
                a=rs.rand()*6.28;d=R*(.25+.4*rs.rand())
                if posa(t,vx+math.cos(a)*d,vz+math.sin(a)*d,{'stazzo':12,'aia':9}.get(t,5)):break
    while m<k and tr<4000:
        tr+=1;a=rs.rand()*6.283;d=(piazza+6)+(R*.8-piazza)*rs.rand()**.8*min(1,(m+8)/k+.25); x,z=vx+math.cos(a)*d*1.15,vz+math.sin(a)*d*.8
        t=['capanna_ovale','capanna_rettangolare','capanna_grande'][rs.choice(3,p=[.5,.32,.18])]
        rot=math.atan2(z-pz,-(x-px))+(rs.randn()*.45)
        if posa(t,x,z,4.7,rot,1.08+rs.rand()*.24): 
            m+=1
            for o in range(rs.randint(2,6)):
                b=rs.rand()*6.28; tt_=['dolio','dolio','cesto','legno_duro_catasta','farro_sacco','legnaia'][rs.randint(6)]; O.append([tt_,x+math.cos(b)*(4.4+(1 if tt_=='legnaia' else 0)),z+math.sin(b)*(3.9+(1.6 if tt_=='legnaia' else 0)),rs.rand()*6.28,1.])
    print(nome,m,round(float(at(H,vx,vz))),'m')
# recinti dei pascoli chiusi e siepi ai bordi dei campi
Tr=T; rec=[];alb=[]
lati=[]
for j in range(2,NJ-2):
    for i in range(2,NI-2):
        t=T[j,i]; mz=(riga(j)+riga(j+1))/2; z0,z1=riga(j),riga(j+1); o=obl(j)
        if t or T[j,i-1]: lati.append(((col(i,j)+o*(z0-mz),z0),(col(i,j)+o*(z1-mz),z1),t,T[j,i-1]))
        # lato basso: spezzato dove cambia il vicino
        xa,xb=col(i,j)+o*(z0-mz),col(i+1,j)+o*(z0-mz); xs=np.linspace(xa,xb,9); _i,_j=trova((xs[:-1]+xs[1:])/2,np.full(8,z0-.5)); v=T[_j,_i]; k=0
        for q in range(1,9):
            if q==8 or v[q]!=v[k]:
                if t or v[k]: lati.append(((xs[k],z0),(xs[q],z0),t,v[k]))
                k=q
for P0,P1,tp,tq in lati:
    P0,P1=np.array(P0),np.array(P1)
    n=max(1,int(round(np.hypot(*(P0-P1))/2.4))); 
    if n>90:continue
    t=np.linspace(0,1,n+1)[:,None]; w_=P0*(1-t)+P1*t; x,z=unwarp(w_[:,0],w_[:,1])
    if np.abs(x).max()>4000 or np.abs(z).max()>4000:continue
    if (tp==6)!=(tq==6) or (tp==6 and rs.rand()<.5):
        for i in range(n):
            mx,mz=(x[i]+x[i+1])/2,(z[i]+z[i+1])/2
            if at(dr,mx,mz)<4.5 or at(dw,mx,mz)<5:continue
            rec.append([mx,mz,math.atan2(-(z[i+1]-z[i]),x[i+1]-x[i]),math.hypot(x[i+1]-x[i],z[i+1]-z[i])])
    elif rs.rand()<.42 and not(tp and tq and rs.rand()<.25):
        for i in range(n):
            if rs.rand()<.24 and at(dr,x[i],z[i])>5 and at(dw,x[i],z[i])>4: alb.append([x[i]+rs.randn()*.6,z[i]+rs.randn()*.6,[0,1,2,5,5,1][rs.randint(6)],.32+.5*rs.rand()**1.5])
# alberi di riva
for P,w,pp in((marta,17,.62),(savino,5,.5),(fosso,5,.5),(fosso2,5,.5)):
    d=np.gradient(P,axis=0);d/=np.linalg.norm(d,axis=1,keepdims=True)
    for i in range(len(P)):
        for s in(-1,1):
            for r in range(3):
                if rs.rand()<pp*.62:
                    o=s*(w+rs.rand()**2*22);x=P[i,0]-d[i,1]*o+rs.randn()*8;z=P[i,1]+d[i,0]*o+rs.randn()*8
                    if abs(x)<4090 and abs(z)<4090 and at(dr,x,z)>7 and at(S,x,z)>-5100 and at(dm,x,z)>14:alb.append([x,z,[4,4,3,2,4][rs.randint(5)],.5+.45*rs.rand()])
# alberi sparsi nei villaggi e nei pascoli
for _ in range(5200):
    x,z=(rs.rand(2)-.5)*8180
    if at(bosco,x,z)<.3 and at(campo,x,z)<.05 and at(dr,x,z)>6 and at(dm,x,z)>16 and at(S,x,z)>-4900 and at(dvill,x,z)>-60 and rs.rand()<.55: alb.append([x,z,[0,0,1,5,1,5][rs.randint(6)],.45+.5*rs.rand()])
for _,vx,vz,R in V:
    for k in range(int(R/3.6)):
        a=rs.rand()*6.28;d=R*(.35+.75*rs.rand());x,z=vx+math.cos(a)*d*1.1,vz+math.sin(a)*d*.85
        if libero(x,z,5) and at(dr,x,z)>5 and at(slope,x,z)<.4:alb.append([x,z,[0,8,1,8,6][rs.randint(5)],.5+.4*rs.rand()])
print('strade seg',nstr,'recinti',len(rec),'alberi',len(alb),'oggetti',len(O),'bosco km2',bosco.mean()*L*L/1e6)
# palizzata della Civita: lungo il ciglio nella parte ovest
pal=[]
a=np.linspace(0,2*np.pi,260,endpoint=False)
def ciglio(t):
    for d in np.arange(186+16*math.sin(3*t+1)+9*math.sin(5*t),90,-3.):
        x,z=1180+math.cos(t)*d*1.05,-930+math.sin(t)*d*.8
        if at(slope,x,z)<.2 and at(eC,x,z)<-10:return x,z
    return 1180+math.cos(t)*90,-930+math.sin(t)*70
Q=np.array([ciglio(t) for t in a]); Q=np.stack([nd.gaussian_filter1d(Q[:,c],1.6,mode='wrap') for c in(0,1)],1); Q=np.vstack([Q,Q[:1]]); l=np.r_[0,np.cumsum(np.hypot(*np.diff(Q,axis=0).T))]
u=np.arange(0,l[-1],2.4);Q=np.c_[np.interp(u,l,Q[:,0]),np.interp(u,l,Q[:,1])]
for i in range(len(Q)-1):
    mx,mz=(Q[i]+Q[i+1])/2
    if at(dr,mx,mz)>5:pal.append([mx,mz,math.atan2(-(Q[i+1,1]-Q[i,1]),Q[i+1,0]-Q[i,0]),2.4])
print('palizzata',len(pal))
# ================= regione
RN=640; LA0,LA1,LO0,LO1=41.62,43.98,9.95,12.95; km=111.32; clat=math.cos(math.radians(42.8))
W=(LO1-LO0)*km*clat; Hk=(LA1-LA0)*km; RL=max(W,Hk); pk=RL/RN
prj=lambda la,lo:((lo-(LO0+LO1)/2)*km*clat,-(la-(LA0+LA1)/2)*km)
rx=(np.arange(RN)+.5)*pk-RL/2; RX,RZ=np.meshgrid(rx,rx)
costa=[(44.2,10.05),(43.98,10.17),(43.87,10.24),(43.68,10.27),(43.55,10.30),(43.49,10.32),(43.40,10.41),(43.35,10.45),(43.30,10.49),(43.24,10.53),(43.10,10.54),(43.01,10.53),(43.00,10.49),(42.965,10.49),(42.93,10.51),(42.925,10.55),(42.955,10.62),(42.93,10.70),(42.92,10.76),(42.87,10.77),(42.80,10.74),(42.765,10.80),(42.76,10.88),(42.72,10.98),(42.65,11.01),(42.60,11.08),(42.55,11.13),(42.50,11.19),(42.445,11.165),(42.435,11.09),(42.38,11.09),(42.365,11.16),(42.40,11.22),(42.41,11.30),(42.38,11.45),(42.33,11.58),(42.22,11.70),(42.09,11.79),(42.035,11.82),(42.03,11.87),(42.02,11.96),(41.95,12.06),(41.85,12.18),(41.77,12.21),(41.73,12.28),(41.62,12.46),(41.4,12.75)]
from PIL import Image,ImageDraw
def poly(P):
    im=Image.new('L',(RN*2,RN*2));ImageDraw.Draw(im).polygon([((x+RL/2)/pk*2,(z+RL/2)/pk*2) for x,z in P],fill=255);return np.array(im.resize((RN,RN),Image.BOX))/255.
pc=spline([prj(*p) for p in costa],1.2); terra=poly([tuple(p) for p in pc]+[(400,400),(400,-400),(pc[0][0],-400)])
elba=[(42.80,10.10),(42.81,10.17),(42.80,10.24),(42.82,10.33),(42.87,10.39),(42.86,10.43),(42.80,10.43),(42.72,10.42),(42.75,10.36),(42.74,10.24),(42.72,10.17),(42.76,10.10)]
isole=[elba]+[[(la+r*math.cos(t)/km*1.3,lo+r*math.sin(t)/km/clat*.8) for t in np.linspace(0,6.28,14)[:-1]] for la,lo,r in((42.36,10.90,3.6),(42.25,11.10,1.5),(42.59,10.09,2.),(43.04,9.83,3.5))]
for i in isole: terra=np.maximum(terra,poly([prj(*p) for p in i]))
rn_=lambda lam,s:noise(RN,lam,s,pk)
dc=nd.distance_transform_edt(terra>.5)*pk; dsea=nd.distance_transform_edt(terra<=.5)*pk
R=np.minimum(dc*7,60)+np.clip(dc-12,0,60)*2.2
ex=lambda la,lo,h,r,p=1.35:h*np.exp(-(((RX-prj(la,lo)[0])**2+(RZ-prj(la,lo)[1])**2)/(r*r))**(p/2))
cime=[(42.888,11.623,1450,9),(42.41,12.20,760,6.5),(42.15,11.93,420,8),(42.246,12.50,560,1.8),(42.14,12.20,330,8),(42.60,11.93,430,14),(42.405,11.13,600,3.2),(42.63,11.09,390,4),(42.77,10.17,960,4.4),(42.82,10.41,480,2.6),(43.17,10.95,820,8),(43.05,10.95,620,10),(43.13,11.05,760,6),(43.0,10.72,400,7),(42.93,11.87,880,4.5),(43.05,11.45,380,9),(43.40,10.86,420,6),(43.74,10.55,880,5.5),(43.98,10.32,1600,7),(43.5,10.42,400,6),(41.74,12.71,860,6.5),(42.36,10.90,460,2),(43.48,11.40,700,7),(43.60,11.32,560,8),(43.35,11.35,350,10),(43.64,11.66,1350,6),(43.55,11.70,900,6),(43.87,11.71,1400,7),(42.32,11.9,120,14),(42.85,11.35,350,8),(42.72,11.45,480,9),(43.14,11.95,250,12),(43.27,12.05,600,7),(43.10,12.25,450,7)]
for la,lo,h_,r in cime:R=np.maximum(R,0)+ex(la,lo,h_,r)*(1 if h_>300 else .7)
def catena(P,h_,r):
    global R; p=spline([prj(*q) for q in P],2.); from scipy.spatial import cKDTree
    d,_=cKDTree(p).query(np.c_[RX.ravel(),RZ.ravel()]);R=R+h_*np.exp(-(d.reshape(RN,RN)/r)**1.5)
catena([(44.2,10.6),(44.02,11.05),(43.93,11.5),(43.80,11.85),(43.66,12.15),(43.50,12.42),(43.36,12.72),(43.1,12.88),(42.9,13.0)],1150,15)
catena([(42.87,12.52),(42.75,12.56),(42.66,12.58)],750,6);catena([(42.62,12.85),(42.45,12.72),(42.28,12.75),(42.10,12.85),(41.98,12.95)],850,9)
R*=1+.16*rn_(9,1)+.10*rn_(4,2); R+=np.clip(np.abs(rn_(7,4))*38+rn_(3,3)*14,0,150)*sm(4,30,dc)
fiumi={'Tevere':([(43.79,12.05),(43.57,12.13),(43.46,12.22),(43.30,12.34),(43.09,12.44),(42.98,12.41),(42.83,12.44),(42.76,12.37),(42.70,12.25),(42.60,12.27),(42.46,12.36),(42.40,12.46),(42.30,12.47),(42.22,12.57),(42.13,12.61),(42.03,12.55),(41.95,12.49),(41.88,12.46),(41.80,12.38),(41.74,12.24)],1.),'Arno':([(43.82,11.72),(43.69,11.81),(43.54,11.80),(43.53,11.60),(43.63,11.47),(43.76,11.43),(43.77,11.25),(43.77,11.09),(43.72,10.95),(43.68,10.75),(43.66,10.60),(43.71,10.40),(43.68,10.27)],.9),
'Ombrone':([(43.36,11.50),(43.2,11.51),(43.12,11.46),(43.0,11.40),(42.93,11.28),(42.83,11.18),(42.72,11.10),(42.65,11.01)],.7),'Cecina':([(43.18,10.98),(43.30,10.90),(43.33,10.72),(43.30,10.49)],.45),'Albegna':([(42.74,11.52),(42.62,11.42),(42.55,11.28),(42.50,11.19)],.45),'Fiora':([(42.84,11.60),(42.68,11.66),(42.52,11.65),(42.42,11.62),(42.33,11.57)],.45),'Marta':([(42.53,11.92),(42.42,11.88),(42.30,11.80),(42.26,11.74),(42.22,11.70)],.45),'Paglia':([(42.86,11.70),(42.80,11.85),(42.73,12.08),(42.70,12.22)],.5),'Clanis':([(43.46,11.85),(43.25,11.88),(43.06,11.96),(42.9,12.0),(42.74,12.11)],.55),'Mignone':([(42.18,12.08),(42.20,11.95),(42.17,11.85),(42.17,11.74)],.4)}
fout=[]
from scipy.spatial import cKDTree
smr=lambda A_,x,z:nd.map_coordinates(A_,[(np.asarray(z)+RL/2)/pk-.5,(np.asarray(x)+RL/2)/pk-.5],order=1,mode='nearest')
for nome,(P,w_) in fiumi.items():
    p=meandri(spline([prj(*q) for q in P],.8),.55,7,len(nome)*1.); z=np.minimum.accumulate(np.maximum(smr(nd.minimum_filter(R,9),p[:,0],p[:,1]),0)); z=nd.gaussian_filter1d(z,4); z[-1]=0
    d,i=cKDTree(p).query(np.c_[RX.ravel(),RZ.ravel()]);d=d.reshape(RN,RN);i=i.reshape(RN,RN); v=z[i]+(np.maximum(d-.8-2*w_,0)*55+np.maximum(d-.8-2*w_,0)**2*14); R=np.where(v<R,v+(R-v)*.12,R); fout.append(dict(n=nome,w=w_,p=[[round(float(a),2),round(float(b),2)] for a,b in p]))
laghi=[('Volsinii',42.595,11.935,7.,6.1,305),('Sabatinus',42.122,12.232,4.6,4.3,164),('Ciminus',42.318,12.172,2.1,2.3,507),('Trasumennus',43.135,12.105,6.6,5.9,258),('Prilius',42.80,11.01,5.2,3.4,0),('Clanis, paludi',43.04,11.985,1.4,4.0,250),('Albano',41.75,12.67,1.5,1.9,293)]
lago=np.zeros((RN,RN))
wb=rn_(9,9)
for n_,la,lo,a_,b_,q in laghi:
    x,z=prj(la,lo); e=np.hypot((RX-x)/a_,(RZ-z)/b_)+.07*wb; m=sm(1.05,.98,e); R=np.where(e<1.9,np.maximum(R*sm(.9,1.5,e)+q*(1-sm(.9,1.5,e)),q),R); R=np.where(e<1.02,q,R); lago=np.maximum(lago,m)
R=np.where(terra>.5,np.maximum(R,2),-np.minimum(dsea*9,120)-2); R=nd.gaussian_filter(R,.6)
rbos=np.clip(.5+.42*rn_(14,12)+.25*rn_(5,13)+.10*rn_(2.2,14)+.5*sm(150,700,R)-.35*sm(60,0,R)-.6*sm(1450,1900,R),0,1)
rcol=np.zeros((RN,RN)); D=json.load(open(str(__import__('pathlib').Path(__file__).resolve().parent.parent)+'/data/strategia/italia_753.json')); cit=[]
for i in D['insediamenti']:
    if LA0+.03<i['lat']<LA1 and LO0<i['lon']<LO1-.03:
        x,z=prj(i['lat'],i['lon']); cit.append(dict(n=i['nome'],p=i['popolo'],a=i['abitanti'],x=round(x,2),z=round(z,2),t=i['terreno'],c=i['costa'],r=i['produce'])); rcol=np.maximum(rcol,np.exp(-((RX-x)**2+(RZ-z)**2)/(2.2+i['abitanti']/900)**2))
rcol=np.clip(rcol*1.25+.25*(rn_(8,20)>.9)*sm(400,100,R),0,1)*(R>1)*(1-lago); rbos*=1-.85*rcol
# ---- orizzonte: 72 km attorno, quota regionale fuori dall'area, sfumata
FN=288; FL=72000.; fx=(np.arange(FN)+.5)*FL/FN-FL/2; FX,FZ=np.meshgrid(fx,fx); cx_,cz_=prj(42.262,11.770)
FR=smr(R,cx_+(FX-1250)/1000,cz_+(FZ+950)/1000); fs=(FX-FZ)*r2; loc=np.interp(fs,[-9000,-6500,-5300,-5150,-4200,-2600,-900,500,2500,5800,14000],[-40,-8,-3,1.5,8,24,46,70,112,175,230]); 
dd=np.maximum(np.abs(FX),np.abs(FZ)); k=sm(4500,13000,dd); F=loc*(1-k)+FR*k+np.where(fs>-4000,1,0)*noise(FN,2600,77,250)*9*sm(4000,7000,dd)
inn=dd<4096+500; Fi=nd.map_coordinates(H,[np.clip((FZ+L/2)/cs-.5,0,N-1),np.clip((FX+L/2)/cs-.5,0,N-1)],order=1,mode='nearest'); kk=sm(3900,6200,dd); F=Fi*(1-kk)+F*kk; F=np.where(dd<3950,F-60,F)
# ---- uscita
def z8(a):
    a=np.ascontiguousarray(a); return base64.b64encode(zlib.compress(a.tobytes(),9)).decode()
def d16(a,o,s):
    q=np.clip(np.round((a+o)*s),0,65535).astype(np.uint16); d=q.copy(); d[:,1:]=q[:,1:]-q[:,:-1]; return z8(np.stack([d&255,d>>8]).astype(np.uint8))
out=dict(H=d16(H,50,100),V=z8(Vm.transpose(2,0,1)),I=z8(np.stack([ir&255,ir>>8,iw&255,iw>>8]).astype(np.uint8)),seg=z8(seg),P=z8(np.stack([T,jx,jz,rs.randint(0,256,(NJ,NI))]).astype(np.uint8)),nseg=len(seg),
 F=d16(F,300,10),R=d16(R,200,10),RV=z8(np.stack([q8(rbos),q8(rcol),q8(lago)])),RL=RL,fiumi=fout,laghi=[[a,*map(lambda v:round(v,2),prj(b,c_)),q] for a,b,c_,_,_,q in laghi],citta=cit,
 O=[[o[0],round(o[1],2),round(o[2],2),round(o[3],2),round(o[4],2)] for o in O],rec=z8(np.array(rec,np.float32)),pal=z8(np.array(pal,np.float32)),alb=z8(np.array(alb,np.float32)),vill=[[a,b,c_,d] for a,b,c_,d in V],marta=[[round(float(p[0]),1),round(float(p[1]),1),round(max(.03,84-84*q-.75),2)] for p,q in zip(marta,np.r_[0,np.cumsum(np.hypot(*np.diff(marta,axis=0).T))]/np.hypot(*np.diff(marta,axis=0).T).sum())])
json.dump(out,open('pagina/mondo.json','w'),separators=(',',':'),ensure_ascii=False)
import os;print('MB',os.path.getsize('pagina/mondo.json')/1e6,'RL',RL,len(cit))
# anteprime
def omb(h_,c):
    a,b=np.gradient(h_,c);return np.clip(.55+(-b*.6+a*.6)*1.2,0.1,1.2)
pal_=np.array([[120,130,70],[215,180,90],[140,160,70],[90,120,55],[125,90,60],[165,150,100],[130,155,75],[110,130,60],[125,135,85],[170,175,90]]);im=pal_[tt]*omb(H,cs)[...,None]
im=im*(1-bosco[...,None]*.75)+np.array([45,65,30])*bosco[...,None]*.75; im[nudo>.5]=[170,135,95]; im[dr<5]=[225,200,150]; im[dm<13]=[60,100,130]; im[H<0]=[50,90,130]
Image.fromarray(np.clip(im,0,255).astype(np.uint8)).save('ant_terr.png')
o=omb(R*3/1000,pk);im=np.stack([110+R*.06,130+R*.03,80+R*.04],-1)*o[...,None]; im=im*(1-.5*rbos[...,None])+np.array([40,60,30])*.5*rbos[...,None]; im[R<=0]=[50,90,130]; im[lago>.5]=[60,110,150]
for f in fout:
    for x,z in f['p']:
        a,b=int((x+RL/2)/pk),int((z+RL/2)/pk)
        if 0<=a<RN and 0<=b<RN: im[b,a]=[70,130,180]
for c in cit: a,b=int((c['x']+RL/2)/pk),int((c['z']+RL/2)/pk); im[b-2:b+3,a-2:a+3]=[220,60,40]
Image.fromarray(np.clip(im,0,255).astype(np.uint8)).save('ant_reg.png')
