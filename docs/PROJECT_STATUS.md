# Stato del progetto

Aggiornato: 2026-12-11

## Fase 0 — banco di prova sul Palatino (in verifica)

| Elemento | Stato | Verifica |
| --- | --- | --- |
| Terreno 3×3 km a 2 m da Copernicus 30 m, corretto per il 753 a.C. | Fatto | Test: griglia 1500×1500, quote 3–70 m, acqua presente. Forme storiche [Ipotesi] |
| Tevere, isola Tiberina, paludi Foro/Velabro statiche | Fatto | Visivo |
| Nucleo nel Web Worker, passo fisso 10 tick/s, aritmetica intera | Fatto | Test di determinismo in Node |
| Salvataggio a delta versionato | Fatto | Test: salva/ricarica identico, ripresa a metà = partita continua, file danneggiati rifiutati; prova nel browser (impronta uguale dopo ricarica) |
| Grafica Three.js, livelli di dettaglio, bordi anti-fessura | Fatto | Visivo in emulazione telefono (rendering software) |
| Telecamera: dito, due dita, tre dita, pulsanti, mouse | Fatto | Prova automatica tocco e pizzico |
| Contatore fps, triangoli, chiamate, memoria | Fatto | — |
| **Controllo di fase: ≥30 fps sul telefono del proprietario** | **Da misurare** | Serve la prova sul telefono reale |

## Problemi aperti

- Le correzioni storiche del rilievo sono approssimate e vanno verificate (Historical Researcher).
- Three.js scelto senza confronto diretto con Babylon.js: da rivedere solo se il controllo fps fallisce.
- Il salvataggio in JSON cresce con le modifiche: per il terraforming esteso (fase 2) servirà un formato binario compresso.
- Il salvataggio su file dentro l'app Claude per Android potrebbe non essere permesso: c'è il salvataggio rapido nel browser come ripiego.
