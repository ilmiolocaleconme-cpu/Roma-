"""Impacchetta i modelli delle persone per il gioco: un solo file di testo {glb: {id: base64}, meta: {id: json}}.

Uso:  python impacchetta_persone.py <cartella_con_glb_compressi_e_json> <uscita.json>
Le pagine pubblicate non servono file .glb o .bin (vedi alberi.json): per questo i modelli viaggiano in base64.
I .glb devono essere già compressi (gltf-transform optimize --compress meshopt --texture-compress webp).
"""
import base64, json, os, sys

PERSONE = ["contadino", "donna", "guerriero_latino"]

def main(src, dst):
    pacco = {"glb": {}, "meta": {}}
    for n in PERSONE:
        pacco["glb"][n] = base64.b64encode(open(os.path.join(src, n + ".glb"), "rb").read()).decode()
        m = json.load(open(os.path.join(src, n + ".json")))
        pacco["meta"][n] = {k: m[k] for k in ("id", "altezza_m", "clip", "triangoli_lod", "armi") if k in m}
    os.makedirs(os.path.dirname(dst) or ".", exist_ok=True)
    json.dump(pacco, open(dst, "w"), separators=(",", ":"))
    print(dst, os.path.getsize(dst) // 1024, "KB")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
