// Turns speech into small packets and back. Plain sums, no browser code.
export const RATE = 8000, PACKET = 480; // samples a second, and samples in one packet (60 ms)
/** One byte a sample, finer for quiet sounds (mu-law, as phones use). */
export function pack(s: Float32Array): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) { const v = Math.max(-1, Math.min(1, s[i] || 0)), m = Math.round((Math.log1p(255 * Math.abs(v)) / Math.log(256)) * 127); out[i] = v < 0 ? 127 - m : 128 + m; }
  return out;
}
export function unpack(b: Uint8Array): Float32Array {
  const out = new Float32Array(b.length);
  for (let i = 0; i < b.length; i++) { const neg = b[i] < 128, m = (neg ? 127 - b[i] : b[i] - 128) / 127; out[i] = ((neg ? -1 : 1) * (Math.pow(256, m) - 1)) / 255; }
  return out;
}
/** Other phones are not trusted: only small packets of real bytes get through. */
export function voiceBytes(v: unknown): Uint8Array | null {
  const b = v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : null;
  return b && b.length > 0 && b.length <= PACKET * 2 ? b.slice() : null;
}
/** Slows the microphone's samples down to the radio's rate and cuts them into packets. */
export class Cutter {
  private sum = 0; private n = 0; private at = 0; private full = new Float32Array(PACKET); private i = 0;
  constructor(private from: number) {}
  feed(s: Float32Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    for (const v of s) {
      this.sum += v; this.n++; this.at += RATE;
      if (this.at < this.from) continue;
      this.at -= this.from; this.full[this.i++] = this.sum / this.n; this.sum = this.n = 0;
      if (this.i === PACKET) { out.push(pack(this.full)); this.i = 0; }
    }
    return out;
  }
  rest(): Uint8Array | null { const r = this.i ? pack(this.full.slice(0, this.i)) : null; this.i = 0; this.sum = this.n = this.at = 0; return r; }
}
