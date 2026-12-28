import { describe, expect, it } from "vitest";
import { impacca, PORTATA } from "../src/render/impacca";

/** gli stessi conti dello shader (vatPos e vatNor in src/render/animali.ts) */
function leggi(d: Uint16Array) {
  const p = [0, 1, 2].map((k) => ((d[k] / 65535) * 2 - 1) * PORTATA);
  let x = ((d[3] >> 8) / 255) * 2 - 1, y = ((d[3] & 255) / 255) * 2 - 1; const z = 1 - Math.abs(x) - Math.abs(y), g = Math.max(-z, 0);
  x += x >= 0 ? -g : g; y += y >= 0 ? -g : g; const l = Math.hypot(x, y, z);
  return { p, n: [x / l, y / l, z / l] };
}

describe("animazioni impaccate", () => {
  it("posizioni entro un decimo di millimetro e normali entro un grado e mezzo, in ogni direzione", () => {
    const d = new Uint16Array(4); let distanza = 0, angolo = 0;
    for (let i = 0; i < 4000; i++) {
      const z = 1 - (2 * (i + 0.5)) / 4000, r = Math.sqrt(1 - z * z), a = i * 2.399963, n = [r * Math.cos(a), r * Math.sin(a), z], p = n.map((v, k) => v * (1.2 + k));
      impacca(d, 0, p[0], p[1], p[2], n[0], n[1], n[2]); const q = leggi(d);
      distanza = Math.max(distanza, ...p.map((v, k) => Math.abs(v - q.p[k])));
      angolo = Math.max(angolo, (Math.acos(Math.min(1, n[0] * q.n[0] + n[1] * q.n[1] + n[2] * q.n[2])) * 180) / Math.PI);
    }
    expect(distanza).toBeLessThan(0.0001); expect(angolo).toBeLessThan(1.5);
  });
});
