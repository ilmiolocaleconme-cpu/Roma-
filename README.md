# Roma — gioco di strategia nel mondo antico

Fase 0: **banco di prova sul Palatino**. Solo terreno e acqua, per misurare fps e memoria
sul telefono prima di aggiungere altri sistemi. Le decisioni di progetto stanno nel
Documento di progetto 2.0 (Claude Doc); qui c'è solo ciò che serve a far girare il codice.

## Struttura

| Cartella | Contenuto |
| --- | --- |
| `src/core/` | Nucleo di simulazione in TypeScript puro: niente grafica, niente DOM. Aritmetica intera, deterministico. |
| `src/sim/` | Web Worker che ospita il nucleo (10 tick al secondo) e protocollo dei messaggi. |
| `src/render/` | Grafica Three.js: terreno a blocchi con livelli di dettaglio, acqua statica, telecamera. |
| `src/main.ts`, `index.html` | Interfaccia, gesti, misure, salvataggi. |
| `data/terrain/` | Terreno di base (`palatino_base.bin`) e correzioni storiche per il 753 a.C. |
| `tools/terrain/` | Script che costruisce il terreno di base da Copernicus DEM. |
| `tests/` | Test del nucleo in Node.js (determinismo, salvataggio a delta). |

## Comandi

```
npm install
npm test          # test del nucleo in Node.js
npm run dev       # server locale
npm run build     # build in dist/ (pubblicabile come pagina statica)
```

Rigenerare il terreno di base (serve Python con numpy e Pillow):

```
curl -o /tmp/n41.tif https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N41_00_E012_00_DEM/Copernicus_DSM_COG_10_N41_00_E012_00_DEM.tif
python3 -I tools/terrain/build_base.py /tmp/n41.tif data/terrain/correzioni_753ac.json data/terrain/palatino_base.bin /tmp/anteprima.png
```

## Terreno

- Fonte: Copernicus DEM GLO-30, 30 m. È un modello di superficie: a Roma include edifici e alberi,
  rimossi in modo approssimato (apertura morfologica + smussatura).
- Griglia di base a 10 m (300×300), portata dal nucleo a 2 m (1500×1500, 3×3 km) con interpolazione
  intera e micro-rilievo deterministico. **Non esistono dati aperti a 2 m: il dettaglio fine è inventato.**
- Correzioni per il 753 a.C. in `data/terrain/correzioni_753ac.json`: argini moderni del Tevere abbassati,
  palude del Foro, Velabro, valle Murcia. Tutte **[Ipotesi]**, da verificare.

Rilievo: Copernicus DEM GLO-30 © DLR e.V. 2010-2014 e © Airbus Defence and Space GmbH 2014-2018,
fornito nell'ambito di COPERNICUS dall'Unione Europea e dall'ESA.

## Salvataggio

File JSON versionato (`formato: "roma-salvataggio"`, `versione: 1`): impronta del terreno di base,
seme, tick, stato del generatore casuale, celle diverse dalla base per ogni strato, comandi in coda,
registro eventi e impronta dello stato. Il caricamento ricalcola l'impronta e rifiuta file danneggiati
o fatti su un terreno di base diverso.
