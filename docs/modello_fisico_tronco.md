# Modello fisico del tronco: stato e lacune

Stato: progettazione. Nessun coefficiente è stato inventato: ogni parametro è marcato come
**documentato** (valore noto dal progetto o dalla fisica), **da testare** (serve una misura in
questo progetto) oppure **ignoto** (non c'è né dato né fonte verificata).

## 1. Cosa il codice fa oggi
- `posaTronco` verifica la geometria: distanza e penetrazione dalla superficie, due contatti
  per lato, centro di massa dentro l'involucro dei contatti (controllo statico).
- Non modella né scivolamento, né rotolamento, né attrito tra tronchi, né carichi trasmessi
  dagli strati superiori a quelli inferiori.

## 2. Avvertenza sul piano inclinato
La formula `tan θ = μ` (scivolamento su piano liscio con attrito μ) **non è un modello di
catasta**. Valgono solo per un singolo tronco su una superficie uniforme. Non tiene conto di:
distribuzione dei contatti, interlocking tra tronchi, carico normale ripartito, rotolamento,
cedimento del terreno. Usarla come criterio di stabilità della catasta sarebbe un errore.

## 3. Modello proposto (equazioni, senza valori)
Per ogni tronco *i* con massa *m*, raggio *R*, lunghezza *L*:
- equilibrio di forze lungo il piano: `m g sin θ − F_t = m a`, con `F_t ≤ μ_s N` (statico);
- equilibrio dei momenti e rotolamento senza strisciamento: `F_t R = I α` (con `I = ½ m R²` per cilindro pieno);
- resistenza al rotolamento: `M_r = c_r N`, `c_r` da misurare;
- contatto tronco–tronco: forza normale ripartita sui punti di contatto; l'attrito è limitato da `μ_tt N_tt`;
- stabilità della catasta: sistema di equazioni di equilibrio per tutti i tronchi a contatto, risolto
  con i contatti reali (non con un piano medio).

## 4. Tabella dei parametri

| Parametro | Stato | Fonte / nota |
|---|---|---|
| g = 9,81 m/s² | documentato | costante fisica |
| R = 0,14 m, L = 3,2 m | documentato | valori del progetto (`posaTronco`, `disposizione`) |
| Densità del legno | ignoto | dipende da specie e umidità; non c'è un dato del progetto |
| Massa del tronco | ignoto | da densità × volume; dipende dal punto precedente |
| μ_s legno–legno | da testare | in letteratura intervalli ampi, dipende da corteccia e umidità; non verificato qui |
| μ_k legno–legno | da testare | come sopra, di solito minore di μ_s |
| μ legno–terreno (suolo naturale) | ignoto | dipende da tipo di suolo, umidità; i dati del terreno non lo contengono |
| μ legno–piano di cantiere | ignoto | non misurato |
| c_r (rotolamento) | da testare | nessun dato; dipende dalla deformabilità del contatto |
| Soglia di pendenza "ammessa" | ignoto | non va fissata senza prove: il criterio va derivato dalla simulazione |
| Pendenza del terreno | documentato | dal terreno v4 (10 m, esportato in `disposizione`) |

## 5. Test necessari prima di implementare
1. Tronco singolo su rampa di pendenza variabile: misura dell'angolo di scivolamento e di rotolamento.
2. Due tronchi sovrapposti: misura dell'attrito tronco–tronco.
3. Catasta a due strati: prova di caduta togliendo un tronco di base.
4. Ciascun test va ripetuto con il legno reale del progetto, non con valori di letteratura.

## 6. Limiti dichiarati
- Il modello proposto non è stato implementato né verificato.
- I valori "da testare" non sono stati misurati: nessuna soglia del codice dipende da essi.
