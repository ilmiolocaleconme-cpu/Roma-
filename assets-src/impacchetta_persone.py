"""Impacchetta i modelli delle persone per il gioco.

Uso:  python impacchetta_persone.py <cartella_con_glb_compressi_e_json> <cartella_uscita>
Scrive <uscita>/persone.json (indice: meta di ogni modello e nome del suo file) e <uscita>/<id>.json con il glb in base64.
Un file per modello: il gioco scarica solo le figure che servono (i guerrieri solo quando c'è una chiamata alle armi).
Le pagine pubblicate non servono file .glb o .bin (vedi alberi.json): per questo i modelli viaggiano in base64.
I .glb devono essere già compressi (gltf-transform optimize --compress meshopt --texture-compress webp).
"""
import base64, json, os, sys

PERSONE = ["contadino", "donna", "anziano", "anziana", "bambino", "bambina", "boscaiolo", "pastore", "guerriero_leva", "guerriero_latino"]

def main(src, dst):
    os.makedirs(dst, exist_ok=True)
    indice = {"meta": {}, "file": {}}
    tot = 0
    for n in PERSONE:
        b = base64.b64encode(open(os.path.join(src, n + ".glb"), "rb").read()).decode()
        json.dump({"glb": b}, open(os.path.join(dst, n + ".json"), "w"), separators=(",", ":"))
        m = json.load(open(os.path.join(src, n + ".json")))
        indice["meta"][n] = {k: m[k] for k in ("id", "altezza_m", "clip", "triangoli_lod", "armi", "carichi", "ruolo", "tinta_base") if k in m}
        indice["file"][n] = n + ".json"
        tot += len(b)
    json.dump(indice, open(os.path.join(dst, "persone.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    print(dst, len(PERSONE), "modelli,", tot // 1024, "KB in tutto")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
