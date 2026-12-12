// Salvataggio a delta: il terreno di base è un file fisso, il salvataggio contiene
// solo le celle diverse dalla base più lo stato del nucleo. Ogni file ha un numero di versione.
import { Grid } from "./base";
import { EraData } from "./era";
import { fnv1a, hex } from "./hash";
import { AcqueData } from "./water";
import { Command, EventoRegistro, World } from "./world";

export const FORMATO = "roma-salvataggio";
export const VERSIONE = 3; // 2: acqua in mm (fase 1); 3: passo d'acqua diviso in giri (versione 6 della pagina)

/** Sequenze di celle cambiate: [inizio, v1, v2, ...] con valori assoluti. */
type Runs = number[][];

export interface SaveFile {
  formato: typeof FORMATO;
  versione: number;
  base: { id: string; impronta: string };
  era: string;
  seme: number;
  tick: number;
  rng: number;
  delta: { quota: Runs; acqua: Runs; suolo: Runs; vegetazione: Runs };
  comandiInSospeso: Command[];
  canali: import("./water").Canale[];
  /** riquadri d'acqua da calcolare al prossimo passo: senza, il ricaricamento non darebbe lo stesso risultato */
  acquaAttiva: number[];
  /** riquadri da ricalcolare al prossimo giro del passo in corso */
  acquaGiro: number[];
  registro: EventoRegistro[];
  improntaStato: string;
}

export function baseFingerprint(g: Grid): string {
  return hex(fnv1a([g.height, g.water, g.soil, g.veg]));
}

function diffRuns(base: ArrayLike<number>, cur: ArrayLike<number>): Runs {
  const runs: Runs = [];
  let run: number[] | null = null;
  for (let i = 0; i < cur.length; i++) {
    if (cur[i] !== base[i]) {
      if (!run) { run = [i]; runs.push(run); }
      run.push(cur[i]);
    } else run = null;
  }
  return runs;
}

function applyRuns(target: { [i: number]: number; length: number }, runs: Runs): void {
  for (const r of runs) {
    const start = r[0];
    if (!Number.isInteger(start) || start < 0 || start + r.length - 1 > target.length) throw new Error("Delta fuori dalla griglia");
    for (let k = 1; k < r.length; k++) target[start + k - 1] = r[k];
  }
}

export function saveWorld(w: World, baseId: string): SaveFile {
  return {
    formato: FORMATO,
    versione: VERSIONE,
    base: { id: baseId, impronta: baseFingerprint(w.base) },
    era: w.era.id,
    seme: w.seed,
    tick: w.tick,
    rng: w.rng.state,
    delta: {
      quota: diffRuns(w.base.height, w.height),
      acqua: diffRuns(w.base.water, w.water),
      suolo: diffRuns(w.base.soil, w.soil),
      vegetazione: diffRuns(w.base.veg, w.veg),
    },
    comandiInSospeso: w.pendingCommands().map((c) => ({ ...c })),
    canali: w.waterSim.canali.map((c) => ({ ...c, a: [...c.a] as [number, number], b: [...c.b] as [number, number] })),
    acquaAttiva: w.waterSim.activeList(),
    acquaGiro: w.waterSim.subList(),
    registro: w.registro.map((e) => ({ ...e })),
    improntaStato: w.stateHash(),
  };
}

/** Porta un salvataggio di versione precedente a quella attuale. */
export function migrate(raw: unknown): SaveFile {
  const o = raw as Partial<SaveFile> | null;
  if (!o || o.formato !== FORMATO) throw new Error("Non è un salvataggio di Roma");
  if (typeof o.versione !== "number") throw new Error("Salvataggio senza versione");
  if (o.versione > VERSIONE) throw new Error(`Salvataggio di una versione più recente (${o.versione})`);
  // versione 1 (fase 0): acqua in cm, senza flussi. Non si converte: la fase 1 ha cambiato
  // anche il terreno di base (soglia del Velabro), quindi l'impronta non coinciderebbe comunque.
  if (o.versione < 2) throw new Error("Salvataggio della fase 0: non compatibile con l'acqua della fase 1");
  if (o.versione < 3) throw new Error("Salvataggio delle versioni 4-5 della pagina: l'acqua ora si calcola a giri, non si può continuare");
  return o as SaveFile;
}

export function loadWorld(raw: unknown, base: Grid, era: EraData, baseId: string, acque?: AcqueData): World {
  const s = migrate(raw);
  if (s.base.id !== baseId || s.base.impronta !== baseFingerprint(base)) {
    throw new Error("Il salvataggio è stato fatto su un terreno di base diverso");
  }
  if (s.era !== era.id) throw new Error(`Era del salvataggio non disponibile: ${s.era}`);
  const w = new World(base, era, s.seme, acque);
  applyRuns(w.height, s.delta.quota);
  applyRuns(w.water, s.delta.acqua);
  applyRuns(w.soil, s.delta.suolo);
  applyRuns(w.veg, s.delta.vegetazione);
  w.tick = s.tick;
  w.rng.state = s.rng >>> 0;
  for (const c of s.comandiInSospeso) w.enqueue(c);
  w.registro.push(...s.registro);
  w.waterSim.canali.push(...(s.canali ?? []));
  w.afterLoad(s.acquaAttiva, s.acquaGiro);
  const got = w.stateHash();
  if (got !== s.improntaStato) throw new Error(`Salvataggio danneggiato: impronta ${got} invece di ${s.improntaStato}`);
  return w;
}
