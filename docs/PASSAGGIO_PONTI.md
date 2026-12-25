# Passaggio: mestieri e cantiere dei ponti

Scritto il 2026-12-24 per chi continua in una chat nuova. I ponti di legno sono su `main` dalla versione 64 (`docs/PROJECT_STATUS.md`).

## Obiettivo

Chi costruisce il ponte deve contare. Oggi venti persone qualsiasi fanno tutto. Servono mestieri legati alle fasi del ponte e un cantiere con una sua vita: squadre, attrezzi, deposito, lavoro che si vede.

## Che cosa c'è già (verificato nel codice)

| Cosa | Dove | Stato |
| --- | --- | --- |
| Fasi del ponte: rive, poi pali, travi e piano per ogni campata, parapetti, collaudo | `src/core/ponti.ts`, `preventivoPonte` e `giorno` | Funziona |
| Avanzamento a giornate, materiali, attese, stagioni | `src/core/edifici.ts`, `avanza` | Comune a edifici e ponti |
| Posto di lavoro del cantiere | `economy.ts`, `creaPosto("cantiere")`, 20 lavoratori | Funziona |
| Mestiere dei cantieri | `data/economia/eta_regia.json`, `cantieri.mestiere` = `costruttore` | Dalla versione 67 ogni fase ha il suo: carpentiere o costruttore |
| Esperienza per famiglia, 0-100, che cambia l'efficienza | `economy.ts`, `efficienza` | Vale già per `costruttore` |
| Carpentiere: aratri, gioghi, carri, nella sua bottega | `data/mestieri/eta_regia.json` | Dalla versione 67 guida anche le fasi in legno di ponti ed edifici e squadra le travi |
| Scelta di chi va a lavorare, con precedenza a chi è più esperto | `economy.ts`, `candidati` | Funziona |
| Asce: usura e resa | `mestieri.ts`, `efficienzaAttrezzi`; usate in bosco e bottega | Il cantiere non le usa |
| Tecniche `carpenteria` e `ponteLegno`, merce `travi` | `data/strategia/regole_eta_regia.json`, `src/strategia/mondo.ts` | Tecniche solo nella mappa strategica; le travi anche nel Palatino dalla versione 67 |
| Paga dei lavori comuni | `mercato.segna(f, "cantiere", g)` | Funziona |

## Decisioni

Prese dall'utente il 2026-12-25:

1. **Senza carpentieri il ponte si fa**, più lento e con campate corte.
2. **Due mestieri che esistono già:** carpentiere per travi, piano e parapetti; costruttore per i pali. Il resto è manovalanza.
3. **L'esperienza da carpentiere conta anche negli edifici**, non solo nei ponti.
4. **Tecnica `ponteLegno`:** nel Palatino il ponte c'è da subito e si migliora facendo; la mappa strategica resta com'è.
5. **Le `travi` sono un prodotto anche nel Palatino:** le squadra il carpentiere in bottega, o il cantiere se non bastano. Per ora le usano solo i ponti. DECISO utente 2026-12-25: più avanti serviranno per molti edifici e altri usi.
6. **L'esperienza non si perde**, per tutti i mestieri.

7. **Un fiume largo si passa solo con ponte o chiatta** (versione 72). Le carovane usano il ponte se c'è, altrimenti la chiatta, a gruppi.

8. **Più tipi di ponte** (versione 77): passerella, su pali, smontabile, a puntoni, in `data/ponti/tipi.json`; più avanti le altre epoche romane.

Ancora aperta:

9. **Durata:** ora circa 180 giorni il primo ponte da 39 m con la legna pronta, 146 il secondo. Da tenere o accorciare dopo che l'ha giocata.

## Lavoro proposto, un passo alla volta

1. **Mestieri nelle fasi. Fatto, versione 67** (dettagli in `docs/PROJECT_STATUS.md`). Resta da provare sul telefono.
2. **Squadre e attrezzi.** Quanti in ogni squadra, asce che si consumano, e un motivo scritto quando manca qualcuno.
3. **Cantiere visibile. FATTO in versione 79** (`data/ponti/cantiere.json`, `src/sim/cantiere_ponte.ts`). Deposito di tronchi sulla riva che cala, castello per battere i pali, persone al lavoro sulla fase giusta (`src/render/ponti.ts`, `src/sim/mete.ts`).
4. **Scheda del cantiere. FATTA in versione 79: tappe, piazzale, arrivi; mancano le squadre.** Fase, squadre, che cosa manca, giorni stimati (`src/ui/ponti.ts`, `src/ui/luogo.ts`).
5. **Dopo:** usura e riparazione (BB-08), con gli stessi carpentieri.

## Regole che valgono ancora

- Niente dati storici inventati: ogni numero nuovo è [Ipotesi] e sta nei file di dati.
- Niente risorse nuove e niente sistemi doppi senza il suo sì.
- Il nucleo resta deterministico; se il salvataggio cambia, nuova versione e i vecchi si caricano (oggi 19).
- Ramo separato e bozza su GitHub; `main` solo col suo sì. Controlli verdi prima di passare al passo dopo.
- Il ponte non alza mai il terreno: farebbe da diga.

## Difetti noti

- Senza ponti il limite di salita dei percorsi resta 0,4 m per casella da 2 m: giri inutili (273 m in media contro 173). Si corregge in `src/sim/nav.ts`, ma cambia tutto il villaggio: da chiedere.
- Una casa sulla riva ovest che lavora a ovest si vede aggiungere il giro dal ponte.
- Chi lavora a più di 80 m parte dall'imbocco del ponte, non da casa.
- Scavi e riporti di terra oltre il fiume non sono bloccati.
- Fps sul telefono vicino al ponte: mai misurati.

## Per lavorare

- I pacchetti npm non si installano nella chat: `recast-navigation` e `vitest` girano solo nei controlli GitHub. Test del nucleo in locale con Bun.
- Pagina di prova privata: «Roma — prova dei ponti», https://claude.ai/artifact/LX6d7fKxDpNn4M5bM9LBew. Ha tre partite pronte (legna pronta, ponte a metà, ponte finito).
- Per pubblicarne una nuova serve la compilazione vera: il magazzino file di GitHub è bloccato, quindi la si fa scrivere per un momento nel registro dei controlli e poi si toglie quel passaggio.
- Progetto completo: Claude Doc «BB-00 — Audit tecnico Bridge Builder», https://claude.ai/artifact/K7bmp7FjgpixTwNWGCWh5g.
