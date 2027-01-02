# Passaggio: eserciti in marcia e accampamenti

Scritto il 2027-01-02 per chi continua in una chat nuova. **Solo documento: nessun codice scritto.** Letto `main` al commit `33729a5` (`VERSIONE` 29). Prima di cominciare: `git fetch` e guardare se `main` e le PR aperte sono andati avanti.

## Decisioni dell'utente (2027-01-02)

- **DECISO: numeri storici in partita.** Nel 753 a.C. gli eserciti sono quelli che la popolazione può dare.
- **DECISO: 10.000 uomini sono solo un limite tecnico**, per le epoche successive. Non sono un esercito del 753 a.C. e non giustificano modifiche a popolazione o regole di guerra.
- Riferimento visivo: «Where Kingdoms Grow». Piacciono le colonne in marcia, l'accampamento provvisorio e i dettagli degli edifici.

Proposte fatte in chat, **non ancora approvate una per una**: 3D con rotazione libera invece del 2.5D; un gioco solo con due livelli di grafica (telefono e PC); colonna come oggetto unico.

## Quando

Dopo le fasi 1 e 2. La colonna cammina sul terreno della fase 1; l'accampamento che scava ha bisogno del terraforming persistente della fase 2. Al 2027-01-02 le PR #90, #91, #92 e #93 non sono in `main`. La #90 modifica anche `src/render/abitanti.ts`, il file che disegna le persone: va chiusa prima.

## Quanti uomini

| Voce | Valore | Fonte |
| --- | --- | --- |
| Roma all'inizio | 800 abitanti, 208 uomini | banco strategico, misurato |
| Roma in attacco | circa 90 (45% di 208) | `mobilitazioneAttacco`, `data/strategia/regole_eta_regia.json` |
| Roma in difesa | circa 156 (75% di 208) | `mobilitazioneDifesa`, stesso file |
| Esercito più grande visto | 1.101 (Etruschi del sud) | 5 corse da 100 anni, semi 1-5, lettura ogni 5 giorni |
| Mediana degli eserciti, secondo il seme | 534-863 | stesse corse |

Le percentuali sono regole del gioco, non dati storici: [Ipotesi]. In quelle 5 corse Roma non ha mai attaccato. Il villaggio giocabile parte da 226 abitanti, il banco strategico da 800: i due numeri vanno messi d'accordo prima di collegarli.

## Cosa c'è già

| Pezzo | Dove | Stato |
| --- | --- | --- |
| Guerre, battaglie, bottino, ritorno | `src/strategia/mondo.ts` | funziona nel banco, **non collegato al gioco** |
| Viaggio su strada con fiumi e salvataggio | `src/core/carovana.ts` | in gioco, modello per la colonna |
| Schiera di Veio, 48 soldati | `src/render/viaggiatori.ts` | solo disegno, non combatte |
| Guerriero con lancia e scudo: passo, corsa, affondo, difesa, colpito, caduta | `public/persone/guerriero_leva.json` | pronto; 2.898, 722 e 171 triangoli |
| Persone a tre livelli | `src/render/abitanti.ts` | sul telefono al massimo 24 animate; da lontano sagome ferme |
| Immagini da 8 lati con rotazione libera | `src/render/impostor.ts` | solo per gli alberi |
| Prova di folla, 500 persone | `src/sim/worker.ts`, `src/render/agents.ts` | banco di prova |

## Misure

**Sul telefono dell'utente** (Honor 400 Lite), pagina di prova separata: solo disegno, tutti i soldati nell'inquadratura, modello 3D da 1.584 triangoli sempre completo, immagini da 2 triangoli. 60 fps è il tetto raggiunto.

| Soldati | 3D | Immagini |
| --- | --- | --- |
| 1.000 | 26 fps | 60 fps |
| 4.000 | 10 fps | 60 fps |
| 10.000 | 5 fps | 60 fps |

Nell'uso libero l'utente ha visto 1-3 fps con 10.000 in 3D. Non sono gli fps di Roma: mancano bosco, edifici e simulazione.

**Sul computer di prova**, non sul telefono:

- villaggio, 26 giornate: 0,78 ms in media per tick; cambio di giornata 29 ms in media, 112 al massimo;
- 200 oggetti `Carovana`: 0,01 ms per tick in tutto. Il costo non dipende dal numero di uomini dichiarato;
- 100 anni di strategia: 0,2-0,6 s.

Folla calcolata uno per uno: circa 5 ms per passo con 500 persone, sul telefono (2026-12-12, `PROJECT_STATUS.md`).

## Problemi trovati

| Classe | Problema |
| --- | --- |
| B | Le guerre strategiche non arrivano sulla mappa |
| B | La schiera di Veio è solo disegno |
| E | Le sagome lontane scivolano senza muovere le gambe |

## Passi proposti [Ipotesi, da approvare]

1. **Colonna nel nucleo**: un oggetto solo con uomini, viveri, stanchezza e posizione sulla strada, in aritmetica intera. I soldati visibili sono il suo disegno.
2. **Sagome che camminano**: gambe mosse nello shader sul modello da 171 triangoli. Prima prova a 100 e a 1.200 uomini dentro Roma.
3. **Disegno per distanza**: vicino poche figure animate, medio sagome, lontano una striscia lungo la strada. Se 1.200 sagome non reggono i 30 fps, immagini come per gli alberi.
4. **Accampamento di 90 uomini**: fuochi, ripari leggeri, turni di guardia. Il campo regolare con fosso e palizzata è documentato solo secoli dopo [Probabile, fonte da cercare].
5. **Collegare guerre e mappa**: il lavoro più grosso, per ultimo.
6. **Prova del limite tecnico**: 10.000 uomini, a immagini o a striscia. È una prova, non una partita.

Cosa deve far scegliere il giocatore: viveri tolti al villaggio, braccia tolte al raccolto, strada e meteo, fortificare o no per la notte.

## Domande per l'utente

- Chi parte lo sceglie il giocatore o le famiglie?
- In battaglia si comandano gruppi da 20-50 uomini, o si dà solo un ordine generale?
- I caduti lasciano la famiglia senza braccia fino a quando?

## Da rispettare

- Unione a `main` solo col suo sì. Nessun codice senza la sua autorizzazione.
- Nessun uomo dal nulla: chi marcia manca dal villaggio, chi muore manca alla famiglia.
- Il movimento si calcola nel nucleo, l'animazione lo legge soltanto.
- Se cambia lo stato salvato, alzare `VERSIONE`. Attenzione: la #90 usa già la 30.
- Almeno 30 fps sul telefono dell'utente: li misura lui.
