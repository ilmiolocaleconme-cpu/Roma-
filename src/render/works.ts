// Grafica delle opere: palizzate, muri e paratoie come oggetti 3D (si vedono anche da lontano,
// dove il terreno è semplificato). Gli argini sono terreno colorato. Nessuna regola qui.
import * as THREE from "three";
import type { FullState } from "../sim/protocol";

const OP = { argine: 1, palizzata: 2, muro: 3, chiusa: 4, aperta: 5, diga: 6, bocca: 7, boccaAperta: 8, boccaMuro: 9, boccaMuroAperta: 10, boccaPalo: 11, boccaPaloAperta: 12 };
const oggetto = (o: number) => (o >= OP.palizzata && o <= OP.aperta) || (o >= OP.bocca && o <= OP.boccaPaloAperta); // argini e dighe sono terreno
const isMuro = (o: number) => o === OP.muro || o === OP.boccaMuro || o === OP.boccaMuroAperta;
const isPalo = (o: number) => o === OP.palizzata || o === OP.boccaPalo || o === OP.boccaPaloAperta;

/** numero pseudo-casuale stabile per cella (stessa forma a ogni ricostruzione) */
function hash(i: number, k: number): number {
  let h = (i * 374761393 + k * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Venature del legno disegnate dal codice: righe verticali di toni diversi. */
function woodTexture(): THREE.Texture {
  const c = document.createElement("canvas"); c.width = 32; c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#8a6038"; g.fillRect(0, 0, 32, 128);
  for (let x = 0; x < 32; x++) {
    const v = Math.sin(x * 1.7) * 0.5 + Math.sin(x * 0.45) * 0.5;
    g.fillStyle = `rgba(${v > 0 ? "60,38,20" : "170,125,80"},${(0.15 + Math.abs(v) * 0.35).toFixed(2)})`;
    g.fillRect(x, 0, 1, 128);
  }
  for (let k = 0; k < 6; k++) { // nodi
    const y = (k * 37) % 128, x = (k * 13) % 32;
    g.fillStyle = "rgba(50,30,15,0.55)"; g.beginPath(); g.ellipse(x, y, 2, 4, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Pietra grezza: macchie e piccole fessure, da tingere per ogni blocco. */
function stoneTexture(): THREE.Texture {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#d8d2c6"; g.fillRect(0, 0, 64, 64);
  for (let k = 0; k < 220; k++) {
    const x = hash(k, 1) * 64, y = hash(k, 2) * 64, r = 1 + hash(k, 3) * 3, d = hash(k, 4);
    g.fillStyle = d > 0.5 ? `rgba(255,250,240,${(0.1 + d * 0.2).toFixed(2)})` : `rgba(60,55,45,${(0.08 + d * 0.25).toFixed(2)})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = "rgba(40,36,30,0.35)"; g.lineWidth = 1;
  for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(hash(k, 5) * 64, hash(k, 6) * 64); g.lineTo(hash(k, 7) * 64, hash(k, 8) * 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class WorksRenderer {
  readonly group = new THREE.Group();
  private cells = new Set<number>();
  private meshes: Record<"palo" | "punta" | "traversa" | "pietra" | "paratoia" | "telaio", THREE.InstancedMesh>;
  private dirty = false;

  constructor(private s: FullState, private toScene: (gx: number, gy: number) => [number, number], private cellM: number) {
    const wood = woodTexture(), stone = stoneTexture();
    const mk = (geo: THREE.BufferGeometry, color: number, n: number, map?: THREE.Texture) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, map: map ?? null }), n);
      m.count = 0; m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    const post = new THREE.CylinderGeometry(0.24, 0.3, 1, 7); post.translate(0, 0.5, 0);
    const tip = new THREE.ConeGeometry(0.24, 0.6, 7); tip.translate(0, 0.3, 0);
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    const rail = new THREE.BoxGeometry(1, 0.14, 0.14); // traversa lungo x, scalata in lunghezza
    // pietra grezza: scatola smussata con i vertici un po' spostati (forma irregolare)
    const rock = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2);
    const pa = rock.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pa.count; v++) {
      const x = pa.getX(v), y = pa.getY(v), z = pa.getZ(v);
      const edge = (Math.abs(x) > 0.49 ? 1 : 0) + (Math.abs(y) > 0.49 ? 1 : 0) + (Math.abs(z) > 0.49 ? 1 : 0);
      const k = edge >= 2 ? 0.9 : 1; // spigoli arrotondati
      pa.setXYZ(v, x * k + (hash(v, 9) - 0.5) * 0.08, y * k + (hash(v, 10) - 0.5) * 0.08, z * k + (hash(v, 11) - 0.5) * 0.08);
    }
    rock.computeVertexNormals(); rock.translate(0, 0.5, 0);
    this.meshes = {
      palo: mk(post, 0xffffff, 18000, wood), punta: mk(tip, 0xd9c2a0, 18000, wood), traversa: mk(rail, 0xc8a880, 12000, wood),
      pietra: mk(rock, 0xffffff, 16000, stone), paratoia: mk(box, 0x9a7b5a, 2000, wood), telaio: mk(post, 0x7a5a3a, 4000, wood),
    };
    for (let i = 0; i < s.opera.length; i++) if (oggetto(s.opera[i])) this.cells.add(i);
    this.dirty = true;
  }

  setState(s: FullState) {
    this.s = s; this.cells.clear();
    for (let i = 0; i < s.opera.length; i++) if (oggetto(s.opera[i])) this.cells.add(i);
    this.dirty = true;
  }

  /** Dopo una zona aggiornata: rilegge le celle costruite di quella zona. */
  patch(x0: number, y0: number, w: number, h: number) {
    const S = this.s.size;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = y * S + x;
      if (oggetto(this.s.opera[i])) this.cells.add(i); else this.cells.delete(i);
    }
    this.dirty = true;
  }

  update() {
    if (!this.dirty) return;
    this.dirty = false;
    const S = this.s.size, H = this.s.height, O = this.s.opera;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const n = { palo: 0, punta: 0, traversa: 0, pietra: 0, paratoia: 0, telaio: 0 };
    const col = new THREE.Color();
    const e = new THREE.Euler();
    const put = (k: keyof typeof n, x: number, y: number, z: number, sx: number, sy: number, sz: number, rot?: [number, number, number], tint?: number) => {
      const mesh = this.meshes[k];
      if (n[k] >= mesh.instanceMatrix.count) return;
      q.setFromEuler(e.set(...(rot ?? [0, 0, 0])));
      m4.compose(p.set(x, y, z), q, sc.set(sx, sy, sz));
      if (tint !== undefined) mesh.setColorAt(n[k], col.setHex(tint));
      mesh.setMatrixAt(n[k]++, m4);
    };
    const cm = this.cellM;
    for (const i of [...this.cells].sort((a, b) => a - b)) {
      const gx = i % S, gy = (i / S) | 0;
      // base: il terreno più basso tra i vicini non costruiti (il muro parte da lì)
      let base = Infinity;
      for (const j of [i - 1, i + 1, i - S, i + S]) if (j >= 0 && j < O.length && !oggetto(O[j])) base = Math.min(base, H[j]);
      if (!isFinite(base)) base = H[i] - 100;
      const top = H[i] / 100, bot = Math.min(base / 100, top - 0.3) - 0.2;
      const [x, z] = this.toScene(gx, gy);
      const ht = top - bot;
      switch (O[i]) {
        case OP.palizzata: {
          // tre pali per cella, di altezza e inclinazione un po' diverse, legati da due traverse
          for (let k = 0; k < 3; k++) {
            const ox = (k - 1) * 0.6 + (hash(i, k) - 0.5) * 0.25, oz = (hash(i, k + 3) - 0.5) * 0.5;
            const extra = 1.0 + hash(i, k + 6) * 0.5;
            const tilt: [number, number, number] = [(hash(i, k + 9) - 0.5) * 0.08, 0, (hash(i, k + 12) - 0.5) * 0.08];
            const shade = 0.8 + hash(i, k + 15) * 0.25;
            const tint = new THREE.Color(0.55 * shade, 0.4 * shade, 0.26 * shade).getHex();
            put("palo", x + ox * cm / 2, bot, z + oz * cm / 2, 1, ht + extra, 1, tilt, tint);
            put("punta", x + ox * cm / 2, top + extra, z + oz * cm / 2, 1, 1, 1, tilt, tint);
          }
          // traverse verso i vicini della stessa palizzata (solo verso indici maggiori: niente doppioni)
          for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]] as const) {
            const nx = gx + dx, ny = gy + dy;
            if (nx < 0 || ny < 0 || nx >= S || ny >= S || !isPalo(O[ny * S + nx])) continue;
            const [x2, z2] = this.toScene(nx, ny);
            const len = Math.hypot(x2 - x, z2 - z) + 0.6, ang = Math.atan2(-(z2 - z), x2 - x);
            const top2 = H[ny * S + nx] / 100;
            for (const hgt of [0.3, 0.95]) put("traversa", (x + x2) / 2, (top + top2) / 2 + hgt, (z + z2) / 2, len, 1, 1, [0, ang, 0]);
          }
          break;
        }
        case OP.muro: {
          // due corsi di pietre grezze di misure e toni diversi, giunti sfalsati
          // direzione del muro: verso un vicino dello stesso muro
          let ang = 0, passo = cm;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
            const nx = gx + dx, ny = gy + dy;
            if (nx >= 0 && ny >= 0 && nx < S && ny < S && isMuro(O[ny * S + nx])) { const [x2, z2] = this.toScene(nx, ny); ang = Math.atan2(-(z2 - z), x2 - x); passo = Math.hypot(x2 - x, z2 - z); break; }
          }
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const rows = Math.max(2, Math.round(ht / 0.7));
          const rh = (ht + 0.15) / rows;
          for (let r = 0; r < rows; r++) {
            const split = 0.35 + hash(i, r) * 0.3; // dove cade il giunto nella cella
            for (const [a, b] of [[0, split], [split, 1]] as const) {
              // lungo le diagonali la cella dista 2,8 m dalla successiva: le pietre si allungano per chiudere il muro
              const along = ((a + b) / 2 - 0.5) * passo * ((r & 1) ? 1 : -1), across = (hash(i, r * 7 + 5) - 0.5) * 0.12;
              const w = (b - a) * passo * 1.04;
              const v = hash(i, r * 7 + (a ? 1 : 2));
              const tone = new THREE.Color().setHSL(0.09 + v * 0.04, 0.12 + v * 0.1, 0.5 + (v - 0.5) * 0.18).getHex();
              put("pietra", x + along * ca + across * sa, bot + r * rh, z - along * sa + across * ca, w * 0.97, rh * (0.94 + v * 0.1), cm * (0.8 + v * 0.1), [0, ang + (v - 0.5) * 0.1, 0], tone);
            }
          }
          break;
        }
        case OP.chiusa:
          put("paratoia", x, bot, z, cm, ht, cm * 0.5);
          put("telaio", x, bot, z, 1.2, ht + 0.6, 1.2);
          break;
        case OP.bocca:
        case OP.boccaAperta: {
          // botola sull'imbocco, al piede della diga: telaio di due pali e tavola che chiude la bocca
          // (abbassata) o sollevata nelle guide (aperta). Orientata come la faccia della diga.
          const aperta = O[i] === OP.boccaAperta;
          let fx = 0, fz = 0; // verso l'esterno: il vicino non costruito più basso
          let low = Infinity;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const j = (gy + dy) * S + gx + dx;
            if (j >= 0 && j < O.length && O[j] === 0 && H[j] < low) { low = H[j]; fx = dx; fz = -dy; }
          }
          const ang = Math.atan2(fz, fx) + Math.PI / 2;
          const piede = Math.min(bot + 0.2, (isFinite(low) ? low : H[i]) / 100);
          const ox = Math.cos(ang) * cm * 0.5, oz = -Math.sin(ang) * cm * 0.5;
          const px = x + fx * cm * 0.35, pz = z - fz * cm * 0.35; // sporge un po' sulla faccia
          put("telaio", px - ox, piede - 0.3, pz + oz, 1.3, 3.4, 1.3);
          put("telaio", px + ox, piede - 0.3, pz - oz, 1.3, 3.4, 1.3);
          put("traversa", px, piede + 3.0, pz, cm * 1.15, 1.6, 1.6, [0, ang, 0]);
          put("paratoia", px, aperta ? piede + 1.7 : piede - 0.2, pz, cm * 0.95, 1.7, 0.35, [0, ang, 0]);
          break;
        }
        case OP.boccaMuro:
        case OP.boccaMuroAperta:
        case OP.boccaPalo:
        case OP.boccaPaloAperta: {
          // botola dentro un muro o una palizzata: stipiti e architrave del materiale del muro, tavola di legno nelle guide
          const muro = O[i] === OP.boccaMuro || O[i] === OP.boccaMuroAperta;
          const aperta = O[i] === OP.boccaMuroAperta || O[i] === OP.boccaPaloAperta;
          const same = muro ? isMuro : isPalo;
          let ang = 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
            const nx = gx + dx, ny = gy + dy;
            if (nx >= 0 && ny >= 0 && nx < S && ny < S && same(O[ny * S + nx])) { const [x2, z2] = this.toScene(nx, ny); ang = Math.atan2(-(z2 - z), x2 - x); break; }
          }
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const at = (along: number): [number, number] => [x + along * ca, z - along * sa];
          const luce = Math.min(1.7, Math.max(0.8, ht - 0.5)); // altezza della bocca
          if (muro) {
            for (const side of [-1, 1]) {
              const [jx, jz] = at(side * cm * 0.38);
              const tone = new THREE.Color().setHSL(0.1, 0.15, 0.5 + side * 0.04).getHex();
              put("pietra", jx, bot, jz, cm * 0.28, ht + 0.15, cm * 0.95, [0, ang, 0], tone);
            }
            put("pietra", x, bot + luce, z, cm * 1.05, Math.max(0.4, ht + 0.15 - luce), cm * 0.95, [0, ang, 0], 0xb4ab9a); // architrave
          } else {
            for (const side of [-1, 1]) {
              const [jx, jz] = at(side * cm * 0.4);
              put("palo", jx, bot, jz, 1.25, ht + 1.6, 1.25);
              put("punta", jx, top + 1.6, jz, 1.25, 1, 1.25);
            }
            put("traversa", x, bot + luce + 0.1, z, cm * 0.95, 1.6, 1.6, [0, ang, 0]);
            put("traversa", x, top + 1.2, z, cm * 0.95, 1.4, 1.4, [0, ang, 0]);
          }
          put("paratoia", x, aperta ? bot + luce + 0.2 : bot, z, cm * 0.62, luce, 0.3, [0, ang, 0]);
          break;
        }
        case OP.aperta:
          // paratoia sollevata: si vedono il telaio e la tavola alzata sopra l'acqua
          put("telaio", x, bot, z, 1.2, ht + 2.2, 1.2);
          put("paratoia", x, top + 1.4, z, cm, 0.5, cm * 0.5);
          break;
      }
    }
    for (const k of Object.keys(n) as (keyof typeof n)[]) {
      this.meshes[k].count = n[k];
      this.meshes[k].instanceMatrix.needsUpdate = true;
      if (this.meshes[k].instanceColor) this.meshes[k].instanceColor!.needsUpdate = true;
    }
  }
}
