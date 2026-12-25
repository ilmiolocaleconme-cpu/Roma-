// @ts-nocheck — solo disegno su tela: il tipo pubblico è sulla funzione esportata.
// Atlante delle foglie degli orti, 4×2 celle da 256 px: cavolo, bietola, legumi, fico, melo, erba, cipolla, erbe. Disegnato dal codice.
import { creaRng } from "./poderi_geo";
const TAU = Math.PI * 2;
const tela = (w: number, h = w): HTMLCanvasElement => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
export function atlanteFoglie(): ImageData {
  const c = tela(1024, 512), g = c.getContext("2d"), r = creaRng(5), col = (h, s, l) => `hsl(${h + (r() - 0.5) * 10} ${s}% ${l + (r() - 0.5) * 8}%)`;
  const cella = (k, fn) => { g.save(); g.beginPath(); g.rect((k % 4) * 256, (k >> 2) * 256, 256, 256); g.clip(); g.translate((k % 4) * 256 + 128, (k >> 2) * 256 + 254); fn(); g.restore(); };
  // foglia con nervatura: L lunga, W larga, on = ondulazione del bordo
  const foglia = (L, W, h, s, l, on = 0, gambo = 0.12) => {
    g.beginPath(); g.moveTo(0, 0); const n = 26, X = (t) => W / 2 * Math.sin(Math.PI * Math.min(1, t) ** 0.8) * (1 + on * Math.sin(t * 34));
    for (let i = 0; i <= n; i++) g.lineTo(-X(i / n) - 1.5, -L * (gambo + (1 - gambo) * i / n)); for (let i = n; i >= 0; i--) g.lineTo(X(i / n) + 1.5, -L * (gambo + (1 - gambo) * i / n)); g.closePath();
    const q = g.createLinearGradient(-W / 2, 0, W / 2, -L); q.addColorStop(0, col(h, s, l * 0.72)); q.addColorStop(0.5, col(h, s, l)); q.addColorStop(1, col(h + 6, s, l * 1.22)); g.fillStyle = q; g.fill();
    g.save(); g.clip(); for (let i = 0; i < W * L / 160; i++) { g.fillStyle = `hsla(${h + (r() - 0.5) * 24} ${s}% ${l * (0.6 + r() * 0.8)}% / .16)`; g.beginPath(); g.arc((r() - 0.5) * W, -r() * L, 2 + r() * W * 0.08, 0, 7); g.fill(); }
    g.strokeStyle = `hsl(${h - 8} ${s * 0.7}% ${Math.min(80, l * 1.75)}%)`; g.lineCap = "round"; g.lineWidth = Math.max(1, W * 0.035); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L * 0.94); g.stroke(); g.lineWidth = Math.max(0.6, W * 0.013);
    for (let i = 1; i < 8; i++) for (const k of [-1, 1]) { const y = -L * (0.12 + i * 0.1); g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(k * W * 0.25, y - L * 0.06, k * W * 0.5, y - L * 0.17); g.stroke(); } g.restore();
  };
  const ramo = (n, a, fn) => { for (let i = 0; i < n; i++) { g.save(); fn(i); g.restore(); } };
  cella(0, () => foglia(246, 236, 116, 24, 37, 0.05, 0.06));
  cella(1, () => foglia(246, 130, 96, 48, 38, 0.07, 0.3));
  cella(2, () => { g.strokeStyle = "#5d7a35"; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(8, -120, -4, -210); g.stroke(); ramo(11, 0, (i) => { const k = i % 2 ? 1 : -1; g.translate(0, -34 - i * 19); g.rotate(k * (0.95 - i * 0.035) * (i === 10 ? 0 : 1)); foglia(92, 58, 98, 44, 36); }); });
  const chioma = (n, L, W, h, s, l, lob) => { g.strokeStyle = "#6a5638"; g.lineWidth = 5; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(0, -125); const a = i / 5 * TAU; g.lineTo(Math.cos(a) * 80, -125 + Math.sin(a) * 80); g.stroke(); } ramo(n, 0, (i) => { const a = r() * TAU, d = Math.sqrt(r()) * (118 - L * 0.75), sc = i / n; g.translate(Math.cos(a) * d, -125 + Math.sin(a) * d); g.rotate(a + Math.PI / 2 + (r() - 0.5) * 1.2); if (lob) { for (const e of [-0.75, 0.75, 0]) { g.save(); g.rotate(e); foglia(L * (e ? 0.8 : 1), W * 0.62, h, s, l * (0.6 + 0.55 * sc), 0, 0.02); g.restore(); } } else foglia(L, W, h, s, l * (0.6 + 0.55 * sc)); }); };
  cella(3, () => chioma(46, 58, 52, 92, 40, 33, true)); cella(4, () => chioma(110, 42, 22, 84, 42, 34, false));
  cella(5, () => ramo(95, 0, () => { const x = (r() - 0.5) * 210, H = 70 + r() * 165 * (1 - Math.abs(x) / 170), k = (r() - 0.5) * 70; g.fillStyle = col(64 + r() * 22, 30, 27 + r() * 18); g.beginPath(); g.moveTo(x - 3.4, 0); g.quadraticCurveTo(x - 1 + k * 0.2, -H * 0.6, x + k, -H); g.quadraticCurveTo(x + 3 + k * 0.2, -H * 0.55, x + 3.4, 0); g.fill(); }));
  cella(6, () => { const q = g.createLinearGradient(-110, 0, 110, 0); q.addColorStop(0, "#3f6a34"); q.addColorStop(0.45, "#86ab62"); q.addColorStop(1, "#40672f"); g.fillStyle = q; g.beginPath(); g.moveTo(-100, 2); g.lineTo(-84, -150); g.quadraticCurveTo(-30, -240, 0, -252); g.quadraticCurveTo(30, -240, 84, -150); g.lineTo(100, 2); g.fill(); });
  cella(7, () => ramo(26, 0, () => { const a = (r() - 0.5) * 1.5, L = 110 + r() * 125; g.rotate(a); g.strokeStyle = "#5f6b3c"; g.lineWidth = 2.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L); g.stroke(); const n = 9; for (let i = 2; i < n; i++) for (const k of [-1, 1]) { g.save(); g.translate(0, -L * i / n); g.rotate(k * 0.9); foglia(28, 13, 88, 26, 32); g.restore(); } g.fillStyle = r() < 0.25 ? "#9a86a6" : "#76854c"; g.beginPath(); g.ellipse(0, -L, 4, 10, 0, 0, 7); g.fill(); }));
  // il colore continua sotto il bordo trasparente: niente aloni scuri
  const d = g.getImageData(0, 0, 1024, 512), p = d.data; for (let i = 0; i < p.length; i += 4) if (p[i + 3] < 8) { p[i] = 78; p[i + 1] = 92; p[i + 2] = 48; }
  return d;
}
