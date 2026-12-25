"""Apre la pagina di prova in Chromium con disegno software e la fotografa a misura di telefono. I fps qui non contano.

Uso: python3 tools/prova/foto.py CARTELLA_PAGINA CARTELLA_FOTO [altezza ...]     altezze: lontanissimo lontano medio vicino
Serve playwright con Chromium. Stampa anche gli errori della pagina.
"""
import functools, http.server, sys, threading, time
from playwright.sync_api import sync_playwright

class Servi(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Servi, directory=sys.argv[1]))
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    g = b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True).new_page()
    g.on("pageerror", lambda e: print("ERRORE", str(e)[:600]))
    g.goto(f"http://127.0.0.1:{srv.server_port}/index.html#debug"); t = time.time()
    while time.time() - t < 100 and not g.evaluate("document.getElementById('loading').classList.contains('via')"): time.sleep(1)
    print("aperta dopo", round(time.time() - t), "s"); time.sleep(4); g.screenshot(path=f"{sys.argv[2]}/inizio.png")
    for a in sys.argv[3:]:
        g.evaluate(f"document.querySelector('[data-a={a}]').click()"); time.sleep(40); g.screenshot(path=f"{sys.argv[2]}/{a}.png")
        print(a, g.evaluate("[Math.round(__roma.orbit.dist), __roma.renderer.info.render.triangles]"))
    b.close()
