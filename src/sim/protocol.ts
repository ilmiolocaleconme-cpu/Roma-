// Messaggi tra interfaccia (thread principale) e nucleo (Web Worker).
export type ToWorker =
  | { t: "init"; base: ArrayBuffer; seed: number }
  | { t: "cmd"; kind: "scava" | "alza"; x: number; y: number; raggio: number; cm: number }
  | { t: "pause"; paused: boolean }
  | { t: "save" }
  | { t: "load"; json: string }
  | { t: "hash" };

export interface FullState {
  size: number; cellCm: number;
  height: Int32Array; water: Uint16Array; soil: Uint8Array; veg: Uint8Array;
}

export type FromWorker =
  | ({ t: "ready" | "loaded" } & FullState)
  | { t: "patch"; x0: number; y0: number; w: number; h: number; height: Int32Array; water: Uint16Array; veg: Uint8Array }
  | { t: "status"; tick: number; anno: number; giorno: number; stepMs: number; memBytes: number; paused: boolean }
  | { t: "saved"; json: string; bytes: number }
  | { t: "hash"; hash: string; tick: number }
  | { t: "error"; msg: string };
