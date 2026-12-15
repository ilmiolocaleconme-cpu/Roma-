# Personaggi dell'età regia: catalogo e ondate

`catalogo_eta_regia.csv` viene dal "Pacchetto 01 Roma Regia" mandato dal proprietario il 2026-12-15 (79 ruoli), corretto così:

- **certezza_ruolo**: il ruolo esisteva? È la certezza del pacchetto, abbassata dove la tradizione è l'unica fonte.
- **certezza_aspetto**: come era vestito e armato? Per la gente comune dell'VIII-VI secolo a.C. le prove figurative sono poche (corredi funerari laziali, iconografia etrusca), quindi al massimo "Media".
- **sistema_di_gioco**: la parte della simulazione che usa il ruolo oggi. Regola del progetto: niente figure senza un sistema dietro.
- **ondata**: 1 = in produzione adesso; 2+ = entra quando nasce il suo sistema; "era successiva" = non appartiene all'età regia; "nessun modello" = si fa senza una figura propria.
- **correzione**: cosa è cambiato rispetto al pacchetto e perché.

I controlli di qualità del pacchetto (07_controllo_qualita.csv) sono già quasi tutti in `assets-src/build_people.py` (qa()): scala, origine ai piedi, LOD, budget, pelle, clip. Per i modelli presi da fuori servono in più: scheda licenza (URL, autore, licenza, data, modifiche) e adattamento allo scheletro BIPEDE_BASE.

## Ondata 1 (decisa dal proprietario il 2026-12-15)
uomo adulto (contadino), donna adulta, anziano, anziana, bambino con corpo proprio, boscaiolo con ascia, pastore, guerriero della leva con lancia e scudo rotondo.
Animazioni nuove: semina, mietitura, taglio dell'albero, affondo di lancia, difesa con scudo, colpito, caduta.
