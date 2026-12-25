# Passaggio: commercio vero con altri luoghi, e prova del mercato

Scritto il 2026-12-25 per chi continua in una chat nuova. Prima leggere `docs/PROJECT_STATUS.md`, versioni 61, 65, 68, 70, 72 e 73.

## Obiettivo (richiesta utente 2026-12-25)

La catena deve funzionare passo passo, ogni passo si deve vedere, e il commercio con altri luoghi deve essere vero. Questo documento copre il commercio.

## Già chiuso, da non rifare

- Case tutte diverse con orto (v66).
- Produzioni e botteghe a passi, piazzali, depositi, trasporto dei prodotti finiti (v68).
- Territorio fino al mare e alle miniere (v69), carovana dei metalli (v70), chiatte (v72).
- Mercato comune con banchi e merce portata davvero; galline, frutta secca e vimini per poche famiglie (v73).

## Stato misurato sulla v73

`tools/collaudo.ts --anni 4 --botteghe 1 --cave 1`, semi 1 e 4: nessun errore, nessuna rottura. [Certo] per queste due partite, giocate da un giocatore automatico con 15 taglialegna.

- **Legna finita:** a fine partita la aspettano vasaio e carbonai in tutte e due.
- **Latte finito** per il casaro in tutte e due; cuoio per il carpentiere in tutte e due.
- **Lino:** c'è la ricetta, nessun campo lo produce.
- **Commercio:** in 4 anni 10 scambi e 5 scambi; entrano 14-18 kg di ferro, 3 di rame, 0,9 di stagno. Si paga quasi solo in farro (644 e 806 kg).
- **Vino e olio:** zero in 4 anni, le piante sono giovani. Provare con più anni prima di toccarli.

## Chi fa cosa: tre passaggi, tre chat

| Lavoro | Documento |
| --- | --- |
| Botteghe, materie prime che viaggiano, gesti, magazzini, legna che finisce, lavoro in casa | `docs/PASSAGGIO_PRODUZIONI.md` |
| Consumo di ferro e rame | `docs/PASSAGGIO_METALLO.md` |
| Commercio con altri luoghi e prova del mercato | questo |

Qui sotto solo quello che non sta negli altri due.

## Lavoro che resta, in quest'ordine

1. **Prova sul telefono** del mercato (v73): fps vicino ai banchi, gente che porta la merce, scheda. Nella chat che l'ha fatto non si poteva aprire il gioco intero.
2. **Dove scaricano i mercanti:** oggi nel villaggio. Farli arrivare al deposito, o al mercato nei giorni di mercato.
3. **Luoghi veri:** Veio, Caere e Tolfa non producono e non consumano; la merce nasce alla partenza e sparisce al ritorno. Dare a ognuno scorte, produzione, bisogni e prezzi che seguono le scorte, nel nucleo e nel salvataggio. Una carovana carica solo quello che il luogo ha.
4. **Luoghi nuovi:** il primo è il sale dalla foce del Tevere. Il sale non è ancora una merce; la strada c'è, ma parte dal bordo sud della mappa di Roma. Usi e quantità da decidere con l'utente.
5. **Lino:** la ricetta c'è, il campo no. Coltivarlo, farlo arrivare col commercio, o togliere la ricetta. Da chiedere all'utente.

**Attenzione:** il passaggio del metallo tocca gli stessi dati di commercio dei punti 3 e 4, e un'altra chat può averlo già preso. Controllare `main` e i rami aperti prima di cambiarli.

**Provare il gioco:** `tools/prova/pagina.sh` e `tools/prova/foto.py`, istruzioni in fondo a `docs/PASSAGGIO_METALLO.md`.

## Da chiedere all'utente

- Quanto deve pesare il commercio con gli altri luoghi?
- I romani mandano carovane proprie, o arrivano solo gli altri?

## Vincoli

- I calcoli stanno nel nucleo, il disegno li legge soltanto (DECISO utente). Nel nucleo niente THREE; stesso seme, stesso risultato.
- Nessuna merce creata o persa: `tests/mercato_comune.test.ts` conta tutto prima e dopo. Fare lo stesso per i luoghi.
- La produzione degli orti resta uguale nel valore, cambia solo il prodotto (DECISO utente).
- Ogni cambio di stato alza `VERSIONE` in `src/core/save.ts` (ora 20); i salvataggi vecchi si devono caricare.
- Confrontare popolazione e morti con `main` prima di unire. Valori storici senza fonte: [Ipotesi], mai inventati.
- Più chat lavorano insieme sul repo: `git fetch` prima di cominciare e prima di unire.

## Regole dell'utente

Risposte brevi in italiano, prima la verità scomoda, etichette [Certo] / [Probabile] / [Ipotesi]. Si unisce a `main` solo quando lo chiede.
