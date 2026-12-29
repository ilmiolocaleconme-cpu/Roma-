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

### Versione 9 — opere per l'acqua (2026-12-13)

Richiesta del proprietario: vedere le costruzioni per l'acqua (muri di contenimento ecc.). Fatte funzionanti, non decorative:
- Nucleo (`src/core/works.ts`, comandi `opera` e `paratoia`): argine di terra (scarpate 1:2), palizzata, muro in pietra grezza, paratoia; tracciate come il fossato, alte 1-3 m (argine fino a 4) sopra il terreno lungo la linea. Linee 8-connesse: l'acqua che scorre in 4 direzioni non passa. Strato `opera` per cella; paratoie con quote originali, si aprono e chiudono toccandole. I tratti di canale sono sbarrati se un'opera di traverso è più alta dell'acqua.
- Salvataggio versione 4 (opere + paratoie); i salvataggi v3 si caricano.
- Test 17/17: paratoia chiusa sbarra il fossato, aperta lo lascia scorrere (volume palude 3,67 M contro 2,12 M dopo 12 giorni); salva/ricarica identico con opere.
- Grafica: argine in terra battuta, muro a blocchi, palizzata a pali appuntiti, paratoia con telaio (oggetti 3D visibili anche da lontano).
Limiti: le opere compaiono subito (niente materiali, lavoro, tempi); l'acqua sotto un'opera nuova viene tolta; un argine su terreno in pendenza segue il terreno (cima non orizzontale).

### Versione 10 — diga in piano e aspetto delle opere (2026-12-13)

Scelte del proprietario: aspetto "low-poly curato, fatto in codice" (scheda); diga con cima orizzontale a quota scelta.
- Nucleo: tipo `diga` nel comando `opera` con `cimaCm` (quota assoluta della cima, fra 50 cm e 10 m sopra il punto più basso della linea); terrapieno con cima larga 3 celle e scarpate 1:2; strato opera 6. Test: cima a 9,5 m esatta e la palude trattiene più del 30% d'acqua in più rispetto al fossato senza diga (18/18).
- Pagina: tipo "Diga" in Opere, profilo con maniglia per la quota della cima e avviso se le estremità non poggiano su terreno più alto.
- Aspetto: venature del legno e pietra disegnate dal codice (nessun file scaricato); pali di altezza e inclinazione diverse con due traverse; muro a corsi di pietre grezze di misure e toni diversi, orientate lungo il muro.
- `#debug` nell'indirizzo espone camera e comandi per i controlli automatici.

### Versione 11 — bocca con botola (chiavica) (2026-12-13)

Richiesta del proprietario: "una botola che apre e chiude la feritoia per far uscire o entrare acqua". Nucleo: tipo `chiavica` nel comando `opera` (due estremità ai due lati di una diga o un muro, `boccaCm` 1-3 m): tratto della rete costruita con fondo alla soglia (quota del lato più basso), che attraversa l'opera; nasce chiuso; il comando `paratoia` (tocco) apre e chiude la chiavica più vicina. Strato opera 7/8 sulla cella più alta: telaio con tavola abbassata o sollevata. Test: diga con bocca chiusa trattiene 3,70 M, aperta 2,12 M dopo 12 giorni; salva/ricarica identico (19/19). Limite: niente apertura parziale; la soglia non si sceglie (è il lato più basso).
Versione 12 (stesso giorno): su indicazione del proprietario la botola sta sull'imbocco, al piede della diga dal lato del primo punto tracciato, orientata come la faccia della diga (prima era in cima). Test aggiornato: la botola non è sulla cresta e si apre toccandola (19/19).

## Versione 13 (2026-12-13) — botola integrata nell'opera
- La "Bocca con botola" prende il materiale dell'opera che attraversa: muro → stipiti e architrave in pietra (codici 9/10), palizzata → telaio di pali e traverse (11/12), terra/diga → botola al piede (7/8).
- Si colloca nella prima cella costruita lungo la linea, partendo dal primo punto tracciato (il margine scelto dal giocatore).
- Tocco in modalità Opere: apre/chiude; l'asse sale di luce+0,2 m. Stato e codice nell'impronta e nel salvataggio v4.
- Test: 20/20 (nuovo: materiale ospite). Controllo visivo locale: pietra e palizzata visibili.

## Versione 14 (2026-12-13) — botola nella terra alzata
- Senza opere sulla linea, la botola va al piede del rialzo dal lato del primo punto (prima cella che sale di almeno max(50 cm, metà bocca) sopra la soglia); se il dosso è più basso, nella cella più alta. Prima andava sempre in cima.
- Test nuovo (21 in tutto): dosso di 3 m, botola sulla prima riga del dosso, codice 7.

