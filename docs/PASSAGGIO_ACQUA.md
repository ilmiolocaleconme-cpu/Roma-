# Passaggio: finire tutta l'acqua (pozzi, sete, temporali, piene, incendi)

Scritto il 2026-12-27 per chi continua in una chat nuova. Tutto il fatto è su `main`, versione 87 (`docs/PROJECT_STATUS.md`, versioni 83-87). Prima di cominciare: `git fetch`, guardare `main` e le richieste aperte (l'utente lavora anche da altre chat) e dire subito se qualcosa si sovrappone.

## Obiettivo

Richiesta dell'utente, 2026-12-27: «voglio finire tutto che riguarda acqua, pozzi, allagamenti, temporali, acqua potabile, spegnere il fuoco e incendi».

## Che cosa c'è già (letto nel codice)

| Cosa | Stato | Dove |
| --- | --- | --- |
| Pioggia, suolo che assorbe, ruscelli che si gonfiano | Fatto | `src/core/pioggia.ts`, `water.ts` (`cieloESuolo`) |
| Cielo coperto, gocce, «piove» / «temporale» | Fatto, con nuvole e fulmini (versione 98); senza tuoni | `src/render/cielo.ts`, `piove.ts`, `scena.ts` |
| Livello del Tevere | Fisso per mese, da 5,80 a 7,00 m; non dipende dalla pioggia | `era.ts` `livelloTevereCm`, `water.ts` `setRiverLevelFor` |
| «Piena» | Solo una soglia (6,80 m) che ferma barche e traghettatori; non allaga | `data/ponti/chiatte.json` |
| Pozzo | Si costruisce, controlla la profondità della falda, ma **la sua acqua non la usa nessuno** | `edifici.ts` `faldaM`, `data/edifici/eta_regia.json` |
| Cisterna nel tufo | Si costruisce, **non raccoglie e non dà acqua** (40.000 l e 120 m² sono solo dati) | stesso file |
| Sete, acqua pulita o sporca, malattie | **Non esistono**. `acquaPulita` non è letto da nessuno | |
| Fuoco nel bosco | Si propaga per combustibile, vento, secchezza; sotto 2 mm o più di pioggia il combustibile vale un quarto | `src/core/fuoco.ts`, `world.ts` `avanzaFuoco` |
| Fuoco nelle capanne | Un tiro a passo: la capanna crolla **subito**, può passare alle vicine entro 6 m (35%). Nessuno la spegne, non si vede bruciare | `case.ts` `incendiFocolari`, `world.ts` `dopoPassoCase` |
| Bosco e capanne | **Due fuochi separati**: un bosco in fiamme non accende le case e viceversa | |

## Misure (2026-12-27, `tools/prova/acqua.ts`)

- **Una piena non arriva al villaggio.** Le 40 case stanno sopra i 63 m. Terra sotto il pelo del Tevere e collegata al letto, col villaggio di partenza:

  | Tevere | Allagati | di cui campi | Edifici |
  | --- | --- | --- | --- |
  | 7 m (massimo di oggi) | 2,2 ha | 0,5 | 0 |
  | 9 m | 23,3 ha | 1,6 | 0 |
  | 11 m | 42,1 ha | 11,8 | 0 |
  | 13 m | 53,0 ha | 15,8 | 0 |

  Salto fra 8,5 e 9 m: si supera la soglia del Velabro (8,6 m) e il fiume entra nella valle del Foro. La piena quindi colpisce campi, pascoli, rive, traghetto, ponti e ciò che il giocatore costruirà in basso.
- **Sul Palatino un pozzo oggi si rifiuta**: falda a 35-38 m sotto le case, limite di scavo 20 m. Si può nel 66% dei punti asciutti, fino a quota 59 m. Sul colle serve la cisterna: è la scelta di gioco da far capire.
- Acqua più vicina alle case: 111-278 m in linea d'aria, in fondo alla salita. Persone: 226.

- **Sopravvivenza, 4 anni, semi 1-4** (il paragone da rifare dopo ogni passo):

  | | Versione 82 | Versione 87 |
  | --- | --- | --- |
  | Morti di fame | 0 | 0 |
  | Morti di freddo, somma delle 4 partite | 67 | 77 |
  | Persone alla fine, somma | 941 | 937 |
  | Capanne bruciate, somma | 15 | 15 |
  | Bestie morte di fame, somma | 1.011 | 1.023 |

  Freddo e bestie c'erano già prima dell'acqua: la legna finisce dal secondo anno (la prova non aggiunge taglialegna) e il fieno non basta. Da guardare a parte.

## Passi, in ordine

Ogni passo è una versione a sé, con test, prova di sopravvivenza prima e dopo, foto e misura dei tempi. I numeri sono tutti [Ipotesi] finché non c'è una fonte.

**1. Acqua da bere.** Fatto, versione 88. «Acqua per N giorni» arriva col passo 2: finché le cisterne non tengono una scorta non c'è niente da contare.
- [x] Bisogno per persona e per bestia al giorno, nei dati. Le famiglie prendono l'acqua al punto migliore: distanza a piedi, salita, qualità, quanto ne resta.
- [x] Punti: fonte, ruscello, Tevere, pozzo, cisterna. Litri al giorno veri; la palude non è potabile.
- [x] Il viaggio costa ore di lavoro: più lontana è l'acqua, meno braccia restano. Con pozzo o cisterna vicini si guadagnano.
- [x] Si vede: chi va con le brocche, la coda al pozzo, nel pannello «acqua per N giorni». L'animazione legge soltanto.

**2. Cisterne e pozzi veri.**
- [x] La cisterna si riempie con la pioggia che cade sulla sua superficie e si svuota bevendo; d'estate può finire. Livello salvato, visibile, avviso prima che finisca.
- [x] Il pozzo segue la falda: d'estate si abbassa, vicino alla palude l'acqua è cattiva.
- [x] Vasca rivestita d'argilla scavata dal giocatore (oggi ogni scavo perde).
- Fatto, versione 89. Aggiunti nella 90 gli acquaioli: gente e animali che riempiono le cisterne dal Tevere o dalla fonte (richiesta utente).

**3. Acqua sporca e siccità.**
Decisioni utente (2026-12-27): malattie con meno lavoro e morti rare; la gente sceglie da sola dove bere e il giocatore può vietare un punto; discesa sul fiume utile ma non obbligatoria; siccità con annate magre e fame rara. In tre versioni: 96 acqua sporca, 97 riva e bestie, 98 siccità.
- [x] Qualità: conceria, bestie e case a monte sporcano il ruscello a valle (`aValleDelleCase` esiste già come vincolo). Chi beve male si ammala: meno lavoro, poi morti rare.
- Fatto, versione 96. L'acqua portata in cisterna conserva la sua qualità; dopo le piogge Tevere e ruscelli sono torbidi, e si vede.
- [x] Discesa sulla riva del Tevere (legno e pietre): riempire e caricare più in fretta, non obbligatoria.
- [x] Bestie da abbeverare (versione 97: greggi; i buoi e gli asini al lavoro no).
- [ ] Raccolti che sentono pioggia e siccità; un canale o un pozzo vicino aiuta. **Tocca la fame: ultimo pezzo del passo e con la prova di sopravvivenza.**

**4. Temporali.**
- [x] Forza vera del giorno, vento, lampi, pioggia più forte (versione 98, solo da vedere). Il calcolo in `pioggia.ts`, senza stato in più.
- [ ] Tuono: il gioco non ha ancora nessun suono.
- [ ] Fulmini rari che possono accendere un albero o una capanna; se piove forte il fuoco dura poco.
- [x] Nubi che arrivano prima della pioggia: è l'avviso (il giorno prima il cielo è già mezzo coperto).

**5. Incendi e spegnimento.** Dopo l'acqua, perché per spegnere serve l'acqua.
- [ ] Un fuoco solo: la capanna brucia per un certo tempo invece di crollare subito, e passa a vicine, alberi, campi maturi, fienili, legnaie; il bosco può accendere le case.
- [ ] Vento, stagione, pioggia e materiale contano per tutti.
- [ ] La gente accorre da sola: catena coi secchi dal punto d'acqua più vicino. Conta quanti sono, quanto è lontana l'acqua, quanta ne resta. Se non basta, si salva la dispensa e si abbattono i ripari vicini.
- [ ] Ordini del giocatore: accorrere / lasciar bruciare; fascia tagliafuoco nel bosco.
- [ ] Si vede: fiamme sul tetto, fumo, corsa coi secchi, macerie nere. Avviso che porta la vista sul posto.

**6. Piene del Tevere.**
- [ ] Livello = mese + pioggia degli ultimi giorni su tutto il bacino. Sale e scende in giorni, piene grandi rare. Funzione di seme e giorno, come la pioggia.
- [ ] Avviso qualche giorno prima: l'acqua sale e s'intorbida, un messaggio dice che cosa è a rischio.
- [ ] Danni: seminato e covoni, bestie nei pascoli bassi, ponti e barche, edifici in basso, fosse granarie e pozzi allagati.
- [ ] Limo: dove l'acqua ristagna il campo rende di più per qualche anno.
- [ ] Difese: argini e botole ci sono già; devono reggere o cedere.
- [ ] Il livello serve anche fuori dalla mappa (`riquadri.livello`) e alla soglia delle barche.

**7. Chiusura.**
- [ ] Partita di 4 anni con tutto acceso, semi 1-4. Una scheda «Acqua» con scorte, qualità, rischio di piena e di fuoco.
- [ ] Fps sul telefono: pioggia, incendio, piena.
- [ ] Aggiornare `PROJECT_STATUS.md` e chiudere questo documento.

## Domande per l'utente: risposte il 2026-12-27, vale il consiglio per tutte e tre (DECISO)

1. **La sete può uccidere?** Consiglio: no all'inizio. Toglie ore di lavoro e porta malattie; uccide solo se l'acqua manca del tutto per giorni.
2. **La gente spegne il fuoco da sola?** Consiglio: sì, sempre; il giocatore può solo cambiare l'ordine.
3. **Ogni quanto una piena grande?** Consiglio: una ogni 8-10 anni, piccole quasi ogni inverno. Un anno dura circa 2 ore e mezza vere.

## Da rispettare

- Unione a `main` solo col suo sì, un passo alla volta.
- Produzione e conti nel nucleo, l'animazione legge (DECISO).
- Partita ricaricata identica: ciò che dipende dal tempo esce da seme e giorno; ciò che si accumula si salva. **Nessuna memoria non salvata può influire sullo stato.**
- Se cambia lo stato salvato: `VERSIONE` in `src/core/save.ts` (ora 27), migrazione e test. Le partite vecchie devono aprirsi con scorte d'acqua sensate, non assetate.
- Paragone per i passi dopo, sul terreno vero (versione 88, somma dei semi 1-4): persone 958, fame 0, freddo 67, sete 0. La tabella delle misure qui sopra è sul mondo senza ruscelli.
- Vietato peggiorare la sopravvivenza: `tools/collaudo.ts --anni 4 --botteghe 1 --seme N`, semi 1-4, prima e dopo. Si lancia con `bun` e dura meno di due minuti per quattro partite. Punto di partenza sotto.
- La pioggia muove l'acqua di pochi centimetri: chi sceglie un luogo guardando `water` può cambiare idea di continuo (è successo col canneto, `src/sim/mete.ts`).
- L'evaporazione e l'assorbimento non devono svegliare i riquadri d'acqua fermi (c'è un test).
- Numeri segnati [Ipotesi], [Probabile], [Certo], DECISO.

