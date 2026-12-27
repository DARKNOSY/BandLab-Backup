// Changes speed without pitch, and pitch without speed (WSOLA + resampling).
"use strict";
function stretch(chs, factor) {
  const N = 2048, H = N / 2, R = 512, n = chs[0].length, out = Math.max(1, Math.round(n * factor));
  if (Math.abs(factor - 1) < 1e-4 || n < N * 2) return chs.map(c => { const o = new Float32Array(out); for (let i = 0; i < out; i++) o[i] = c[Math.min(n - 1, Math.floor(i / factor))]; return o; });
  const mono = new Float32Array(n); chs.forEach(c => { for (let i = 0; i < n; i++) mono[i] += c[i]; });
  const win = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N)), res = chs.map(() => new Float32Array(out + N)); let prev = 0;
  for (let k = 0, o = 0; o < out; k++, o += H) {
    const ideal = Math.round(o / factor); let best = ideal;
    if (k) { // pick the overlap that lines up best with what would naturally follow
      const ref = prev + H; let top = -Infinity;
      const score = (p, st) => { let s = 0, e = 1e-9; for (let i = 0; i < H; i += st) { const a = mono[p + i] || 0; s += a * (mono[ref + i] || 0); e += a * a; } return s / Math.sqrt(e); };
      for (let p = Math.max(0, ideal - R); p <= ideal + R; p += 8) { const s = score(p, 8); if (s > top) { top = s; best = p; } }
      const c = best; top = -Infinity; for (let p = Math.max(0, c - 7); p <= c + 7; p++) { const s = score(p, 4); if (s > top) { top = s; best = p; } }
    }
    chs.forEach((c, x) => { const r = res[x]; for (let i = 0; i < N; i++) r[o + i] += (c[best + i] || 0) * (k || i >= H ? win[i] : 1); }); prev = best;
  }
  return res.map(r => r.subarray(0, out));
}
function resample(c, ratio) { const n = Math.max(1, Math.floor(c.length / ratio)), o = new Float32Array(n);
  const box = Math.max(1, Math.round(ratio)); let s = c; if (box > 1) { s = new Float32Array(c.length); for (let i = 0; i < c.length; i++) { let a = 0; for (let j = 0; j < box; j++) a += c[i + j] || 0; s[i] = a / box; } }
  for (let i = 0; i < n; i++) { const p = i * ratio, k = Math.floor(p), f = p - k, y0 = s[k - 1] ?? s[k], y1 = s[k], y2 = s[k + 1] ?? y1, y3 = s[k + 2] ?? y2;
    o[i] = y1 + .5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0))); } return o; }
// AutoPitch: find the sung pitch, then move it to the nearest note of the key (pitch-synchronous overlap-add).
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], all: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
function fine(x, a, sr, f) { // refine the rough pitch at full quality
  const c = Math.round(sr / f), v = []; let b = 0; for (let l = c - 6; l <= c + 6; l++) { let s = 0, e = 0, g = 0; for (let i = 0; i < 1024; i++) { const p = x[a + i] || 0, q = x[a + i + l] || 0; s += p * q; e += p * p; g += q * q; } v.push(s / Math.sqrt(e * g + 1e-12)); if (v.at(-1) > v[b]) b = v.length - 1; }
  if (b < 1 || b > 11) return f; const d = v[b - 1] - 2 * v[b] + v[b + 1]; return sr / (c - 6 + b + (d ? .5 * (v[b - 1] - v[b + 1]) / d : 0)); }
