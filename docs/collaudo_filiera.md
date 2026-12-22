# Collaudo automatico: 4 anni, seme 1

Partita con tutto acceso (case, campi, greggi con pastori, edifici, cantieri). Mosse del giocatore all'inizio:
- taglio del bosco 60×60 m, 15 persone
- aia a 59 m dal villaggio
- granaio_pali a 60 m dal villaggio
- legnaia a 60 m dal villaggio
- fienile a 60 m dal villaggio
- prato da fieno sul pascolo delle pecore (6.8 ha)
- vigna di 0.12 ha, 10 persone
- zona per abitazioni con 6 capanne
- fucina a 71 m dal villaggio
- bottega_carpentiere a 59 m dal villaggio
- fornace a 72 m dal villaggio
- conceria a 193 m dal villaggio
- tintoria a 132 m dal villaggio
- 3 carbonai

## Anno per anno
| anno | persone | famiglie | nati | morti (fame, freddo) | mietuto kg | trebbiato kg | legna kg | fieno max kg | fieno mangiato kg | adulti al lavoro | cibo per giorni |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 231 | 43 | 12 | 11 (0, 0) | 55581 | 55581 | 135500 | 10308 | 9636 | 57% | 108 |
| 2 | 239 | 44 | 16 | 11 (0, 0) | 47043 | 47043 | 1500 | 10308 | 9627 | 48% | 0 |
| 3 | 212 | 44 | 8 | 35 (21, 10) | 55765 | 55765 | 2400 | 10309 | 9614 | 51% | 45 |
| 4 | 201 | 44 | 12 | 23 (5, 7) | 55936 | 55936 | 3600 | 10308 | 9621 | 55% | 61 |

Capanne: stato medio 68% · bruciate 6 · riparate 0 · edifici crollati 0.

Greggi: pecora 120→58, capra 55→64, maiale 40→74, bue 8→6, asino 5→5, cavallo 2→1. Edifici finiti: 40→55, in cantiere 0.

## Filiera
Prodotto: raccoglitore.argilla 3688, raccoglitore.pietra 3000, raccoglitore.canne 882, carbonaio.carbone 282, fabbro.riparazione 125, lavoroDiCasa.filare 297, carpentiere.carro 1, raccoglitore.corteccia 716, conciatore.cuoioBovino 62, conciatore.cuoioOvino 204, raccoglitore.robbia 41, raccoglitore.guado 118, lavoroDiCasa.tessere 297, lavoroDiCasa.vasiImpasto 413, lavoroDiCasa.cesti 550, conciatore.calzari 211, conciatore.otri 72, lavoroDiCasa.formaggio 496, tintore.rosso 27, tintore.blu 9, vasaio.vasiTornio 238.

Attrezzi: zappa 91 (stato 100%), falce 91 (stato 100%), ascia 23 (stato 90%), vomere 3 (stato 100%). In uso: Vesti 90%, Calzari 100%, Vasi e otri 84%, Cesti e stuoie 100%.

## Si rompe
- niente: nessun errore, salva/carica identico a ogni fine anno

## Problemi (in ordine di gravità)
- 26 morti di fame in 4 anni
- 17 morti di freddo in 4 anni
- 251 capi delle greggi morti di fame
- pecora: da 120 a 58 capi
- cavallo: da 2 a 1 capi

## Non succede mai
- nessun animale da lavoro assegnato (il giocatore prudente non li assegna: va fatto a mano)
- nessuna capanna riparata (si ripara sotto lo stato 0,6: con usura 8%/anno arriva dopo ~5 anni)

## C'è ma non ha effetto
- usura: solo le capanne si riparano; granai, legnaie, aie e fienili invecchiano senza che nessuno li ripari (manca un lavoro di manutenzione)
- fauna selvatica (caccia, danni ai campi, lupi veri): nel codice ma non agganciata al mondo
- vigne: uva raccolta 0 kg, persa 0 kg, vino in scorta 0 L
- letame, pula, lance e fibule: si producono (o si possono fare) ma non servono ancora a niente; il lino ha la ricetta ma nessun campo
