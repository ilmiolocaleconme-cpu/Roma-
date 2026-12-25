# Passaggio: dare un uso vero al metallo

Scritto il 2026-12-25 per chi continua in una chat nuova. Tutto il lavoro fatto è su `main`, versione 72 (`docs/PROJECT_STATUS.md`); nessuna richiesta aperta. Prima di cominciare: `git fetch` e guardare se `main` è andato avanti, perché l'utente lavora anche da altre chat.

## Obiettivo

Approvato dall'utente il 2026-12-25. Ferro e rame arrivano dalla Tolfa con la loro carovana, ma Roma ne usa pochissimo: circa 36 kg di ferro in 4 anni (9 l'anno), contro 25 kg per viaggio e 7 viaggi l'anno. Il metallo deve servire, senza che la gente muoia di fame quando manca.

## Perché oggi se ne usa poco (verificato nei dati)

| Causa | Dove |
| --- | --- |
| Attrezzi che durano molto: usura per giornata 0,003-0,005 | `data/mestieri/eta_regia.json`, `usuraPerGiornata` |
| Riparare costa quasi niente: 0,1 kg di ferro per 0,6 punti | stesso file, `riparazione` |
| Scorte basse: ferro 20 kg, rame 3, bronzo 2, stagno 0,5. I mercanti vendono solo quanto manca | `data/filiera/eta_regia.json`, `obiettivi.fissi` |
| Pochi oggetti: zappa, falcetto, ascia, vomere, lancia; di bronzo fibula e spada | `data/mestieri`, ricette del fabbro |
| Metalli, armi e fibule non vanno mai al mercato tra famiglie | `data/mercato/eta_regia.json`, `mai` |

## Passi proposti [Ipotesi]

1. **Usura e riparazione** più care in ferro. Solo dati: si prova e si torna indietro facilmente.
2. **Attrezzi anche dove oggi non servono**: il cantiere non usa le asce; controllare cave, officine e chiatte.
3. **Oggetti nuovi**, solo se adatti al 753 a.C. e con una fonte: coltelli, spiedi, rasoi e spilloni di bronzo. Una parte va alle famiglie attraverso il mercato.
4. **Scorte e carichi** delle carovane rifatti sui nuovi consumi, compresi i carichi ×1,5 e ×2 con chiatta e ponte.
5. **Si vede**: passi in fucina (`data/officine`), voci nel pannello Magazzini, avviso quando il ferro sta finendo.

Domande da fare all'utente: quanto deve pesare la mancanza di ferro sui campi? Gli oggetti di metallo restano alla comunità o passano alle famiglie?

## Da rispettare

- Unione a `main` solo col suo sì. Ramo separato, richiesta, controlli automatici passati.
- La produzione si calcola nel nucleo; l'animazione la legge soltanto (DECISO).
- Nessun numero inventato senza segno: [Ipotesi], [Probabile], [Certo], DECISO.
- Vietato peggiorare la sopravvivenza: `tools/collaudo.ts --anni 4 --botteghe 1 --seme N`, semi 1-4, prima e dopo. Oggi i morti di fame sono 0.
- Se cambia lo stato salvato, alzare `VERSIONE` in `src/core/save.ts` (ora 20) e i test che la controllano.

## Restano aperti

| Cosa | Note |
| --- | --- |
| **Fps sul telefono** | Mai misurati dopo il caricamento iniziale: chiederli appena aperto, in Lontanissimo, e subito dopo Medio |
| Sale | Non è una merce; la Via del sale c'è già. Mancano le saline |
| Miniere | I minatori non si vedono partire, agli scavi non lavora nessuno |
| Via del sale | Comincia dal bordo sud della mappa, non dal villaggio |
| Accompagnare i metalli | 24 minuti veri a 40×: manca una velocità più alta |
| Mercato con bancarelle, galline, prodotti secchi | Fatti nella versione 73; da provare sul telefono |
| Catena visibile e commercio con altri luoghi | `docs/PASSAGGIO_CATENA_COMMERCIO.md` |
| Soldati e schiere | Dopo le carovane (DECISO) |
| Rilievi veri | `docs/PASSAGGIO_ETRURIA.md` |

## Provare il gioco

L'utente gioca dal telefono con pagine private su claude.ai. L'ultima è «Roma, prova delle chiatte (v72)»; «Roma, carovana dei metalli (v71)» ha una partita pronta con la fucina.

Dove `npm ci` non funziona: `tools/prova/pagina.sh` costruisce la pagina, `tools/prova/foto.py` la apre e la fotografa. I tre file dei percorsi (`nav.js`, `recast-navigation…js`, `worker-CbQR9_ec.js`) si scaricano dalla pagina v71. I test si lanciano con `bun test --timeout 120000 tests/…`; quelli della navigazione, i tipi e `npm run build` li verifica solo il controllo su GitHub.
