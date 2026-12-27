"use strict";
const LOG = x => 20 * Math.log10(x + 1e-7), POW = x => 10 ** (x / 20), K = s => Math.exp(-1 / (Math.max(s, 1e-4) * sampleRate));
// Voice compressor: follows peaks, so it evens out rap vocals without a hidden volume boost.
registerProcessor("vcomp", class extends AudioWorkletProcessor {
  constructor({ processorOptions: o }) { super(); this.o = o; this.e = 0; this.a = K(o.atk); this.r = K(o.rel); this.g = 1; }
  process([i], [out]) { if (!i.length) return true; const { th, ratio, gain } = this.o, n = i[0].length;
    for (let k = 0; k < n; k++) { let v = 0; for (const c of i) { const a = Math.abs(c[k]); if (a > v) v = a; } const q = v > this.e ? this.a : this.r; this.e = q * this.e + (1 - q) * v; if (!(k & 7)) { const over = LOG(this.e) - th; this.t = POW(gain - (over > 0 ? over * (1 - 1 / ratio) : 0)); } this.g += (this.t - this.g) * .02; for (let c = 0; c < out.length; c++) out[c][k] = (i[c] || i[0])[k] * this.g; } return true; } });
registerProcessor("gate", class extends AudioWorkletProcessor {
  constructor({ processorOptions: o }) { super(); this.o = o; this.e = 0; this.a = K(o.atk); this.r = K(o.rel); this.g = 1; this.t = 1; }
  process([i], [out]) { if (!i.length) return true; const n = i[0].length, { th, ratio } = this.o;
    for (let k = 0; k < n; k++) { let v = 0; for (const c of i) { const a = Math.abs(c[k]); if (a > v) v = a; } const q = v > this.e ? this.a : this.r; this.e = q * this.e + (1 - q) * v; if (!(k & 7)) { const u = LOG(this.e) - th; this.t = u < 0 ? POW(Math.max(-70, u * (ratio - 1))) : 1; } this.g += (this.t - this.g) * .01; for (let c = 0; c < out.length; c++) out[c][k] = (i[c] || i[0])[k] * this.g; } return true; } });
// Octaver: adds the same voice one and two octaves lower. Joins are lined up with the voice's own cycle so it stays smooth.
class Down { constructor(rate) { this.rate = rate; this.d = 400; this.p = 0; this.x = 0; }
  at(b, w, d) { const q = w - d, k = Math.floor(q), f = q - k; return b[k & 8191] * (1 - f) + b[(k + 1) & 8191] * f; }
  next(b, w) { this.d += 1 - this.rate; if (this.x) { this.p += 1 - this.rate; this.x--; } else if (this.d > 1900) { const D = Math.round(this.d); let best = 200, top = -Infinity; for (let c = 190; c < 960; c += 2) { let s = 0, e = 1e-9; for (let k = 0; k < 400; k += 5) { const y = b[(w - c - k) & 8191]; s += y * b[(w - D - k) & 8191]; e += y * y; } s /= Math.sqrt(e); if (s > top) { top = s; best = c; } } this.p = this.d; this.d = best; this.x = 220; }
    const y = this.at(b, w, this.d); if (!this.x) return y; const f = this.x / 220; return y * (1 - f) + this.at(b, w, this.p) * f; } }
registerProcessor("octaver", class extends AudioWorkletProcessor {
  constructor({ processorOptions: o }) { super(); this.o = o; this.b = new Float32Array(8192); this.w = 0; this.v = [new Down(.5), new Down(.25)]; this.l = 0; this.k = 1 - Math.exp(-2 * Math.PI * o.tone / sampleRate); }
  process([i], [out]) { const n = out[0].length, { dry, o1, o2 } = this.o, A = dry / 100, B = o1 / 100, C = o2 / 100;
    for (let k = 0; k < n; k++) { const x = i.length ? i.reduce((s, c) => s + c[k], 0) / i.length : 0; this.b[this.w & 8191] = x; const y = this.v[0].next(this.b, this.w) * B + this.v[1].next(this.b, this.w) * C; this.w++; this.l += (y - this.l) * this.k; for (let c = 0; c < out.length; c++) out[c][k] = (i[c] || i[0] || [0])[k] * A + this.l || 0; } return true; } });
