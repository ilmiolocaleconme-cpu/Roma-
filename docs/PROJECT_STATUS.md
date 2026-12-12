# Stato del progetto

Aggiornato: 2026-12-11

## Fase 0 — banco di prova sul Palatino (controllo superato il 2026-12-12)

| Elemento | Stato | Verifica |
| --- | --- | --- |
| Terreno 3×3 km a 2 m da Copernicus 30 m, corretto per il 753 a.C. | Fatto | Test: griglia 1500×1500, quote 3–70 m, acqua presente. Forme storiche [Ipotesi] |
| Tevere, isola Tiberina, paludi Foro/Velabro statiche | Fatto | Visivo |
| Nucleo nel Web Worker, passo fisso 10 tick/s, aritmetica intera | Fatto | Test di determinismo in Node |
| Salvataggio a delta versionato | Fatto | Test: salva/ricarica identico, ripresa a metà = partita continua, file danneggiati rifiutati; prova nel browser (impronta uguale dopo ricarica) |
| Grafica Three.js, livelli di dettaglio, bordi anti-fessura | Fatto | Visivo in emulazione telefono (rendering software) |
| Telecamera: dito, due dita, tre dita, pulsanti, mouse | Fatto | Prova automatica tocco e pizzico |
| Contatore fps, triangoli, chiamate, memoria | Fatto | — |
| **Controllo di fase: ≥30 fps sul telefono del proprietario** | **Superato** | Misure sotto |

## Problemi aperti

- Le correzioni storiche del rilievo sono approssimate e vanno verificate (Historical Researcher).
- Three.js scelto senza confronto diretto con Babylon.js: da rivedere solo se il controllo fps fallisce.
- Il salvataggio in JSON cresce con le modifiche: per il terraforming esteso (fase 2) servirà un formato binario compresso.
- Il salvataggio su file dentro l'app Claude per Android potrebbe non essere permesso: c'è il salvataggio rapido nel browser come ripiego.

## Prova di percorsi e folle — Recast (2026-12-12, nel commit 2)

- Libreria: recast-navigation 0.44.0 (MIT; Recast/Detour originale zlib). Circa 730 kB in un file caricato solo quando si accende la folla.
- Navmesh: zona di 1 km intorno al Palatino, campionata ogni 4 m, acqua più profonda di 30 cm esclusa. Si costruisce in 0,6 s sul server.
- Folla: 473 persone su 500 richieste (le altre cadevano in acqua o fuori zona), 1,1–1,4 ms per passo a 10 passi al secondo, nel Web Worker. In Node due esecuzioni danno posizioni identiche.
- Limiti: la navmesh non si aggiorna quando si scava, si ricostruisce solo alla folla successiva; le persone non sono nel salvataggio; manca la misura sul telefono.
- Mura percorribili: [Probabile] Recast gestisce già superfici sovrapposte (camminamento sopra, strada sotto) se le mura entrano nella geometria con scale o rampe. Scale a pioli e porte si fanno con collegamenti fuori dalla navmesh. Le costruzioni richiederanno di ricostruire solo i riquadri toccati.

## Misure sul telefono del proprietario (2026-12-12, versione 3, risoluzione 1,5×)

| Scena | fps | peggiore 5 s | Triangoli | Chiamate | Memoria JS | Geometrie | Nucleo ms/tick | Folla ms/passo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 500 soldati, vista ampia | 90 | 45 | 257.530 | 86 | 45,2 MB | 18,5 MB | 6,09 | 4,82 |
| 500 soldati, vista media | 89 | 45 | 259.772 | 73 | 45,2 MB | 16,8 MB | 5,22 | 5,12 |
| 500 soldati, da vicino | 90 | 88 | 168.268 | 13 | 45,2 MB | 18,5 MB | 4,98 | 4,56 |

- [Probabile] 90 fps è il limite dello schermo del telefono (90 Hz), non della grafica: c'è margine.
- I cali a 45 fps nella vista ampia vengono probabilmente dalla costruzione dei blocchi di terreno quando cambia il dettaglio: da controllare prima di aggiungere altri sistemi.
- La folla costa circa 5 ms per passo sul telefono, cioè il 5% del tempo a 10 passi al secondo. Due eserciti da 500 dovrebbero stare intorno a 10 ms [Ipotesi].
- Il contatore rosso dei soldati copre in parte la riga "soldati" delle misure: da spostare.

## Fase 1 — acqua che scorre e fossati tracciati (versione 4, 2026-12-12, in prova)

Stato: **in lavorazione**. Test automatici superati; controllo sul telefono del proprietario non ancora fatto.

