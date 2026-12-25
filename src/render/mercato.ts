// Il mercato comune: banchi coperti che seguono il terreno e la merce che in questo momento c'è davvero (EdificioInfo.mercato, dal nucleo).
// Ogni banco è di una merce, con tanti pezzi quanta ne è arrivata. Nessuna regola qui: scambi e trasporto stanno in src/core/mercato.ts.
import * as THREE from "three";
import type { EdificioInfo } from "../core/edifici_mondo";
import { impronta, type EdificiDati, type Rotazione } from "../core/edifici";
import datiEdifici from "../../data/edifici/eta_regia.json";
import type { EdificiRenderer, EdificioDisegno } from "./edifici";
import type { PoderiRenderer } from "./poderi";
import { BANCHI, fondi, merceModello, mercatoModello, pezziSulBanco, type Modello } from "./poderi_geo";
import { telefono } from "./scena";
import type { TerrainRenderer } from "./terrain";

const DATI = datiEdifici as unknown as EdificiDati;
const VICINO = telefono ? 70 : 110, MERCE_MAX = telefono ? 110 : 180, LONTANO = 500;
type Piazza = { gruppo: THREE.Group; vicino: THREE.Group; lontano: THREE.Mesh; merce: THREE.Group; chiave: string; chiaveMerce: string };

export class MercatoRenderer {
  readonly group = new THREE.Group();
  private piazze = new Map<number, Piazza>();
  constructor(private terrain: TerrainRenderer, private poderi: PoderiRenderer) { this.group.name = "mercato"; }

  private banchi(tipo: string): boolean { return !!DATI.edifici[tipo]?.funzione.banchi; }
  /** edifici.ts salta il modello: lo disegna questa classe (di edifici.ts restano mucchi del cantiere, icona e anteprima) */
  prende(e: EdificioDisegno): boolean { return this.banchi(e.tipo); }
  /** modello per l'anteprima di posa e icona del pannello */
  registra(ed: EdificiRenderer) {
    for (const tipo of Object.keys(DATI.edifici)) if (this.banchi(tipo))
      ed.aggiungi(tipo, [{ geometry: this.poderi.geometria(fondi(mercatoModello(0.2))), material: this.poderi.materiale("tinta") }], icona());
  }

  imposta(lista: EdificioInfo[]) {
    const vivi = new Set<number>(), T = this.terrain;
    for (const e of lista) {
      if (!this.banchi(e.tipo)) continue;
      vivi.add(e.id);
      const im = impronta(DATI.edifici[e.tipo], e.x, e.y, (e.rot & 3) as Rotazione), [cx, cz] = T.toScene(im.x0 + (im.w - 1) / 2, im.y0 + (im.h - 1) / 2);
      const y = T.heightAt(cx, cz), a = (-(e.rot & 3) * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
      const quota = (x: number, z: number) => T.heightAt(cx + x * c + z * s, cz - x * s + z * c) - y;
      // in cantiere compaiono i pali, poi le tettoie, poi i piani (le fasi di taglio e spianamento vengono prima)
      const nFasi = DATI.edifici[e.tipo].fasi.length, avanzamento = e.cant ? Math.max(0, Math.min(3, e.cant.fase - (e.cant.nFasi - nFasi))) : 3;
      const angoli = [T.cell(im.x0, im.y0).h, T.cell(im.x0 + im.w - 1, im.y0).h, T.cell(im.x0, im.y0 + im.h - 1).h, T.cell(im.x0 + im.w - 1, im.y0 + im.h - 1).h, T.cell(e.x, e.y).h];
      const chiave = `${e.x},${e.y},${e.rot}:${avanzamento}:${angoli}`;
      let p = this.piazze.get(e.id);
      if (!p || p.chiave !== chiave) {
        if (p) this.butta(e.id, p);
        const gruppo = new THREE.Group(), vicino = avanzamento ? this.pezzi(mercatoModello(telefono ? 0.5 : 0.8, avanzamento, quota)) : new THREE.Group(), merce = new THREE.Group();
        const lontano = new THREE.Mesh(this.poderi.geometria(fondi(avanzamento ? mercatoModello(0.2, avanzamento, quota) : {})), this.poderi.materiale("tinta"));
        lontano.castShadow = true; lontano.receiveShadow = true;
        gruppo.position.set(cx, y, cz); gruppo.rotation.y = a; gruppo.add(vicino, lontano, merce); this.group.add(gruppo);
        this.piazze.set(e.id, p = { gruppo, vicino, lontano, merce, chiave, chiaveMerce: "" });
      }
      // la merce si rifà solo quando cambia il numero di pezzi da vedere
      const voci = (e.mercato?.banchi ?? []).slice(0, BANCHI.length), chiaveMerce = voci.map((b) => `${b.merce}${pezziSulBanco(b.merce, b.q)}`).join();
      if (chiaveMerce !== p.chiaveMerce) {
        p.chiaveMerce = chiaveMerce; this.svuota(p.merce); const tutto: Modello = {};
        voci.forEach((b, i) => { for (const [nome, q] of Object.entries(merceModello(i, b.merce, b.q, quota))) { const t = (tutto[nome] ??= { p: [], n: [], u: [], c: [], i: [] }), n = t.p.length / 3; for (const k of ["p", "n", "u", "c"] as const) for (const x of q[k]) t[k].push(x); for (const x of q.i) t.i.push(x + n); } });
        for (const m of [...this.pezzi(tutto).children]) p.merce.add(m);
      }
    }
    for (const [id, p] of [...this.piazze]) if (!vivi.has(id)) this.butta(id, p);
  }

  update(camera: THREE.Camera) {
    for (const p of this.piazze.values()) {
      const d = camera.position.distanceTo(p.gruppo.position);
      p.gruppo.visible = d < LONTANO; p.vicino.visible = d < VICINO; p.lontano.visible = d >= VICINO; p.merce.visible = d < MERCE_MAX;
    }
  }

  private pezzi(m: Modello): THREE.Group {
    const g = new THREE.Group();
    for (const [nome, p] of Object.entries(m)) { if (!p.i.length) continue; const me = new THREE.Mesh(this.poderi.geometria(p), this.poderi.materiale(nome)); me.castShadow = true; me.receiveShadow = true; g.add(me); }
    return g;
  }
  private svuota(g: THREE.Object3D) { g.traverse((m) => (m as THREE.Mesh).geometry?.dispose()); g.clear(); }
  private butta(id: number, p: Piazza) { this.group.remove(p.gruppo); this.svuota(p.gruppo); this.piazze.delete(id); }
}

/** icona disegnata: un banco con la tettoia */
function icona(): string {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d")!;
  g.fillStyle = "#6b4a2b"; for (const x of [10, 49]) g.fillRect(x, 22, 5, 36);
  g.fillStyle = "#8a6238"; g.fillRect(8, 40, 48, 6);
  g.fillStyle = "#d8b25e"; g.beginPath(); g.moveTo(14, 8); g.lineTo(50, 8); g.lineTo(60, 26); g.lineTo(4, 26); g.closePath(); g.fill();
  g.strokeStyle = "#a37f38"; g.lineWidth = 2; for (let x = 8; x < 60; x += 6) { g.beginPath(); g.moveTo(32 + (x - 32) * 0.65, 9); g.lineTo(x, 26); g.stroke(); }
  for (const [x, k] of [[20, "#b5432e"], [32, "#7f9a3f"], [44, "#c9713a"]] as const) { g.fillStyle = k; g.beginPath(); g.arc(x, 36, 5, 0, 7); g.fill(); }
  return c.toDataURL("image/png");
}
