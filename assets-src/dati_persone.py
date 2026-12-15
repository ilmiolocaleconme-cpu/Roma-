"""Dati per la simulazione presi dai modelli delle persone (nessuna grafica nel nucleo).

Uso:  python dati_persone.py <cartella_people> <file_uscita.json>
Legge people/<id>.glb e people/<id>.json prodotti da build_people.py e scrive, per ogni personaggio,
le misure che servono al nucleo in unità intere come il resto del nucleo:
  centimetri per le lunghezze, centimetri per tick per le velocità (10 tick al secondo).
Lo scheletro BIPEDE_BASE è congelato: nomi e gerarchia delle ossa non cambiano, così le clip restano
valide quando i corpi verranno sostituiti (per esempio da MakeHuman, con una tabella di conversione dei nomi).
"""
import bpy, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_people import OSSA, PERSONAGGI

TICK_S = 10
# portata dell'attacco oltre la spalla: braccio teso più la parte dell'arma oltre la mano [Ipotesi]
PORTATA_CM = {"lancia": 190, "bastone": 120, "ascia": 85, None: 60}

def raggio_corpo(glb):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    bpy.context.view_layer.update()
    o = next(x for x in bpy.data.objects if x.name.endswith("_LOD0"))
    pts = [o.matrix_world @ v.co for v in o.data.vertices]
    return max(math.hypot(p.x, p.y) for p in pts)

def main(src, dst):
    out = {"_nota": "Generato da assets-src/dati_persone.py dai modelli. Lunghezze in cm, velocità in cm per tick (10 tick/s). "
                    "Velocità: quelle a cui i piedi non scivolano nelle animazioni. Ingombro: raggio del corpo visto dall'alto. "
                    "Portata: [Ipotesi] da verificare.",
           "scheletro": {"nome": "BIPEDE_BASE", "congelato": "2026-12-13", "ossa": [[n, par] for n, _, _, par in OSSA]},
           "persone": {}}
    for ident, ch in PERSONAGGI.items():
        glb = os.path.join(src, ident + ".glb"); meta = os.path.join(src, ident + ".json")
        if not os.path.exists(glb): continue
        m = json.load(open(meta))
        armi = [a for a in ch.get("armi", []) if a in PORTATA_CM]
        out["persone"][ident] = {
            "corpo": ch["corpo"], "era": m["era"],
            "altezzaCm": round(m["altezza_m"] * 100),
            "raggioIngombroCm": round(raggio_corpo(glb) * 100),
            "passoCmTick": round(m["clip"]["passo"]["velocita_ms"] * 100 / TICK_S),
            "corsaCmTick": round(m["clip"]["corsa"]["velocita_ms"] * 100 / TICK_S),
            "portataCm": PORTATA_CM[armi[0] if armi else None],
            "attrezzi": ch.get("armi", []),
            "scudo": any(a.startswith("scudo") for a in ch.get("armi", [])),
        }
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    json.dump(out, open(dst, "w"), ensure_ascii=False, indent=1)
    print(json.dumps(out["persone"], ensure_ascii=False))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
