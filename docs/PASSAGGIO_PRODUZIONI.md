# Passaggio: produzioni che si vedono dall'inizio alla fine

Scritto il 2026-12-25 per chi continua in una chat nuova. Le produzioni (versione 68) sono su `main`; qui `main` è alla 72. Prima di cominciare: `git fetch` e guardare se `main` è andato avanti, perché l'utente lavora anche da altre chat.

## Obiettivo

Richiesta utente 2026-12-25: cave, argilla, botteghe, stoccaggio e trasporto devono vedersi tutti, passo per passo. Oggi si vede la parte finale della catena (bottega → deposito). Mancano l'inizio, i posti e i gesti. L'utente ha letto i punti qui sotto e ha chiesto di farli in una chat nuova.

## Che cosa c'è già (misurato con `tools/botteghe.ts`, versione 72)

| Cosa | Dove | Stato |
| --- | --- | --- |
| Botteghe con passi | `data/officine`, `src/sim/officine.ts`, `src/render/officine_geo.ts` | Tutte e 12 producono; le persone sono mandate al passo giusto |
| Piazzale → viaggio → deposito | `src/core/trasporti.ts`, `world.ts` `avanzaTrasporti` | A spalla, asino, carro col bue. La merce diventa scorta solo all'arrivo |
| Cave che si abbassano | `world.ts` `abbassaCave`, `data/filiera` `scavo` | 4 gradini da 45 cm, poi basta |
| Dove si posa | `mestieri.ts` `vincoliPosto` | Cava di tufo 62% della mappa, cava d'argilla 3%. Se non va bene dice perché, ma non dice dove andare |

## Da fare, in quest'ordine

### 1. Lavoro finto
A scorte quasi piene `Filiera.piano` dà lavori minuscoli (centesimi di pezzo), perché le armi e le altre merci si consumano a poco a poco. In due anni: fucina 70 settimane su 102 e cava d'argilla 52 su 102 "al lavoro" senza far uscire quasi niente. Proposta [Ipotesi]: si ricomincia solo quando manca almeno un pezzo intero o una certa quota dell'obiettivo. Aggiungere un test.

### 2. Raccoglitori nel posto sbagliato
Vanno tutti nel canneto più vicino, anche per argilla e pietra (`src/sim/mete.ts`, `celleBottega`, riga `const veg = …`). Il posto deve dipendere da cosa raccolgono oggi: argilla su `alluvionale` o `fango`, pietra sul tufo, corteccia nel bosco, erbe nel prato.

### 3. Giacimenti sulla mappa
Zone colorate di tufo e argilla, ricche o povere, visibili quando si sceglie la cava, con una quantità che finisce. Oggi una cava non si esaurisce mai.
Sconsigliati 3-4 punti fissi: [Probabile] il tufo è quasi ovunque sui colli. **Da confermare con l'utente.** Cambia lo stato salvato: alzare la versione.

### 4. Viaggio delle materie prime
Argilla, latte, uva, olive, lana, pelli, legna e canne compaiono in bottega senza viaggio: le ricette prendono dalla scorta comune (`Filiera.prendi`). Serve l'andata: dal campo, dal pascolo o dal deposito alla bottega. Attenzione: se la merce in strada non è ancora usabile, la bottega aspetta; provare l'equilibrio prima e dopo.

### 5. Gesti propri
Le figure hanno 4 gesti: zappa, semina, falce, scure (`src/render/abitanti.ts`, `LAVORI`). Chi tesse o pigia usa la semina, il fabbro la scure. Servono almeno: telaio, tornio, martello all'incudine, pigiatura, torcere la corda. Sono animazioni nuove nei modelli `public/persone`.

### 6. Magazzini dedicati
Oggi c'è un solo deposito per tutte le merci, senza capienza. Proposta [Ipotesi]: cantina per vino e olio, armeria per armi e scudi, deposito per il resto; ognuno con la sua capienza e cosa succede quando è pieno.

### 7. Partita nuova vuota
All'inizio non c'è nessuna bottega e nessun viaggio: vasi, cesti, stoffe e formaggio si fanno in casa e sono solo numeri. **Da chiedere all'utente:** partire con una o due botteghe già fatte, o far vedere il lavoro davanti alle case?

### 8. Botteghe ferme
- La cava di tufo si ferma a 30 t (90 settimane su 97) e quella d'argilla a 15 t.
- Senza una zona di taglio la legna finisce e si fermano vasaio, carbonaia, tintore e carpentiere. Manca un avviso chiaro.
- Il casaro è fermo 89 settimane su 102 per mancanza di latte: anche in casa si fa il formaggio, con lo stesso latte.

### Più avanti
- I minatori della Tolfa non si vedono. Le miniere e la loro carovana sono sulla mappa dalla 69-70.
- Gli scudi servono solo allo scambio, finché non ci sono i soldati.

## Da rispettare

- **La produzione si calcola nel nucleo; il disegno legge soltanto** (DECISO). C'è un test: `tests/trasporti.test.ts`, "guardare non cambia i conti".
- Unione a `main` solo col sì dell'utente. Ramo separato e controllo su GitHub verde.
- Nessun numero inventato senza segno: [Ipotesi], [Probabile], [Certo], DECISO.
- Morti di fame oggi 0: `tools/collaudo.ts --anni 4 --botteghe 1 --cave 1 --seme N`, più semi, prima e dopo.
- Se cambia lo stato salvato, alzare `VERSIONE` in `src/core/save.ts` (ora 20) e i test che la controllano.
- **Metallo:** c'è un'altra consegna, richiesta #67 (`docs/PASSAGGIO_METALLO.md`), che tocca fucina e scorte. Il punto 1 riguarda anche la fucina: non farlo in due chat.

## Provare

- `npm run botteghe -- --anni 2 --materie 1`: costruisce tutte le botteghe coi cantieri veri e dice cosa producono, cosa viaggia e perché si fermano. Nessuno taglia legna: è voluto, così si vede cosa si ferma.
- L'utente gioca dal telefono con pagine private su claude.ai. «Roma, prova delle produzioni (v68)» ha una partita pronta con tutte le botteghe.
- **Fps sul telefono con le botteghe: mai misurati.** Chiederli prima dei punti 4 e 5, che aggiungono figure e movimento.
