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
| Mestiere dei cantieri | `data/economia/eta_regia.json`, `cantieri.mestiere` = `costruttore` | Generico: uguale per capanne e ponti |
| Esperienza per famiglia, 0-100, che cambia l'efficienza | `economy.ts`, `efficienza` | Vale già per `costruttore` |
| Carpentiere: aratri, gioghi, carri, nella sua bottega | `data/mestieri/eta_regia.json` | Non lavora nei cantieri: la nota nei dati dice «aggancio da fare» |
| Scelta di chi va a lavorare, con precedenza a chi è più esperto | `economy.ts`, `candidati` | Funziona |
| Asce: usura e resa | `mestieri.ts`, `efficienzaAttrezzi`; usate in bosco e bottega | Il cantiere non le usa |
| Tecniche `carpenteria` e `ponteLegno`, merce `travi` | `data/strategia/regole_eta_regia.json`, `src/strategia/mondo.ts` | Solo nella mappa strategica |
| Paga dei lavori comuni | `mercato.segna(f, "cantiere", g)` | Funziona |

## Decisioni da chiedere all'utente, prima del codice

1. **Senza carpentieri il ponte si fa?** Proposta: sì, ma più lento e solo con campate corte. Se fosse vietato, all'inizio nessuno potrebbe attraversare il Tevere.
2. **Quanti mestieri?** Proposta: due. Carpentiere (esiste) per travi, piano e parapetti; una squadra per i pali, scelta fra chi ha esperienza di cantiere. Il resto è manovalanza. Un mestiere nuovo va chiesto: l'elenco fu confermato da lui il 2026-12-15.
3. **Le `travi` entrano nel Palatino?** Proposta: no, per ora resta il legno. Portarle qui cambia bosco, magazzini e bottega.
4. **Tecnica `ponteLegno`:** nella strategia si impara (nella cronologia di prova i Latini nel 699 a.C.), nel Palatino il ponte c'è dall'inizio. Le due parti si contraddicono: va deciso quale vale.
5. **Durata:** 194 giorni di calendario nella prova, circa 17 minuti a 5×. Va tenuta o accorciata dopo che l'ha giocata.

## Lavoro proposto, un passo alla volta

1. **Mestieri nelle fasi.** Ogni fase del ponte dice quale mestiere la guida, nei dati di `data/ponti/eta_regia.json`. La resa dipende dall'esperienza di chi c'è. Collegare l'esperienza `carpentiere` ai cantieri come dice la nota; decidere se vale anche per gli edifici, perché ne cambia i tempi.
2. **Squadre e attrezzi.** Quanti in ogni squadra, asce che si consumano, e un motivo scritto quando manca qualcuno.
3. **Cantiere visibile.** Deposito di tronchi sulla riva che cala, castello per battere i pali, persone al lavoro sulla fase giusta (`src/render/ponti.ts`, `src/sim/mete.ts`).
4. **Scheda del cantiere.** Fase, squadre, che cosa manca, giorni stimati (`src/ui/ponti.ts`, `src/ui/luogo.ts`).
5. **Dopo:** usura e riparazione (BB-08), con gli stessi carpentieri.

## Regole che valgono ancora

- Niente dati storici inventati: ogni numero nuovo è [Ipotesi] e sta nei file di dati.
- Niente risorse nuove e niente sistemi doppi senza il suo sì.
- Il nucleo resta deterministico; se il salvataggio cambia, nuova versione e i vecchi si caricano (oggi 14).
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
