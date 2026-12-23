// Shader della scena. Le particelle dei campi si calcolano con la stessa formula qui e in motore.js (funzione particella).
const GL_COMUNE = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D; precision highp sampler2DShadow;
uniform vec3 uCam,uSole,uNebbia; uniform float uT,uFog; uniform mat4 uVP,uOM; uniform vec4 uOInfo; // uOInfo: attiva, texel, -, -
const float L=8192.;
`;
const GL_LUCE = `
uniform sampler2DShadow uOmbra; uniform sampler2D uRum;
vec3 cieloCol(vec3 d){ float h=max(d.y,0.); vec3 c=mix(vec3(.62,.72,.82),vec3(.17,.36,.68),pow(h,.55)); float s=max(dot(d,uSole),0.); c+=vec3(1.,.72,.42)*(pow(s,8.)*.16+pow(s,60.)*.25); return c; }
float ombra(vec3 p,vec3 n){ if(uOInfo.x<.5)return 1.; vec4 q=uOM*vec4(p+n*uOInfo.z,1.); vec3 c=q.xyz*.5+.5; if(any(lessThan(c,vec3(.004)))||any(greaterThan(c,vec3(.996))))return 1.;
 float s=0.,t=uOInfo.y; s+=texture(uOmbra,c+vec3(-t,-t*.4,-.0004)); s+=texture(uOmbra,c+vec3(t,t*.4,-.0004)); s+=texture(uOmbra,c+vec3(-t*.4,t,-.0004)); s+=texture(uOmbra,c+vec3(t*.4,-t,-.0004)); s*=.25;
 float b=smoothstep(.42,.5,max(abs(c.x-.5),abs(c.y-.5))); return mix(s,1.,b); }
float nuvole(vec2 p){ float n=texture(uRum,p/5200.+vec2(uT*.0011,uT*.0005)).r*.65+texture(uRum,p/1900.+vec2(uT*.0019,0.)).g*.35; return mix(.52,1.,smoothstep(.60,.47,n)); }
vec3 luce(vec3 a,vec3 n,float ao,float sh){ float d=max(dot(n,uSole),0.); return a*(vec3(3.15,2.62,1.92)*d*sh+mix(vec3(.30,.25,.17),vec3(.48,.60,.80),n.y*.5+.5)*ao*.92); }
vec3 finale(vec3 c,vec3 p){ vec3 v=p-uCam; float d=length(v); vec3 r=v/d; float k=1.-exp(-pow(d*uFog,1.25)*mix(1.,.45,clamp(max(p.y,uCam.y)/900.,0.,1.))); vec3 f=mix(uNebbia,vec3(.98,.80,.58),pow(max(dot(r,uSole),0.),5.)*.45); c=mix(c,f,k);
 c*=.56; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); c=pow(clamp(c,0.,1.),vec3(1./2.2)); float g=dot(c,vec3(.3,.59,.11)); return mix(vec3(g),c,1.24); }
