// "Segui": la vista accompagna una comitiva in viaggio, il Tevere o una strada attraverso i riquadri del territorio.
// Accompagnando una carovana il tempo del gioco rallenta (tempo): il messaggio al nucleo lo manda main.ts.
import * as THREE from "three";
import { Percorso, Territorio } from "../core/territorio";
import { CARTA_PIENA } from "../render/carta";
import type { OrbitCam } from "../render/camera";
import { CarovanaVista, type Comitiva, type Viaggiatori } from "../render/viaggiatori";
import type { CarovanaInfo } from "../sim/protocol";
import { dataDelGiorno } from "./data";

const LINEA_MS = 6; // m/s lungo un fiume o una strada a 1×
type Meta = { nome: string; comitiva?: Comitiva; via?: Percorso };

export function creaSegui(avvisa: (testo: string) => void = () => {}) {
  const $ = (id: string) => document.getElementById(id)!;
  const btn = $("seguibtn"), menu = $("segui"), barra = $("seguibar"), cartelli = $("cartelli");
  const velB = [...barra.querySelectorAll<HTMLButtonElement>("[data-v]")];
  let T: Territorio | null = null, V: Viaggiatori | null = null, meta: Meta | null = null;
  let s = 0, verso = 1, vel = 1, auto = true, tScritta = 0;
  const segni: { el: HTMLElement; pos: () => { x: number; z: number }; fino: number; da: number; su: number; tipo: string; attivo?: () => boolean }[] = [];
  let rilievo = 1, inCarta = false;
  const p = { x: 0, z: 0, dir: 0 }, v3 = new THREE.Vector3();

  const mostraVel = () => velB.forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.v! === vel)));
  velB.forEach((b) => b.addEventListener("click", () => { vel = +b.dataset.v!; mostraVel(); }));
  const carovanaDi = (m: Meta | null = meta) => (m?.comitiva instanceof CarovanaVista ? m.comitiva : null);
  const lascia = () => { if (!meta) return; meta = null; vel = 1; barra.hidden = true; };
  $("seguistop").addEventListener("click", lascia);
  $("seguiverso").addEventListener("click", () => { auto = true; if (meta?.comitiva) { meta.comitiva.verso *= -1; meta.comitiva.sosta = 0; } else verso = -verso; });
  const chiudi = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); };
  btn.addEventListener("click", () => { menu.hidden = !menu.hidden; btn.setAttribute("aria-expanded", String(!menu.hidden)); });

  let arrivo = false;
  function scegli(m: Meta) {
    const cv = carovanaDi(m), c = !!cv;
    if (cv && !cv.attiva) { const g = cv.prossimaGiorno; chiudi(); avvisa(cv.senzaFabbro ? "La carovana dei metalli viene solo se a Roma lavora un fabbro: costruisci una fucina" : g ? `${cv.nome}: nessuno in strada. ${cv.casa.da} si riparte il ${dataDelGiorno(g)}` : "Gli scambi sono fermi: nessun mercante in viaggio"); return; }
    meta = m; auto = true; arrivo = true; verso = 1; vel = c ? 10 : 1;
    // la carovana la guida il nucleo: niente inversione, e a 1× ci vorrebbero 4 ore vere
    $("seguiverso").hidden = c; velB[0].hidden = c;
    if (m.via) s = 0;
    $("seguinome").textContent = m.nome; barra.hidden = false; mostraVel(); chiudi(); tScritta = 0;
  }

  return {
    get attivo() { return !!meta; },
    /** di quanto la vista lontanissima accentua il rilievo (carta.ts) */
    set rilievo(v: number) { rilievo = v; },
    /** toccato il nome di una città nella vista lontanissima */
    onCitta: null as ((x: number, z: number) => void) | null,
    /** quante volte più svelte vanno le comitive: si accelera solo mentre se ne segue una */
    get ritmo() { return meta?.comitiva ? vel : 1; },
    /** quota del tempo normale mentre si accompagna la carovana, null = tempo normale */
    get tempo(): number | null { return carovanaDi()?.ritmoTempo(vel) ?? null; },
    /** la carovana che si sta accompagnando */
    get conCarovana() { return carovanaDi(); },
    seguiCarovana(c: CarovanaVista) { scegli({ nome: c.nome, comitiva: c }); },
    /** toccato il nome della carovana sulla mappa */
    onCarovana: null as ((c: CarovanaVista) => void) | null,
    lascia, scegli,
    giraAMano() { auto = false; },
    apri(t: Territorio, vg: Viaggiatori) {
      T = t; V = vg; btn.hidden = false;
      const mete: Meta[] = [...vg.comitive.map((c) => ({ nome: c.nome, comitiva: c })),
        { nome: "Tevere, verso monte", via: new Percorso("Tevere", inverti(t.fiumi[0].p)) }, { nome: t.strade[1].nome, via: t.strade[1] },
        ...t.strade.slice(3, 5).map((v) => ({ nome: v.nome, via: v }))];
      for (const m of mete) { const b = document.createElement("button"); b.textContent = m.nome; b.addEventListener("click", () => scegli(m)); menu.append(b); }
      const cartello = (testo: string, classe: string, pos: () => { x: number; z: number }, da: number, fino: number, su: number) => {
        const el = document.createElement("div"); el.textContent = testo; el.className = classe; el.style.display = "none"; cartelli.append(el); segni.push({ el, pos, da, fino, su, tipo: classe.split(" ")[0] });
        if (classe.startsWith("luogo")) el.addEventListener("click", () => { if (inCarta) { const q = pos(); this.onCitta?.(q.x, q.z); } });
      };
      // in ordine d'importanza: nella vista lontanissima chi viene dopo sparisce se copre chi viene prima
      cartello("Roma", "luogo", () => ({ x: 370, z: 0 }), 1200, 9000, 25);
      for (const m of t.miniere) cartello(m.nome, `luogo miniera ${m.tipo}`, () => m, 90, 9000, 18);
      for (const c of t.dati.citta) cartello(c.nome, "luogo", () => c, 250, 9000, 25);
      for (const c of vg.comitive) { const v = carovanaDi({ nome: c.nome, comitiva: c }); cartello(c.nome, v ? "carov" : "", () => c.pos, 60, 3500, 5); const g = segni[segni.length - 1]; g.attivo = () => c.attiva; if (v) g.el.addEventListener("click", () => this.onCarovana?.(v)); }
      for (const [nome, i, a] of [["Tevere", 0, 0.62], ["Aniene", 2, 0.55], ["Cremera", 3, 0.72]] as [string, number, number][]) { const f = t.fiumi[i]; if (f) { const q = f.punto(f.lunghezza * a); cartello(nome, "fiume", () => q, 1e9, 1e9, 0); } }
      if (t.lago) { const l = t.lago; cartello(l.nome, "fiume", () => l, 1e9, 1e9, 0); cartello("Mar Tirreno", "fiume mare", () => ({ x: -41000, z: 6500 }), 1e9, 1e9, 0); cartello("Foce del Tevere", "fiume", () => ({ x: -18600, z: 13200 }), 1e9, 1e9, 0); }
    },
    passo(dt: number, orbit: OrbitCam) {
      if (!T || !V) return;
      if (meta?.comitiva && !meta.comitiva.attiva) { const c = carovanaDi(); lascia(); avvisa(`${c ? `${c.nome}: arrivata ${c.casa.a}` : "Arrivati"}. Il tempo torna normale`); }
      if (meta) {
        if (meta.comitiva) Object.assign(p, meta.comitiva.pos);
        else { const L = meta.via!.lunghezza; s += LINEA_MS * vel * verso * dt; if (s < 0 || s > L) { s = Math.min(L, Math.max(0, s)); verso = -verso; } meta.via!.punto(s, p); if (verso < 0) p.dir += Math.PI; }
        const lim = orbit.limiti, k = arrivo ? 1 : 1 - Math.exp(-dt * 6);
        orbit.target.x += (Math.min(lim.x1, Math.max(lim.x0, p.x)) - orbit.target.x) * k; orbit.target.z += (Math.min(lim.z1, Math.max(lim.z0, p.z)) - orbit.target.z) * k;
        if (arrivo) { arrivo = false; if (meta.comitiva) { orbit.dist = 60; orbit.vai("vicino"); } else orbit.vai("medio"); orbit.yaw = p.dir; }
        // lo sguardo gira piano verso la direzione di marcia, finché non lo si gira a mano
        if (auto) { let d = p.dir - orbit.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); orbit.yaw += d * (1 - Math.exp(-dt * 0.7)); }
        if ((tScritta -= dt) <= 0) {
          tScritta = 0.4; const l = T.luogo(orbit.target.x, orbit.target.z), [c, r] = Territorio.riquadro(orbit.target.x, orbit.target.z);
          const dove = !c && !r ? "mappa di Roma" : `riquadro ${[r && `${Math.abs(r)} ${r > 0 ? "nord" : "sud"}`, c && `${Math.abs(c)} ${c > 0 ? "est" : "ovest"}`].filter(Boolean).join(", ")}`;
          const cv = carovanaDi(), i = cv?.info ?? null;
          $("seguidove").textContent = i ? `${l.km.toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km da ${l.nome} · ${i.fase === "andata" ? "a Roma" : i.fase === "sosta" ? "riparte" : cv!.casa.a} ${traQuanto(i)}` : `${l.km.toLocaleString("it-IT", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km da ${l.nome} · ${dove}`;
        }
      }
      // cartelli: nomi delle comitive e dei villaggi, in coordinate di schermo
      const cam = orbit.cam, W = innerWidth, H = innerHeight;
      const carta = orbit.dist >= CARTA_PIENA, presi: [number, number, number][] = [];
      if (carta !== inCarta) { inCarta = carta; for (const g of segni) if (g.tipo === "luogo") g.el.classList.toggle("carta", carta); }
      for (const g of segni) {
        const q = g.pos(), d = Math.hypot(q.x - cam.position.x, q.z - cam.position.z, cam.position.y);
        let vede = g.attivo?.() === false ? false : carta || (d > g.da && d < g.fino);
        if (vede) {
          v3.set(q.x, T.bordo && Territorio.dentro(q.x, q.z) ? T.bordo(q.x, q.z) : T.quota(q.x, q.z), q.z); v3.y = carta ? v3.y * rilievo + (g.tipo === "luogo" ? orbit.dist * 0.012 : 0) : v3.y + g.su; v3.project(cam);
          vede = v3.z < 1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1;
          if (vede && carta && g.tipo !== "carov") { // la carovana si muove: il suo nome si vede sempre
            const sx = (v3.x + 1) / 2 * W, sy = (1 - v3.y) / 2 * H, m = g.el.textContent!.length * 4 + 10;
            vede = !presi.some((o) => Math.abs(o[0] - sx) < o[2] + m && Math.abs(o[1] - sy) < (g.el.classList.contains("miniera") ? 12 : 20)); if (vede) presi.push([sx, sy, m]);
          }
          if (vede) g.el.style.transform = `translate(${((v3.x + 1) / 2 * W).toFixed(1)}px,${((1 - v3.y) / 2 * H).toFixed(1)}px) translate(-50%,-100%)`;
        }
        g.el.style.display = vede ? "" : "none";
      }
    },
  };
}
/** "tra 3 min 10 s": alla fine della fase, al ritmo di adesso */
export function traQuanto(i: CarovanaInfo): string {
  if (i.restaS === null) return "gioco in pausa";
  const s = Math.max(0, Math.round(i.restaS)), m = Math.floor(s / 60);
  return `tra ${m ? `${m} min ` : ""}${s % 60} s`;
}
const inverti = (p: number[]) => { const o: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]); return o; };
