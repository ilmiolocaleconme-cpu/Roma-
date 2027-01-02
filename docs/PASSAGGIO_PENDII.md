# Passaggio: case sui pendii, tappa 2 (sostegni, terrazzi e scale veri)

Scritto il 2026-12-28 per chi continua in una chat nuova. `main` è alla versione 99. La prova visiva della tappa 1 sta solo sul ramo `claude/pendii-prova` (allineato alla 99), insieme a questo file. Prima di cominciare: `git fetch`, guardare `main` e le richieste aperte (l'utente lavora anche da altre chat) e dire subito se qualcosa si sovrappone.

## Stato della tappa 2 (2026-12-28, ramo `claude/pendii-2`, versioni 100, 101 e 102)

- **Sì dell'utente ai sostegni** («per ora sì», 2026-12-28), non all'unione a main.
- **Fatto**: punti 1, 2, 3 e 7 del lavoro B e l'anteprima. Regole in `src/core/sostegni.ts`, numeri in `data/edifici/eta_regia.json` (`cantiere.sostegni`), forme in `src/render/sostegni.ts`, scelta nella striscia di posa (`src/ui/edifici.ts`), salvataggi alla 30 (i vecchi si aprono, le loro case restano com'erano), test in `tests/sostegni.test.ts`. Il sostegno in cantiere cresce col lavoro.
- **Vale per** capanne, granaio, legnaia, fienile, stalla, fucina, fornace, conceria, tintoria, bottega del carpentiere. Gli altri (cave, pozzi, cisterna, fosse, aia, stazzo, mercato, botteghe disegnate dal codice, deposito) si spianano ancora come prima.
- **Capanne di partenza**: nelle partite nuove scelgono solo sostegni che non spostano terra.
- **Limite dell'anteprima**: dei terrazzi e del taglio si vede ciò che regge, non ancora la terra tolta a monte.
- **Collaudo**, 2 anni, seme 1: 219 persone contro 226 di `main`, nessun morto di fame in entrambi. Mancano i 4 anni coi semi 1-4.
- **Scale vere (punto 4), versione 101, in attesa del sì**: `src/core/scale.ts` sceglie lato della porta, scala più corta (davanti o lungo la facciata, pioli se non c'è spazio), materiale e costo; pianerottolo davanti alla porta. Si ricava dal terreno, non sta nei salvataggi. Disegno in `scalaForme` (`src/render/sostegni.ts`), salita delle persone in `src/sim/salita.ts` e `Popolo` (`src/sim/nav.ts`): la sera al piede, poi su; di giorno prima si scende. Salgono solo le famiglie nelle capanne: nei magazzini e nelle botteghe la scala si vede ma chi lavora resta attorno.
- **Prova senza npm**: se cambia `src/sim/nav.ts`, `node tools/prova/percorsi.mjs CARTELLA_PERCORSI` ricompila `nav.js`.
- **Manca**: case scavate con esperienza 20 nel tufo e capanne addossate (5), passi del cantiere più ricchi (6). Poi la scelta iniziale.

- **v102 (punto 5, in attesa del sì dell'utente)**: `casa_scavata` e `capanna_roccia`. Regole in `src/core/rupe.ts` (cortile in piano, parete verticale, minimo 3 m e 2 m), disegno in `src/render/rupi.ts`, dati `rupe` in `data/edifici/eta_regia.json`. La scavata chiede 20 di esperienza da cavatore in almeno una famiglia. Il tocco cerca da solo il verso e il punto validi entro 4 celle. Niente scala davanti al cortile: la gente entra dal lato dove il terreno è più vicino alla sua quota (`scalaPer`, opzione `cortile`).
- **Corretto nella v102, errore della v101**: chi saliva le scale camminava spostato di 1 m rispetto ai gradini (`src/sim/mete.ts`: x, y interi sono il centro della cella, senza +0,5).
- Attenzione: il terreno del gioco è `palatino_base.bin`; `palatino_base_v2.bin` serve solo ai salvataggi vecchi.

## Le cinque tappe (approvate il 2026-12-28)

1. Prova solo visiva: **fatta**, su `claude/pendii-prova`. Resta il ritocco ai gradini in pietra (lavoro A).
2. **Questa**: sostegni, terrazzi, scale e case scavate veri, fatti dagli abitanti con lavoro e materiali.
3. Posizione e rotazione libere (i salvataggi vecchi devono restare leggibili).
4. Villaggio che cresce da solo sui pendii e terra per famiglia: ricca intera, modesta metà, povera niente e pagata in cibo. Prima di unire: simulazione di 4 anni.
5. Alternative e conseguenze delle scelte.

Ogni tappa va su `main` solo col sì dell'utente.

## Lavoro A, per primo: gradini in pietra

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

## Da chiedere all'utente prima del lavoro B

- La scelta del sostegno la fanno gli abitanti (consigliato, coerente con «la gente fa da sola») oppure il giocatore può cambiarla prima del cantiere?
- Le case già in piedi all'inizio restano come sono, oppure anche quelle passano ai nuovi sostegni nelle partite nuove (consigliato)?

## Controlli prima di chiedere il sì

- Tipi, compilazione e test verdi su GitHub; stessa partita, stesso risultato (determinismo); salva e ricarica a metà cantiere.
- Sopravvivenza a 4 anni, semi 1-4, confrontata con `main`: il lavoro in più non deve affamare il villaggio (`tools/bilancio.ts`, `tools/prova/acqua.ts`).
- Pagina di prova aggiornata e provata sul telefono dell'utente.

## Telefono e memoria

- Telefono di riferimento: **Honor 400 Lite**. Misura dell'utente sulla prova leggera (senza gente e animali): 39 fps.
- La pagina di prova si chiudeva da sola, [Probabile] per memoria finita. La 99 toglie copie doppie e dimezza le animazioni degli animali. Misure sul computer, non sul telefono: da circa 1.425 MB a circa 1.200-1.280 con tutto caricato, circa 1.020 senza gente e animali.
- **Aperto**: l'utente non ha ancora detto se la prova regge dopo «+ Gente e animali». Se si chiude, prima di aggiungere edifici va fatta partire leggera anche la partita vera.
- Le case nuove vanno disegnate a istanze o fuse per zona, con dettaglio ridotto da lontano.

## Strumenti

- Pagina di prova, da **aggiornare** e non da rifare: https://claude.ai/artifact/U4rH4eEkRVgJWeMJZ1VZow
- `tools/prova/pagina.sh` costruisce la pagina senza npm; `tools/prova/test.sh` fa girare i test con un finto vitest. I test che usano `arrayContaining` lì falliscono per lo strumento, non per il gioco: vale GitHub.
- three.js r170 si prende da GitHub; `nav.js` e i suoi due file dalla pagina di prova già in linea.
- Su GitHub la descrizione della richiesta si apre con `gh api` (REST), `gh pr` non funziona da queste chat.