`;
const GL_QUOTA = `
uniform sampler2D uH;
float qh(ivec2 i){return texelFetch(uH,clamp(i,ivec2(0),ivec2(1023)),0).r;}
float quota(vec2 p){ vec2 g=(p+L*.5)/8.; vec2 c=floor(g); vec2 f=g-c-.5; ivec2 i=ivec2(c); vec3 wx=vec3(.5*(.5-f.x)*(.5-f.x),.75-f.x*f.x,.5*(.5+f.x)*(.5+f.x)),wz=vec3(.5*(.5-f.y)*(.5-f.y),.75-f.y*f.y,.5*(.5+f.y)*(.5+f.y)); float s=0.; for(int j=-1;j<2;j++)for(int k=-1;k<2;k++)s+=qh(i+ivec2(k,j))*wx[k+1]*wz[j+1]; return s; }
`;
const VS_TERR = GL_COMUNE+GL_QUOTA+`
layout(location=0) in vec3 aP; layout(location=5) in vec3 iT; out vec3 vP;
void main(){ vec2 p=iT.xy+aP.xy*iT.z; float h=quota(clamp(p,vec2(-L*.5+4.),vec2(L*.5-4.))); vP=vec3(p.x,h-aP.z*iT.z*.05,p.y); gl_Position=uVP*vec4(vP,1.); }`;
const FS_TERR = GL_COMUNE+GL_LUCE+`
in vec3 vP; out vec4 o; uniform sampler2D uN,uV,uPrato,uSeg; uniform usampler2D uI,uPar;
vec2 warp(vec2 p){ vec2 q=vec2(p.x*${Math.cos(38*Math.PI/180)}+p.y*${Math.sin(38*Math.PI/180)},-p.x*${Math.sin(38*Math.PI/180)}+p.y*${Math.cos(38*Math.PI/180)}); return vec2(q.x+22.*sin(q.y/210.+1.3)+9.*sin(q.y/77.),q.y+20.*sin(q.x/260.+.4)+7.*sin(q.x/91.+2.)); }
const vec2 C=vec2(88.,58.);
uvec4 pt_(int i,int j){return texelFetch(uPar,ivec2(clamp(i,0,159),clamp(j,0,239)),0);}
float riga(int j){ j=clamp(j,0,239); return (float(j-120)+(float(pt_(0,j).z)/255.-.5)*.5)*C.y; }
float col_(int i,int j,float of){ i=clamp(i,0,159); return (float(i-80)+of+(float(pt_(i,j).y)/255.-.5)*.56)*C.x; }
uvec4 particella(vec2 q,out float bordo,out vec2 loc){ int j=int(floor(q.y/C.y))+120; float a=riga(j),b=riga(j+1); if(q.y<a){j--;b=a;a=riga(j);}else if(q.y>=b){j++;a=b;b=riga(j+1);} float ob=(float(pt_(1,j).z)/255.-.5)*.5, of=fract(float(j)*.381966), x=q.x-ob*(q.y-(a+b)*.5); int i=int(floor(x/C.x-of))+80; float c=col_(i,j,of),d=col_(i+1,j,of); if(x<c){i--;d=c;c=col_(i,j,of);}else if(x>=d){i++;c=d;d=col_(i+1,j,of);} bordo=min(min(q.y-a,b-q.y),min(x-c,d-x)); loc=vec2(x-c,q.y-a); return pt_(i,j); }
float seg(uint id,vec2 p,out vec4 inf,out float lat){ inf=vec4(0); lat=99.; if(id==0u)return 99.; int k=int(id)-1; vec4 s=texelFetch(uSeg,ivec2((k&255)*2,k>>8),0); inf=texelFetch(uSeg,ivec2((k&255)*2+1,k>>8),0); vec2 d=s.zw-s.xy; float l=length(d); d/=l; vec2 e=p-s.xy; float t=clamp(dot(e,d),0.,l); lat=e.x*d.y-e.y*d.x; inf.z+=t; return length(e-d*t); }
void main(){
 vec2 p=vP.xz,uv=p/L+.5; float D=distance(vP,uCam); vec4 N=texture(uN,uv),V=texture(uV,uv); vec3 n; n.xz=N.xy*2.-1.; n.y=sqrt(max(1.-dot(n.xz,n.xz),.05));
 float ao=N.z*1.15; vec4 r0=texture(uRum,p/611.),r1=texture(uRum,p/97.+.3),r2=texture(uRum,p/13.7+.7),r3=texture(uRum,p/2.3);
 float vic=1.-smoothstep(25.,190.,D), med=1.-smoothstep(200.,1100.,D);
 vec3 pr=texture(uPrato,p/2.7).rgb*.6+texture(uPrato,mat2(.8,-.6,.6,.8)*p/7.1).rgb*.4; float prL=dot(pr,vec3(.4,.5,.1))/.17; prL=mix(1.,clamp(prL,.35,1.9),.75*vic+.12);
 float um=clamp(V.w+(r0.r-.5)*.7+(r1.g-.5)*.35,0.,1.);
 vec3 erba=mix(vec3(.33,.262,.115),vec3(.088,.112,.036),smoothstep(.15,.72,um)); erba*=mix(.82,1.18,r1.b)*mix(1.,mix(.72,1.3,r2.r),med*.8);
 vec3 col=erba*prL; float ruv=0.; vec4 r4=texture(uRum,p/.47),r5=texture(uRum,p/.13+.2); float mv=1.-smoothstep(6.,38.,D);
 // macchia bassa e sottobosco
 float mc=smoothstep(.50,.62,V.y*.72+r2.g*.34+r1.r*.22-.12); col=mix(col,vec3(.062,.085,.026)*mix(.7,1.4,r3.g),mc*.85*(1.-V.x)); 
 col=mix(col,mix(vec3(.055,.07,.024),vec3(.12,.09,.045),r2.b*med)*mix(.8,1.2,r3.r),smoothstep(.15,.55,V.x)*.92);
 // roccia calcarea sui dirupi
 float sl=1.-n.y; float ro=smoothstep(.055,.15,sl+(r1.r-.5)*.09+(r2.g-.5)*.05); float str=texture(uRum,vec2(p.x+p.y,vP.y*5.)/90.).g; vec3 roc=mix(vec3(.34,.27,.17),vec3(.62,.53,.38),str)*mix(.6,1.25,r2.r)*mix(.75,1.15,r3.g); col=mix(col,roc,ro*(1.-.55*V.x));
 // campi
 if(N.w>.02){ float b; vec2 loc; vec2 q=warp(p); uvec4 t=particella(q,b,loc); int ty=int(t.x); if(ty>0){ float rn=float(t.w)/255.; bool g=(t.w&1u)==1u; float tr=g?q.x:q.y,lu=g?q.y:q.x; float fw=fwidth(tr);
   #define FILE(P) mix(.5+.5*cos(tr*6.2832/P),.5,smoothstep(P*.22,P*.6,fw))
   float gr=mix(.78,1.22,r2.r)*mix(.86,1.14,r3.g*vic+.5*(1.-vic)); vec3 c; 
   vec3 terra=mix(vec3(.17,.092,.045),vec3(.25,.15,.08),rn)*gr;
   if(ty==1){ c=mix(vec3(.50,.325,.105),vec3(.58,.42,.165),rn)*mix(.80,1.10,FILE(1.1))*mix(.86,1.12,r1.g)*gr; }
   else if(ty==2){ c=mix(terra,mix(vec3(.125,.175,.036),vec3(.185,.225,.058),rn),mix(.72,1.,FILE(1.1)))*gr; }
   else if(ty==3){ c=mix(terra*.9,vec3(.085,.15,.035)*mix(.8,1.3,rn),smoothstep(.22,.6,FILE(1.5)+r2.g*.3-.1))*gr; }
   else if(ty==4){ float f=FILE(1.25); c=terra*mix(.55,1.28,f); ruv=(f-.5)*vic; }
   else if(ty==5){ c=mix(vec3(.40,.31,.14),vec3(.30,.27,.11),r1.r)*mix(.86,1.08,FILE(1.1))*gr; }
   else if(ty==6){ c=mix(erba,vec3(.112,.132,.045),.6)*mix(.8,1.15,r1.r)*prL; c=mix(c,vec3(.27,.19,.10),smoothstep(.60,.72,r1.b+.10*r2.g)*.75); }
   else if(ty==7){ float f=FILE(2.6); c=mix(vec3(.30,.21,.12)*gr,vec3(.075,.125,.028),smoothstep(.45,.72,f+(r3.r-.5)*.3)*mix(.6,1.,1.-vic)); }
   else if(ty==8){ c=mix(vec3(.31,.25,.12),erba,.45)*gr; }
   else { c=mix(vec3(.20,.21,.065),vec3(.31,.275,.10),rn)*mix(.85,1.12,texture(uRum,vec2(lu/160.,tr/9.)).r)*prL; }
   // bordo: striscia d'erba e viottolo fra una particella e l'altra
   float e=b+(r2.g-.5)*1.3+(r3.g-.5)*.5; float cs=max(fwidth(b),.25); float k=smoothstep(1.5-cs*.5,2.1+cs*.5,e); vec3 bo=mix(erba*vec3(.72,.86,.7),vec3(.36,.28,.17),smoothstep(.55,.25,e+.3)*.6); col=mix(bo,c,k); if(ty==4)col*=1.-.25*(1.-smoothstep(1.8,3.4,e))*k; } }
 // terra battuta dei villaggi
 float nu=smoothstep(.35,.62,V.z+(r1.r-.5)*.42+(r2.g-.5)*.28); vec3 ter=mix(vec3(.40,.275,.16),vec3(.54,.40,.25),r1.g)*mix(.8,1.16,r2.r)*mix(.84,1.14,r3.r); ter*=mix(1.,mix(.66,1.22,r4.g*.6+r5.r*.4),mv); ter=mix(ter,vec3(.62,.50,.27),smoothstep(.63,.70,r4.b*.55+r2.b*.45)*.55*med); ter=mix(ter,vec3(.24,.165,.10),smoothstep(.60,.70,r1.g*.5+r2.r*.5)*.45); ter=mix(ter,erba*prL,smoothstep(.62,.68,r1.b*.55+r2.g*.45)*.8); ter=mix(ter,vec3(.50,.46,.40)*mix(.7,1.2,r5.g),smoothstep(.70,.74,r5.b*.7+r4.r*.3)*mv*.7); col=mix(col,ter,nu*.95);
 // strade e fossi
 uvec4 I=texelFetch(uI,ivec2(clamp(uv*1024.,vec2(0),vec2(1023))),0); vec4 inf; float lat; float bg=0.;
 float d=seg(I.x+I.y*256u,p,inf,lat); if(d<30.){ float w=inf.x*.5+(r2.r-.5)*1.3; float ex=max(fwidth(d),.2); float k=smoothstep(w+.5+ex,w-.4-ex*.3,d); float al=abs(lat); float ro_=smoothstep(.36,.12,abs(al-.72))*(.7+.3*r3.r); vec3 rc=mix(vec3(.50,.385,.255),vec3(.60,.49,.34),r2.b)*mix(.86,1.12,r3.g); rc=mix(rc,erba*1.1,smoothstep(.34,.05,al)*.55*med*step(.42,r2.g)); rc*=1.-.30*ro_*med; col=mix(col,erba*vec3(.62,.80,.55),smoothstep(w+3.2,w+.6,d)*.55*(1.-nu)); col=mix(col,rc,k); }
 d=seg(I.z+I.w*256u,p,inf,lat); if(d<40.){ float w=inf.x; if(w<5.){ float k=smoothstep(w+.7,w-.3,d+(r2.g-.5)*1.2); col=mix(col,vec3(.075,.12,.035),smoothstep(w+7.,w+1.,d)*.75); col=mix(col,vec3(.055,.085,.075),k); bg=k; } else { col=mix(col,vec3(.42,.35,.24)*mix(.7,1.2,r3.r),smoothstep(w+7.+r1.r*7.,w+2.,d)); } }
 float ri=smoothstep(2.2,.2,vP.y+(r1.r-.5)*1.2)*step(uv.x,.35); col=mix(col,vec3(.60,.51,.36)*mix(.85,1.1,r3.g),ri);
 n.xz+=vec2(r4.r-r4.b+r5.r-r5.b,r4.g-r4.a+r5.g-r5.a)*.5*mv; n.xz+=(vec2(r3.r-r3.b,r3.g-r3.a)*.5+ruv*.5*vec2(${Math.cos(38*Math.PI/180)},${Math.sin(38*Math.PI/180)}))*vic+(vec2(r2.r-r2.b,r2.g-r2.a))*.28*med+(vec2(r1.r-r1.b,r1.g-r1.a))*.16*(1.-bg)*(1.-med*.5); n=normalize(n);
 float sh=ombra(vP,vec3(0,1,0))*nuvole(p); float cb=smoothstep(.1,.7,texture(uV,uv+vec2(-uSole.x,-uSole.z)*0.+vec2(uSole.x,uSole.z)*.0022).x)*(1.-smoothstep(.2,.6,V.x)); sh*=1.-.45*cb*(uOInfo.x>.5?.35:1.);
 vec3 c=luce(col,n,ao,sh); if(bg>0.){ vec3 rv=reflect(normalize(vP-uCam),vec3(0,1,0)); c=mix(c,cieloCol(rv)*.8,bg*.45); }
 o=vec4(finale(c,vP),1.); }`;
const VS_LONT = GL_COMUNE+`
uniform sampler2D uF; layout(location=0) in vec2 aP; out vec3 vP; out vec3 vN; uniform float uFL;
float f(ivec2 i){return texelFetch(uF,clamp(i,ivec2(0),ivec2(287)),0).r;}
void main(){ ivec2 i=ivec2(aP); float c=uFL/288.; vec2 p=(aP+.5)*c-uFL*.5; vP=vec3(p.x,f(i),p.y); vN=normalize(vec3(f(i-ivec2(1,0))-f(i+ivec2(1,0)),2.*c*.55,f(i-ivec2(0,1))-f(i+ivec2(0,1)))); gl_Position=uVP*vec4(vP,1.); }`;
const FS_LONT = GL_COMUNE+GL_LUCE+`
in vec3 vP,vN; out vec4 o; void main(){ if(max(abs(vP.x),abs(vP.z))<4080.)discard; vec4 a=texture(uRum,vP.xz/2900.),b=texture(uRum,vP.xz/640.),c=texture(uRum,vP.xz/7300.);
 float w=smoothstep(.40,.56,a.r*.6+c.g*.5-.05+vP.y/2600.+b.r*.14-.05); vec3 k=mix(vec3(.36,.30,.12),vec3(.15,.19,.05),smoothstep(.3,.7,c.r)); vec3 fi=mix(vec3(.55,.42,.17),vec3(.22,.15,.08),step(.5,b.b)); k=mix(k,fi,smoothstep(.58,.62,b.g*.5+a.b*.5)*.55); k=mix(k,vec3(.045,.066,.022)*mix(.7,1.4,b.r),w); k=mix(k,vec3(.60,.51,.36),smoothstep(3.,.5,vP.y));
 o=vec4(finale(luce(k,normalize(vN),1.,nuvole(vP.xz)),vP),1.); }`;
const VS_ACQ = GL_COMUNE+`
layout(location=0) in vec4 aP; out vec3 vP; out float vB; void main(){ vP=aP.xyz; vB=aP.w; gl_Position=uVP*vec4(vP,1.); }`;
const FS_ACQ = GL_COMUNE+GL_LUCE+`
in vec3 vP; in float vB; out vec4 o; uniform float uMare; void main(){ float D=distance(vP,uCam); float k=uMare>.5?1.:.35; vec2 f=vec2(uT*.012,uT*.008); vec2 q=vP.xz/(uMare>.5?90.:19.); vec4 a=texture(uRum,q+f),b=texture(uRum,q*2.7-f*1.7),c=texture(uRum,q*.21+f*.2); vec3 n=normalize(vec3((a.r-a.b)*.22+(b.g-b.a)*.13,1.,(a.g-a.a)*.22+(b.r-b.b)*.13)); n=normalize(mix(n,vec3(0,1,0),smoothstep(200.,5000.,D)*.8)); vec3 v=normalize(vP-uCam); float fr=.03+.97*pow(1.-max(dot(-v,n),0.),5.); vec3 r=reflect(v,n); r.y=abs(r.y); vec3 fo=uMare>.5?mix(vec3(.02,.095,.13),vec3(.03,.14,.16),c.r):mix(vec3(.045,.095,.085),vec3(.09,.125,.085),smoothstep(.45,1.,abs(vB))); float sh=ombra(vP,vec3(0,1,0)); vec3 col=mix(fo*(.75+.35*sh),cieloCol(r)*mix(.75,1.,sh),fr*.9)+vec3(1.,.8,.55)*pow(max(dot(r,uSole),0.),180.)*1.6*sh; o=vec4(finale(col,vP),uMare>.5?1.:smoothstep(1.,.86,abs(vB))*.96); }`;
const VS_CIELO = `#version 300 es
layout(location=0) in vec2 aP; out vec2 v; void main(){v=aP;gl_Position=vec4(aP,.99999,1.);}`;
const FS_CIELO = GL_COMUNE+GL_LUCE+`
in vec2 v; out vec4 o; uniform mat4 uInv; void main(){ vec4 a=uInv*vec4(v,1.,1.); vec3 d=normalize(a.xyz/a.w-uCam); vec3 c=cieloCol(d); if(d.y>.0){ vec2 q=d.xz/(d.y+.14); float n=texture(uRum,q*.11+uT*.0006).r*.55+texture(uRum,q*.29+.4+uT*.0009).g*.3+texture(uRum,q*.8).b*.15; float k=smoothstep(.49,.68,n)*smoothstep(.0,.16,d.y); c=mix(c,mix(vec3(.93,.92,.92),vec3(.66,.70,.77),smoothstep(.6,.8,n)),k*.85); } c=mix(uNebbia,c,smoothstep(-.01,.17,d.y)); vec3 p=uCam+d*.01; c*=.56; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),1.); }`;
// alberi lontani: fotografia del modello, orientata alla telecamera; pagine = 3 inclinazioni
const VS_FOTO = GL_COMUNE+`
layout(location=0) in vec2 aP; layout(location=5) in vec4 iA; layout(location=6) in vec2 iB; uniform float uBoost,uVicino,uK; uniform vec3 uGuarda; uniform vec4 uDim[9]; out vec2 vU,vQ; out vec3 vP,vR,vS; flat out float vC,vTi,vSp; flat out float vPag;
void main(){ int s=int(iB.x); float sc=iA.w*uBoost*uK; vec4 dm=uDim[s]; vec3 b=iA.xyz; float D=distance(b,uCam); vec3 gu=uGuarda.y>-.5&&uGuarda==vec3(0)?normalize(uCam-(b+vec3(0,dm.y*sc*.5,0))):uGuarda; vec3 ri=normalize(vec3(gu.z,0.,-gu.x)+vec3(1e-5)); vec3 su=cross(gu,ri); float el=asin(clamp(gu.y,-1.,1.)); vPag=el<.38?0.:el<.85?1.:2.; 
 float R=dm.x*sc; vec3 c=b+vec3(0,dm.y*sc*.5,0); vP=c+(ri*aP.x+su*aP.y)*R; if(uVicino>0.&&D<uVicino)vP=vec3(0,-9999,0); vU=aP*.5+.5; if(fract(iB.y*7.)>.5)vU.x=1.-vU.x; vQ=aP; vR=ri; vS=su; vC=float(s); vTi=iB.y; vSp=clamp((vP.y-b.y)/(dm.y*sc),0.,1.); gl_Position=uVP*vec4(vP,1.); }`;
const FS_FOTO = GL_COMUNE+GL_LUCE+`
in vec2 vU,vQ; in vec3 vP,vR,vS; flat in float vC,vTi,vPag,vSp; out vec4 o; uniform sampler2D uAtl; uniform float uSolo;
void main(){ vec2 u=clamp(vU,.012,.988); vec4 t=texture(uAtl,(vec2(vC,vPag)+u)/vec2(9.,3.)); float a=t.a; if(uSolo>.5){ if(a<.4)discard; o=vec4(1); return; } float lod=max(length(dFdx(vU)),length(dFdy(vU)))*170.; float tg=mix(.42,.24,clamp(lod/6.,0.,1.)); a=clamp((t.a-tg)/max(fwidth(t.a),.02)+.5,0.,1.); if(a<.05)discard; float cop=a; a=t.a; vec3 gu=cross(vR,vS); vec3 n=normalize(vR*vQ.x*1.1+vS*(vQ.y*1.0+.15)+gu*.65+vec3(0,.35,0)); vec3 k=t.rgb/max(a,.35); k=mix(vec3(dot(k,vec3(.3,.6,.1))),k,.82); k*=mix(vec3(.62,.70,.55),vec3(1.16,.98,.66),fract(vTi*13.7)); float ao=mix(.42,1.08,smoothstep(-1.,.7,vQ.y)); float sh=mix(ombra(vP+uSole*3.,n),1.,.35)*nuvole(vP.xz); o=vec4(finale(luce(k*1.12,n,ao,sh*ao),vP),cop); }`;
// modelli del gioco: edifici, alberi vicini, oggetti, persone e animali (questi con scheletro)
const VS_MOD = GL_COMUNE+`
layout(location=0) in vec3 aP; layout(location=1) in vec4 aN; layout(location=2) in vec2 aU; layout(location=3) in uvec4 aJ; layout(location=4) in vec4 aW; layout(location=5) in vec4 iA; layout(location=6) in vec4 iB;
uniform sampler2D uOssa; uniform float uSk,uFo,uK; out vec3 vP,vN; out vec2 vU; flat out vec4 vI; 
mat4 osso(int j,float r){ vec4 a=texelFetch(uOssa,ivec2(j*3,int(r)),0),b=texelFetch(uOssa,ivec2(j*3+1,int(r)),0),c=texelFetch(uOssa,ivec2(j*3+2,int(r)),0); return transpose(mat4(a,b,c,vec4(0,0,0,1))); }
void main(){ vec3 p=aP,n=aN.xyz; if(uSk>.5){ float f=iB.z*24.; float f0=floor(f),f1=mod(f0+1.,24.),t=f-f0; f0=mod(f0,24.); mat4 M=mat4(0.); for(int i=0;i<4;i++){ if(aW[i]>0.){ int j=int(aJ[i]); M+=aW[i]*(osso(j,iB.w+f0)*(1.-t)+osso(j,iB.w+f1)*t); } } p=(M*vec4(p,1.)).xyz; n=mat3(M)*n; }
 float c=cos(iA.w),s=sin(iA.w); mat3 R=mat3(c,0,-s,0,1,0,s,0,c); vec3 w=R*p*iB.x*uK; if(uFo>.5&&uK<1.5&&uK>.5){ float a=sin(uT*1.7+iA.x*.3+p.y*.4)*.012*max(p.y-1.,0.); w.x+=a; w.z+=a*.6+sin(uT*3.1+aP.x*2.+iA.z)*.025; } vP=iA.xyz+w; vN=normalize(R*n); vU=aU; vI=iB; gl_Position=uVP*vec4(vP,1.); }`;
const FS_MOD = GL_COMUNE+GL_LUCE+`
in vec3 vP,vN; in vec2 vU; flat in vec4 vI; out vec4 o; uniform sampler2D uTex; uniform float uSolo,uFo,uTg,uAm,uFoto;
void main(){ vec4 t=texture(uTex,vU); float cop=1.; if(uTg>.5){ cop=clamp((t.a-.38)/max(fwidth(t.a),.02)+.5,0.,1.); if(cop<.05||(uFoto>.5&&t.a<.38))discard; } if(uSolo>.5){o=vec4(1);return;} vec3 n=normalize(vN); if(uFo>.5){ n=normalize(vec3(n.x*.6,abs(n.y)*.5+.75,n.z*.6)); } else if(!gl_FrontFacing)n=-n; vec3 k=t.rgb; if(uFo<.5)k*=mix(vec3(.84,.82,.80),vec3(1.14,1.10,1.04),fract(vI.y*9.7)); else { k=mix(vec3(dot(k,vec3(.3,.6,.1))),k,.82); k*=mix(vec3(.66,.74,.58),vec3(1.12,.95,.66),fract(vI.y*13.7)); } k*=uAm; if(uFoto>.5){ o=vec4(k*(.62+.38*n.y),1.); return; }
 float sh=ombra(vP,n)*nuvole(vP.xz); vec3 c=luce(k,n,1.,sh); if(uFo>.5)c+=k*vec3(1.,.95,.45)*pow(max(dot(normalize(vP-uCam),uSole),0.),3.)*sh*.45; o=vec4(finale(c,vP),cop); }`;
// ciuffi di spighe, foglie ed erba
const VS_CIU = GL_COMUNE+`
layout(location=0) in vec3 aP; layout(location=2) in vec2 aU; layout(location=5) in vec4 iA; layout(location=6) in vec4 iB; out vec3 vP; out vec2 vU; flat out vec4 vI; uniform vec2 uRag; uniform vec3 uBers;
void main(){ float c=cos(iA.w),s=sin(iA.w); float D=distance(iA.xz,uBers.xy); float k=1.-smoothstep(uRag.x,uRag.y,D); vec3 p=vec3(aP.x*iB.x,aP.y*iB.y*k,aP.z*iB.x); p=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z); float o=sin(uT*1.9+iA.x*.35+iA.z*.22)*.09+sin(uT*4.3+iA.x*1.1)*.03; p.x+=o*aP.y*aP.y*iB.y; p.z+=o*.5*aP.y*aP.y*iB.y; vP=iA.xyz+p; vU=vec2((aU.x+iB.z)/4.,aU.y); vI=iB; gl_Position=uVP*vec4(vP,1.); }`;
const FS_CIU = GL_COMUNE+GL_LUCE+`
in vec3 vP; in vec2 vU; flat in vec4 vI; out vec4 o; uniform sampler2D uTex; void main(){ vec4 t=texture(uTex,vU); float cop=clamp((t.a-.33)/max(fwidth(t.a),.02)+.5,0.,1.); if(cop<.05)discard; vec3 k=t.rgb/max(t.a,.5)*mix(.78,1.22,vI.w); int q=int(vI.z+.5); k*=q==0?vec3(.42,.345,.275):q==1?vec3(.46,.49,.32):q==2?vec3(.55,.62,.44):vec3(.46,.48,.33); float h=1.-vU.y; k*=mix(.42,1.1,smoothstep(0.,.75,h)); float sh=ombra(vP,vec3(0,1,0))*nuvole(vP.xz); vec3 c=luce(k,vec3(0,1,0),mix(.5,1.,h),sh); c+=k*vec3(1.,.85,.4)*pow(max(dot(normalize(vP-uCam),uSole),0.),3.)*sh*.8; o=vec4(finale(c,vP),cop); }`;
const VS_FUMO = GL_COMUNE+`
layout(location=0) in vec2 aP; layout(location=5) in vec4 iA; out vec2 v; out float a; out vec3 vP; uniform float uFuoco; void main(){ int k=gl_InstanceID%14; float t=fract(uT*.035*(uFuoco>.5?14.:1.)+float(k)/14.+iA.w); vec3 b=iA.xyz; vec3 gu=normalize(uCam-b),ri=normalize(vec3(gu.z,0,-gu.x)),su=cross(gu,ri); float s; if(uFuoco>.5){ s=mix(.55,.12,t); b+=vec3(sin(float(k)*2.4)*.35*(1.-t),.25+t*1.2,cos(float(k)*2.4)*.35*(1.-t)); a=(1.-t)*.9; } else { s=mix(.7,8.5,pow(t,.8)); b+=vec3(t*t*17.+sin(t*7.+iA.w*9.)*1.2,1.2+t*31.,t*t*6.); a=smoothstep(0.,.08,t)*pow(1.-t,1.3)*.55; } vP=b+(ri*aP.x+su*aP.y)*s; v=aP; gl_Position=uVP*vec4(vP,1.); }`;
const FS_FUMO = GL_COMUNE+GL_LUCE+`
in vec2 v; in float a; in vec3 vP; out vec4 o; uniform float uFuoco; void main(){ float r=length(v); float k=smoothstep(1.,.1,r)*a; if(uFuoco>.5){ float z=texture(uRum,vec2(v.x*.16+vP.x*.1,v.y*.10-uT*.55)).r; k=smoothstep(.12,.62,smoothstep(1.,.0,length(v*vec2(1.5,.8)))*a*(.35+1.5*z)); o=vec4(mix(vec3(1.,.32,.05),vec3(1.,.85,.45),k),k); o.rgb*=o.a; return; } k*=.7+.6*texture(uRum,v*.12+vP.xz*.01).r; o=vec4(finale(vec3(1.02,1.0,.98),vP)*k,k); }`;
// mappa della regione (unità: km)
const VS_REG = `#version 300 es
precision highp float; precision highp sampler2D; layout(location=0) in vec2 aP; uniform sampler2D uR; uniform mat4 uVP; uniform float uRL,uEs; out vec2 v; out float h; float f(ivec2 i){return texelFetch(uR,clamp(i,ivec2(0),ivec2(639)),0).r;}
void main(){ ivec2 i=ivec2(aP); h=f(i); v=(aP+.5)/640.; vec2 p=(v-.5)*uRL; gl_Position=uVP*vec4(p.x,max(h,0.)*uEs,p.y,1.); }`;
const FS_REG = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 v; in float h; out vec4 o; uniform sampler2D uRN,uRV,uRum; uniform float uRL,uT; uniform vec3 uSole;
void main(){ vec3 N=texture(uRN,v).xyz*2.-1.; vec3 M=texture(uRV,v).xyz; vec2 p=(v-.5)*uRL; vec4 a=texture(uRum,p/37.),b=texture(uRum,p/7.3),c=texture(uRum,p/1.7),e=texture(uRum,p/140.); vec3 n=normalize(N+vec3((b.r-b.b)*.18,0.,(b.g-b.a)*.18)*step(1.,h));
 vec3 k; if(h<=0.){ float d=clamp(-h/120.,0.,1.); k=mix(vec3(.17,.40,.40),vec3(.03,.125,.20),pow(d,.4)); k*=.93+.14*a.r; float sch=smoothstep(.05,.02,abs(d-.05-.02*b.r))*.35; k+=sch*vec3(.5,.55,.5); n=normalize(vec3((b.r-b.b)*.05,1.,(b.g-b.a)*.05)); }
 else { k=mix(vec3(.40,.36,.155),vec3(.235,.28,.095),smoothstep(.35,.65,e.r*.6+a.g*.4)); k=mix(k,vec3(.42,.31,.15),smoothstep(.5,.72,a.b)*.5); float H=h/1700.; k=mix(k,vec3(.31,.27,.18),smoothstep(.38,.62,H+.1*b.r)); k=mix(k,vec3(.58,.55,.48),smoothstep(.72,1.05,H+.14*b.g)); k=mix(k,vec3(.07,.105,.035)*mix(.7,1.35,c.r),smoothstep(.42,.62,M.x+(b.r-.5)*.5)*.86);
  vec2 q=vec2(p.x*.86+p.y*.5,-p.x*.5+p.y*.86)/1.15; q.x+=fract(floor(q.y)*.38); vec2 g=fract(q); float r=fract(sin(dot(floor(q),vec2(12.9,78.2)))*43758.5); vec3 f=r<.4?vec3(.58,.42,.15):r<.6?vec3(.22,.27,.06):r<.78?vec3(.24,.14,.075):vec3(.36,.32,.13); f*=smoothstep(0.,.09,min(min(g.x,1.-g.x),min(g.y,1.-g.y)))*.5+.5; k=mix(k,f,smoothstep(.22,.5,M.y+(b.g-.5)*.3)); k=mix(k,vec3(.52,.45,.32),smoothstep(5.,1.5,h)*.8); k*=.86+.28*c.g;
  float la=smoothstep(.4,.6,M.z); k=mix(k,vec3(.035,.135,.20),la); if(la>.5)n=vec3(0,1,0); }
 float l=max(dot(n,uSole),0.); vec3 r=k*(vec3(3.0,2.55,1.95)*l+vec3(.42,.50,.62)*.95); r*=.56; r=(r*(2.51*r+.03))/(r*(2.43*r+.59)+.14); r=pow(clamp(r,0.,1.),vec3(1./2.2)); vec2 z=abs(v-.5)*2.; float bd=h<=0.?smoothstep(1.,.7,max(z.x,z.y)):smoothstep(.985,.90,max(z.x,z.y)+(b.r-.5)*.05); o=vec4(mix(vec3(.118,.345,.443),r,bd),1.); }`;
const VS_FIU = `#version 300 es
precision highp float; layout(location=0) in vec4 aP; uniform mat4 uVP; out float v; void main(){ v=aP.w; gl_Position=uVP*vec4(aP.xyz,1.); gl_Position.z-=.0006*gl_Position.w; }`;
const FS_FIU = `#version 300 es
precision highp float; in float v; out vec4 o; void main(){ o=vec4(.16,.40,.50,1.)*smoothstep(1.,.55,abs(v)); }`;
