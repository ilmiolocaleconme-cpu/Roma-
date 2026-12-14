// Messaggi tra interfaccia (thread principale) e nucleo (Web Worker).
export type ToWorker =
  | { t: "init"; base: ArrayBuffer; seed: number }
  | { t: "cmd"; kind: "scava" | "alza"; x: number; y: number; raggio: number; cm: number }
  | { t: "pause"; paused: boolean }
  | { t: "save" }
  | { t: "load"; json: string }
  | { t: "hash" }
  | { t: "crowd"; count: number }
  | { t: "crowdGo"; x: number; z: number }
  | { t: "fossato"; punti: [number, number][]; larghezzaCm: number; profonditaCm: number; fondoInizioCm?: number; fondoFineCm?: number }
  | { t: "speed"; x: number }
  | { t: "opera"; punti: [number, number][]; tipo: "argine" | "palizzata" | "muro" | "paratoia" | "diga" | "chiavica"; altezzaCm: number; cimaCm?: number; boccaCm?: number }
  | { t: "paratoia"; x: number; y: number }
  | { t: "lavoro"; op: import("../core/world").ComandoLavoro };

/** Riassunto dell'economia per il pannello Persone (solo lettura: l'interfaccia non simula nulla). */
export interface EconomiaInfo {
  passo: number; giorniPasso: number;
  popolazione: number; famiglie: number; adulti: number; occupati: number;
  uomini: number; donne: number; anziani: number; bambini: number;
  scorte: { farro: number; fave: number; legna: number }; granaio: { farro: number; fave: number; legna: number };
  giorniDiCibo: number; // a questo ritmo di consumo
  posti: { id: number; tipo: "campo" | "bosco"; coltura?: string; ettari: number; voluti: number; priorita: number; aratoHa: number; seminatoHa: number; sarchiatoHa: number; raccoltoHa: number; covoniKg: number;
    /** metri dal villaggio, zona disegnata sulla mappa (vertici in celle), parte del lavoro che resta dopo il cammino (0..1) */
    distanzaM: number; zona?: [number, number][]; resa: number;
    /** solo bosco: disboscamento, e legna ancora in piedi nella zona (kg; null = bosco infinito) */
    disbosca: boolean; debbio: boolean; legnaRestaKg: number | null }[];
  /** incendi: celle da 10 m che bruciano ora, ettari bruciati fuori dalle zone di debbio dall'inizio */
  fuoco: { accese: number; fuoriZonaHa: number } | null;
  ultimo: null | { copertura: number; freddo: boolean; nati: number; morti: number; mortiFame: number; mortiFreddo: number;
    seminatoHa: number; raccoltoKg: number; persoHa: number; legnaKg: number; sementeMancante: boolean;
    aratoHa: number; sarchiatoHa: number; trebbiatoKg: number; persoCovoniKg: number; perditeKg: number; fuoriCapienzaKg: number; camminoGiorni: number; boscoVuoto: number };
}

/** Stato del bosco per la grafica (thread grafica: AlberiRenderer.imposta). Mandato all'avvio, dopo ogni giornata di lavoro e a fine mese. */
export interface StatoBosco {
  nx: number; ny: number; cellaM: number; specieIds: string[];
  specie: Uint8Array; conta: Uint8Array[]; ceppi: Uint8Array;
  piantati: { xCm: number; yCm: number; specie: number; fase: string }[];
}

export interface FullState {
  size: number; cellCm: number;
  height: Int32Array; water: Uint16Array; soil: Uint8Array; veg: Uint8Array; opera: Uint8Array;
}

export type FromWorker =
  | ({ t: "ready" | "loaded" } & FullState)
  | { t: "patch"; x0: number; y0: number; w: number; h: number; height: Int32Array; water: Uint16Array; veg: Uint8Array; opera: Uint8Array }
  | { t: "water"; x0: number; y0: number; w: number; h: number; water: Uint16Array }
  | { t: "status"; tick: number; anno: number; giorno: number; stepMs: number; memBytes: number; paused: boolean;
      acquaMs: number; acquaMax: number; zone: number; tratti: number; tevereCm: number; speed: number; foro: { ora: number; inizio: number }; acquaPersaM3: number;
      economia: EconomiaInfo | null }
  | { t: "bosco"; stato: StatoBosco }
  | { t: "saved"; json: string; bytes: number }
  | { t: "hash"; hash: string; tick: number }
  | { t: "error"; msg: string }
  | { t: "agents"; data: Float32Array; count: number }
  | { t: "crowdInfo"; count: number; buildMs: number; tris: number; tiles: number; stepMs: number; loading?: boolean };
