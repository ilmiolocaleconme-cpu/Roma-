# Passaggio: case sui pendii, tappa 2 (sostegni, terrazzi e scale veri)

Scritto il 2026-12-28 per chi continua in una chat nuova. `main` è alla versione 99. La prova visiva della tappa 1 sta solo sul ramo `claude/pendii-prova` (allineato alla 99), insieme a questo file. Prima di cominciare: `git fetch`, guardare `main` e le richieste aperte (l'utente lavora anche da altre chat) e dire subito se qualcosa si sovrappone.

## Le cinque tappe (approvate il 2026-12-28)

1. Prova solo visiva: **fatta**, su `claude/pendii-prova`. Gradini in pietra rifatti il 2026-12-28 (lavoro A), sì dell'utente per ora, da rivedere più avanti.
2. **Questa**: sostegni, terrazzi, scale e case scavate veri, fatti dagli abitanti con lavoro e materiali.
3. Posizione e rotazione libere (i salvataggi vecchi devono restare leggibili).
4. Villaggio che cresce da solo sui pendii e terra per famiglia: ricca intera, modesta metà, povera niente e pagata in cibo. Prima di unire: simulazione di 4 anni.
5. Alternative e conseguenze delle scelte.

Ogni tappa va su `main` solo col sì dell'utente.

## Lavoro A, per primo: gradini in pietra

**Fatto il 2026-12-28; l'utente: «per ora sì, ma poi da rivedere in passaggi successivi»**: `gradinoPietre`, `pietraPiatta` e `ciuffo` in `src/prova/pendio.ts`. Il prato sale sotto la scala (`F`), massi ai lati. Quello che segue è la richiesta di partenza.

Richiesta dell'utente, 2026-12-28: «cambio dei gradini in pietra, non voglio delle lastre quadrate».

- **Causa**: in `src/prova/pendio.ts`, metodo `scala`, ultimo `else`: ogni gradino è una `cassa` (corpo squadrato, materiale `muro`) con sopra due o tre altre `cassa` come lastre. Tutte dritte, stessa altezza, stessa profondità.
- **Da fare** (proposta): pietre irregolari del posto. Per gradino 2-5 pietre di larghezza diversa, contorno a 5-8 lati mai rettangolare, spigoli consumati, faccia sopra quasi piana ma non a livello, fronte che sporge in modo diverso, giunti di terra con qualche ciuffo d'erba. Bordi della scala non allineati, pietre più grosse ai lati affondate nel prato. Il corpo sotto sono sassi (`sasso`), non un blocco.
- **Da evitare**: rettangoli, file regolari, bordi dritti, la stessa pietra ripetuta.
- **Colori**: solo dalla funzione `pietra()` (regola qui sotto), mai una tinta nuova.
- Scale in legno e scale scavate nella roccia **restano come sono**. Controllare se le stesse lastre compaiono altrove (soglie, spiazzi).
- Mostrarlo nella pagina di prova, viste «Muro e scale» e «Misto a terrazzi», e aspettare il sì prima del lavoro B.

## Regole decise dall'utente

- Il terreno naturale resta fino a ridosso delle costruzioni: niente terrazzoni né grandi strisce di terra (la prima prova fu bocciata per questo).
- Scale: in pietra dove c'è pietra; in legno dove c'è terra, anche tronchi orizzontali riempiti di terra; scavate dove c'è roccia.
- **Regola fissa per le rocce**: colori delle rocce già nel gioco e vicine all'insediamento. Un po' di verde e qualche arbusto nelle rocce.
- Edifici leggeri su pali o appoggi, senza fondamenta in pietra, col terreno visibile sotto (U-TACS 1.1).
- Case scavate con porta, finestra, ingresso con tettoia e spazio davanti; capanne addossate alla roccia con tre pareti e il tetto attaccato alla roccia; interni.
- I documenti U-TACS e GEO-ROCK parlano di Unreal: il motore si lascia stare, si prende solo ciò che serve al gioco Three.js. I testi non sono nel repo.
- La produzione e il lavoro si calcolano a parte, non con l'animazione; però ogni passo si deve vedere.

## Che cosa c'è già (letto nel codice)

| Cosa | Stato | Dove |
| --- | --- | --- |
| Terreno fine, spiazzi, tagli nella roccia, scale, interni | Solo disegno, posto fisso (640, 10), scritti a mano | `src/prova/pendio.ts` |
| Quota del terreno disegnato sopra quello vero | C'è un aggancio, `terrain.sopra` | `src/render/terrain.ts` sul ramo di prova |
| Posa | Rifiuta oltre 2,5 m di dislivello nell'impronta (`dislivelloMaxCm`) | `src/core/edifici.ts`, `data/edifici/eta_regia.json` |
| Fase «spianamento» | Porta **tutta** l'impronta alla quota media e fa la scarpa fino a 5 celle; 6 giornate per metro, corrette per le celle. Nessun materiale | `edifici.ts` `preventivo`, `edifici_mondo.ts` `spianaPoco` e `dopoFase`, `terrazze.ts` `scarpa` |
| Capanne di partenza | Mai spianate: un muretto a secco solo disegnato riempie a valle | `src/render/basamenti.ts` |
| Orti e campi in pendenza | Terrazzi bassi veri, 60 cm | `src/core/terrazze.ts` |
| Rotazione | Solo quattro direzioni, posizione a celle da 2 m (cambia nella tappa 3) | `edifici.ts` `impronta` |
| Dove c'è il tufo | Già usato per la cisterna (`richiedeTufo`) | `edifici.ts`, `SOIL` in `base.ts` |
| Carpentiere e costruttore | Il carpentiere guida le fasi col legno duro | `eta_regia.json`, `cantiere.guida` |
| Salvataggio | Versione 29 | `src/core/save.ts` |

**Contrasto da risolvere**: lo spianamento di oggi cancella il pendio sotto e attorno alla casa, il contrario di ciò che l'utente vuole.

## Lavoro B: la tappa 2, un passo alla volta

Ramo nuovo da `main` (per esempio `claude/pendii-2`). Non unire `src/prova` in blocco: spostare in `src/render` solo le forme approvate, e non portare `pratoPendio`, i pulsanti, la partenza leggera né le esclusioni fisse di alberi e massi in `main.ts`.

1. **Scelta del sostegno** (funzione pura in `src/core`, solo interi, con test): da pendenza, suolo e tipo di edificio esce uno fra appoggio diretto, pali, appoggi in pietra, piccolo terrazzo retto da tronchi o da pietre, taglio nella roccia. Per ogni punto d'appoggio la sua altezza.
2. **Fasi e costi**: al posto dello spianamento generale, lavoro e materiali veri del sostegno scelto (legno duro, pietra). Il taglio nel tufo **rende** pietra, da portare in deposito. Numeri [Ipotesi], nel file dei dati e non nel codice.
3. **Terreno**: si tocca solo lo spiazzo che serve; terra tolta e messa in pari.
4. **Scale**: materiale scelto dal suolo, dislivello vero, con costo e cantiere. Le persone devono poterci passare: oggi i percorsi sono a caselle larghe, verificare che la casa sia raggiungibile (`src/sim/nav.ts`).
5. **Casa scavata e capanna addossata**: tipi nuovi, solo dove c'è tufo e il taglio è abbastanza alto (nella prova almeno 3,5 m). Sono edifici veri: famiglia, dispensa, focolare.
6. **Cantiere visibile** passo per passo: scavo, pali o pietre, casa, scala.
7. **Salvataggio** alla versione 30: i vecchi si aprono e le loro case restano come sono.

Fuori da questa tappa: posizione libera, crescita automatica, terra per famiglia.

## Risposte dell'utente sul lavoro B (2026-12-28)

- **Sostegno**: lo scelgono gli abitanti; il giocatore vede un'anteprima e può cambiarlo prima del cantiere.
- **Inizio partita** (richiesta nuova, più grande della tappa 2): il giocatore sceglie la distribuzione di case ed edifici. Numero di abitanti iniziali, animali a disposizione, punti di costruzione secondo la difficoltà (facile di più, medio, difficile); sceglie cosa costruire e dove, le costruzioni nascono all'istante, poi comincia la partita.
- **Materiale mancante**: si passa al sostegno più povero che regge; se non c'è, il cantiere aspetta e lo dice.
- **Case scavate**: non da subito, prima serve esperienza con la produzione di tufo.
- **Consigli approvati** (utente, 2026-12-28, «ok»): prima i sostegni con l'anteprima, poi la scelta iniziale; persone e animali uguali per ogni difficoltà, cambiano punti e scorte di cibo; 1 punto = 1 giornata, facile 3.000, medio 2.200, difficile 1.500 [Ipotesi]; punti avanzati in legno, argilla e paglia; posa entro circa 500 m dal centro; case a zone, con posa a mano e pulsante «Villaggio già pronto»; campi e pascoli disegnati dal giocatore con un pulsante «Mettili tu» e l'avviso se il pascolo è piccolo; case scavate con 20 punti di esperienza nel tufo in almeno una famiglia.

- **Animali iniziali** (utente, 2026-12-28): i pascoli delle greggi li disegna il giocatore a inizio partita. 35 pecore; 6 buoi più «qualche» vitello appena nato; 6 asini più 2 appena nati. 6 cavalli, 10 capre, 6 maiali. Vitelli: 3 [Ipotesi].
  Simulazione su una copia, seme 1, senza ordini del giocatore, 3 anni: solo pecore, buoi e asini → 48 pecore, 7 buoi, 10 asini, 206 persone, nessun morto di fame; greggi di oggi → 87 pecore, 7 buoi, 6 asini, 211 persone, nessun morto di fame. Una sola partita: da ripetere coi semi 1-4.

Oggi la partita nasce con (letto nei dati): 40 famiglie, circa 240 persone, 40 capanne, 60 ha seminati, 120 pecore, 55 capre, 40 maiali, 8 buoi, 5 asini, 6 cavalli, cibo per 150 giorni. Una capanna vale 54-57 giornate di lavoro, quasi tutti gli altri edifici 9-40. L'esperienza cresce di circa 60 punti l'anno a tempo pieno.

## Controlli prima di chiedere il sì

- Tipi, compilazione e test verdi su GitHub; stessa partita, stesso risultato (determinismo); salva e ricarica a metà cantiere.
- Sopravvivenza a 4 anni, semi 1-4, confrontata con `main`: il lavoro in più non deve affamare il villaggio (`tools/bilancio.ts`, `tools/prova/acqua.ts`).
- Pagina di prova aggiornata e provata sul telefono dell'utente.

## Telefono e memoria

- Telefono di riferimento: **Honor 400 Lite**. Misura dell'utente sulla prova leggera (senza gente e animali): 39 fps.
- La pagina di prova si chiudeva da sola, [Probabile] per memoria finita. La 99 toglie copie doppie e dimezza le animazioni degli animali. Misure sul computer, non sul telefono: da circa 1.425 MB a circa 1.200-1.280 con tutto caricato, circa 1.020 senza gente e animali.
- Prova con gente e animali sull'Honor 400 Lite: **regge** (utente, 2026-12-28). Fps con gente e animali non ancora detti.
- Le case nuove vanno disegnate a istanze o fuse per zona, con dettaglio ridotto da lontano.

## Strumenti

- Pagina di prova, da **aggiornare** e non da rifare: https://claude.ai/artifact/U4rH4eEkRVgJWeMJZ1VZow
- `tools/prova/pagina.sh` costruisce la pagina senza npm; `tools/prova/test.sh` fa girare i test con un finto vitest. I test che usano `arrayContaining` lì falliscono per lo strumento, non per il gioco: vale GitHub.
- three.js r170 si prende da GitHub; `nav.js` e i suoi due file dalla pagina di prova già in linea.
- Su GitHub la descrizione della richiesta si apre con `gh api` (REST), `gh pr` non funziona da queste chat.
