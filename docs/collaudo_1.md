# Collaudo automatico: 3 anni, seme 1

Partita con tutto acceso (case, campi, greggi con pastori, edifici, cantieri). Mosse del giocatore all'inizio:
- taglio del bosco 60×60 m, 15 persone
- aia a 59 m dal villaggio
- granaio_pali a 60 m dal villaggio
- legnaia a 60 m dal villaggio
- fienile a 60 m dal villaggio
- prato da fieno sul pascolo delle pecore (6.8 ha)
- zona per abitazioni con 6 capanne

## Anno per anno
| anno | persone | famiglie | nati | morti (fame, freddo) | mietuto kg | trebbiato kg | legna kg | fieno max kg | fieno mangiato kg | adulti al lavoro | cibo per giorni |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 236 | 43 | 12 | 10 (0, 0) | 55828 | 55828 | 138200 | 10308 | 9636 | 52% | 102 |
| 2 | 246 | 45 | 16 | 13 (0, 0) | 50208 | 50208 | 2400 | 10308 | 9628 | 42% | 0 |
| 3 | 213 | 46 | 6 | 43 (24, 8) | 56314 | 56314 | 7200 | 10308 | 9618 | 45% | 32 |

Greggi: pecora 120→57, capra 55→61, maiale 40→77, bue 8→4, asino 5→5, cavallo 2→1. Edifici finiti: 40→50, in cantiere 0.

## Si rompe
- niente: nessun errore, salva/carica identico a ogni fine anno

## Problemi (in ordine di gravità)
- 24 morti di fame in 3 anni
- 8 morti di freddo in 3 anni
- 192 capi delle greggi morti di fame
- pecora: da 120 a 57 capi
- bue: da 8 a 4 capi
- cavallo: da 2 a 1 capi

## Non succede mai
- nessun animale da lavoro assegnato (il giocatore prudente non li assegna: va fatto a mano)
- nessun fuoco (solo il debbio accende fuochi; i focolari delle capanne non esistono ancora)

## C'è ma non ha effetto
- usura degli edifici: la funzione esiste ma il mondo non la chiama mai (le capanne non invecchiano)
- botteghe dei mestieri: si possono costruire, ma l'economia non ha posti di mestiere (non producono)
- fauna selvatica (caccia, danni ai campi, lupi veri) e vigne/oliveti: nel codice ma non agganciati al mondo
- prodotti delle greggi (latte, lana, carne): contati, ma non entrano nella dieta né nei magazzini
