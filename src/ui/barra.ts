// Pulsanti laterali (DECISO utente 2026-12-13, Soldati tolto e Persone → Magazzini il 2026-12-15): Guarda, Costruisci, Magazzini.
// Costruisci apre i gruppi Acqua / Terra / Lavoro (campi e bosco sulla mappa) / Strade; ogni gruppo apre i suoi attrezzi.
// Le strade non esistono ancora nella simulazione: il pulsante c'è ma è spento ("non ancora").
const ico = (path: string) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${path}</svg>`;
const ICONE = {
  guarda: ico('<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  // pala e martello incrociati
  costruisci: ico('<path d="M5 19 15 9"/><path d="M14 6.5 17.5 3l3.5 3.5L17.5 10z"/><path d="M19 19 9.5 9.5"/><path d="M6 4l4 4-2.5 2.5-4-4z"/>'),
  soldati: ico('<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M12 7v10"/>'),
  persone: ico('<path d="M3 10l9-6 9 6"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/>'), // magazzini: granaio
  acqua: ico('<path d="M12 3c3.5 4.5 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 2.5-6.5 6-11z"/>'),
  terra: ico('<path d="M3 20h18"/><path d="M5 20c1.5-4 4-6 7-6s5.5 2 7 6"/><path d="M14 4l4 4"/><path d="M16 6l-6 6"/>'),
  // spiga: campi e taglio del bosco
  lavoro: ico('<path d="M12 21V8"/><path d="M12 8c-2.5 0-4-1.8-4-4 2.5 0 4 1.8 4 4z"/><path d="M12 8c2.5 0 4-1.8 4-4-2.5 0-4 1.8-4 4z"/><path d="M12 13c-2.5 0-4-1.8-4-4 2.5 0 4 1.8 4 4z"/><path d="M12 13c2.5 0 4-1.8 4-4-2.5 0-4 1.8-4 4z"/><path d="M12 18c-2.5 0-4-1.8-4-4 2.5 0 4 1.8 4 4z"/><path d="M12 18c2.5 0 4-1.8 4-4-2.5 0-4 1.8-4 4z"/>'),
  // capanna: edifici
  edifici: ico('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
  strade: ico('<path d="M8 21 10 3"/><path d="M16 21 14 3"/><path d="M12 6v2M12 11v2M12 16v2"/>'),
};

export type Attrezzo =
  | { mode: "guarda" | "scava" | "alza" | "fossato" | "botola" | "rivesti" | "edifici" | "ponte" | "chiatta" }
  | { mode: "opere"; tipo: "argine" | "palizzata" | "muro" | "paratoia" | "diga" }
  | { mode: "lavoro"; tipo: "farro" | "fave" | "bosco" | "disbosca" | "debbio" | "case" | "fieno" | "vite" | "olivo" };

const GRUPPI: Record<"acqua" | "terra" | "lavoro" | "edifici" | "strade", { nome: string; voci: { nome: string; a: Attrezzo | null }[] }> = {
  acqua: { nome: "Acqua", voci: [
    { nome: "Fossato", a: { mode: "fossato" } }, { nome: "Argine", a: { mode: "opere", tipo: "argine" } },
    { nome: "Palizzata", a: { mode: "opere", tipo: "palizzata" } }, { nome: "Muro", a: { mode: "opere", tipo: "muro" } },
    { nome: "Diga", a: { mode: "opere", tipo: "diga" } }, { nome: "Paratoia", a: { mode: "opere", tipo: "paratoia" } },
    { nome: "Botola", a: { mode: "botola" } }, { nome: "Vasca d'argilla", a: { mode: "rivesti" } },
  ] },
  terra: { nome: "Terra", voci: [{ nome: "Scava", a: { mode: "scava" } }, { nome: "Riempi", a: { mode: "alza" } }] },
  lavoro: { nome: "Lavoro", voci: [
    { nome: "Campo di farro", a: { mode: "lavoro", tipo: "farro" } }, { nome: "Campo di fave", a: { mode: "lavoro", tipo: "fave" } },
    { nome: "Taglio del bosco", a: { mode: "lavoro", tipo: "bosco" } }, { nome: "Disbosca, porta la legna", a: { mode: "lavoro", tipo: "disbosca" } },
    { nome: "Debbio, brucia sul posto", a: { mode: "lavoro", tipo: "debbio" } },
    { nome: "Prato da fieno", a: { mode: "lavoro", tipo: "fieno" } },
    { nome: "Vigna", a: { mode: "lavoro", tipo: "vite" } }, { nome: "Oliveto", a: { mode: "lavoro", tipo: "olivo" } },
  ] },
  edifici: { nome: "Edifici", voci: [{ nome: "Zona per abitazioni", a: { mode: "lavoro", tipo: "case" } }, { nome: "Capanne, granai, legnaia, aia", a: { mode: "edifici" } }] },
  strade: { nome: "Strade", voci: [{ nome: "Strada", a: null }, { nome: "Ponte", a: { mode: "ponte" } }, { nome: "Barca", a: { mode: "chiatta" } }] },
};

export function creaBarra(scegli: (a: Attrezzo) => void, persone: () => void) {
  const rail = document.getElementById("rail")!, r2 = document.getElementById("rail2")!, r3 = document.getElementById("rail3")!;
  let gruppo: keyof typeof GRUPPI | null = null;
  let attivo = "guarda";
  const NOME = { guarda: "Guarda", costruisci: "Costruisci", persone: "Magazzini" };
  rail.innerHTML = (["guarda", "costruisci", "persone"] as const)
    .map((k) => `<button data-k="${k}" aria-label="${NOME[k]}" title="${NOME[k]}">${ICONE[k]}<span>${NOME[k]}</span></button>`).join("");
  r2.innerHTML = (["acqua", "terra", "lavoro", "edifici", "strade"] as const)
    .map((k) => `<button data-g="${k}" aria-label="${GRUPPI[k].nome}">${ICONE[k]}<span>${GRUPPI[k].nome}</span></button>`).join("");

  const chiudi = () => { r2.hidden = true; r3.hidden = true; gruppo = null; segna(); };
  const segna = () => {
    for (const b of rail.querySelectorAll<HTMLButtonElement>("button")) {
      const k = b.dataset.k!;
      const on = k === "costruisci" ? !r2.hidden || attivo !== "guarda" : k === attivo && r2.hidden; // una sola scelta accesa
      b.setAttribute("aria-pressed", String(on));
    }
    for (const b of r2.querySelectorAll<HTMLButtonElement>("button")) b.setAttribute("aria-pressed", String(b.dataset.g === gruppo));
  };
  const apriGruppo = (g: keyof typeof GRUPPI) => {
    gruppo = g; r3.hidden = false;
    r3.innerHTML = `<div class="rtit">${GRUPPI[g].nome}</div>` + GRUPPI[g].voci.map((v, i) => v.a
      ? `<button data-i="${i}" aria-pressed="${String(chiave(v.a) === attivo)}">${v.nome}</button>`
      : `<button disabled title="Non ancora: le strade arriveranno più avanti">${v.nome}<small>non ancora</small></button>`).join("");
    segna();
  };
  const chiave = (a: Attrezzo) => a.mode === "opere" ? `opere:${a.tipo}` : a.mode === "lavoro" ? `lavoro:${a.tipo}` : a.mode;
  const usa = (a: Attrezzo) => { attivo = chiave(a); scegli(a); chiudi(); };

  rail.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button"); if (!b) return;
    const k = b.dataset.k;
    if (k === "guarda") usa({ mode: "guarda" });
    else if (k === "persone") persone();
    else if (k === "costruisci") { if (r2.hidden) { r2.hidden = false; segna(); } else chiudi(); }
  });
  r2.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button"); if (!b) return;
    const g = b.dataset.g as keyof typeof GRUPPI;
    if (gruppo === g) { r3.hidden = true; gruppo = null; segna(); } else apriGruppo(g);
  });
  r3.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button"); if (!b || b.disabled || !gruppo) return;
    const v = GRUPPI[gruppo].voci[Number(b.dataset.i)];
    if (v?.a) usa(v.a);
  });
  segna();
  return { /** la modalità è cambiata da altrove (es. il tipo di opera nella barra) */ attivo(a: Attrezzo) { attivo = chiave(a); segna(); } };
}
