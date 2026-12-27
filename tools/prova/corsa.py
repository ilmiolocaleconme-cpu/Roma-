"""Misura il lavoro del processore per fotogramma con la vista in movimento veloce, con un orologio simulato a 30 fps.

Uso: python3 tools/prova/corsa.py CARTELLA_PAGINA     Per ogni voce: media, 90 su 100, massimo in ms. "ombre" = ridisegni della mappa delle ombre.
Non misura la scheda grafica: gli fps veri li dice solo il telefono. Confrontare sempre prima e dopo.
"""
import functools, http.server, sys, threading, time, json
from playwright.sync_api import sync_playwright
class S(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(S,directory=sys.argv[1]))
threading.Thread(target=srv.serve_forever,daemon=True).start()
JS="""async ([mosso,dist,piove])=>{let om=0;const R=__roma;if(!R.orol){R.orol=1;__orologio();const sm=R.renderer.shadowMap;let v=false;window.__om=0;Object.defineProperty(sm,'needsUpdate',{get:()=>v,set:(x)=>{if(x)window.__om++;v=x}})}const o=R.orbit;R.scena.pioggia=()=>{};R.scena.copre=R.scena.nubi=piove;o.volo=null;o.seguiDistanza=false;o.pitch=.4;o.dist=dist;o.target.x=-250;o.target.z=250;
const gira=n=>new Promise(r=>{let k=0;const f=()=>{if(mosso&&n>8){o.target.x+=dist*.022;o.target.z-=dist*.017;o.yaw+=.015;if(o.target.x>1100){o.target.x=-900;o.target.z=700}}if(R.renderer.shadowMap.needsUpdate)om++;if(++k<n)requestAnimationFrame(f);else r()};requestAnimationFrame(f)});
await gira(8);const P0=R.parti,P=[];if(!P0.vera)P0.vera=P0.push.bind(P0);P0.push=(x)=>{P.push(x);return P0.vera(x)};const i0=R.renderer.info.render;window.__om=0;await gira(150);
const a={};for(const p of P)for(const k in p)(a[k]=a[k]||[]).push(p[k]);const tot=P.map(p=>Object.entries(p).reduce((a,[k,v])=>a+v,0)).sort((x,y)=>x-y);const out={tot:[+(tot.reduce((a,b)=>a+b,0)/P.length).toFixed(1),+tot[Math.floor(P.length*.9)].toFixed(1),+tot[P.length-1].toFixed(1)],oltre20:tot.filter(x=>x>20).length,n:P.length,tri:i0.triangles,calls:i0.calls};for(const k in a){const v=a[k].sort((x,y)=>x-y);if(v[v.length-1]>1.5)out[k]=[+(v.reduce((x,y)=>x+y,0)/P.length).toFixed(1),+v[Math.floor(v.length*.9)].toFixed(1),+v[v.length-1].toFixed(1)]}out.ombre=window.__om;return out}"""
with sync_playwright() as p:
    b=p.chromium.launch(args=["--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"])
    g=b.new_context(viewport={"width":206,"height":390},is_mobile=True,has_touch=True).new_page()
    g.add_init_script("""(()=>{const pn=performance.now.bind(performance),raf=window.requestAnimationFrame.bind(window);let base=0,fr=0,on=false,cpu=0;window.__orologio=()=>{on=true;base=pn();fr=pn()};
performance.now=()=>on?base+(pn()-fr):pn();
let ultimo=-1;window.requestAnimationFrame=(f)=>raf((t)=>{if(!on)return f(t);if(t!==ultimo){ultimo=t;base+=33;fr=pn()}f(base)})})()""")
    g.on("pageerror",lambda e:print("ERRORE",str(e)[:500]))
    g.goto(f"http://127.0.0.1:{srv.server_port}/index.html#debug");t=time.time()
    while time.time()-t<170 and not g.evaluate("document.getElementById('loading').classList.contains('via')"): time.sleep(1)
    time.sleep(3)
    for c in [[1,420,1],[1,120,1],[1,420,1],[1,120,1]]: print("mosso,dist,piove",c,json.dumps(g.evaluate(JS,c)),flush=True)
    b.close()
