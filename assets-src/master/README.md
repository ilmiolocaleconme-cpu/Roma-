# Taglialegna dell'Età Regia — prototipo pipeline MASTER / GAME READY

**Stato: prototipo. Non è MASTER nel senso del tuo standard.** Il modello è un manichino costruito da uno scheletro con modificatore Skin + Subdivision, con texture PBR CC0 reali. Non è scolpito, il volto è assente, le mani sono bastoncini, i sandali e la cintura sono procedurali. I render in `prova/` lo mostrano.

## Uso
Richiede `bpy` (non nelle dipendenze del repo; installato in locale con `pip install bpy==5.3.1`, Python 3.13):

    python build_taglialegna.py <cartella_uscita> <cartella_texture_ambientcg>

Texture: ambientCG CC0, asset Bark016, Leather037, Fabric087, Metal064 (1K-JPG), scaricati con `https://ambientcg.com/get?file=<asset>_1K-JPG.zip`.

## Output
- `taglialegna_master.glb` (1K texture, 44.264 triangoli, 15 mesh): NON committato, circa 17 MB; rigenerabile dallo script.
- `prova/taglialegna_gameready.glb` (texture 512, 24.534 triangoli, circa 2,2 MB), riaperto in Blender senza errori.
- `prova/*.png`: render frontale, laterale, posteriore.
- `prova/taglialegna_report.json`: misure e conteggi.

## Verificato
- [Certo] Il GLB MASTER e il GAME READY si riaprono in Blender con 15 mesh e materiali.
- [Certo] Altezza circa 1,76 m, scala reale in metri.
- [Certo] Il GAME READY è decimato e ha texture 512; l'originale MASTER non viene toccato.

## Non verificato
- Importazione in Unreal Engine: non disponibile in questo ambiente.
- Prestazioni su Android: non misurate.
- Coerenza storica: il tessuto è un plaid verde di una texture CC0, non lino ricostruito; sandali e abiti sono ipotesi di ricostruzione, non fonti archeologiche.

## Prossimi passi
1. Scolpire il corpo (non Skin) con riferimenti di proporzione.
2. Volto e mani.
3. Tunica con tinta naturale e pieghe.
4. Varianti (corporatura, capelli, età, attrezzi) solo dopo che il base è accettato.