## Versione 15 (2026-12-13) — botola esattamente nel punto toccato
- Regola utente: ogni oggetto si colloca esattamente dove lo mette il giocatore. La botola va nella cella del primo tocco (aggancio solo se a ≤2 celle da muro/palizzata, larghi una cella); il trascinamento dà solo la direzione dell'acqua.
- La bocca si estende da sola da entrambi i lati fino a uscire dall'opera o dal fianco di terra alzata (piede: il terreno smette di scendere ed è entro 50 cm dal minimo dei 4 metri successivi), max 20 celle; soglia = lato più basso.
- Botola di terra disegnata nella sua cella, pali piantati nel terrapieno, orientata verso la massima pendenza (prima stava al piede, staccata dall'argine).
- Limite: un dosso con cima piatta più larga di ~8 m può fermare la bocca sulla cima. Test 21/21.

## Versione 16 (2026-12-13) — bocca rivestita e canaletti (DECISO utente su scheda)
- Nella terra (argine, diga, terra alzata): canaletto largo una cella scavato dal piede fino alla faccia della botola e, dall'altro lato, fino all'uscita (stessa quota del fianco); prosegue 3 celle oltre i piedi; fondo 40 cm sotto la soglia. Cima sopra la bocca intatta.
- Nuovi codici opera: 13/14 uscita chiusa/aperta (cambia con la botola), 15 canaletto. Chiavica.uscita salvata e nell'impronta.
- Grafica: muro di testa in tavole verso il canaletto, vano buio, stipiti, tavola che sale; aperta = filo d'acqua che esce.
- Corretto errore di orientamento della botola di terra (era girata verso l'interno, sembrava dietro l'argine).
- Test 21/21 (esteso: canaletti, uscita, apertura).

## Versione 17 (2026-12-13) — botola con anteprima (DECISO utente su scheda)
- Nuova modalità "Botola": si sceglie prima di toccare; il tocco mostra un'anteprima agganciata all'opera più vicina (entro 8 m), girata di traverso da sola (asse principale delle celle dell'opera; nei terrapieni la massima pendenza). Il trascinamento la sposta restando agganciata; ⇄ inverte il lato della tavola; Bocca 1/2/3 m; Costruisci. Tocco breve su una botola esistente = apri/chiudi.
- La botola è stata tolta dall'elenco delle opere tracciate (un solo modo di farla).
- Corretto il menu delle modalità che andava a capo (width:max-content).

## Passo 1 economia (2026-12-13) — modulo separato, non ancora collegato al gioco
- src/core/economy.ts + data/economia/eta_regia.json (tutti i numeri [Ipotesi]). Famiglie aggregate, granaio comune + scorte di casa, farro/fave/legna, nascite, morti, invecchiamento, fame e freddo; 30 passi per anno; impronta e salvataggio.
- Test (6): scorte finite alla data prevista, fame e freddo uccidono, crescita lenta con cibo infinito (~1%/anno), 100 anni deterministici (3 partite in ~0,2 s), salva/ricarica identico, salvataggio non valido rifiutato.

## Versione 18 (2026-12-13) — botola visibile in palude, aperta/chiusa riconoscibile
- Telaio della botola di terra sempre 0,5 m sopra il pelo dell'acqua intorno; guide alte con traversa; tavola alta quanto il telaio: chiusa a filo, aperta tutta sollevata nelle guide.
- In modalità Botola un segnale sopra ogni botola (verde aperta, rosso chiusa), visibile anche attraverso l'acqua e il terreno.
- Limite noto: il telaio si ridisegna solo quando cambia l'opera; se l'acqua sale molto dopo, può coprirlo (i segnali restano visibili).

## Versione 19 (2026-12-13) — correzioni acqua dalla revisione del thread grafica
- Causa vera dei ~100 riquadri attivi: l'evaporazione giornaliera svegliava ogni riquadro bagnato (109). Ora segna solo il ridisegno. Misurato: dopo l'evaporazione 10-17 riquadri attivi invece di 109. Dopo un cambio mensile del Tevere 32-35 riquadri tornano a ~10 in circa 10 giorni (assestamento reale). Il fondo di ~9 è la fonte di Giuturna, che versa a ogni passo. Il contatore di quiete non serve.
- Acqua oltre 65,535 m per cella (unità: mm, Uint16): ora contata in persaMm e mostrata nelle misure ("⚠ persi N m³"), mai persa in silenzio.
- Indicatore palude: ettari della zona allagata (≥5 cm, Tevere escluso) collegata a Giuturna entro 400 m, con il valore iniziale (15,8 ha), al posto della % del volume che superava 100.
- Test 29/29 (nuovi: acqua oltre il tetto contata; l'evaporazione non sveglia i riquadri).

## Passo 2 economia (2026-12-13) — posti di lavoro, non ancora collegati al gioco
- `src/core/economy.ts`: posti `campo` (farro/fave, terra pubblica) e `bosco`; il giocatore sceglie ettari, persone volute, priorità, famiglie fissate (gestione diretta).
- Ogni passo: posti per priorità; prima le famiglie fissate, poi le più esperte nel mestiere; si prende solo chi serve, così restano braccia per i posti dopo. Ogni adulto dà 0,75 giornate di lavoro al giorno (il resto è lavoro di casa).
- Lavoro = persone × giorni utili nella finestra × 0,75 × efficienza (0,6 → 1,0 con l'esperienza). Semina prende la semente dal granaio; mietitura mette il raccolto nel granaio; quello non mietuto entro la fine della finestra va perso e il campo torna vuoto. Bosco senza fine per ora (alberi per zona = più avanti).
- Esperienza: +2 per passo in proporzione alla parte della famiglia impiegata, −0,1 se non lavora in quel mestiere, 0..100.
- Salvataggio: posti in toJSON/fromJSON e nell'impronta; i salvataggi del passo 1 si caricano ancora. Tutti i numeri [Ipotesi] in `data/economia/eta_regia.json` → `lavoro`.
- Test: `tests/lavoro.test.ts` 8/8 (finestre a cavallo di capodanno, metà persone = metà lavoro, semina più lenta con meno persone, mietitura persa, fissate ed esperti prima, resa degli esperti, determinismo e salvataggio a metà, compatibilità). Suite 37/37.
- RISOLTO (DECISO utente su scheda 2026-12-13: campi già seminati): `inizio.campiSeminati` = farro 40 ha, fave 20 ha seminati l'autunno prima [Ipotesi]; test "partenza": nessun morto di fame in 5 anni. Suite 38/38. Problema di partenza: la partita comincia il 21 aprile con campi vuoti e cibo per 150 giorni; la semina del farro comincia il 1° ottobre, quando la semente è già stata mangiata. Risultato in 5 anni: 228 → 34 abitanti. Con campi già seminati in autunno: popolazione stabile ~220.

## Versione 20 / passo 3 economia (2026-12-13) — economia collegata al gioco
- `World` contiene l'economia (`era.economia` = data/economia/eta_regia.json); un passo di economia ogni ~12 giorni del calendario (≈3 min reali a 1×).
- Calendario: la partita comincia il 21 aprile 753 a.C. (`era.giornoInizio` 110, uguale a quello dell'economia, controllato). Prima cominciava il 1° gennaio: il Tevere e l'evaporazione ora partono da aprile.
- Comandi `lavoro` (crea, lavoratori, priorità, fissa, chiudi) dentro la coda dei comandi: deterministici; un comando sbagliato va nel registro, non ferma il mondo.
- Salvataggio versione 5 con `economia`; impronta = mondo + economia. I salvataggi v3-v4 si caricano: impronta controllata sul solo mondo, comunità iniziale portata al giorno del salvataggio.
- Pagina: menu ☰ → Persone (`src/ui/persone.ts`): persone, scorte, giorni di cibo, ultima giornata, avvisi (fame, freddo, raccolto perso, semente), posti con ±5 persone, priorità, chiudi, nuovo posto. Data leggibile (es. "21 apr 753 a.C.").
- Limite dichiarato: i campi non sono disegnati sulla mappa (solo ettari e persone).
- Test: `tests/mondo_economia.test.ts` 4 nuovi; suite 42/42. Controllo nel browser: pannello funzionante, nessun errore della pagina.

## Versione 21 (2026-12-13) — botole e paratoie si aprono dal campo
- Pallino rosso (chiusa) / verde (aperta) sempre sopra botole e paratoie; più grande in modalità Botola.
- In Guarda un tocco breve vicino a una botola o paratoia la apre o la chiude, senza cambiare modalità.

## Versione 22 (2026-12-13) — pulsanti laterali (DECISO utente su scheda: "Strade in grigio")
- `src/ui/barra.ts`: colonna a sinistra Guarda / Costruisci (pala e martello) / Soldati / Persone. Costruisci → Acqua (fossato, argine, palizzata, muro, diga, paratoia, botola), Terra (scava, riempi), Strade (strada, ponte spenti, "non ancora": non esistono nella simulazione).
- La vecchia barra in basso è nascosta (resta nel codice come riferimento delle modalità). Le barre di conferma sono spostate a destra della colonna; la nota sul rilievo Copernicus va in basso a destra.

## Versione 23 + passo 4 economia + magazzini (2026-12-13)
- v23: pulsanti laterali più piccoli (46 px) e più distanziati (richiesta utente).
- Passo 4: simulatore `npm run bilancio` (src/core/bilancio.ts, tools/bilancio.ts, vite-node già presente con vitest: nessuna nuova dipendenza); resoconto in docs/bilancio_1.md.
- Magazzini (primo dei correttivi scelti dall'utente): perdite per stagione in granaio e case, capienza del granaio (80 t) e delle case (250 kg/persona), riserva di semente messa da parte al raccolto e non mangiata. Tutto [Ipotesi] in `magazzini`.
- Simulatore dopo i magazzini: prudente 228 → ~309 (mediana) in 100 anni, 0,7 morti di fame/anno; avida le fave si esauriscono (il granaio pieno butta prima le fave). Senza riserva di semente la strategia prudente si estingueva: la comunità mangiava la semente.
- Suite 47/47.

## Versione 24 (2026-12-13) — ciclo completo del campo
- Fasi: aratura → semina (solo su terra arata) → sarchiatura (senza, resa −30%) → mietitura in covoni → trebbiatura nel granaio (covoni non trebbiati entro la finestra = marciti). Finestre e giornate/ha [Ipotesi] in `lavoro.colture`.
- Pannello Persone mostra arati/seminati/sarchiati/mietuti/trebbiati, perdite in magazzino, avvisi covoni marciti e granaio pieno.
- Simulatore (docs/bilancio_1.md per il primo giro; dati: /mnt/project-files/economia/bilancio_2.json): prudente 228 → ~292 in 100 anni, 23% adulti al lavoro; avida 36% al lavoro con posti scoperti 99 anni su 100 (le braccia ora contano); fave spesso a zero.
- Suite 48/48.

## Versione 25 (2026-12-13) — campi e taglio del bosco sulla mappa, con trasporto
- DECISO utente: il giocatore sceglie l'area trascinando un rettangolo su terra libera, come per i campi. Costruisci → Lavoro → Campo di farro / Campo di fave / Taglio del bosco; anche dal pannello Persone.
- `src/core/area.ts` (funzioni pure usate da nucleo e anteprima): campo = celle asciutte (acqua < 20 mm), senza opere, senza bosco/macchia/canneto, non scavate oltre 30 cm; bosco = bosco o macchia. Aree che si toccano rifiutate, lato massimo 1,5 km.
- Gli ettari seguono il terreno: ricalcolati prima di ogni passo di economia (un fossato dentro un campo lo riduce).
- Trasporto [Ipotesi] in `lavoro.trasporto`: 4 km/h, giornata 8 h, percorso 1,3 × linea d'aria, 30 kg di legna a viaggio, villaggio a 370 m est del centro. Campi: il cammino toglie ore. Legna: kg/giornata = 1/(1/150 + viaggio/30).
- Salvataggio: area e distanza nei posti; l'impronta cambia solo per i posti con area (salvataggi vecchi validi). 54/54 test.
- Trovato: sulla mappa ci sono solo ~131 ha di terra libera adatta ai campi (23 ha entro 1 km di cammino); il Palatino stesso è bosco nel livello vegetazione. Senza disboscamento la terra coltivabile è il vincolo vero. La distanza pesa poco (prudente: 23% → 25% adulti al lavoro con posti a 3 km).
- Limiti: campi iniziali senza posto sulla mappa; bosco infinito finché non arriva src/core/bosco.ts (thread grafica).

## Versione 26 (2026-12-13) — zone disegnate a mano (DECISO utente)
- Tutte le aree tracciate (campi, taglio, rimboschimento, case) sono zone a mano libera, non rettangoli. Forma unica di progetto in `src/core/poligono.ts`: vertici [x, y] interi in celle da 2 m, 3..32; semplifica (Douglas-Peucker), siIncrocia, poligonoInCelle (centri dentro, mezzo aperto), celleSiToccano, controllaPoligono, inMetri (per bosco.ts). Concordata con i thread edifici e alberi.
- Posto.zona sostituisce l'area rettangolare della v25; nel salvataggio va solo il poligono, le celle si ricalcolano. Il dito traccia il contorno, si chiude da solo alzandolo; forme a otto e sotto 100 m² rifiutate. 59/59 test.

## Versione 27 (2026-12-14) — bosco vero e disboscamento
- `world.bosco` (src/core/bosco.ts del thread grafica) creato dal livello vegetazione; mese spezzato su 40 tick (~0,8 ms/tick sul server); salvataggio versione 6 con il bosco intero (~720 KB: cambia ogni mese in quasi ogni cella, il delta non serve).
- Taglio: consuma gli alberi della zona (vecchi e adulti, restano i ceppi che ricacciano); avviso se la legna finisce.
- DECISO utente: disboscamento a scelta per zona: "porta la legna" (taglio + trasporto + 2 giornate per ceppo) o "debbio" (1000 kg abbattuti/giorno, ceppi a 1/4, niente legna). [Ipotesi] 1 ha con 10 persone: ~1,4 anni contro ~4 mesi. A fine lavoro il posto si chiude e le celle tornano prato: ci si fa un campo. Cenere che concima: non ancora (manca la fertilità).
- Messaggio worker {t:"bosco"} per il disegno degli alberi (thread grafica).

## Versione 28 (2026-12-14) — fuoco che si propaga (senza disegno, DECISO utente: prima il nucleo)
- `src/core/fuoco.ts`: celle da 10 m, passo ogni 37 tick, combustibile dagli alberi/erba/macchia/canneto, secchezza per mese e vento del giorno (dati [Ipotesi] in data/fuoco/eta_regia.json). Le celle bruciate perdono alberi e piantine, restano i ceppi.
- Il debbio accende davvero il fuoco: d'inverno resta nella zona, ad agosto si allarga (mediana 4×, punte 10× la zona accesa). Tagliafuoco (strisce senza combustibile) lo fermano. Avvisi nel pannello e un avviso a schermo quando esce dalla zona.
- 79/79 test.

## Banco di prova strategico, 100 anni (2026-12-16, approvato dall'utente)

| Elemento | Stato | Verifica |
| --- | --- | --- |
| Dati: 13 popoli, 75 insediamenti, 11 siti liberi, regole dell'età regia | Fatto | `data/strategia/` — posizioni [Probabile], numeri [Ipotesi] |
| Simulazione aggregata a coda di eventi (`src/strategia/`), separata dal gioco del Palatino | Fatto | Riusa Rng, fnv1a e i dati dell'economia del nucleo |
| Coerenza: merci, persone e soldati in pari a ogni stagione | Fatto | `tests/strategia.test.ts`, 3 semi × 400 stagioni |
| Determinismo e ripresa da salvataggio a metà | Fatto | Stesse impronte |
| Cronologia leggibile | Fatto | `npm run strategia -- --md docs/strategia/cronologia_753_seme1.md` |

2026-12-22: aggiunte fortificazioni (palizzata, fossato, terrapieno come cantieri con lavoro e legna riservata, bonus alla difesa, usura e riparazioni) e strade battute tra le coppie di insediamenti più trafficate (viaggi più brevi per merci ed eserciti). Legna come quinta merce, solo per le opere.

2026-12-22: Tevere come ostacolo con 5 guadi e un traghetto (piene da dicembre a maggio), ponti di legno costruiti da chi controlla il guado dove passa molto commercio, rete di percorsi a più tappe (Dijkstra) per merci, eserciti e migranti (`src/strategia/rete.ts`). 100 anni in ~0,6 s; ×10 luoghi 47 s (0,47 s per anno di gioco, contro 1,5 ore reali per anno: nessun problema in partita, ma da accelerare per i test in serie).

Misure (server, Node): 100 anni con 86 luoghi in ~0,2 s (0,3 s con le opere); ×5 (430 luoghi) 2,2 s; ×10 (860 luoghi) 11,5 s. Il costo cresce col quadrato del numero di luoghi (commercio e vicinanze confrontano tutte le coppie): prima di allargare a tutta l'Italia serve un indice per vicinanza.

## Versione 51 (2026-12-22) — filiera: materiali, botteghe, attrezzi, prodotti finiti, cibo
- Prima: `src/core/mestieri.ts` era usato solo dai test; le botteghe non producevano; latte, lana, carne, vino e olio erano contati ma non usati; gli attrezzi non esistevano nel lavoro.
- `src/core/filiera.ts` + `data/filiera/eta_regia.json` (numeri tutti [Ipotesi]): merci, attrezzi, beni in uso, merci in attesa (concia, carbonaia, fornace), scambi.
- Lavoro: posto `bottega`, nasce da solo con l'edificio finito; raccoglitori e carbonai all'aperto; lavoro di casa con le braccia libere (macina, filato, tessuto, vasi, cesti, formaggio).
- Attrezzi: zappa, falcetto, ascia, vomere cambiano la resa e si consumano; il fabbro li ripara e li rifà. Un aratro e un giogo per ogni coppia di buoi; il carro aumenta il trasporto coi buoi.
- Consumi: vesti (freddo), calzari (lavoro), vasi e cesti (perdite in casa); latte, carne, formaggio, olio e vino fino al 30% del cibo.
- Commercio: mercanti da Veio da aprile a ottobre, baratto, ferro (o attrezzi finiti se manca il fabbro). Vincoli di posa dei mestieri ora applicati.
- Greggi: macellazione a comando, pelli. Cantieri: usano argilla e pietra già raccolte.
- Salvataggio versione 10; i salvataggi vecchi si caricano e ricevono gli attrezzi di partenza.
- Manca ancora: campo di lino; bronzo non comprato (fibule ferme); lance senza soldati che le usino; letame senza fertilità; manutenzione di granai e botteghe.
- Problema precedente, non risolto: nel collaudo il grano non basta dal 2° anno (morti di fame anche su main) e il taglio 60×60 m si esaurisce nel primo anno.

## Versione 56 (2026-12-22) — cavalli e pascoli di partenza
- Cavalli (DECISO utente): 6 all'inizio, puledri solo con almeno 2 adulti, fieno prima a cavalli, buoi e asini, anche d'estate.
- Difetto corretto: se il pascolo richiesto non entrava nel primo gruppo di prato libero, il gregge riceveva solo quel pezzo e gli altri andavano persi (pecore 6,9 ha invece di 15,9; cavalli 1,8 invece di 4,5). Ora una zona sola per gregge, nel gruppo più vicino che basta o nel più grande.
- Pascoli misurati sull'erba di luglio-settembre (`mesiMagri`). Capre e asini partono nella macchia, maiali nel bosco [Ipotesi]: il prato resta a pecore, buoi e cavalli. Campi invariati.
- Collaudo di 3 anni, 8 semi, contro la versione 54: pecore a fine prova 60 → 102 in media, cavalli 6 → 8,5; persone 208 e 208, morti di fame 35 e 35, di freddo 8 e 10 (la differenza sta nella variabilità fra semi).
- Aperto: la fame delle persone non dipende dalle greggi. Il prato da fieno sta sulla stessa zona del pascolo delle pecore senza togliere erba (semplificazione precedente).

## Versione 57 (2026-12-23) — tre altezze della vista, campi e pascoli rifiniti

Richiesta utente 2026-12-23: vedere il gioco da lontano, medio e vicino, con campi e pascoli ben rifiniti come nella prova dell'Etruria. Solo aspetto: nucleo, salvataggi e regole non cambiano.

| Cosa | Dove | Note |
| --- | --- | --- |
| Pulsanti Lontano, Medio, Vicino; l'inclinazione segue lo zoom | `src/render/altezze.ts`, `camera.ts` | 2300, 420 e 26 m [Ipotesi]. Se si inclina a mano, lo zoom non tocca più l'inclinazione fino al prossimo pulsante |
| Terra oltre il bordo dei 3×3 km | `src/render/orizzonte.ts` | Quote vere al bordo, poi colline inventate [Ipotesi]; ~16.000 triangoli, 1 chiamata |
| Campi divisi in appezzamenti con cigli d'erba | `src/render/particelle.ts`, `terrain.ts` | Disegno [Ipotesi]: non dice di quale famiglia è la striscia. Stessa formula in TypeScript e GLSL |
| Pascoli brucati, terra calpestata, staccionata | `campi.ts`, `src/render/recinti.ts` | La staccionata non ferma nessuno; manca in acqua, bosco e opere; varco verso il villaggio |
| Bosco pieno da lontano | `impostor.ts`, `alberi.ts`, `terrain.ts` | Fotografie più chiare e meno sforacchiate; oltre l'anello degli alberi il terreno prende il colore delle chiome |
| Cielo e foschia | `scena.ts` | Cielo visibile meno abbagliante; nebbia da 1,1 a 8,5 km; di notte si spegne |

**Verifiche.** 276 test passano; 3 (`nav`, `abitanti`, `lavori_visibili`) non eseguibili qui perché manca `recast-navigation`. Errori di tipo uguali a prima della modifica, controllati con un TypeScript diverso da quello del progetto. Gioco intero provato in Chromium con rendering software a 1200×675 e 412×915, anche con abitanti e tocchi.

**Da fare prima di unire.** `npm run build`; misura degli fps sul telefono alle tre altezze (qui non c'è una scheda grafica).

## Versione 58 (2026-12-23) — mondo continuo, prima prova da Roma a Veio

Richiesta utente 2026-12-23: seguendo una strada, un fiume, una carovana o un esercito oltre il bordo di Roma, la mappa successiva deve essere già lì. Va bene un rilievo approssimato. Ramo `claude/mondo-continuo`, nato da `claude/grafica-altezze`; da unire tutto insieme quando l'utente lo chiede.

| Cosa | Dove | Note |
| --- | --- | --- |
| Quote, fiumi, boschi, campi, strade e villaggi su 24×30 km | `src/core/territorio.ts`, `public/territorio/roma_veio.json` (1,3 MB) | Un punto ogni 30 m, le celle si calcolano sul telefono. Il Palatino è il riquadro (0,0) e resta quello vero |
| Generatore dei dati | `tools/territorio/roma_veio.py` (numpy, scipy, numba) | **Rilievo non satellitare**: poche quote note [Probabile], valli scavate con un modello di erosione [Ipotesi] |
| Terreno a riquadri da 3 km | `src/render/riquadri.ts` | Quattro pezzi per ogni pezzo vicino; si prepara in anticipo, 3-5 ms per fotogramma; quelli lontani si buttano |
| Strade | `src/render/vie.ts`, `terrain.ts` | Disegnate per pixel, continue anche dentro il Palatino. Percorsi [Ipotesi] |
| Alberi, erba, capanne oltre il bordo | `alberi.ts`, `erba.ts`, `main.ts` | Stessi modelli del gioco. Capanne e abitanti degli altri villaggi: solo aspetto [Ipotesi] |
| Pulsante Segui | `src/ui/segui.ts`, `src/render/viaggiatori.ts` | Carovana, schiera di Veio, Tevere, via del sale; 1×, 10×, 40×. L'acceleratore vale solo per ciò che si segue |

**Limiti.** Fuori dal Palatino non si costruisce e non c'è simulazione. Carovana e schiera vanno avanti e indietro: non portano merci, non combattono e non si salvano. `src/strategia` conta in giornate di viaggio (un giorno = 15 s reali), una camminata vera da Roma a Veio dura circa 4 ore: come far convivere i due tempi è una decisione dell'utente. Il guado e l'ansa del Tevere accanto all'angolo nord-ovest sono spostati di qualche centinaio di metri per combaciare con la mappa di gioco.

**Verifiche.** 282 test passano (6 nuovi in `tests/territorio.test.ts`: bordo senza gradini, fiumi in discesa, strada percorribile, guado). 3 non eseguibili qui (manca `recast-navigation`). Nessun errore di tipo nuovo nel codice del gioco. Provato in Chromium con rendering software.

**Da fare prima di unire.** `npm run build`; fps sul telefono fermi e seguendo la carovana a 40×.

## Versione 59 (2026-12-23) — giornata di 7 giorni, si parte all'alba del 20 aprile

Decisione utente 2026-12-23: la giornata visibile resta di 3 minuti ma vale 7 giorni di calendario invece di 12; la partita comincia all'alba del 20 aprile invece che a mezzanotte del 21.

| Prima | Adesso |
| --- | --- |
| 148 tick (~15 s) per giorno di calendario | 257 tick (~26 s) |
| 30 passi di economia l'anno | 52, uno a settimana |
| Un anno = 1 ora e mezza | 2 ore e 36 minuti |
| Giornata da mezzanotte a mezzanotte | Da un'alba alla successiva: la notte chiude la giornata |

- Numeri per passo o per tick riportati allo stesso effetto nell'anno: esperienza (1,15 e 0,058), fuoco (64 tick), Fonte di Giuturna (4,6 mm). Il resto dell'economia era già calcolato in giorni.
- Salvataggi versione 12. Quelli della 11 e precedenti si convertono: stessa data, si riprende dall'alba della giornata in cui cade.
- Confronto con prima: 60 anni × 12 partite per 4 strategie, popolazione mediana finale 65/296/259/90 contro 69/296/247/86; collaudo di 3 anni 193 abitanti contro 196; palude del Foro a fine anno 4,6 ha contro 5,0.
- 284 test passano; 3 non eseguibili senza `recast-navigation`. Nei test sono cambiate le durate scritte in numero di passi.
- Non ancora fatto: collegare i viaggi della parte strategica al calendario e rallentare il tempo mentre si segue una comitiva.

## Versione 60 (2026-12-23) — telefono più leggero

Misura dell'utente sulla versione 59: da 10 a 29 fps. Causa: il terreno, dal 40 al 95% del tempo di disegno, perché ogni pixel faceva una ventina di letture di texture, 17 letture d'ombra e il calcolo del cielo riflesso.

| Cosa (solo telefono, salvo dove indicato) | Dove |
| --- | --- |
| Ombre con 4 letture invece di 17 | `scena.ts`, `ombreLeggere` |
| Terreno con materiale semplice; luce del cielo in un colore solo, tarata sull'aspetto di prima | `terrain.ts`, `scena.ts` (`ambiente`) |
| Grana e foto dell'erba lette solo dove si vedono (anche PC) | `terrain.ts` |
| Terreno disegnato dopo alberi e case, cielo per ultimo: niente pixel calcolati due volte (anche PC) | `renderOrder` |
| Semina dell'erba a pezzi invece che in un colpo (anche PC) | `erba.ts` |
| Risoluzione dinamica fino al 60% invece del 70% | `main.ts` |

Tempo di disegno misurato con rendering software a 412×915, prima e dopo (ms): Roma medio 1395/421, vicino 1231/505, lontano 923/311; strada vicino 1117/792, medio 856/256; Veio 663/156. Non sono i tempi del telefono, contano i rapporti. Processore seguendo la carovana a 40×: fotogramma peggiore da 64 a 9 ms. **Fps sul telefono: da rimisurare.**

## Versione 61 (2026-12-23) — orto di casa, paga in merci e mercato tra famiglie (DECISO utente)
- Ogni capanna ha accanto un orto recintato di circa 400 m² (`src/core/orti.ts`), compreso nella costruzione: il recinto è la prima fase. Sostituisce l'idea dell'ettaro per casa, mai pubblicata. I salvataggi vecchi lo ricevono dove accanto c'è posto.
- `src/core/mercato.ts` + `data/mercato/eta_regia.json` (numeri tutti [Ipotesi]): prodotto dell'orto (ortaggi, legumi, frutta, miele), beni di ogni famiglia, paga, mercato mensile, tenore di vita.
- Paga: ogni giornata fuori casa vale 1,6 kg di farro, fino a metà nei prodotti di quel lavoro, poi cibo, poi altre merci. Le 10 giornate dovute all'anno sono passate a 0. Nei campi la paga resta la parte di raccolto.
- Mercato: baratto a valori fissi, niente merce creata o persa. Calzari, vasi al tornio e tessuti tinti arrivano solo con la paga o col mercato.
- Tenore di vita 0-100: meno malcontento, più nascite, meno bambini morti.
- Salvataggio versione 13. Corretto: la paglia sciolta con la virgola rendeva illeggibile il salvataggio.
- Mezzo ettaro sfama quasi tutta la famiglia (DECISO utente): le strisce di famiglia rendono 2,4 volte la terra comune (`data/terra`, resaFamiglia). Scelta di gioco, oltre le rese antiche. Copre il 74-84% delle calorie, orto escluso; 0 morti di fame in 4 anni su tre semi col granaio aperto.
- Ogni famiglia, anche nuova, riceve il mezzo ettaro finché c'è terra comune. Sulla loro terra le famiglie lavorano anche oltre il numero di persone del campo: prima 6 ha su 20 restavano non seminati il secondo anno.
- Non risolto: senza un taglio del bosco ordinato dal giocatore si muore di freddo. Il granaio ora si riempie: forse serve abbassare la resa comune.
- Unita alla versione 60: numeri rimisurati col calendario a 7 giorni, 3 anni su tre semi, 0 morti di fame. Da vedere sul telefono: disegno dei recinti degli orti (ora in `src/render/poderi.ts`).

## Versione 62 (2026-12-23) — estate libera per le greggi, scorta di fieno per i cavalli

Due regole rimaste solo nella richiesta #49 (versione 55, mai unita), portate qui su richiesta dell'utente. Del resto della #49 valgono le scelte della versione 56, compresi i pascoli di partenza misurati sui mesi magri.

- **Estate libera** (DECISO utente 2026-12-22): da giugno a settembre le greggi mangiano anche fuori e al pascolo chiedono il 20% del bisogno. La quota è [Ipotesi]: `estateLibera` in `data/greggi/eta_regia.json`.
- **Scorta per i cavalli**: da settembre si tiene da parte per loro il fieno che servirà fino a febbraio; poi buoi e asini, poi gli altri.

Collaudo prima → dopo. Media di 4 semi a 4 anni: pecore 98 → 118, capre 74 → 87, maiali 95 → 93, buoi 12 → 10, cavalli 10 → 13; persone 235 → 239. Due semi a 25 anni: cavalli 8 → 18, il resto simile; la crescita si ferma da sola. I buoi calano un po' perché i cavalli hanno la precedenza sul fieno.

## Versione 63 (2026-12-24) — vista lontanissima da Roma a Veio

Richiesta utente 2026-12-24: da Roma a Veio la mappa lontanissima deve essere come quella della prova dell'Etruria. Solo aspetto: nucleo, salvataggi e regole non cambiano.

| Cosa | Dove | Note |
| --- | --- | --- |
| Quarta altezza, pulsante Lontanissimo o pizzicando | `src/render/altezze.ts`, `camera.ts` | Nord in su, Roma in basso e Veio in alto; 19-33 km secondo la forma dello schermo. Da lì Lontano, Medio e Vicino riportano dove si era |
| Carta di tutto il territorio | `src/render/carta.ts` | Stessi dati dei riquadri e stessi colori di `prova-etruria`. Rilievo accentuato fino a 4 volte, alberi e capanne ingranditi [Ipotesi] |
| Passaggio senza stacco | `carta.ts`, `main.ts` | Fra 3,1 e 5,2 km si sovrappone al gioco; oltre, il mondo vicino non si disegna |
| Nomi di città e fiumi; toccando una città ci si scende sopra | `src/ui/segui.ts` | I nomi che si coprono spariscono, prima i meno importanti |

**Limiti.** La carta copre i 24×30 km del pacchetto: non c'è ancora il mare né il resto dell'Etruria. Le capanne segnano la città, non il numero di case. I fps sul telefono sono da misurare.

## Ponti, modulo BB-03: analisi del luogo (2026-12-24)

Primo modulo del Bridge Builder (BB-001), adattato a TypeScript. Solo nucleo: da solo non si vede nel gioco.

- `src/core/ponti_sito.ts`: `analizzaSito` legge la linea fra due punti e dice cosa si scavalca (fiume, altra acqua, fossato), larghezza, profondità in magra e in piena, suolo, quota minima del piano, rampe, mesi per piantare i pali, blocchi e avvisi con misura e soglia. Funzione pura, non cambia il mondo.
- `data/ponti/eta_regia.json`: limiti e profondità dei pali, tutti [Ipotesi]. Ogni rapporto dice quali dati vengono dal gioco e quali sono provvisori.
- **Isola Tiberina:** nel gioco è tutta fra 5,8 e 6,4 m, sotto il livello invernale del Tevere (fino a 7 m). Prova con un anno d'acqua: coperta per oltre il 75% da novembre ad aprile. Un ponte che finisce lì va usato d'estate, oppure si alza la riva.
- **Passaggio diretto** fra riva est e riva ovest, celle 604,712 → 587,702: circa 39 m, rive asciutte tutto l'anno. La strettoia può essere un difetto del rilievo: da guardare a schermo.
- **Limiti:** linea larga una cella; suolo solo in superficie; niente corrente, erosione o piene fuori calendario.
- **Test:** `tests/ponti_sito.test.ts`, 11 test.

## Ponti, modulo BB-02: quanto regge (2026-12-24)

Solo nucleo, niente di visibile. **Modello di gioco semplificato e prudenziale, non un calcolo per ponti veri.**

- `src/core/ponti_solver.ts`: `calcolaPonte` fa otto verifiche (travi, deformazione, tavole, traverse, appoggi legati, pali a compressione, portanza dei pali, ondeggiamento) per quattro passaggi: a piedi, bestiame, carro coi buoi, colonna fitta. Restituisce verdetto, punto più debole e motivo in parole, peso massimo a metà campata e folla massima. `luceMassimaCm` dice la campata più lunga che andrebbe bene.
- U = carico / (portata / sicurezza): sicurezza contata una volta sola. Fino a 0,85 stabile, fino a 1 con limiti, oltre 1 a rischio; non regge quando il carico supera la portata intera. La deformazione limita ma non rompe.
- Esempio, largo 4 m con quattro travi da 28 cm: 5-6 m reggono tutto, a 7 m la colonna passa con limiti, a 8 è a rischio, a 9 cede. Sul passaggio diretto del Tevere otto campate reggono tutti i passaggi.
- Coefficienti in `data/ponti/eta_regia.json` → `calcolo`, tutti [Ipotesi].
- **Non verificati:** scalzamento dei pali (manca la corrente) e cedimento lento del terreno.
- **Test:** `tests/ponti_solver.test.ts`, 12 test, con trave e palo confrontati col conto a mano (BB-T03, BB-T04, BB-T09).

## Versione 64 (2026-12-24) — ponti di legno

Costruisci → Strade → Ponte di legno: si toccano due rive, il nucleo propone il ponte, il villaggio lo costruisce una campata alla volta, la gente lo attraversa.

- **Proposta (BB-01):** `src/core/ponti.ts`, `proponiPonte`. Il ponte con meno pali che regge tutti i passaggi; campate e larghezza (3, 4, 5 m) si cambiano dal pannello `src/ui/ponti.ts`.
- **Cantiere (BB-05):** stesse regole degli edifici (`avanza`). Rive, poi per ogni campata pali, travi e piano, poi parapetti e collaudo. Pali nel fiume solo da aprile a ottobre. Legno dalla legna comune, mai dalla riserva delle famiglie; se manca, il cantiere si ferma e libera le persone.
- **Il Tevere ferma chi lavora (BB-06):** campi, tagli, pascoli, edifici e zone per abitazioni oltre il fiume si accettano solo con un ponte finito. La distanza di lavoro passa dal ponte (`extraPonteM`). I posti già presenti nei salvataggi vecchi restano. Scavi e riporti di terra restano permessi ovunque.
- **Percorsi:** `buildNavMesh` riceve i ponti aperti e ci stende una striscia percorribile; con almeno un ponte il limite di salita per casella passa da 0,4 a 1,8 m (è una pendenza, le caselle sono da 2 m). **Difetto già presente senza ponti, non corretto:** col valore di sempre, fra 44 punti attorno al villaggio 41 raggiungibili e cammino medio di 273 m; con 1,8 m 55 su 55 e 173 m.
- **Disegno (BB-04):** `src/render/ponti.ts`. Il ponte non alza mai il terreno: il fiume non cambia.
- **Salvataggio versione 14 (BB-09):** campo `ponti`; i salvataggi 13 si caricano senza ponti.
- Prova nella partita simulata, passaggio diretto di 39 m, legna regalata: 6 campate, 40 t di legno, finito in 194 giorni con una sosta per la legna. All'inizio la scorta è di 13,5 t: senza un taglio del bosco il ponte non si finisce.
- **Manca:** usura e riparazione, demolizione di un ponte finito, ponti militari, carri e bestiame che attraversano, legame col ponte della mappa strategica, scelta sulle `travi` e sulle tecniche imparate. **Fps sul telefono da misurare.** Il seguito (mestieri e cantiere) è in `docs/PASSAGGIO_PONTI.md`.

## Versione 65 (2026-12-25) — la carovana di Veio porta merci vere

Richiesta utente 2026-12-24. Ramo `claude/carovana-veio`, nato dalla versione 63 e portato sulla 64. Strada, guado, ponti e percorsi non cambiano: la carovana passa il Tevere al guado della sua strada, non ai ponti del giocatore.

| Cosa | Dove | Note |
| --- | --- | --- |
| Viaggio nel nucleo: andata, sosta, ritorno; merci a bordo; posizione come quota della strada | `src/core/carovana.ts` | 30 s, 15 s e 30 s a 1× (`commercio.viaggio` in `data/filiera`). Entra nell'impronta |
| Il passo di economia chiama i mercanti, il baratto si fa all'arrivo | `filiera.ts` (`mercantiAttesi`, `scambia`), `world.ts` | Carico alla partenza = `maxPerVisita`. Quello che si compra esce dal carico, quello che si dà ci sale. Tornata a Veio esce dal gioco |
| Accompagnandola il tempo rallenta: 10× = 1/49, 40× = 1/12 | `worker.ts` (`ritmoSegui`), `segui.ts` | Rallentano giorni, lavori e acqua; persone e bestie si muovono al loro passo. Nella sosta a Roma il tempo è normale. Vince sulla velocità 5× |
| Scheda toccando la carovana o il suo nome | `src/ui/carovana.ts` | Merci, da dove, dove, giorno e secondi all'arrivo |

- Parte all'alba, dopo la prima giornata del mese (aprile-ottobre): viaggio e baratto si fanno col sole.
- Salvataggio versione 15. I vecchi si caricano; se i mercanti di quel mese erano già passati non ripassano.
- Equilibrio, `tools/collaudo.ts`, 4 anni, 12 partite (8 semi con botteghe, 4 senza), prima → dopo: persone 243,8 → 243,8, uguali in ogni partita; morti di fame 0 → 0, di freddo 16,2 → 16,2; scambi 20,4 → 20,4; farro dato 888 → 889 kg. Il collaudo ora stampa anche gli scambi.

- **Da sapere:** senza una fucina, nel primo anno i mercanti vengono otto volte e non scambiano niente (seme 753): comprano attrezzi solo se scendono sotto il 60% del bisogno. È la regola di prima, ora si vede.
- Lo stesso confronto rifatto sopra la versione 64 (ponti) dà gli stessi numeri.

**Limiti.** A 10× un viaggio dura circa 24 minuti veri, a 40× circa 6. Quando non la si accompagna va a 600 m/s: da vicino è un lampo, si segue meglio da Lontanissimo col suo nome. Un viaggio al mese, cioè circa un minuto ogni 13. La schiera di Veio resta solo disegno. Il carico non conta quanti asini servono. Fps sul telefono da misurare.

## Versione 67 (2026-12-25) — ponti, passo 1: mestieri, esperienza che resta, travi

Unita a `main` col sì dell'utente. **Mai provata a schermo né sul telefono prima dell'unione.**

Decisioni utente 2026-12-25: senza carpentieri il ponte si fa, più lento e con campate corte; due mestieri che esistono già (carpentiere, costruttore); l'esperienza da carpentiere conta anche negli edifici; nel Palatino il ponte resta disponibile da subito, la mappa strategica non cambia.

| Cosa | Dove | Note |
| --- | --- | --- |
| Chi guida ogni fase del ponte | `data/ponti`, `progetto.mestieri` | Carpentiere: travi, piano, parapetti. Costruttore: rive, pali, collaudo |
| Chi guida ogni fase degli edifici | `data/edifici`, `cantiere.guida` | Carpentiere nelle fasi col legno duro [Ipotesi], costruttore nelle altre |
| Resa di chi lavora ed esperienza | `economy.ts`: `guidaCantiere`, `pratica` | La squadra si sceglie a inizio settimana col mestiere della fase in corso. Se la fase cambia, le giornate in conto si ricalcolano. Impara solo chi lavora davvero, giorno per giorno: prima contava tutta la settimana anche a cantiere fermo |
| Il carpentiere vale come costruttore, non il contrario | `data/economia`, `cantieri.valeCome` | Come diceva la nota nei dati dei mestieri |
| Campata più lunga secondo la famiglia più brava | `ponti.ts`, `luceSaputaCm` | 5 m senza esperienza, 9 m da 30 punti in su [Ipotesi] |
| Pannelli | `src/ui/ponti.ts`, `persone.ts` | Giorni stimati con chi c'è davvero (prima la stima contava solo gente alla resa massima); avviso sulle campate; mestiere che guida ed esperienza media |

Ponte di prova di 39 m, legna sempre pronta:

| Esperienza da carpentiere | Campate | Giorni |
| --- | --- | --- |
| Prima di questa modifica | 6 | 153 |
| 0 | 8 | 181 |
| 12 (la famiglia più brava dopo il primo ponte) | 6 | 146 |
| 30 | 6 | 131 |
| 100 | 6 | 96 |
| 0, con la bottega del carpentiere aperta insieme al ponte | 8 | 167 |

- **L'esperienza non si perde** (DECISO utente 2026-12-25): vale per tutti i mestieri, `esperienzaPerditaPerPasso` passa da 0,058 a 0. Una famiglia nuova parte ancora con l'80% di quella dei genitori. Su 60 anni × 20 partite × 4 strategie nessuna estinzione, né prima né dopo; collaudo di 4 anni su 16 partite: persone 240,8 → 242,8, differenza dentro il caso.
- **Le travi sono un prodotto** (DECISO utente 2026-12-25): merce `travi`, ricetta del carpentiere, 2 kg di legna per kg di trave come nella mappa strategica (gli scarti si perdono). Per ora servono solo per le travi delle campate dei ponti: edifici, pali e piano usano ancora il legno. Più avanti serviranno per molti edifici e altri usi (DECISO utente 2026-12-25; quali e quando è da decidere). Per aprirle agli edifici servono: il materiale `travi` nelle fasi di `data/edifici`, la squadratura in cantiere come in `ponti.ts` (`giorno`), la richiesta alla bottega in `chiestoDaiCantieri` (`world.ts`, oggi conta solo i ponti), l'impronta dei salvataggi e il collaudo della legna.
  - Il cantiere prende prima quelle della bottega. Quelle che mancano le squadra da sé, così il ponte si fa anche senza bottega.
  - Il lavoro totale non cambia: le 30 giornate a tonnellata di prima sono 20 per squadrare e 10 per mettere in opera [Ipotesi]. Nella mappa strategica un addetto fa 3.000 kg in 200 giornate, cioè molto più lento: i due numeri non sono allineati.
  - Il ponte di prova chiede 52 t di legna invece di 43,4, per gli scarti.
  - La bottega tiene 300 kg pronti e, con un ponte in cantiere, fa quelle che mancano. Con 1.000 kg di scorta gli abitanti calavano (243,5 → 239,3 su 12 partite); con 300 no (244,9 → 245,0 su 16).
  - Un ponte già in cantiere nei salvataggi vecchi si finisce col legno che chiedeva.
- **La bottega da sola forma poco:** fatte le scorte resta senza lavoro. Ci si forma soprattutto costruendo, oppure scegliendo la ricetta "Squadrare travi", che va avanti finché c'è legna oltre la riserva.
- Equilibrio, `tools/collaudo.ts`, 4 anni, 28 partite (seme 1-24, con e senza botteghe), prima → dopo: persone 243,0 → 239,9 (differenza −3,1 ± 1,8: piccola, forse caso; nei primi due anni è zero); morti di fame 0 → 0, di freddo 16,2 → 16,3; edifici finiti uguali.
- Salvataggio versione 16 (mestiere che guida il cantiere). I salvataggi 15 si caricano; un ponte già cominciato tiene le sue campate.
- **Limiti:** in una giornata guida il mestiere della fase con cui si comincia; le demolizioni e le opere di terra restano del costruttore; asce e squadre separate arrivano col passo 2.

## Versione 68 (2026-12-25) — produzioni complete

Richiesta utente 2026-12-25: latte, formaggi, olio, attrezzi, armi, pelli, argilla, cave, canneti, vimini, uva e vino, corde, vesti e sandali, scudi colorati, carri, ruote, pietra, ferro, bronzo. Ramo `claude/produzioni-complete`. Tutto nei dati (`data/mestieri`, `data/filiera`); numeri tutti [Ipotesi].

| Catena | Chi | A cosa serve |
| --- | --- | --- |
| Uva → vino, olive → olio (prima erano immediati) | in casa, prima della macina (`subito`) | si beve e si mangia; l'uva anche fresca |
| Fibre → corda | raccoglitori, casa | gioghi, carri, sandali |
| Tessuto → vesti cucite | casa | sostituiscono il tessuto grezzo contro il freddo |
| Cuoio + corda → sandali | conciatore | vanno a chi è scalzo; i calzari restano paga e mercato |
| Ruote + corda + legno → carro | carpentiere | stesso legno e stesse giornate di prima in tutto |
| Legno + cuoio → scudo → scudo dipinto (robbia o guado) | carpentiere, tintore | scambio con Veio; ai soldati quando verranno |
| Lancia di ferro, spada di bronzo | fabbro | pastori armati: fino al 35% di capi in meno ai lupi |
| Minerale → ferro, rame; rame + stagno → bronzo | minatori, fabbro | attrezzi, armi, fibule da scambiare |
| Cava di tufo e argilla | cavatori, cavatori d'argilla | scorta di 30 t e 15 t anche senza cantieri |
| Canneto | canestrai e cordai | 1,5 t; oltre la scorta dei cesti coprono i tetti se manca la paglia |

C'erano già: latte, formaggio, concia, calzari, otri, vasi, cesti, tinture, attrezzi, carri.

- **Ferro:** la decisione «niente miniere nel Lazio» resta. I minatori vanno ai monti della Tolfa, fuori mappa, e rendono poco (2 kg di minerale a giornata, 10 kg per 1 kg di ferro). Lo stagno arriva solo da Veio. Da confermare con l'utente.
- **Pannello Magazzini:** merci divise per gruppo, riga di armi e scudi.
- **Salvataggio versione 17**: i vecchi si caricano; quelli nuovi non si aprono nelle versioni precedenti.
- **Equilibrio**, `tools/collaudo.ts`, 4 anni, semi 1, 2, 3, 753 con e senza botteghe: prima 239 persone in media, dopo 239, con tutti gli edifici nuovi (`--cave 1`) 240. Morti di fame 0 in tutte.

### Produzioni visibili, stoccaggio e trasporto

Richiesta utente 2026-12-25: tutto visibile, produzione a passi, stoccaggio e trasporto. **Regola (DECISO utente): i calcoli si fanno nel nucleo, l'animazione li legge soltanto.** Un test confronta lo stesso mondo con e senza disegno: impronta identica.

| Cosa | Dove |
| --- | --- |
| Piazzale di ogni bottega, viaggi, strada attorno a case e acqua, cave che si abbassano | `src/core/trasporti.ts`, `world.ts` (`avanzaTrasporti`, `abbassaCave`) |
| Passi di ogni produzione: nome, ore, posto, merci | `data/officine/eta_regia.json` |
| Dal nucleo al disegno (sola lettura) | `src/sim/officine.ts` |
| Modelli dei passi, fatti dal codice | `src/render/officine_geo.ts` |
| Disegno, carichi, fuoco e fumo | `src/render/officine.ts` |

- **Edifici nuovi:** cava di tufo (solo sul tufo), cava d'argilla (solo nel fondovalle), canestrai e cordai, casaro, torchio, telaio, carbonaia, deposito. Fornace, fucina, conceria, carpentiere e tintoria hanno i passi davanti all'ingresso.
- **Viaggi:** la merce esce nel piazzale, parte dopo mezzogiorno a spalla (250 kg), con l'asino (700) o col carro (3 t, serve un carro costruito e un bue libero) e diventa scorta **all'arrivo**. Senza deposito va al centro del villaggio. Col deposito le merci che si guastano durano 1,5 volte tanto. Un viaggio disegnato vale i viaggi di qualche giorno [Ipotesi].
- Quello che la stessa bottega riusa (cuoio, ferro, filato, tessuto, ruote) resta lì: non viaggia.
- **Cave:** a 3, 12, 30 e 60 t cavate il fondo scende di 45 cm nel terreno vero.
- **Triangoli** sul telefono da vicino: 600-8.400 per edificio, un pezzo per materiale; oltre 55 m un pezzo solo, oltre 330 m niente.

**Limiti.** Le materie prime non fanno il viaggio di andata: la bottega le prende dalla scorta comune. Sulle strade lunghe il tratto in mezzo si salta, come per i lavoratori. Alberi e canne davanti alle botteghe vecchie non si tagliano da soli. Gli scudi non proteggono finché non ci sono soldati. I minatori non partono a vista. Vigne e olivi vogliono anni: il collaudo di 4 anni non misura vino e olio. **Fps sul telefono da misurare.**

## Versione 69 (2026-12-25) — caricamento iniziale, mare e miniere

Richieste utente 2026-12-25: all'avvio si vedevano da 1 a 9 fps, serve una fase di caricamento; il territorio deve arrivare al mare e ai primi giacimenti di rame e ferro. Solo aspetto: nucleo, salvataggi e regole non cambiano.

| Cosa | Dove | Note |
| --- | --- | --- |
| Schermata iniziale con barra | `src/ui/avvio.ts`, `carica()` in `main.ts` | Il tempo del gioco resta fermo. Si apre quando tutto è pronto e 15 fotogrammi di fila stanno sotto 45 ms, o dopo 6 s di prova; al massimo 60 s |
| Territorio largo 78×69 km, 100 m per punto | `tools/territorio/tirreno.py`, `public/territorio/tirreno.json`, `Territorio.allarga` | Sta intorno a `roma_veio.json`, che non cambia; bordo sfumato di 900 m. Se il file manca resta Roma-Veio |
| Mare, stagni di Ostia e Maccarese, lago di Bracciano | `Territorio.riva`, `Riquadri.mare` | Foce del Tevere a nord di Ostia, come fra VIII e V secolo a.C. (Giraudi 2007) [Probabile] |
| Caere, Tarquinia, Pyrgi, Ficana, Elceto; quattro strade nuove | `tirreno.py` | Tracciati e numero di capanne [Ipotesi]. Due strade sono nel menu Segui |
| Miniera di rame (Malinverno) e di ferro (Tolfa) | `Territorio.scavato`, `Riquadri.sassi` | A circa 55 km da Roma. Minerali documentati; scavi, posizione al metro e uso nel 753 a.C. [Ipotesi] |
| Vista lontanissima su tutto | `altezze.ts` (`inquadraTutto`), `carta.ts` | Lontanissimo una volta: Roma e Veio; di nuovo: tutto |
| Capanne degli altri villaggi solo entro 9,5 km | `scegliCase()` in `main.ts` | Prima si gestivano tutte sempre |

**Limiti.** Dalle miniere non si estrae ancora niente e nessuno ci lavora. La Via del sale parte dal bordo sud della mappa di Roma, non dal villaggio. Rilievo e costa sono approssimati.

## Versione 70 (2026-12-25) — carovana dei metalli dalla Tolfa

Approvata dall'utente il 2026-12-25. Prima il metallo arrivava coi mercanti di Veio; ora lo porta una carovana sua, dalle miniere della Tolfa per Caere e Veio (circa 73 km), con lo stesso meccanismo della prima.

| Cosa | Dove | Note |
| --- | --- | --- |
| Seconda carovana nel nucleo | `world.ts` (`carovanaMetalli`, `passoMetalli`), `carovana.ts` | Parte nel passo che contiene il 15 del mese, da aprile a ottobre, solo se a Roma c'è un fabbro. Non incrocia i mercanti di Veio |
| Carico e durate | `data/filiera`, `commercio.metalli` | 25 kg di ferro e 6 di rame [Ipotesi]; 60 s, 20 s, 60 s a 1× |
| Veio porta attrezzi, stagno e solo 5 kg di ferro | `commercio.maxPerVisita` | Prima 15 di ferro e 4 di rame |
| Disegno, scheda e Segui | `viaggiatori.ts`, `ui/carovana.ts`, `ui/segui.ts` | 8 asini, 12 persone, scorta armata |

- Salvataggio versione 18; i vecchi si caricano.
- Equilibrio, `tools/collaudo.ts --anni 4 --botteghe 1`, semi 1-4, prima e dopo: persone, famiglie, nati e morti uguali in ogni anno; ferro comprato circa 36 kg in 4 anni, come prima.

**Limiti.** Il fabbro consuma poco: circa 9 kg di ferro l'anno, quindi la carovana riporta a casa gran parte del carico. Si paga soprattutto in farro; il sale non è ancora una merce. Caere, Veio e Tolfa non sono simulate: il metallo nasce alla partenza. A 40× accompagnarla fino a Roma richiede circa 24 minuti veri.

## Versione 71 (2026-12-25) — la partita comincia dall'alto

Richiesta utente 2026-12-25. Finito il caricamento si apre la vista lontanissima, con Roma in basso e Veio in alto (`iniziaDallAlto` in `main.ts`). Lontano, Medio e Vicino scendono sul villaggio, che si prepara durante il caricamento. Se il territorio non si carica, si comincia sul villaggio come prima.

## Versione 72 (2026-12-25) — chiatte: un fiume largo non si passa a piedi

DECISO utente 2026-12-25: oltre 20 m di fiume si passa solo con un ponte o una chiatta (Tevere 90-100 m, Aniene 34 m); i fossi si guadano. La chiatta corre lungo una corda tesa da una riva all'altra e una carovana non passa in un colpo solo.

| Cosa | Dove | Note |
| --- | --- | --- |
| Chiatta di Veio al vecchio guado, già presente all'inizio | `src/render/chiatte.ts`, `core/traversata.ts` (`passaggiStrade`) | Ce n'è una anche sull'Aniene, solo da vedere |
| Chiatta del villaggio: Costruisci → Strade → Chiatta, si toccano le due rive | `core/chiatte.ts`, comando `chiatta`, `ui/ponti.ts` | Fino a 150 m. Approdi (costruttore), scafo con travi (carpentiere), corda. Per 39,5 m: circa 26 giorni in 8 |
| Due traghettatori fissi | `economy.ts`, posto `traghetto` | Senza di loro, o con la piena (febbraio, marzo, dicembre), è ferma: chi lavora di là resta a casa |
| Carovane a gruppi: 2 asini e 4 persone per corsa, la chiatta torna vuota, gli altri aspettano | `core/carovana.ts` (`gruppi`, `traversata`) | Veio 3 gruppi (5 corse), metalli 4 (7 corse). La sosta sta dentro la durata del viaggio |
| Scelta del passaggio alla partenza: ponte, poi chiatta del villaggio, poi quella di Veio | `world.ts` (`passaggioCarovane`, `nuovaCarovana`) | Carico ×2 / ×1,5 / ×1; durata ×0,8 / ×0,9 / ×1. Il ponte deve reggere il bestiame |
| Lavoratori, merci e greggi passano solo da ponte o chiatta | `ponti.ts` (`Sponde`), `world.ts` | Aspettare e passare costa come 700 m a piedi |

- Numeri in `data/ponti/chiatte.json`, tutti [Ipotesi] tranne quelli segnati DECISO. Salvataggio versione 19; i vecchi si caricano, ma chi aveva lavori oltre il Tevere senza ponte li trova fermi.
- Equilibrio, `tools/collaudo.ts --anni 4`, semi 1-4: uguale a prima finché non si costruisce una chiatta.
- Visto in un browser a 390 px con disegno software: chiatta di Veio, chiatta del villaggio, strada col ponte, pannelli.

**Limiti.** Una carovana non passa due fiumi di fila attraverso l'isola. Chi torna dal lavoro aspetta sulla riva, non si vede salire insieme agli altri. Le carovane camminano anche sui campi seminati. I mercanti scaricano ancora nel villaggio, non nel deposito. **Fps sul telefono da misurare.**

## Versione 73 (2026-12-25) — mercato comune con i banchi, e poche famiglie con una specialità

Richiesta utente 2026-12-25: solo alcune proprietà con galline o prodotti secchi, nel periodo giusto; un mercato comune con bancarelle e merce portata lì davvero.

**Specialità** (`data/mercato/eta_regia.json`, `speciale`): prendono il posto del prodotto dell'orto, valgono quanto gli altri orti (90-175 kg di farro l'anno).

- Galline e uova: una famiglia su dieci fino al 600 a.C., poi fino al 30%. Arrivo in Europa intorno all'800 a.C. (Best e altri, Antiquity 2022); quote e resa [Ipotesi].
- Frutta secca: al massimo il 20%, dura 400 giorni. Vimini e cesti: al massimo il 15%. Quote e rese [Ipotesi].

**Mercato** (`src/core/mercato.ts`, edificio `mercato`, 16×12 m, 10 banchi):

- Le partite nuove partono col mercato nello spiazzo. Nelle partite salvate prima va costruito (gruppo Lavoro): finché non c'è vale il baratto mensile di prima.
- Dura due giornate di gioco al mese: la prima si porta la merce, la seconda si scambia e si torna. Quello che è sui banchi non è più in casa; si scambia solo quello che c'è sui banchi.
- Si porta a spalla: 30 kg a viaggio, al massimo 10 viaggi e 4 ore di cammino a persona [Ipotesi]. Chi abita lontano porta meno. Le giornate spese si tolgono da quelle di casa.
- Se il mercato viene demolito a metà, la merce torna alle famiglie.
- `src/render/mercato.ts`: un banco per merce, con tanti pezzi quanta ce n'è. Gli abitanti vanno e tornano col carico (`src/sim/mete.ts`, `src/sim/nav.ts`). Scheda toccando il mercato.

**Errore corretto:** le famiglie con meno persone di prima vendevano calzari che avevano già in uso: calzari nati dal nulla (senza calzolaio, seme 1, ne passavano di mano 251 in 4 anni; ora 0). Il test del mercato ora conta tutte le merci prima e dopo. Per questo il tenore di vita scende rispetto alla 66.

Equilibrio prima di unire le versioni 67-72, 4 anni, semi 1-6, 66 → mercato: persone 200/235/219/225/214/225 → 199/235/219/226/214/224; morti di fame 0 → 0; di freddo 28/24/23/16/24/17 → 28/24/23/16/24/17. Tenore, semi 1 e 4: 41,4 e 37,4 nella 66; 32,0 e 31,2 nella 66 col solo errore corretto; 33,1 e 31,8 col mercato.

Rifatto sopra la 72, semi 1-4: persone 200/235/219/225 → 199/235/219/225; morti di fame 0 → 0; di freddo 28/24/23/16, uguali.

- Salvataggio versione 20. I vecchi si caricano.
- **Da provare sul telefono:** fps vicino al mercato, percorso della gente tra i banchi.
- Calzari: senza calzolaio ora nessuno ne vende.

**Quello che resta** (commercio con altri luoghi, prova del mercato): `docs/PASSAGGIO_COMMERCIO.md`.

## Versione 74 (2026-12-25) — i traghettatori

DECISO utente 2026-12-25:
- **Di chi sono:** ogni chiatta è dell'insediamento più vicino. La tua è di Roma; quella al vecchio guado sul Tevere e quella sull'Aniene sono di Antemnae (misurato sulla mappa: 2,4 e 1,0 km).
- **Di che vivono:** pedaggio e granaio.
- **Di notte** dormono in una capanna piccola accanto all'approdo, coi focolari accesi sulle due rive; la chiatta non traghetta.
- **Con la piena** tornano alle loro case.
- Si deve vedere che uno tira la fune e l'altro spinge con un bastone lungo.

| Cosa | Dove | Note |
| --- | --- | --- |
| Dentro Roma la chiatta la tiene una famiglia sola [Ipotesi] | `economy.ts` (`famigliaDellaChiatta`, `cambiaFamigliaChiatta`) | Scelta: prima chi ha due uomini, poi esperienza, poi vicinanza. Se le manca un uomo aiuta un'altra. Finita la famiglia, passa alla prossima. Bottone "Cambia famiglia" |
| Pedaggio: un ventesimo delle merci, alla ripartenza da Roma [Ipotesi] | `mercato.ts` (`pedaggio`), `world.ts` (`pagaPedaggio`) | Solo merci che una famiglia usa o baratta, non il metallo. Passano dalla carovana alla famiglia, niente si crea. Se a Roma non c'è stato baratto non pagano |
| Granaio | `terra.ts`, com'era | Le giornate oltre il dovuto le paga il tesoro, come per ogni lavoro comune |
| Focolari: 8 kg di legna a notte l'uno, dalla legna comune | `chiatte.ts` (`bruciaNotti`) | Senza legna restano spenti |
| Capanna: quarta fase del cantiere, 14 giornate e 700 kg di legno | `data/ponti/chiatte.json` | Le chiatte già finite nei salvataggi vecchi ce l'hanno subito |
| Di notte una carovana arrivata al fiume aspetta l'alba; chi è in mezzo finisce | `carovana.ts` (`avanza(buio)`) | |
| Gesti: mani sulla corda, bastone fino al fondo | `render/pose_chiatta.ts` | Posa calcolata sulle ossa dei modelli, nessun modello nuovo |
| Chi è sulla chiatta si muove con lei a ogni fotogramma | `viaggiatori.ts` (`aggancia`) | Prima uomini e asini le restavano indietro |

- Salvataggio versione 21. Le carovane viaggiano da aprile a ottobre: non incontrano mai la piena.
- Corretti insieme: di notte canne ed erba non brillano più; le some degli asini stanno in groppa anche sulla chiatta.
- **Limiti.** La capanna è solo disegno: non occupa terreno e non si può spostare. La chiatta di Antemnae non ha famiglie né conti, perché Antemnae non è simulata. La famiglia della chiatta resta di casa al villaggio: di notte dormono fuori solo i due uomini. **Fps sul telefono da misurare.**

## Versione 76 (2026-12-25) — greggi in barca, capanna solo lontano dalle case

DECISO utente 2026-12-25:

- **Greggi a turni.** Pecore, capre e maiali a corsa: piroga 0, zattera 8, barca 12, chiatta 20, commerciale 30 [Ipotesi]; buoi, asini e cavalli contano come gli asini. Gli altri aspettano sulla riva, la barca torna vuota a prenderli. Sul ponte che regge il bestiame passano tutti insieme. Nessuno cammina più sull'acqua del Tevere.
- **Dove dormono [Ipotesi, regola mia].** Prima lo stazzo o la stalla sulla riva del pascolo; se non c'è, quello oltre il fiume purché tutte le greggi di quel passaggio facciano al massimo 8 corse (`turniMaxSera`); se no il recinto di frasche sul pascolo. Con la piena o senza traghettatori restano di là. Chi passa in barca parte prima di sera, per finire prima del buio.
- **Capanna dei traghettatori.** Una per passaggio, solo se la casa più vicina è oltre 300 m dalla riva (`vicinoM` [Ipotesi]). Più vicino: niente capanna, un falò per riva e quattro fiaccole; dormono a casa. Si decide quando il traghetto nasce e resta così (`Chiatta.vicino`). Vale anche per le chiatte di Antemnae.
- **Accanto alla strada, mai sopra:** capanna ad almeno 7,5 m dal mezzo della strada disegnata, focolari a 4,5 m; una strada nuova li fa spostare. Tronchi attorno ai focolari: la sera i traghettatori ci si siedono; per arrivarci in tempo l'ultima corsa parte al rientro della gente. Capanna e fuochi stanno dietro la riva di piena e non si spostano col livello del fiume.
- Codice: `core/world.ts` (`passiGreggi`, `ripariGreggi`, `casaVicinaM`), `sim/greggi_moto.ts` (code, corse e posti a bordo, solo disegno), `render/chiatte.ts` (`accanto`, `campo`, `strada`), `render/pose_chiatta.ts` (`seduto`). Salvataggio sempre versione 22.
- **Limiti.** Le persone sono scure davanti al fuoco di notte: il bagliore non le illumina. Il tempo perso a passare non toglie erba né latte al gregge. Con una carovana sulla barca nello stesso momento la carovana ha la precedenza nel disegno. La strada fino all'approdo è una linea dritta. **Fps sul telefono da misurare.**

## Versione 75 (2026-12-25) — cinque barche per passare il Tevere

DECISO utente 2026-12-25 (disegno "Chiatte dell'Età Regia"): si comincia dalla piroga; portata e tipo crescono con l'esperienza di traghettatori e carpentieri; la barca nuova la ordina il giocatore e intanto la vecchia traghetta. Prima la traversata, poi il trasporto lungo il fiume.

| Barca | Asini e persone a corsa | Esperienza traghettatore / carpentiere | Uomini | Carovane: carico, durata | Quando arriva* |
| --- | --- | --- | --- | --- | --- |
| Piroga | 0 e 3 | 0 / 0 | 1 | non passano | subito |
| Zattera | 1 e 3 | 10 / 5 | 1 | ×1, ×1 | 7 mesi |
| Barca a fondo piatto | 2 e 4 | 25 / 25 | 2 | ×1,25, ×0,95 | 2 anni |
| Chiatta con fune | 3 e 6 | 40 / 40 | 2 | ×1,5, ×0,9 | 3 anni |
| Chiatta commerciale | 4 e 8 | 60 / 60 | 2 | ×1,75, ×0,85 | 5 anni |

*Una partita simulata con bottega del carpentiere e legna sempre pronta; ordinando appena si può. Numeri in `data/ponti/chiatte.json`, tutti [Ipotesi].

- **Esperienza:** quella della famiglia che tiene il traghetto, e quella della famiglia di carpentieri migliore del villaggio. Cambiando famiglia si può perdere il diritto alla barca più grande, non quella già fatta.
- **Riparazioni [Ipotesi, aggiunta mia]:** la barca consuma 2-12 kg di travi a settimana. Senza questo lavoro la bottega del carpentiere si fermava a 300 kg di scorta e in 8 anni di collaudo l'esperienza restava a 1: la zattera non sarebbe mai arrivata. **Senza bottega del carpentiere, o cantieri in legno, si resta alla piroga.**
- **Piroga:** passano persone e merci a spalla. Asini, carovane e pascoli no: le carovane usano la chiatta di Antemnae, che resta 2 asini e 4 persone.
- Codice: `core/chiatte.ts` (`scelte`, `ordina`, `prossima`, `ripara`), forme in `render/barche_geo.ts`, scheda del traghetto in `ui/persone.ts`. Salvataggio versione 22: i traghetti di prima diventano chiatte con la fune.
- **Storia:** piroghe scavate in un tronco [Certo] nell'Italia preistorica; la fune da riva a riva in età regia è [Ipotesi]. Blocchi squadrati e tegole, che si vedono nel disegno, a Roma arrivano intorno al 650-600 a.C. [Probabile].
- **Limiti.** Il numero di persone a corsa conta per le carovane e il disegno; per chi lavora di là conta il tempo perso a ogni passaggio (da 1.400 a 500 m di cammino), non c'è un tetto al giorno. A bordo non si vedono merci sciolte. Gli animali da lavoro assegnati a un posto oltre il fiume non sono controllati. **Fps sul telefono da misurare.**

**Passo dopo: lungo il fiume.** Servono approdi, rotte, corrente (a monte si traina), carichi e chi li compra. Zattere di legname verso valle: primo caso semplice.

## Prossimo passo: produzioni

Vedi `docs/PASSAGGIO_PRODUZIONI.md`: otto punti in ordine, con le misure di `tools/botteghe.ts`.

## Versione 77 (2026-12-25) — tipi di ponte

Richiesta utente 2026-12-25: più tipologie di ponte per l'età regia, da estendere poi fino alla fine del mondo romano. Unita insieme alle barche (versioni 75 e 76).

Il catalogo è `data/ponti/tipi.json`: ogni tipo cambia le misure e il lavoro di `eta_regia.json` e dichiara fonte e certezza. Costruisci → Strade → Ponte: si toccano due rive e si sceglie il tipo dal pannello.

| Tipo | Chi passa | Esperienza da carpentiere | Sul passaggio da 39 m, carpentieri esperti | Fonte |
| --- | --- | --- | --- | --- |
| Passerella | solo a piedi | 0 | 6 campate, 14,6 t di legna, 457 giornate | nessun resto [Ipotesi] |
| Ponte su pali | tutti | 0 | 6 campate, 48,5 t, 1.508 giornate | nome del Sublicio, sublica = palo |
| Smontabile | tutti | 15 | 6 campate, 48,5 t, 1.880 giornate | Plinio 36, 100; Dionigi 3, 45 |
| A puntoni | tutti | 30 | 4 campate, 56,8 t, 1.737 giornate | San Giovenale, ponte della Spina, seconda metà VII sec. a.C. |

- **Piano smontabile:** comando `pianoPonte`, dalla scheda del ponte. Tolto il piano non passa nessuno; chi lavora di là resta a casa e le carovane cambiano strada. Non si toglie se una carovana in viaggio conta su quel ponte. È immediato [semplificazione].
- **Puntoni nel calcolo:** `ponti_solver.ts`, prova `puntone`. La spinta di lato su rive e pali con una campata sola carica non è verificata, e lo dice.
- Salvataggio versione 23: campi `tipo` e `smontato` sul ponte. I ponti vecchi restano "su pali", con misure e impronta uguali.
- **Con le barche:** sulla passerella, come in piroga, non passano greggi, asini e carovane (`World.passaggi`, `bestie`).
- Test: `tests/ponti_tipi.test.ts`.

**Per arrivare alla fine del mondo romano:** la voce `piuAvanti` del catalogo elenca cinque famiglie (pile di pietra e piano di legno, archi di pietra, ponte militare, ponte di barche, archi di legno su pile). Il gioco non le mostra. Un tipo che regge come quelli di oggi vuole solo una voce nei dati; arco, pile in muratura e barche vogliono anche una `struttura` nuova nel calcolo e nel disegno.

**Limiti.** Le esperienze richieste e i costi sono [Ipotesi]. Chi è già di là quando si toglie il piano non viene bloccato: torna a casa col salto dei percorsi. Fps sul telefono da misurare.

## Versione 78 (2026-12-25) — luna, fuochi che illuminano, fumo che si vede da lontano

Richiesta utente 2026-12-25: notte leggermente illuminata dalla luna; focolari e fiaccole che illuminano davvero anche i personaggi; fuoco vero e fumo visibile da più lontano. **Solo disegno: legna, conti e salvataggi non cambiano.**

| Cosa | Dove | Note |
| --- | --- | --- |
| Luna: luce azzurra con ombre, sorge al tramonto e cala all'alba; cielo blu con stelle | `scena.ts` (`cielo`, `CIELO_NOTTE`, `LUNA`) | Usa la stessa lampada del sole: nessuna luce in più. Sempre piena, niente fasi [semplificazione] |
| La luce dei fuochi arriva su persone, animali, alberi, recinti, ponti, opere e barche | `fuochi_shader.ts` (`conFuochi`, `illumina`) | Conta l'altezza della fiamma e da che parte guarda la superficie. I 16 fuochi più vicini, come prima. Un materiale nuovo: `illumina(materiale)` |
| Di notte la luce finta del cielo si spegne sul telefono | `uCielo` | Prima case, alberi e animali restavano chiari sul terreno nero |
| Persone sul telefono: prendono la luce del cielo | `abitanti.ts` (`leggero`, `tinteggia`) | Prima erano nere controluce anche di giorno |
| Fiamma, scintille, fumo, chiarore | `luci.ts` | Due chiamate di disegno per tutti i fuochi. Colonna di 26 m sul falò, 13 m sulle capanne [scelta di disegno] |
| Fumo dai tetti delle capanne abitate con legna in casa: sera e alba, poco di notte | `luci.ts` (`impostaCase`, `momento`) | Ore [Ipotesi]; la legna la dice il nucleo |
| Fumo delle botteghe alto 15 m, scuro di notte | `officine.ts` | Prima 5,5 m |

- Di giorno falò e fiaccole si spengono con l'alba: il nucleo brucia la legna solo di notte.
- Misura con disegno software, stessa vista prima e dopo: da 0 a +2% per fotogramma. **Fps sul telefono da misurare**, soprattutto di notte in Vicino.
- **Limiti.** I fuochi non fanno ombra. L'acqua non riflette le fiamme. Oltre i 16 fuochi più vicini si vede la fiamma ma non la luce intorno. Le città fuori Roma non fumano: non sono simulate.

## Versione 79 (2026-12-26) — il cantiere del ponte si vede

Richiesta utente: materiali presi dal posto giusto, trasportati e ammucchiati dove si vede; imbarcazioni dove i pali vanno in acqua profonda; costruzione che cresce in molte fasi. Tutti i numeri in `data/ponti/cantiere.json` sono [Ipotesi].

- **Materiali.** Alla posa il nucleo sceglie un piazzale asciutto e libero accanto alla riva di partenza. I tronchi partono dal taglio del bosco dove si lavora; se non ce n'è, dalla legnaia; se manca anche quella, dal villaggio. Travi dalla bottega del carpentiere, pietra dal deposito. Bue che trascina, carro, asino o due persone con un tronco a spalla. Il legno esce dalla scorta alla partenza e si adopera solo dopo l'arrivo; resta la riserva delle famiglie; sul piazzale al massimo 14 t, così i viaggi durano per tutto il cantiere. A cantiere chiuso o finito l'avanzo torna in magazzino. La pietra che manca in magazzino viene dalla cava di tufo, se c'è, o dalla roccia affiorante più vicina sulla stessa riva: un viaggio alla volta, e la spalla usa solo quella arrivata. Le giornate per raccoglierla sono quelle di prima.
- **Fasi.** Tracciato, zattera d'opera, spalla della prima riva, poi per ogni campata pali, traverse e croci, travi, (puntoni), tavole; prima dell'ultima campata la spalla dell'altra riva; infine rampe, parapetti, collaudo. Un ponte da 40 m ne ha circa 35, raccolte in 10-11 tappe nella scheda. Più campate = più fasi. Stesso legno di prima più 1,8 t per la zattera.
- **Zattera d'opera.** Solo se una fila di pali sta in più di 1,2 m d'acqua. Per ogni fila torna a riva, carica i pali portati a spalla dal piazzale, va alla fila e li pianta uno alla volta: la fune alza il palo nelle guide, il maglio sale mentre tre persone tirano, cade, e il palo scende a ogni colpo. Il palo mostrato non scende se la zattera non è al suo posto con gente a bordo. Porta anche le pietre dell'altra riva. Quando non serve sta ormeggiata di fianco al ponte.
- **Persone.** `src/sim/cantiere_ponte.ts`: chi è arrivato al lavoro va al posto della fase (piazzale, punta, zattera). Solo disegno: i conti non lo leggono. Chi porta qualcosa dal piazzale all'opera lo ha in mano (pietre, tronchi, tavole). L'opera mostrata cresce solo mentre la gente lavora, un po' in ritardo sui conti; se resta indietro di più di 5 fasi (tempo veloce) salta avanti.
- **Salvataggi:** versione 24. I cantieri già aperti continuano con le fasi di prima e senza piazzale.
- **Tempi misurati** sul passaggio di prova: ponte su pali 117 giorni (prima 116), puntoni 146 (130), passerella 42 (34, soprattutto per la zattera).
- Test: `tests/cantiere_vivo.test.ts`, `tests/cantiere_gente.test.ts`.

## Versione 80 (2026-12-26) — grafica rifinita e più decisa

Richiesta utente: «polish, bolder, tutta la grafica». **Solo disegno e interfaccia: conti e salvataggi non cambiano.** Contiene le versioni 78 e 79, coi conflitti risolti.

- **Interfaccia.** Idea: il vasellame d'impasto delle capanne del Palatino, argilla bruna con incisioni riempite di gesso [scelta di disegno, ispirata alla ceramica laziale; il fregio non copia un reperto]. I colori sono variabili in testa a `index.html` (`--argilla`, `--gesso`, `--ocra`, `--patina`, `--grano`, `--acqua`): usare quelle, non colori nuovi. L'ocra rossa è solo la scelta di adesso; il verde patina è fatto o conferma. Il meandro sta solo in testa a ciò che si apre.
- **Carattere.** Fira Sans (OFL), tre pesi in `public/caratteri`, circa 73 kB. Niente più richieste a Google Fonts.
- **Caricamento.** ROMA in lettere incise, riempite dal gesso man mano che carica (`--q`, `src/ui/avvio.ts`).
- **Comandi.** Data in evidenza e fps piccoli; altezze come asta graduata; scritte del binario da 9 a 11 px; crediti in una riga che si apre col tocco. Tolte le sfocature dietro i pannelli.
- **Scena.** `src/render/gradazione.ts`: contrasto, colori un po' più staccati, ombre fredde, in coda alla curva ACES, senza passate in più. Acqua: fondo visibile dove è bassa, schiuma a tratti sulla riva. Terra bagnata vicino all'acqua. Grana fine sul suolo nudo da vicino. Il legno dei ponti prende la luce del cielo sul telefono.
- **Limiti.** Fps sul telefono da misurare: la grana fine aggiunge due letture di texture entro 90 m, solo sul suolo nudo.

## Versione 81 (2026-12-26) — persone, edifici e animali rifiniti

Richiesta utente. **Solo disegno: conti e salvataggi non cambiano.** Stessi modelli e stessi triangoli di prima.

- **Persone.** Immagini ridipinte da `tools/pittura/` (`leggi.mjs`, poi `persone.py`, dagli originali della versione 80): mani di pelle, capelli e barba col bordo netto, occhi, sopracciglia, bocca, pieghe, orli tessuti, fibula. L'alfa dell'immagine dice che cosa ritingere (255 niente, 150 veste, 60 mantello); `tinta_base` in `persone.json` è 0,6. Statura e tono di pelle variano per persona.
- **Animali.** `MANTELLI` in `animali.ts`: ogni capo ha il suo colore; maiali scuri e non più rosa [Probabile], quote [Ipotesi]. Dorso in luce, pancia in ombra.
- **Ombra a terra.** `ombre_terra.ts`: una macchia allungata lontano dal sole, una chiamata di disegno per le persone e una per gruppo di animali, entro 90 m.
- **Capanne.** Tetti di cinque età e cinque intonaci, scelti dall'id; piede dei muri più scuro.
- **Costo.** Immagini delle persone da 512 a 1024 punti: circa 4 MB in più di memoria video per ogni modello in uso. Fps sul telefono da misurare.
- **Limiti.** Le forme restano quelle: gonne rigide, zampe grosse. Edifici che non sono capanne (granai, stalle, botteghe) non hanno varianti di colore.

## Versione 82 (2026-12-26) — tutti gli edifici rifiniti, meno scatti

Richiesta utente («fps da 25 a 39, a volte 9; aggiungi tutti gli edifici»). **Solo disegno: conti e salvataggi non cambiano.**

- **Edifici.** `src/render/edifici_geo.ts` rifà dal codice granaio su pali, fosse granarie, legnaia, fienile, stalla, stazzo, fucina, fornace, conceria, carpentiere, tintoria e le quattro campate: tetti a corsi di paglia con la frangia, pareti di rami e argilla, pali veri, attrezzi. Tre livelli di dettaglio; dei file GLB restano i pezzi del cantiere. Forme [Ipotesi]. Colori per edificio dalle stesse tavole delle capanne (`tintaCasa`). Pozzo, cisterna, aia, falò e fiaccola tengono il loro modello.
- **Cortili.** Terra calpestata più chiara (`battuta`), cortili delle botteghe non più bucati dall'erba, niente ciuffi sotto gli edifici (`basamenti.coperta`).
- **Scatti, misurati sul computer di prova.** L'acqua si ridisegna un riquadro alla volta e solo se il cambiamento si vede: fermi sul villaggio `terrain.update` da 4,4 ms di media a circa 2. Alla scheda grafica vanno solo le matrici usate (`istanze.ts`): spostandosi, 104 MB invece di 224 sullo stesso percorso.
- **Costo.** Nel villaggio con tutti i tipi: 38 mila triangoli su 670 mila e 59 chiamate di disegno su 299.
- **Limiti.** Fps sul telefono da misurare: il riquadro in alto a sinistra, toccato, dice quale parte ha causato il minimo.

## Prossimo passo: rilievi veri

Vedi `docs/PASSAGGIO_ETRURIA.md`.

2026-12-23: tecniche dall'uso per popolo (`Popolo.tecniche`, salvataggio v4). Catena: giornate sulle palizzate e terrapieni → carpenteria (300.000 giornate [Ipotesi]); chi la sa squadra travi dalla legna (2 kg di legna per 1 kg di trave, scarti persi, merce nuova `travi`); le giornate dei carpentieri insegnano il ponte di legno (100.000 [Ipotesi]); ogni inverno le tecniche passano ai vicini in pace (+1,5% per vicino). Il ponte costa 40 t di travi + 20 t di legna, riservate all'avvio. 2026-12-24 (utente): carpentieri e botteghe del carpentiere. Le travi si squadrano solo nelle botteghe (3 carpentieri ciascuna, 60 giornate e 1,8 t di legna come l'edificio del Palatino, usura 10%/anno e riparazione); chi sa la carpenteria ne apre quante ne servono ai suoi carpentieri (0,4% degli uomini) [Ipotesi]. Su 6 semi: Latini carpenteria ~728, ponte ~699 a.C.; Romani ~660 o dopo; primo ponte 693–661 a.C. o nessuno in 100 anni. Ancora un po' prima del Sublicio (~640 a.C.).

## Versione 66 (2026-12-25) — case tutte diverse e orti che si vedono

Richiesta utente 2026-12-25: abitazioni sempre diverse, col terreno annesso, nello stile della capanna di paglia con orto recintato. **Solo aspetto: rese, scambi e salvataggi non cambiano** (DECISO utente: la produzione resta uguale).

- `src/render/poderi_geo.ts`: capanne e orti fatti dal codice. 6 forme (ovale, tonda, angoli tondi, colmo, abside, del capo) × 3 varianti; forma e variante dipendono dall'id, quindi restano le stesse per tutta la partita.
- L'orto (20×20 m) mostra il prodotto scelto toccando la capanna: ortaggi = aiuole miste, legumi = fave e piante sui sostegni, frutta = alberi, miele = arnie ed erbe. In cantiere o senza famiglia c'è solo il recinto. Segue il terreno.
- `src/render/poderi.ts`: vicino, un modello diverso per orto (al massimo 4 sul telefono, 10 sul PC, uno per fotogramma); oltre, tutti gli orti in un pezzo solo. L'erba non cresce sulle aiuole. Sostituisce `recinti_orti.ts` e `recinti_geo.ts`.
- `src/render/edifici.ts` continua a disegnare cantieri, icone e anteprima di posa: finito il cantiere la capanna prende il suo aspetto.
- Il mercato tra famiglie di ortaggi, frutta e miele c'è già dalla versione 61 (`src/core/mercato.ts`). Manca un mercato comandato dal giocatore.
- Triangoli da vicino: casa 6-12 mila sul PC e 3-6 mila sul telefono, orto 9-13 mila sul telefono. **Fps sul telefono da misurare.**
- Forme delle capanne [Probabile], disposizione di aiuole e arnie [Ipotesi]. Niente olivi: nel gioco arrivano dal 650 a.C.

## Versione 83 (2026-12-26) — colli che si vedono, lavoro che cambia il terreno, ruscelli

Richiesta utente: «non si vede nella mappa la collina, la montagna, sembra quasi tutto piatto; ogni lavoro si fa terraforming; poi rivedere insieme l'acqua, come sgorga e si trasforma». **Cambiano terreno e acqua: terreno di partenza `palatino_base_v3`.**

- **Perché era piatto.** `build_base.py` toglie gli edifici moderni con un filtro largo 160 m: dei colli restavano gobbe, il 97% del terreno sotto i 15 gradi. In più il bosco aveva una tinta sola e la vista guardava troppo dall'alto.
- **Rilievo.** `tools/terrain/rilievo.py` parte da `palatino_base_v2.bin`: scarpate ripide, pianori, vallette scavate da un modello di erosione. Palatino da 47 a circa 70 m: l'altezza è accentuata per scelta di gioco, forme [Ipotesi]. Sotto i 15 m e nell'acqua le quote non cambiano. Oltre 35 gradi roccia nuda, oltre 27 macchia al posto del bosco.
- **Come si legge.** Tufo a strati dove è ripido, valli scure e crinali chiari (`terrain.ts`); le chiome prendono la luce del pendio (`rilievo_luce.ts`, una lettura per vertice). Lontano e Medio guardano più di taglio (0,42 e 0,36).
- **Terra lavorata.** `src/core/terrazze.ts`. Campi arati e orti in pendenza diventano terrazzi di 60 cm, terra tolta e messa in pari. Lo spianamento degli edifici avanza ogni giorno e lascia una scarpa attorno, non un gradino. Cave, fossati, argini e dighe cambiavano già il terreno. Niente stato in più nel salvataggio: il terrazzo si ricava da quota di partenza ed ettari arati.
- **Ruscelli.** `tools/terrain/ruscelli.py` li traccia, `src/core/ruscelli.ts` scava il letto a pozze e soglie: Valle Murcia, Lupercale, Petronia, Gianicolo [Ipotesi]. Sotto i 30 cm, si guadano. Portata per mese: pieni in primavera, quasi in secca ad agosto. Passano ad almeno 50 m dalla palude del Foro, che resta da prosciugare al giocatore.
- **Corrente.** Le increspature viaggiano a valle; nel Tevere lungo il suo asse; schiuma dove l'acqua salta.
- **Salvataggi.** Formato invariato. Le partite iniziate prima si riaprono sul terreno vecchio (`palatino_base_v2`, scaricato solo in quel caso), senza colli nuovi né ruscelli.
- **Costo.** Sul computer di prova il tick medio passa da 0,45 a 0,64 ms (nel worker). Fps sul telefono da misurare.
- **Manca.** Strade e sentieri non modellano ancora il terreno. La terra scavata non si conserva: chi scava non ottiene terra da riportare altrove. L'acqua non erode e non deposita.
- Test: `tests/rilievo.test.ts`.

## Versione 84 (2026-12-26) — affluenti d'accordo col terreno, roccia grigia

Dalle foto dell'utente sul telefono (50-60 fps in «Medio»): fiumi che finiscono prima di unirsi, sorgenti su rampe con buchi, nessuna roccia.

- **Causa.** Gli affluenti fuori dalla mappa avevano una quota dell'acqua scritta nel pacchetto; dove stava sopra il suolo (Cremera: 50 m) `quota()` alzava un terrapieno. I tracciati finivano a 124 m (Cremera) e 76 m (Piordo) dal fiume di arrivo.
- **Regola nuova** (`Territorio.adattaFiumi`, ogni fiume fino a 20 m di larghezza): quota rifatta dal terreno, sotto il punto più basso della sezione, sempre in discesa; ultimo tratto fino al centro del fiume che riceve; alla sorgente un filo d'acqua. Il letto solo scava, non alza mai. Tevere e Aniene invariati: ponti e traghetti contano su quelli.
- **Buchi.** Spariti con i dirupi; in più i bordi dei pezzi di terreno scendono più in basso.
- **Roccia grigia** (`src/render/roccia.ts`): dove il pendio è forte affiora pietra a strati, con massi sulle pareti e ai piedi. Stessa regola dentro e fuori Roma; cappellaccio grigio nei colli, calcare più chiaro fuori [Ipotesi]. Solo aspetto: non è una cava e non dà pietra.
- Test: `tests/territorio.test.ts`, «affluenti d'accordo col terreno».

## Versione 85 (2026-12-27) — fiumi vivi, montagne, colline dolci

Richiesta utente: colline che salgono dolci e montagne più alte; fiumi che da vicino sembrano strisce dritte; parti sabbiose, slarghi, sponde diverse; forza del fiume; foci che sembrano tagli netti di blu.

- **Forma** (`Territorio.adattaFiumi`, `presso`): gli affluenti serpeggiano, hanno strettoie e slarghi e si aprono a imbuto alla foce. Riva irregolare per tutti; entro 260 m dal Palatino si torna al tracciato, per combaciare.
- **Sponde** (`Territorio.sponda`): sabbia dentro le curve lente, ghiaia dove corre, terra tagliata fuori dalle curve, altrove erba. Dentro Roma spiagge a tratti lungo il Tevere (solo colore, le quote non cambiano).
- **Forza** (`corre`, `corrente(x, z)`): velocità da pendenza e profondità (Manning), più forte nelle strettoie. Per ora la usa solo il disegno; il numero è nel nucleo, pronto per traghetti, mulini e piene.
- **Acqua** (`src/render/corsi.ts`): tratti da 900 m a due finezze; fondale vero, corrente e schiuma con lo stesso shader del gioco. Il nastro si spegne dentro il fiume o il mare che lo riceve. Costa a maglia da 75 m.
- **Montagne** (`Territorio.monte`): sopra i 150 m crescono con crinali e valloni; Soratte da 711 a circa 1.070 m, Tolfa circa 900 [Ipotesi, scelta di gioco]. Zero vicino a strade, villaggi, miniere e lago. `monti_lontani.ts`: profili all'orizzonte (Colli Albani, Lucretili, Soratte...) oltre i 9 km disegnati.
- **Colline dolci** (`rilievo.py`): scarpate verso il Tevere, dorsali morbide a est (Celio, Esquilino, Quirinale).
- **Fossati, misura fatta:** una buca isolata con 1 m d'acqua ad aprile: 904 mm dopo 30 giorni, 553 dopo 90, 124 dopo 180, asciutta entro l'anno. Si perde solo per evaporazione: il suolo non assorbe e la pioggia non esiste ancora. Da decidere con l'utente.

## Versione 86 (2026-12-27) — pioggia e suolo che assorbe

Richiesta utente: capire se nei fossati l'acqua si perde o resta. Decisione: pioggia e assorbimento insieme.

- **Pioggia** (`src/core/pioggia.ts`): il tempo di ogni giorno esce da seme della partita e numero del giorno, niente da salvare. Circa 700-720 mm l'anno in 75-80 giorni, novembre piovoso e luglio quasi asciutto [Probabile: clima di oggi]. Piove a gruppi di giorni.
- **Dove cade** (`WaterSim.cieloESuolo`): sugli specchi d'acqua e negli scavi profondi almeno 50 cm, che ricevono anche lo scolo dei bordi (3,4 volte la pioggia [Ipotesi]). Sul resto non si segue. Niente raccolta su opere, edifici e loro scarpe, cave.
- **Suolo**, mm al giorno [Ipotesi, valori di gioco]: argilla 1, fango 1, tufo 4, terra di fiume 6, sabbia 15. Non beve dove l'acqua è naturale (palude, ruscelli) né sotto il livello del Tevere.
- **Ruscelli**: dal 65% al 220% della portata del mese secondo la pioggia degli ultimi quattro giorni.
- **Palude del Foro, difetto corretto:** senza pioggia si prosciugava da sola (da 15,9 a 0,2 ha nella seconda estate). Ora circa 15 ha d'inverno e 5 a fine estate, e ogni inverno torna.
- **Misura**: buca di 1,5 m partita vuota: nel tufo fino a 67 cm a febbraio e quasi asciutta d'estate; nella terra di fiume fino a 41 cm, poi vuota. Tick di sola terra e acqua: da 0,72 a 0,97 ms sul computer di prova.
- **Si vede** (`src/render/piove.ts`, `scena.ts`): gocce, cielo coperto, luce più bassa, foschia più vicina; «piove» o «temporale» accanto alla data. Il fuoco del debbio stenta sotto la pioggia.
- **Manca.** Rivestire una vasca d'argilla; cisterne che raccolgono davvero; raccolti che sentono pioggia e siccità; Tevere legato alla pioggia (piene).
- Test: `tests/pioggia.test.ts`.

## Versione 87 (2026-12-27) — vista veloce più leggera

Misura dell'utente sul telefono (versione 86): minimo 29 fps, solo muovendo la telecamera in fretta.

- **Ombre** (`scena.ts`): con la vista in movimento la mappa si ridisegnava a ogni fotogramma; ora al massimo 10 volte al secondo (fino a 25 se il riquadro si sposta di molto). Mappa e matrice restano vecchie insieme: le ombre non scivolano. Misura con orologio simulato a 30 fps: da 149 a circa 40 ridisegni in 150 fotogrammi.
- **Alberi** (`alberi.ts`): la raccolta attorno alla vista non riparte più da capo prima di essere finita.
- **Acqua** (`terrain.ts`): i cambi di finezza si fanno uno per fotogramma sul telefono.
- Tempo di processore per fotogramma invariato nella prova (circa 9-12 ms sul computer): il guadagno atteso è sulla scheda grafica, da confermare sul telefono.

## Versione 88 (2026-12-27) — acqua da bere

Passo 1 di `docs/PASSAGGIO_ACQUA.md`. DECISO utente: la sete uccide solo se l'acqua manca del tutto per giorni; la gente spegne il fuoco da sola; una piena grande ogni 8-10 anni.

- **Bisogno** (`data/acqua/eta_regia.json`): 15 litri a persona al giorno; bestie nei dati, per ora solo contate nel pannello [Ipotesi].
- **Punti** (`World.puntiAcqua`): fonti e ruscelli con la loro portata vera, Tevere, pozzi e cisterne finiti. Palude e fossi no. Solo dalla riva di casa.
- **Scelta** (`src/core/acqua_bere.ts`, una volta per giornata visibile, salvata): ogni famiglia va al punto più comodo per strada, salita, attesa e qualità; se è finito passa al successivo; non cambia per differenze sotto il 15%.
- **Costo**: le ore oltre quelle già comprese nel lavoro di casa tolgono resa al lavoro, quelle risparmiate ne rendono (fino a +10%). Tarato perché il villaggio di partenza lavori come prima: 35 famiglie su 40 vanno alla fonte di Giuturna, 5 al Lupercale, circa 2 ore al giorno.
- **Pozzo e cisterna ora servono.** La cisterna dà la media dell'anno, circa 190 litri al giorno: basta a due famiglie. Riempirsi e svuotarsi è il passo 2.
- **Si vede**: chi è libero va con la brocca sulla testa, metà alla fonte e metà vicino a casa (`src/sim/mete.ts`). Blocco «Acqua da bere» in Magazzini, riga nella scheda della capanna, del pozzo e della cisterna, avvisi.
- **Difetto corretto** (`src/sim/nav.ts`): dalla versione 83 il villaggio era un'isola per la folla, nessuno poteva scendere dal colle a piedi se non c'era un ponte. Ora il limite è la pendenza vera, 40 gradi.
- **Salvataggi**: versione 25. Quelli vecchi si aprono con un punto d'acqua per ogni famiglia.
- **Prova di sopravvivenza**: `tools/collaudo.ts` girava su un mondo senza ruscelli né fonte; ora usa quello del gioco. 4 anni, semi 1-4, somma, stesso terreno: persone 953 prima e 958 dopo, morti di fame 0 e 0, di freddo 80 e 67, di sete 0. La differenza sta nella variabilità fra semi.
- **Manca**: la strada è in linea d'aria × 1,3 e attraversa la palude, il giro vero non si calcola. Fps sul telefono da misurare.
- Test: `tests/acqua_bere.test.ts`.

## Versione 89 (2026-12-27) — cisterne e pozzi veri

Passo 2 di `docs/PASSAGGIO_ACQUA.md`. Numeri [Ipotesi] in `data/acqua/eta_regia.json`.

- **Cisterna** (`World.avanzaVasche`): si riempie ogni giorno con la pioggia vera e si svuota bevendo. Raccolta da 120 a 400 m² (20×20 m di tetti e terra battuta): a 120 bastava a due famiglie. Due cisterne vicine si dividono la stessa terra.
- **Quanto se ne prende**: la scorta divisa per 30 giorni, così non finisce di colpo. Gli ultimi 5.000 litri non si bevono: restano per il passo 5, gli incendi.
- **Misura**, tre cisterne e quattro pozzi, due anni, seme 1: vasche da circa 8.000 litri a fine estate a 35.000 d'inverno; ognuna serve 2-3 famiglie d'estate e 10-12 d'inverno.
- **Pozzo**: quando è finito misura la falda e scende 2,5 m sotto. La falda segue la pioggia degli ultimi 120 giorni, da -2,2 a +0,8 m. Chi scava d'inverno trova l'acqua alta e d'estate resta quasi a secco. Entro 60 m dalla palude l'acqua è cattiva: si evita se c'è altro.
- **Vasca d'argilla** (Costruisci → Acqua): si tocca uno scavo e le persone lo foderano, mezza giornata ogni 4 m². Beve 1 mm al giorno invece di 4-15. È acqua ferma: per bestie (passo 3) e incendi (passo 5).
- **Si vede**: livello nella scheda, «basterebbero a tutti per N giorni» in Magazzini, avvisi quando la cisterna scende sotto un quarto o il pozzo è quasi secco. Sulla mappa la bocca della cisterna è chiusa: il livello non si vede da fuori.
- **Salvataggi**: versione 26. Nelle partite vecchie le cisterne si aprono a metà.
- **Manca**: prosciugare la palude non abbassa la falda di un pozzo già scavato.
- Test: `tests/cisterne_pozzi.test.ts`. Prova: `tools/collaudo.ts --cisterne 3`.
- **Sopravvivenza**, 4 anni, semi 1-4. Senza cisterne identica alla 88 (semi 1 e 2). Con tre cisterne: persone 944 contro 958, fame 0, freddo 78 contro 67, sete 0: differenze nella variabilità fra semi. Le ore risparmiate non si vedono perché già ora lavora circa metà degli adulti: il valore delle cisterne arriva con malattie (passo 3) e incendi (passo 5).

## Versione 90 (2026-12-27) — acquaioli

Richiesta utente: assegnare gente, anche con animali, a prendere l'acqua al fiume e portarla nelle cisterne, e vederlo.

- **Lavoro nuovo** (posto `acqua`, comando `acquaioli`): si apre dalla scheda della cisterna, fino a 12 persone. Si prende l'acqua al Tevere; con un pulsante si passa alla fonte vicina (più corta, ma si lascia alle famiglie quella che bevono).
- **Quanto portano** (`giroAcqua` in `acqua_bere.ts`, dati in `data/acqua`): a spalla 28 litri a viaggio, asino 56, bue con la slitta 224 [Ipotesi]. Una persona guida tre asini o un bue. Contano strada, salita, carico, esperienza, luce, riposo degli animali.
- **Misura**: 4 persone, 4 asini e 1 bue dal Tevere (777 m) circa 2.000 litri al giorno, più di metà del bisogno del villaggio.
- **Conti e disegno separati**: i litri li versa il nucleo ogni giorno (`World.avanzaVasche`); a cisterna piena fanno altro. Quello che si porta si può bere subito, oltre alla trentesima parte della scorta.
- **Si vede** (`src/sim/acquaioli.ts`): si chinano a riempire, caricano, salgono con gli asini in fila o il bue con la slitta degli orci, versano nella bocca della cisterna, tornano. Della strada si vedono i primi e gli ultimi 28 metri, il mezzo si salta come per le altre merci.
- **Salvataggi**: versione 27.
- **Manca**: l'acqua del Tevere vale quanto le altre; sporca e malattie sono il passo 3.
- Test: `tests/acquaioli.test.ts`. Prova: `tools/collaudo.ts --cisterne 1 --acquaioli 4`.
- **Sopravvivenza**, 4 anni, semi 1 e 2, una cisterna con 4 acquaioli e 4 asini: persone 464 contro 462 senza, morti di freddo 34 contro 40, di fame e sete 0. Senza acquaioli la partita è identica alla 88 (seme 1). Costo nel worker: da 1,64 a 1,91 ms per tick sul computer di prova.

## Versione 91 (2026-12-27) — il bosco arriva all'orizzonte

Richiesta utente: gli alberi spuntavano dentro un cerchio e verso l'orizzonte non c'era vegetazione.

- **Causa**: sul telefono gli alberi si disegnavano solo entro 900 m dal punto guardato, con taglio netto. Oltre c'era solo colore sul terreno.
- **Livelli** (`ANELLI` e `BANDE` in `src/render/impostor.ts`), sul telefono: alberi veri fino a 175 m, una fotografia per cella da 10 m fino a 700, gruppi di 9 alberi fino a 2.200, gruppi di 49 fino a 6.500, dove comincia a coprire la foschia.
- **Niente cerchio né scatti**: ogni pianta ha la sua distanza di passaggio e si dissolve a puntini. Il passaggio segue la vista fotogramma per fotogramma.
- **Gruppi** (`gruppi` in `alberi.ts`): stessi dati del bosco, tagli compresi. Tronchi solo d'inverno. Il colore si pareggia da solo con quello degli alberi vicini a ogni stagione.
- **Da misurare**: fps sul telefono. Per alleggerire si abbassano i numeri di `ANELLI`.

## Versione 92 (2026-12-27) — il bosco è pronto prima di arrivarci

Segnalazione utente sulla 91: spostandosi bisognava aspettare qualche secondo.

- **Causa**: a ogni spostamento si rifaceva da capo tutta la raccolta, anche dove gli alberi c'erano già, e i gruppi lontani per ultimi.
- **Riquadri fermi nel mondo** (`LIVELLI` in `alberi.ts`): si calcolano solo quelli nuovi, prima quelli visibili, poi quelli dalla parte verso cui ci si muove, poi una fascia di anticipo nei momenti liberi. Quelli già visti restano in memoria. Dalla vista lontanissima si prepara già il punto dove si scenderà (`anticipa`).
- **Scheda grafica** (`Posti` in `impostor.ts`): si manda solo il riquadro che cambia, non tutto il bosco 4 volte al secondo.
- **Misura**, processore rallentato 4 volte, spostamenti di 600, 1.000 e 1.800 m: da 145, 125 e 139 fotogrammi di attesa a 11, 10 e 17. Tempo medio per fotogramma in movimento da 10-17 a 8,5-10,4 ms sul computer. Sul telefono da confermare.

## Versione 93 (2026-12-27) — bosco più leggero

Misura dell'utente sul telefono (versione 92): minimo 19 fps, 9 passando in fretta fra «Lontanissimo» e «Medio». Con la 86 era 29.

- **I 9 fps, difetto della 92**: il tempo largo del primo caricamento (60 ms) scattava a ogni fotogramma quando la vista andava verso Veio. Ora vale una volta sola, e mentre si sale il bosco non si prepara (`anticipa`, `OrbitCam.arrivo`).
- **Solo quello inquadrato** (`componi` in `alberi.ts`): una sola lista di piante, riquadri inquadrati dal più vicino al più lontano, così la scheda grafica salta le parti coperte.
- **Fotografie ritagliate** (`ritaglia` in `impostor.ts`): il rettangolo segue la chioma, prima era un quadrato quasi tutto trasparente.
- **Da lontano gruppi prima** (`vista`): da 800 m in su il livello degli alberi singoli si accorcia da 700 a 300 m.
- **Misura**, picco della preparazione del bosco con processore rallentato 4 volte: da 453 a 19 ms. Il peso grafico va confermato sul telefono.

## Versione 95 (2026-12-27) — vista «Medio» più leggera

Misura dell'utente con la 93: circa 23 fps in «Medio». A parità di vista la 93 pesa già come la 86: il resto era lì da prima. (La 94 è dell'acqua sporca, PR #85.)

- **Terreno** (`terrain.ts`): la finezza cambia solo passando il confine di un 10%, le versioni grosse restano in memoria, quelle vicine si preparano da fermi. Sul telefono le distanze di dettaglio sono un po' più corte.
- **Barche lontane**: erano spostate 999 m sottoterra e si disegnavano lo stesso.
- **Recinti**: oltre 110 m pali e pertiche con meno facce.
- **Ombre in movimento**: da 10 a 6 volte al secondo sul telefono. **Oggetti fermi** (terreno, riquadri, alberi): non si ricalcola più la posizione a ogni fotogramma.
- **Misura sul computer, in «Medio»**: pezzi di terreno rifatti in 120 fotogrammi di movimento da 120 a 23, triangoli da 408 a 322 mila, chiamate alla grafica da 167 a 135.

## Versione 96 (2026-12-27) — acqua sporca e malattie

Passo 3 dell'acqua, prima parte (`docs/PASSAGGIO_ACQUA.md`). DECISO utente: meno lavoro e morti rare; la gente sceglie da sola e il giocatore può vietare un punto.

- **Qualità di ogni punto** (`World.puntiAcqua`, `quantoSporca` in `acqua_bere.ts`, numeri in `data/acqua`, tutti [Ipotesi]): dopo le piogge Tevere e ruscelli sono torbidi; conceria, tintoria, case e recinti entro 120 m (40 per i pozzi) sporcano, e nei corsi d'acqua lo sporco scende a valle per 800 m. Calcolata da seme, giorno ed edifici: niente da salvare.
- **Si vede e non si vede**: torbida, conceria e tintoria si evitano da soli; case e bestie no, e lì serve il divieto.
- **Malattia** per famiglia: segue in circa due settimane l'acqua che si beve. Toglie fino a metà del lavoro; si muore solo dopo più di un mese grave, prima bambini e anziani.
- **Divieto** (comando `vietaAcqua`): dai Magazzini o dalla scheda di pozzo e cisterna. Se qualcuno resterebbe senz'acqua è rifiutato, il secondo tocco vieta comunque. Gli acquaioli vanno comunque dove li manda il giocatore.
- **Cisterna**: l'acqua portata conserva la sua qualità e si mescola; la pioggia la migliora.
- **Si vede**: dopo le piogge i fiumi diventano color fango (`uFango` in `terrain.ts`), avviso quando qualcuno si ammala.
- **Salvataggi**: versione 28; quelli vecchi si aprono sani e senza divieti.
- **Manca**: discesa sulla riva e bestie da abbeverare (97, qui sotto), siccità (98). Era nata come 94: rinumerata dopo l'unione della 95.
- Test: `tests/acqua_sporca.test.ts`. Prova: `tools/collaudo.ts --qualita 0.35` (tutte le fonti cattive).
- **Sopravvivenza**, 4 anni. Partita normale, semi 1-4: persone 950 contro 958 della 88, fame 0, freddo 74 contro 67, acqua cattiva 0. Con tutte le fonti pessime (`--qualita 0.35`, semi 1 e 2): 13 e 24 morti di acqua cattiva in 4 anni, fame 0. Una cisterna con 4 acquaioli dal Tevere (seme 1): nessun malato.

## Versione 97 (2026-12-27) — discesa al fiume e bestie che bevono

Passo 3 dell'acqua, seconda parte (`docs/PASSAGGIO_ACQUA.md`). DECISO utente: la discesa aiuta ma non è obbligatoria; le bestie senz'acqua rendono meno.

- **Discesa al fiume** (`discesa_fiume` in `data/edifici`, 14 giornate): toccando entro 60 m dal Tevere si aggancia da sola alla riva, girata verso l'acqua (`World.aggancia`). È un punto d'acqua in più: brocca in mezzo minuto invece di uno, e gli acquaioli mandati al Tevere caricano in metà tempo. Il divieto sul Tevere vale anche lì.
- **Greggi** (`World.acquaGregge`, `abbevera`, ogni mese): bevono all'acqua più vicina al centro del pascolo, anche nelle vasche d'argilla, se ce n'è per 5 giorni. Fino a 600 m non cambia niente; a 1.500 m, o senz'acqua, latte e nascite al 60%. Nessuno muore di sete. L'acqua bevuta non si toglie dalle pozze [semplificazione]. Buoi e asini al lavoro: ancora no.
- **Si vede**: a turno col pascolo i pastori portano il gregge all'acqua, se sta entro 260 m. Avviso e distanza nei pannelli.
- **Salvataggi**: versione 29; quelli vecchi si aprono e misurano l'acqua delle greggi al primo mese.
- **Manca**: siccità sui raccolti (98).
- Test: `tests/riva_bestie.test.ts`.
- **Sopravvivenza**, 4 anni, semi 1-4: risultati identici alla 96, perché le greggi di partenza hanno tutte acqua entro 600 m. Caso peggiore, tutte le greggi senz'acqua per 3 anni (seme 1): 215 capi contro 271, latte 10.460 contro 18.387 litri, 199 persone contro 211.

## Versione 98 (2026-12-28) — nuvole, temporali, stelle e luna

Richiesta utente: «temporali, nuvole, fulmini, cielo con stelle, luna». Solo da vedere: nessuna regola del gioco li usa, salvataggi invariati (versione 29). La siccità sui raccolti slitta alla 99.

- **Sguardo al cielo** (`camera.ts`, `GIU` e `SU`): prima si vedevano solo i primi 18 gradi di cielo, e la luna stava sempre più su. Ora si può alzare lo sguardo con due dita o col pulsante «Cielo».
- **Nuvole** (`src/render/cielo.ts`): quante ce ne sono esce da seme e giorno (`nuvoleDelGiorno`), già di più il giorno prima della pioggia. Ombra a terra per vertice, un valore solo per gli alberi vicini.
- **Temporale**: da 14 mm al giorno (prima la scritta usciva a 20), circa 15 giorni l'anno; 5-12 fulmini, alberi più mossi, pioggia obliqua. Il fulmine illumina alzando l'esposizione: niente luci né ombre nuove.
- **Lampeggio**: due bagliori per fulmine e almeno 1,4 secondi fra due fulmini, quindi sempre meno di tre al secondo; con «riduci movimento» del telefono un solo bagliore debole e lento.
- **Notte**: più stelle, con colore e tremolio, che girano attorno al polo; Via Lattea; luna con le fasi, che sorge e tramonta secondo la fase. Senza luna la notte è un po' più scura ma si vede.
- **Peso**, stessa vista, disegno senza scheda video, gioco in pausa: «Medio» 233 ms la 97 e 227 la 98; col temporale 222 e 219. Per restare alla pari, col cielo coperto e di notte non si calcola più il cielo sereno. Sul telefono da misurare.
- **Manca**: tuono, fulmini che accendono il fuoco (passo 5).
- Test: `tests/cielo.test.ts`.

## Versione 99 (2026-12-28) — meno memoria e avvio più robusto

Richiesta utente: la pagina si chiudeva da sola sull'Honor 400 Lite, senza messaggi. [Probabile] Memoria finita: alleggerita, si apre. Nessuna regola del gioco cambia, salvataggi invariati (versione 29). La siccità sui raccolti slitta alla 100.

- **Animazioni degli animali** (`src/render/impacca.ts`, `animali.ts`): 8 byte per vertice e fotogramma invece di 16; i gesti che una specie non ha non si copiano più.
- **Niente copie doppie**: animazioni e immagini di gente e animali si buttano dalla memoria dopo l'invio alla scheda grafica (`src/render/immagini.ts` per le immagini, solo sul telefono). Se la scheda grafica si ferma la pagina va ricaricata, come già diceva l'avviso.
- **Avvio** (`src/main.ts`, `collega` e `riprovaNucleo`): il nucleo saluta appena parte; se tace per 20 secondi o dà errore si riprova, fino a 4 volte, poi compare un messaggio invece della barra ferma al 26%.
- Test: `tests/impacca.test.ts`.

## Fase 1 del motore territoriale, passi 1.0 e 1.1 (2026-12-29) — la quota è quella che si vede

Autorizzati dall'utente il 2026-12-29, su un ramo a parte. Nessuna regola del gioco cambia, salvataggi invariati.

- **Difetto.** `heightAt` dava la quota della cella più vicina: oltre 10 cm di scarto in un punto su quattro, fino a 2,2 m sui pendii più ripidi. L'erba usava una formula sua.
- **`src/core/superficie.ts`**: `quotaSuperficie` e `normaleSuperficie`, funzioni pure sugli stessi triangoli di `terrain.ts` (`build`, `indexFor`). Riceve la griglia, quindi vale per qualunque riquadro. `heightAt` ha lo stesso nome e dà la quota aggiornata; `normalAt` è nuova; l'erba usa `heightAt`.
- **Test.** `superficie_geometria.test.ts`: 112.500 punti contro la geometria vera, entro 1 mm. `superficie.test.ts`: centri, diagonale, continuità, bordi, normale. `salvataggi_vecchi.test.ts`: una partita vera di versione 29 (`tests/salvataggi/`) si apre identica; il terreno di partenza non cambia mai.
- **Restano**: rampe dei ponti (`src/sim/nav.ts`) e scale (richiesta 90) hanno ancora la loro formula; dopo uno scavo alberi, recinti ed edifici vicini non si riposano da soli; fuori dalla mappa di gioco la quota è quella del territorio, non dei triangoli dei riquadri; fps sul telefono da misurare.

## Prossimo passo: tutta l'acqua

Pozzi, acqua da bere, cisterne, temporali, incendi e spegnimento, piene del Tevere: piano, misure e domande in `docs/PASSAGGIO_ACQUA.md`.
