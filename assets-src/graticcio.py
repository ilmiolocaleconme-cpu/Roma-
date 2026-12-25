# Texture del graticcio (rami intrecciati attorno a paletti): colore e normali, ripetibile, disegnata da qui.
import numpy as np
from PIL import Image
rng=np.random.default_rng(4);N=512;Y,X=np.mgrid[0:N,0:N].astype(float)
def per(fx,fy,s):
    r=np.random.default_rng(s);o=0
    for i in range(1,5):
        for _ in range(3):
            a,b=r.integers(0,fx*i+1),r.integers(0,fy*i+1);o=o+np.sin(2*np.pi*(a*X+b*Y)/N+r.uniform(0,6.28))/i
    return o/5
H=np.full((N,N),-1.6);C=np.zeros((N,N,3))+[30,22,14]
grana=per(3,60,1)
for s in range(2): # paletti
    x0=N/4+s*N/2;d=(X-x0)/17;m=abs(d)<1;h=np.where(m,np.sqrt(np.clip(1-d*d,0,1))*.9-.25,-9);u=h>H;H=np.where(u,h,H);c=np.array([112,86,58])*(1+.12*per(40,3,9)[...,None]);C=np.where(u[...,None],c,C)
R=15
for k in range(R):
    r=rng.uniform(17,23);w=sum(rng.uniform(1,3)*np.sin(2*np.pi*f*X/N+rng.uniform(0,6.28)) for f in(1,2,3))
    y0=(k+.5+rng.uniform(-.12,.12))*N/R+w;d=((Y-y0+N/2)%N-N/2)/(r*(1+.12*np.sin(2*np.pi*X/N*rng.integers(1,3)+k)))
    onda=np.cos(2*np.pi*(X-N/4)/N)*(1 if k%2 else -1)
    m=abs(d)<1;h=np.where(m,np.sqrt(np.clip(1-d*d,0,1))*.8+onda*.75,-9);u=h>H;H=np.where(u,h,H)
    b=np.array([[150,118,80],[128,98,66],[168,138,98],[116,92,66],[140,104,66]][rng.integers(5)])*rng.uniform(.88,1.1)
    c=b*(1+.16*np.sin(d*9+per(2,30,20+k)*3)[...,None]*.6+.12*per(5,40,50+k)[...,None]);c=c*(.55+.45*np.sqrt(np.clip(1-d*d,0,1)))[...,None]
    C=np.where(u[...,None],c,C)
C*=np.clip(.62+.28*(H+.6),.3,1.08)[...,None]
Image.fromarray(np.clip(C,0,255).astype('uint8')).save('public/poderi/graticcio_col.jpg',quality=88)
import cv2;G=cv2.GaussianBlur(np.pad(H,8,'wrap'),(0,0),1.5)[8:-8,8:-8]+.05*grana
gx=(np.roll(G,-1,1)-np.roll(G,1,1))*4;gy=(np.roll(G,-1,0)-np.roll(G,1,0))*4;n=np.stack([-gx,gy,np.ones_like(G)*1.2],-1);n/=np.linalg.norm(n,axis=-1,keepdims=True)
Image.fromarray(((n*.5+.5)*255).astype('uint8')).save('public/poderi/graticcio_nor.jpg',quality=88)
