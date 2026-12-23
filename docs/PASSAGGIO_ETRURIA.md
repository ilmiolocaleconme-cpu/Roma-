# Passaggio: rilievi veri dell'Etruria

Scritto il 2026-12-23 per chi continua in una chat nuova.

## Aggiornamento: il mondo continuo c'è già (versione 58)

Dal 2026-12-23 il territorio da Roma a Veio esiste nel gioco con un rilievo approssimato (`docs/PROJECT_STATUS.md`, versione 58). Con le quote vere basta sostituire la matrice `h` in `tools/territorio/roma_veio.py` (stessa griglia a 30 m, tolte case e alberi moderni) e rigenerare il pacchetto; motore e formato non cambiano. Per arrivare a Tarquinia si allargano i limiti `X0, X1, Z0, Z1`. Riquadri utili per primi: N41 E012 e N42 E012.

## Obiettivo

Trovare le quote vere dell'Etruria e farne una mappa per il gioco, come già fatto per il Palatino. Oggi l'Etruria esiste solo come prova (`prova-etruria/`) con un rilievo disegnato a mano: va sostituito.

## Prima cosa: la rete

I rilievi stanno su `copernicus-dem-30m.s3.amazonaws.com`. Il 2026-12-23 la chat non poteva raggiungerlo (403 dal proxy). L'utente deve aggiungere il dominio in Impostazioni › Capabilities su claude.ai, e poi aprire una chat nuova. Se risponde ancora 403, fermarsi e dirlo: niente quote inventate.

Copernicus GLO-30 è la stessa fonte del Palatino: attribuzione già in fondo alla pagina del gioco (`index.html`, `#credit`).

## Riquadri da scaricare

Uno per grado; il nome indica l'angolo sud-ovest. Indirizzo: `https://copernicus-dem-30m.s3.amazonaws.com/NOME/NOME.tif`, con NOME = `Copernicus_DSM_COG_10_N42_00_E011_00_DEM`.

| Riquadro | Cosa copre |
| --- | --- |
| N42 E011 | Tarquinia, Vulci, Vetulonia, Amiata, Bolsena ovest. **Da qui si comincia** |
| N42 E012 | Falerii, Volsinii, Tevere, Bolsena est |
| N41 E012 | Roma, foce del Tevere (già usato per il Palatino) |
| N42 E010 | Elba, Populonia |
| N43 E010, N43 E011, N43 E012 | Volterra, Chiusi, Arezzo, Trasimeno |
| N41 E011 | Quasi tutto mare: può mancare |

## Lavoro

1. Scaricare N42 E011 e controllare quote note: Amiata 1738 m, lago di Bolsena circa 305 m, Argentario 635 m.
2. **Regione:** unire i riquadri e ridurli a circa 400 m per punto; mettere le quote al posto di quelle a mano in `prova-etruria/mondo.py` (variabile `R`). Laghi antichi e costa del 753 a.C. (lago Prile) restano correzioni [Ipotesi].
3. **Tarquinia:** ritagliare circa 8×8 km intorno alla Civita (42,26° N, 11,79° E [Probabile], da verificare) e sostituire `H`. `tools/terrain/build_base.py` fa lo stesso per il Palatino: metodo e formato vanno riusati.
4. Il modello è di superficie: alberi e case moderne alzano le quote. Dighe, cave e città vanno corrette come in `data/terrain/correzioni_753ac.json`.
5. Confrontare con la prova e mostrare all'utente le viste a schermo.

## Decisione dell'utente da chiedere

Quanto è grande il primo territorio giocabile? Il Palatino è 3×3 km a 2 m (1500×1500 celle). 8×8 km a 2 m sono 7 volte le celle: troppo per il telefono senza caricamento a pezzi [Probabile].

## Come provare il gioco senza npm

`npm` è bloccato, ma GitHub si raggiunge: clonare `mrdoob/three.js` al tag `r170` (cartelle `build` ed `examples/jsm`), metterlo in un `node_modules` fuori dal repository e compilare `src/main.ts` e `src/sim/worker.ts` con `bun build`. `recast-navigation` non è su GitHub già compilato: si può sostituire con un modulo finto (mancano solo gli abitanti).

## Regole dell'utente

Risposte brevi in italiano, prima la verità scomoda, etichette [Certo] / [Probabile] / [Ipotesi]. Dati storici mancanti = `null`, mai inventati. Si unisce a `main` solo quando lo chiede.