## Restano aperti

| Cosa | Note |
| --- | --- |
| **Fps della versione 87** | Con la 86 minimo 29 muovendo in fretta la telecamera. Chiedere il nuovo minimo e se le ombre compaiono in ritardo ai bordi |
| Sito del gioco | Nel repository non c'è una pubblicazione automatica: controllare con l'utente quale versione vede |
| Raccoglitori | Vanno tutti nel canneto anche per argilla e pietra (`PASSAGGIO_PRODUZIONI.md`) |
| Terra scavata | Non si conserva: scavare non dà terra per gli argini. Utile per il passo 6 |

## Provare il gioco

Anteprima privata: «Roma, colli e terra viva (v87)», https://claude.ai/artifact/ExVmkF6nT9WE6z9LeVGaNP . Va aggiornata quella, non creata una nuova (bastano `index.html`, `main.js`, `worker.js`, più i dati cambiati).

Dove `npm ci` non funziona (in `tools/prova/`):

| Strumento | A che serve |
| --- | --- |
| `pagina.sh` | Costruisce la pagina. Vuole three.js r170 da GitHub e i tre file dei percorsi: `nav.js`, `recast-navigation.wasm-compat-C2U0Fs_l.js`, `worker-CekTsV5i.js`, da leggere nell'anteprima |
| `foto.py` | Foto a misura di telefono |
| `test.sh` | Tutti i test senza npm, circa 5 minuti. `nav` e `ponti_nav` li prova solo la CI |
| `acqua.ts` | `clima`, `piene`, `falda`: le misure di questo documento |
| `corsa.py` | Tempi per fotogramma con la vista in movimento |

Controllo su GitHub: circa 13 minuti.