function track(mono, sr) { // pitch in Hz every 10 ms, 0 where there is no clear note
  const D = 4, m = Math.floor(mono.length / D), x = new Float32Array(m), fs = sr / D, W = 256, hop = Math.round(fs / 100), lo = Math.floor(fs / 800), hi = Math.ceil(fs / 75), out = [];
  for (let i = 0; i < m; i++) x[i] = (mono[i * D] + mono[i * D + 1] + mono[i * D + 2] + mono[i * D + 3]) / D;
  const r = new Float32Array(hi + 2);
  for (let c = 0; c < m; c += hop) { const a = Math.max(0, c - (W + hi >> 1)); if (a + W + hi + 1 >= m) { out.push(0); continue; } let e0 = 0; for (let i = 0; i < W; i++) e0 += x[a + i] * x[a + i]; if (e0 / W < 1e-5) { out.push(0); continue; }
    let e = 0, top = 0; for (let i = 0; i < W; i++) e += x[a + lo - 1 + i] ** 2; for (let l = lo - 1; l <= hi + 1; l++) { let s = 0; for (let i = 0; i < W; i++) s += x[a + i] * x[a + l + i]; r[l] = s / Math.sqrt(e0 * e + 1e-12); if (l >= lo && l <= hi && r[l] > top) top = r[l]; e += x[a + l + W] ** 2 - x[a + l] ** 2; }
    let f = 0; if (top > .7) for (let l = lo; l <= hi; l++) if (r[l] > top * .9 && r[l] >= r[l - 1] && r[l] >= r[l + 1]) { const d = r[l - 1] - 2 * r[l] + r[l + 1]; f = fs / (l + (d ? .5 * (r[l - 1] - r[l + 1]) / d : 0)); break; } if (f) f = fine(mono, a * D, sr, f); out.push(f); }
  return out;
}
// voices: [{ deg, oct, gain }] are sung together. deg = steps up the scale, oct = octaves, mono = hold the key note.
function autoPitch(chs, { root, scale, amt, speed = 0, mix = 1, voices, mono: flat }, sr = 44100) {
  const n = chs[0].length, mono = new Float32Array(n); chs.forEach(c => { for (let i = 0; i < n; i++) mono[i] += c[i] / chs.length; });
  const f = track(mono, sr), ok = (SCALES[scale] || SCALES.all).map(k => (k + root) % 12).sort((a, b) => a - b), has = new Set(ok), ease = speed > 0 ? 1 - Math.exp(-10 / speed) : 1;
  const up = (m, d) => { const k = ok.indexOf((m % 12 + 12) % 12), o = k + d, s = ok.length; return m - ok[k] + ok[((o % s) + s) % s] + 12 * Math.floor(o / s); };
  const near = p => { let b = 99; for (let k = Math.floor(p) - 3; k <= p + 4; k++) if (has.has((k % 12 + 12) % 12) && Math.abs(k - p) < Math.abs(b)) b = k - p; return Math.round(p + b); };
  const at = t => Math.min(f.length - 1, Math.max(0, Math.round(t / sr * 100))), marks = [], per = [], voiced = []; let t = 0;
  while (t < n) { const hz = f[at(t)], T = hz ? sr / hz : 441; let m = t; if (hz) { const a = Math.max(0, Math.floor(t - T * .2)), z = Math.min(n - 1, Math.ceil(t + T * .2)); for (let i = m = a, v = -9; i <= z; i++) if (mono[i] > v) { v = mono[i]; m = i; } if (marks.length && m <= marks.at(-1) + T * .4) m = Math.round(t); } m = Math.round(m); marks.push(m); per.push(T); voiced.push(!!hz); t = m + T; }
  const total = chs.map(() => new Float32Array(n));
  (voices || [{ gain: 1 }]).forEach(({ deg = 0, oct = 0, gain = 1 }, vi) => {
    const shift = new Float32Array(f.length); let cur = 0, on = false;
    f.forEach((hz, i) => { if (!hz) { on = false; return; } const p = 69 + 12 * Math.log2(hz / 440), m = near(p), goal = (flat ? root + 12 * Math.round((p - root) / 12) : deg ? up(m, deg) : m) + 12 * oct, base = deg || oct || flat ? goal - m : 0, w = base + (flat ? m - p : (goal - base - p) * amt); cur = on ? cur + (w - cur) * ease : speed ? base + (w - base) * ease : w; on = true; shift[i] = cur; });
    const out = chs.map(() => new Float32Array(n)), sum = new Float32Array(n); let t = 0;
    for (let j = 0; t < n && j < marks.length;) {
      while (j + 1 < marks.length && Math.abs(marks[j + 1] - t) <= Math.abs(marks[j] - t)) j++; const T = per[j], R = Math.round(T), c = voiced[j] ? Math.round(t) : marks[j], m = marks[j];
      for (let i = -R; i < R; i++) { const o = c + i, s = m + i; if (o < 0 || o >= n || s < 0 || s >= n) continue; const w = .5 + .5 * Math.cos(Math.PI * i / R); sum[o] += w; for (let k = 0; k < out.length; k++) out[k][o] += chs[k][s] * w; }
      if (voiced[j]) t += Math.max(20, T / 2 ** (shift[at(m)] / 12)); else { if (j + 1 >= marks.length) break; t = marks[++j]; }
    }
    const wide = out.length > 1 && vi ? (vi % 2 ? [1, .45] : [.45, 1]) : [1, 1]; // spread the extra voices left and right
    out.forEach((o, k) => { const g = gain * wide[k % 2] * mix; for (let i = 0; i < n; i++) total[k][i] += (sum[i] > .3 ? o[i] / sum[i] : o[i]) * g; });
  });
  if (mix < 1) total.forEach((o, k) => { for (let i = 0; i < n; i++) o[i] += chs[k][i] * (1 - mix); }); return total;
}
onmessage = ({ data: { id, chs, rate, pitch, tune } }) => {
  try { const q = 2 ** (pitch / 12), sp = Math.abs(rate) || 1; let r = chs; if (rate < 0) r.forEach(c => c.reverse());
    r = stretch(r, q / sp); if (pitch) r = r.map(c => resample(c, q)); if (tune) { if (tune.voices?.length > 1 && r.length < 2) r = [r[0], r[0].slice()]; r = autoPitch(r, tune); } r = r.map(c => c.slice()); postMessage({ id, chs: r }, r.map(c => c.buffer)); }
  catch (e) { postMessage({ id, error: String(e) }); }
};
