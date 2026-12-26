// Caricamento iniziale: la partita si scopre quando tutto è pronto, non mentre il telefono sta ancora preparando.
// Richiesta utente 2026-12-25: all'inizio si vedevano da 1 a 9 fps, perché modelli, boschi e percorsi si preparavano a
// gioco già aperto. Qui c'è solo l'elenco delle tappe e la barra; chi fa il lavoro è main.ts.
const TAPPE = {
  terreno: ["Carico il terreno del Palatino", 10], territorio: ["Carico il territorio fino al mare", 10], edifici: ["Preparo capanne e granai", 10],
  alberi: ["Preparo boschi e canneti", 16], animali: ["Preparo greggi e selvaggina", 12], persone: ["Preparo gli abitanti", 8],
  percorsi: ["Traccio i percorsi degli abitanti", 8], mappa: ["Disegno la mappa lontana", 12], scena: ["Ultimi ritocchi", 14],
} as const;
export type Tappa = keyof typeof TAPPE;
const NOMI = Object.keys(TAPPE) as Tappa[];
/** ms: dopo questo tempo si gioca comunque, anche se una tappa non ha risposto */
const PAZIENZA = 60000;

export function creaAvvio(schermo: HTMLElement, testo: HTMLElement, barra: HTMLElement) {
  const quanto = Object.fromEntries(NOMI.map((n) => [n, 0])) as Record<Tappa, number>;
  const inizio = performance.now(); let aperto = false, errore = false, mostrato = 0;
  const mostra = () => {
    if (errore) return;
    const p = NOMI.reduce((s, n) => s + TAPPE[n][1] * quanto[n], 0); mostrato = Math.max(mostrato, p);
    barra.style.width = `${mostrato.toFixed(1)}%`; schermo.style.setProperty("--q", (mostrato / 100).toFixed(3)); // il gesso riempie le lettere
    testo.textContent = `${TAPPE[NOMI.find((n) => quanto[n] < 1) ?? "scena"][0]}, ${Math.round(mostrato)}%`;
  };
  return {
    get attivo() { return !aperto; },
    /** q = quanto è fatto, 0..1 (1 = finita, anche se è fallita: si gioca senza) */
    segna(n: Tappa, q = 1) { if (q > quanto[n]) { quanto[n] = Math.min(1, q); mostra(); } },
    fatta: (n: Tappa) => quanto[n] >= 1,
    /** pronto tutto quello che precede l'ultima tappa */
    get pronto() { return NOMI.every((n) => n === "scena" || quanto[n] >= 1); },
    get scaduto() { return performance.now() - inizio > PAZIENZA; },
    errore(t: string) { errore = true; testo.textContent = t; },
    apri() { if (aperto) return; aperto = true; barra.style.width = "100%"; schermo.style.setProperty("--q", "1"); schermo.classList.add("via"); window.setTimeout(() => (schermo.style.display = "none"), 700); },
  };
}
