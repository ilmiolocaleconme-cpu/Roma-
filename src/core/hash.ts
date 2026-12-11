// FNV-1a a 32 bit sui byte di uno o più array: impronta dello stato per i test di determinismo.
export function fnv1a(arrays: ArrayBufferView[], seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (const a of arrays) {
    const u8 = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 0x01000193);
  }
  return h >>> 0;
}
export const hex = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
