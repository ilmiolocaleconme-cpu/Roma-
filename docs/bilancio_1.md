# Primo resoconto di bilanciamento (passo 4-5 economia, 2026-12-13)

Comando: `npm run bilancio -- --anni 100 --semi 20` (4 strategie × 20 partite × 100 anni in ~6 s). Dati grezzi: `--json file`.
Nessun numero è stato cambiato: tutti i valori restano [Ipotesi] in `data/economia/eta_regia.json`.

| Strategia | Pop. dopo 10 anni (mediana) | Pop. a 100 anni (min / mediana / max) | Estinte | Adulti al lavoro | Scorte a fine anno |
|---|---|---|---|---|---|
| inerte (non tocca niente) | 190 | 25 / 55 / 93 | 0/20 | 16% | cibo 53 anni, legna 0 |
| prudente (cibo ×1,4, legna ×1,3) | 258 | 168 / 415 / 534 | 0/20 | 11% | cibo 17 anni, legna 52 anni |
| avida (cibo ×2,5) | 254 | 165 / 386 / 614 | 0/20 | 17% | cibo 64 anni, legna 28 anni |
| tutti sui campi, niente legna | 197 | 23 / 42 / 93 | 0/20 | 13% | cibo 41 anni, legna 0 |

## Cosa dicono i numeri [Certo, misurato]
1. **Troppo facile**: nessuna strategia porta a carestia o estinzione; anche chi non fa nulla mangia (copertura 99,8%).
2. **Poco lavoro**: lavora l'11-17% degli adulti. La tensione "stesse braccia per tutto" non c'è.
3. **Scorte senza fine**: il cibo non si rovina e il granaio non ha limite; si accumulano decine di anni di scorte.
4. **Legna**: unica vera pressione. Senza boscaioli ~3 morti di freddo l'anno e la comunità scende a ~50 persone in 100 anni. Con i boscaioli la legna si accumula (bosco infinito).
5. **Crescita** con la strategia prudente ~0,6% l'anno (228 → 415 in 100 anni): nessuna esplosione.

## Cause probabili [Probabile]
- Il campo conta solo semina (10 giornate/ha) e mietitura (12): mancano aratura, sarchiatura, trebbiatura, trasporto.
- Non esistono altri lavori: pascolo, artigianato, cantieri. Le opere (fossati, argini, botole) oggi non costano braccia né tempo, contro la regola decisa "ogni lavoro fatto da persone con tempo".
- Mancano le perdite in magazzino (decise: "cibo che si rovina con perdite").

## Proposte (da decidere, nessuna applicata)
- A: perdite nelle scorte (granaio e case) per stagione, più alte se umido o senza buon granaio.
- B: ciclo agricolo completo (aratura, sarchiatura, trebbiatura) con giornate per ettaro da verificare con il ricercatore storico.
- C: i cantieri delle opere consumano giornate di lavoro delle famiglie (con tempo di costruzione).