- Acqua naturale sulla griglia in millimetri (`src/core/water.ts`): livellamento tra celle vicine, 12 giri ogni 5 tick, solo nei riquadri da 100 m dove qualcosa si muove. Tevere con livello per mese, evaporazione per mese, fonte di Giuturna nel Foro (`data/terrain/palatino_acque.json`). Valori di portata e livelli: **[Ipotesi]**.
- Fossato tracciato (comando `fossato`): fino a 64 punti, largo 2/4/6 m, fondo 1/1,5/2 m, che scende verso l'ultimo punto. Ogni fossato diventa una catena di tratti della rete costruita (un nodo ogni ~20 m) che porta l'acqua dal lato alto a quello basso.
- Terreno di base v2: soglia alluvionale alla foce del Velabro (8,6 m) che trattiene la palude del Foro (pelo a 8,5 m). **[Ipotesi]**.
- Salvataggio versione 2: contiene canali e riquadri d'acqua attivi; i salvataggi della fase 0 sono rifiutati con un messaggio.

Test (14/14 superati):
- palude del Foro: senza canale resta (6.553 celle bagnate); con un fossato fino al Tevere, dopo 20 giorni il volume scende al 32% e le celle bagnate all'80%.
- salvataggio e ricaricamento a metà con acqua in movimento e fossato: stessa impronta della partita continua.
- costo: ~8 ms per passo d'acqua sul server (un passo ogni 5 tick).

Difetti trovati e corretti durante il lavoro: ricaricamento non identico (mancavano i riquadri attivi nel salvataggio); un canale versava acqua del fiume sugli argini, che ricadeva nella palude (ora versa solo nelle celle del canale).

Limiti noti: la palude ha il fondo quasi piano, quindi prima si abbassa e solo dopo la riva si ritira; il passo d'acqua sul telefono non è ancora misurato; la superficie dell'acqua si aggiorna in grafica 2-3 volte al secondo.

### Versione 5 — acqua più leggera (2026-12-12)

Misura sul telefono della v4 (5×, con fossato): 87 fps, peggiore 45, ma acqua 43 ms/passo (circa 5 volte il server) e nucleo 8,7 ms/tick. Su richiesta del proprietario ("l'acqua non deve essere perfetta") il calcolo è stato diradato:
- un passo ogni 10 tick invece di 5, 8 giri invece di 12, l'acqua si ferma sotto 4 mm di dislivello invece di 2;
- nei giri successivi al primo si ricalcolano solo i riquadri che si sono mossi;
- fonti e canali scalati per versare e portare la stessa acqua a parità di tempo di gioco.
Server: lavoro dell'acqua al secondo da ~40 ms a ~8 ms. Prezzo: con un fossato la palude dopo 20 giorni scende al 46% del volume (prima 32%). Nuovo indicatore in pagina: "Palude del Foro: N%" rispetto al terreno di partenza. Test 14/14. Misura sul telefono da rifare.

### Versione 6 — acqua spalmata nei tick (2026-12-12)

Misura sul telefono della v5 (5×, giorno 197, due fossati, 116 tratti): acqua 59 ms per passo, palude al 54%. Causa: il passo arrivava tutto in un tick (lavoro sul telefono circa 4-5 volte il server, più zone e più tratti di canale che nella prova del server).
Correzione: il passo (10 tick) è diviso in 8 giri, uno per tick, più 2 tick liberi; il salvataggio contiene anche i riquadri del giro in corso. Server con due fossati: picco per tick da ~14 a ~5 ms, lavoro totale invariato. La pagina mostra ora "ms/tick (max)". Test 15/15 (incluso ricaricamento a metà passo).

### Versione 7 — leggere le quote (2026-12-12)

Richiesta del proprietario: "il livello altezza non si percepisce". Aggiunti: curve di livello sul terreno (una ogni metro, marcate ogni 5 m; menu ☰ "Curve di livello", si accendono da sole in modalità Fossato) e profilo delle quote sopra la barra del fossato (terreno, acqua, fondo previsto con la stessa regola del nucleo) con frasi che avvisano se l'acqua non entrerà o non uscirà. Solo interfaccia: nucleo e test invariati (14/14).

### Versione 8 — fondo a mano e fossati lunghi (2026-12-13)

Richieste del proprietario: scegliere la pendenza con "leve" alle estremità del profilo; riprendere il tracciato per scavi grandi.
- Nucleo: il comando `fossato` accetta `fondoInizioCm`/`fondoFineCm` (quote assolute), limitate fra 20 cm e 15 m sotto il terreno di ciascuna estremità; tracciato fino a 256 punti (~2 km). Test nuovo: quote scelte rispettate e limitate (15/15).
- Interfaccia: due pallini gialli sul profilo da trascinare in verticale (passi di 10 cm); avviso se il fondo non scende; "Continua" allunga il tracciato prima di scavare; "Prosegui l'ultimo fossato" riparte dalla fine dell'ultimo scavato alla quota del suo fondo.
