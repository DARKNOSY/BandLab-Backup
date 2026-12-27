"use strict";
const SR = 44100, uid = () => crypto.randomUUID(), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), sleep = ms => new Promise(r => setTimeout(r, ms));
// ---------- MIDI in ----------
function parseMidi(ab) {
  const d = new DataView(ab), u = new Uint8Array(ab); if (String.fromCharCode(...u.slice(0, 4)) !== "MThd") throw new Error("Not a MIDI file");
  let p = 8 + d.getUint32(4); const ppq = d.getUint16(12) & 0x7fff || 480, notes = [];
  while (p + 8 <= u.length) {
    const tag = String.fromCharCode(...u.slice(p, p + 4)), len = d.getUint32(p + 4); p += 8; const end = Math.min(p + len, u.length); if (tag !== "MTrk") { p = end; continue; }
    let t = 0, st = 0; const on = new Map(), vl = () => { let v = 0, b; do { b = u[p++]; v = v << 7 | b & 127; } while (b & 128 && p < end); return v; };
    const off = (k) => { const q = on.get(k); if (q?.length) { const n = q.shift(); n.d = Math.max(.02, t / ppq - n.s); notes.push(n); } };
    while (p < end) {
      t += vl(); if (u[p] & 128) st = u[p++];
      if (st === 0xff) { p++; const l = vl(); p += l; } else if (st === 0xf0 || st === 0xf7) { const l = vl(); p += l; }
      else { const c = st & 0xf0, a = u[p++], b = c === 0xc0 || c === 0xd0 ? 0 : u[p++], k = (st & 15) * 128 + a;
        if (c === 0x90 && b) { if (!on.has(k)) on.set(k, []); on.get(k).push({ p: a, s: t / ppq, d: .25, v: b / 127 }); } else if (c === 0x80 || c === 0x90) off(k); }
    }
    for (const k of on.keys()) while (on.get(k).length) off(k); p = end;
  }
  return notes.sort((a, b) => a.s - b.s || a.p - b.p);
}
function encodeWav(chs, sr = SR) {
  const n = chs[0].length, c = chs.length, b = new ArrayBuffer(44 + n * c * 2), v = new DataView(b), S = (o, s) => [...s].forEach((x, i) => v.setUint8(o + i, x.charCodeAt(0)));
  S(0, "RIFF"); v.setUint32(4, 36 + n * c * 2, true); S(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, sr, true); v.setUint32(28, sr * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); S(36, "data"); v.setUint32(40, n * c * 2, true);
  const o = new Int16Array(b, 44); for (let i = 0, k = 0; i < n; i++) for (let x = 0; x < c; x++) { const s = clamp(chs[x][i], -1, 1); o[k++] = s < 0 ? s * 32768 : s * 32767; } return new Blob([b], { type: "audio/wav" });
}
// ---------- instruments ----------
const INST = { // w: [wave, volume, octave shift, detune cents]; e: attack, decay, sustain, release; f: filter Hz, key-follow amount, envelope
  piano: { n: "Piano", w: [["triangle", .6, 0, 0], ["sine", .3, 1, 2], ["square", .05, 0, -2]], e: [.003, 1.4, .08, .35], f: [2600, 3] },
  epiano: { n: "Electric piano", w: [["sine", .7, 0, 0], ["sine", .16, 2, 3], ["triangle", .15, 0, -3]], e: [.004, 1.8, .15, .4], f: [3200, 2] },
  organ: { n: "Organ", w: [["sine", .5, 0, 0], ["sine", .35, 1, 0], ["sine", .2, 2, 0]], e: [.01, .05, .9, .08], f: [6000, 1] },
  strings: { n: "Strings", w: [["sawtooth", .28, 0, -8], ["sawtooth", .28, 0, 8], ["sawtooth", .15, 1, 3]], e: [.18, .3, .8, .5], f: [2200, 1.2] },
  pad: { n: "Warm pad", w: [["sawtooth", .25, 0, -12], ["sawtooth", .25, 0, 12], ["sine", .35, -1, 0]], e: [.5, .8, .7, 1.2], f: [1100, 1.2] },
  brass: { n: "Brass", w: [["sawtooth", .35, 0, -4], ["sawtooth", .35, 0, 4]], e: [.05, .2, .75, .18], f: [1800, 2.5] },
  lead: { n: "Saw lead", w: [["sawtooth", .3, 0, -9], ["sawtooth", .3, 0, 9], ["square", .15, -1, 0]], e: [.005, .2, .75, .15], f: [4500, 1.5] },
  square: { n: "Square lead", w: [["square", .3, 0, 0], ["square", .15, 0, 7]], e: [.004, .1, .7, .1], f: [5000, 1] },
  pluck: { n: "Pluck", w: [["sawtooth", .4, 0, -5], ["square", .2, 0, 5]], e: [.002, .28, .0, .2], f: [900, 6] },
  guitar: { n: "Guitar", w: [["triangle", .5, 0, 0], ["sawtooth", .2, 0, 4]], e: [.002, 1, .05, .25], f: [1800, 4] },
  bell: { n: "Bell", w: [["sine", .5, 0, 0], ["sine", .3, 1, 702], ["sine", .15, 3, 14]], e: [.002, 1.6, 0, 1], f: [9000, 1] },
  bass: { n: "Bass", w: [["sawtooth", .35, 0, 0], ["sine", .5, 0, 0]], e: [.004, .35, .5, .1], f: [700, 3] },
  sub: { n: "808 bass", w: [["sine", .95, 0, 0], ["triangle", .08, 1, 0]], e: [.003, 1.6, .25, .2], f: [1500, 1], glide: 1 },
  drums: { n: "Drum kit", drum: 1 }, trap: { n: "Trap kit", drum: 1, trap: 1 }, sampler: { n: "Your sampler sounds", kit: 1 } };
const DRUMS = { 35: "Kick 2", 36: "Kick", 37: "Rim", 38: "Snare", 39: "Clap", 40: "Snare 2", 41: "Low tom", 42: "Closed hat", 43: "Low tom 2", 44: "Pedal hat", 45: "Mid tom", 46: "Open hat", 47: "Mid tom 2", 48: "High tom", 49: "Crash", 50: "High tom 2", 51: "Ride", 54: "Tambourine", 56: "Cowbell", 70: "Shaker" };
let noiseBuf; function noise(ctx) { if (!noiseBuf) { noiseBuf = new AudioBuffer({ length: SR * 2, sampleRate: SR, numberOfChannels: 1 }); const c = noiseBuf.getChannelData(0); let s = 1; for (let i = 0; i < c.length; i++) { s = s * 16807 % 2147483647; c[i] = s / 1073741823.5 - 1; } } const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; return n; }
function drumHit(ctx, out, p, t, v, trap) {
  const g = (peak, dec) => { const x = ctx.createGain(); x.gain.setValueAtTime(peak * v, t); x.gain.exponentialRampToValueAtTime(.0008, t + dec); x.connect(out); return x; };
  const nz = (type, f, q, peak, dec, at = 0) => { const n = noise(ctx), fl = ctx.createBiquadFilter(), x = ctx.createGain(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; x.gain.setValueAtTime(0, t); x.gain.setValueAtTime(peak * v, t + at); x.gain.exponentialRampToValueAtTime(.0008, t + at + dec); n.connect(fl).connect(x).connect(out); n.start(t + at, p % 7 * .1); n.stop(t + at + dec + .02); };
  const tone = (w, f0, f1, sweep, peak, dec) => { const o = ctx.createOscillator(); o.type = w; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + sweep); o.connect(g(peak, dec)); o.start(t); o.stop(t + dec + .02); };
  if (p <= 36) { tone("sine", trap ? 190 : 150, trap ? 42 : 50, .09, 1, trap ? .7 : .38); nz("highpass", 2500, .7, .22, .02); }
  else if (p === 38 || p === 40) { tone("triangle", 230, 165, .05, .5, .15); nz("highpass", trap ? 2200 : 1400, .7, .6, trap ? .16 : .21); }
  else if (p === 39) [0, .011, .023].forEach((a, i) => nz("bandpass", 1500, 1.4, .8, i === 2 ? .2 : .018, a));
  else if (p === 37) { tone("square", 1700, 1500, .02, .28, .04); } else if (p === 42 || p === 44) nz("highpass", 8000, .8, .36, .05); else if (p === 46) nz("highpass", 7500, .8, .36, .36);
  else if (p === 49 || p === 52 || p === 55 || p === 57) nz("highpass", 5000, .5, .42, 1.5); else if (p === 51 || p === 53 || p === 59) { nz("bandpass", 8000, 1.5, .28, .6); tone("square", 3100, 3050, .02, .05, .3); }
  else if (p === 56) { tone("square", 565, 560, .02, .2, .25); tone("square", 845, 840, .02, .2, .25); } else if (p >= 41 && p <= 50) { const f = 85 + (p - 41) * 15; tone("sine", f * 1.6, f, .08, .8, .35); } else nz("bandpass", 6500, 2, .3, .08);
}
// one note; returns a stop(time) function for live playing
function playNote(ctx, out, inst, n, t, dur, kit) {
  const I = INST[inst] || INST.piano, v = clamp(n.v ?? .8, .02, 1);
  if (I.kit) { const b = kit?.get(n.p); if (!b) return () => {}; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; g.gain.value = v; s.connect(g).connect(out); s.start(t); return () => {}; }
  if (I.drum) { drumHit(ctx, out, n.p, t, v, I.trap); return () => {}; }
  const [a, d, s, r] = I.e, f = 440 * 2 ** ((n.p - 69) / 12), g = ctx.createGain(), fl = ctx.createBiquadFilter(), pk = v * .5, sus = Math.max(.0001, pk * s), base = Math.min(18000, I.f[0] * (.6 + f / 660)), os = [];
  fl.type = "lowpass"; fl.Q.value = .8; fl.frequency.setValueAtTime(Math.min(20000, base * (1 + (I.f[1] - 1) * v)), t); fl.frequency.exponentialRampToValueAtTime(base, t + a + d * .5);
  g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(pk, t + a); g.gain.setTargetAtTime(sus, t + a, d / 3); fl.connect(g).connect(out);
  for (const [w, vol, oct, det] of I.w) { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = w; o.detune.value = det; const fr = f * 2 ** oct; if (I.glide) { o.frequency.setValueAtTime(fr * 2.2, t); o.frequency.exponentialRampToValueAtTime(fr, t + .05); } else o.frequency.value = fr; og.gain.value = vol; o.connect(og).connect(fl); o.start(t); os.push(o); }
  const stop = at => { g.gain.cancelScheduledValues(at); const held = at < t + a ? pk * (at - t) / a : sus + (pk - sus) * Math.exp(-(at - t - a) / (d / 3)); g.gain.setValueAtTime(Math.max(.0001, held), at); g.gain.setTargetAtTime(0, at, r / 4); os.forEach(o => o.stop(at + r * 1.6)); };
  if (dur != null) stop(t + Math.max(dur, .02)); return stop;
}
// ---------- effects ----------
const FX = { // name, then each knob: [label, min, max, default, step]
  eq: { n: "Equalizer", p: { low: ["Low dB", -18, 18, 0, .5], mid: ["Mid dB", -18, 18, 0, .5], freq: ["Mid Hz", 200, 6000, 1000, 10], high: ["High dB", -18, 18, 0, .5] } },
  filter: { n: "Filter", p: { hp: ["Cut below Hz", 20, 2000, 20, 5], lp: ["Cut above Hz", 200, 20000, 20000, 50], q: ["Resonance", .5, 12, .7, .1] } },
  comp: { n: "Compressor", p: { th: ["Threshold dB", -60, 0, -20, 1], ratio: ["Ratio", 1, 20, 4, .5], atk: ["Attack s", 0, .2, .005, .001], rel: ["Release s", .02, 1, .15, .01], gain: ["Output dB", -12, 24, 0, .5] } },
  drive: { n: "Distortion", p: { amt: ["Amount", 0, 100, 25, 1], mix: ["Mix %", 0, 100, 100, 1] } },
  chorus: { n: "Chorus", p: { rate: ["Speed Hz", .1, 6, 1, .1], depth: ["Depth ms", .5, 10, 3, .1], mix: ["Mix %", 0, 100, 40, 1] } },
  delay: { n: "Delay", p: { time: ["Time (beats)", .125, 2, .5, .125], fb: ["Repeats %", 0, 90, 35, 1], mix: ["Mix %", 0, 100, 25, 1] } },
  reverb: { n: "Reverb", p: { size: ["Length s", .2, 8, 2, .1], mix: ["Mix %", 0, 100, 25, 1] } },
  vcomp: { n: "Voice compressor", p: { th: ["Threshold dB", -60, 0, -9.5, .5], ratio: ["Ratio", 1, 20, 5.7, .1], atk: ["Attack s", .001, .2, .018, .001], rel: ["Release s", .02, 2, .75, .01], gain: ["Output dB", -12, 24, 6, .5] } },
  gate: { n: "Noise gate", p: { th: ["Threshold dB", -80, -10, -40, .5], ratio: ["Strength", 1, 8, 3, .5], atk: ["Open s", .001, .2, .03, .001], rel: ["Close s", .02, 2, .49, .01] } },
  octaver: { n: "Octaver", p: { dry: ["Your voice %", 0, 150, 50, 1], o1: ["1 octave down %", 0, 150, 50, 1], o2: ["2 octaves down %", 0, 150, 50, 1], tone: ["Tone Hz", 300, 12000, 4000, 50] } },
  phaser: { n: "Phaser", p: { rate: ["Speed Hz", .05, 6, .5, .05], depth: ["Depth %", 0, 100, 60, 1], mix: ["Mix %", 0, 100, 60, 1] } },
  trem: { n: "Tremolo", p: { rate: ["Speed Hz", .5, 16, 5, .5], depth: ["Depth %", 0, 100, 60, 1] } },
  autopan: { n: "Auto pan", p: { rate: ["Speed Hz", .05, 6, .5, .05], depth: ["Width %", 0, 100, 80, 1] } },
  lofi: { n: "Lo-fi", p: { bits: ["Bits", 3, 12, 7, 1], tone: ["Tone Hz", 800, 12000, 4500, 100], mix: ["Mix %", 0, 100, 100, 1] } } };
const TUNES = { // AutoPitch styles: [name, what it does, settings]
  classic: ["Classic", "Snaps to the note", { amt: 1, speed: 0 }], natural: ["Natural", "Gentle correction", { amt: .7, speed: 90 }], modern: ["Modern rap", "Fast, still smooth", { amt: 1, speed: 25 }], duet: ["Duet", "Adds a voice above", { amt: 1, speed: 15, voices: [{ gain: 1 }, { deg: 2, gain: .55 }] }], harmony: ["Big harmony", "Three voices around you", { amt: 1, speed: 15, voices: [{ gain: .9 }, { deg: 2, gain: .5 }, { deg: 4, gain: .45 }, { oct: -1, gain: .45 }] }], octave: ["Low double", "Adds an octave below", { amt: 1, speed: 10, voices: [{ gain: 1 }, { oct: -1, gain: .7 }] }], high: ["High double", "Adds an octave above", { amt: 1, speed: 10, voices: [{ gain: 1 }, { oct: 1, gain: .4 }] }], robot: ["Robot", "Holds one note", { amt: 1, speed: 0, mono: true }] };
// The two BandLab presets below use BandLab's own settings where they are known, tuned against real BandLab renders.
const PRESETS = { // ready-made effect chains
  "Punchy Rap": [["vcomp", { th: -11, ratio: 5.7, atk: .018, rel: .75, gain: 6.5 }], ["gate", { th: -37, ratio: 4, atk: .03, rel: .49 }]],
  "Vocal Octaver": [["octaver", { dry: 50, o1: 75, o2: 50, tone: 2500 }], ["drive", { amt: 8, mix: 60 }], ["eq", { low: -9, mid: 6, freq: 800, high: -10 }], ["filter", { hp: 90, lp: 7500 }], ["chorus", { rate: .5, depth: 1.5, mix: 50 }], ["vcomp", { th: -10, ratio: 8, atk: .002, rel: .2, gain: 0 }]],
  "Clean vocal": [["filter", { hp: 90 }], ["comp", { th: -22, ratio: 3, gain: 3 }], ["eq", { low: -2, mid: 1, freq: 3000, high: 3 }], ["reverb", { size: 1.2, mix: 10 }]],
  "Rap vocal": [["filter", { hp: 110 }], ["comp", { th: -28, ratio: 6, atk: .003, gain: 5 }], ["eq", { low: -3, mid: 3, freq: 3500, high: 3 }], ["delay", { time: .25, fb: 15, mix: 8 }]],
  "Melodic vocal": [["filter", { hp: 120 }], ["comp", { th: -26, ratio: 4, gain: 4 }], ["eq", { low: -3, mid: 2, freq: 4000, high: 5 }], ["chorus", { rate: .6, depth: 2, mix: 18 }], ["delay", { time: .5, fb: 30, mix: 18 }], ["reverb", { size: 2.8, mix: 24 }]],
  "Rage vocal": [["filter", { hp: 130 }], ["comp", { th: -32, ratio: 8, atk: .002, gain: 4 }], ["drive", { amt: 45, mix: 55 }], ["delay", { time: .25, fb: 30, mix: 14 }]],
  "Phone call": [["filter", { hp: 450, lp: 3200, q: 1.2 }], ["drive", { amt: 20, mix: 70 }], ["comp", { th: -25, ratio: 6, gain: 3 }]],
  "Big hall": [["reverb", { size: 5, mix: 45 }]], "Slapback echo": [["delay", { time: .25, fb: 10, mix: 35 }]], "Underwater": [["filter", { lp: 650, q: 2 }], ["chorus", { rate: .3, depth: 6, mix: 50 }], ["reverb", { size: 3, mix: 25 }]],
  "Lo-fi tape": [["lofi", { bits: 8, tone: 4000 }], ["chorus", { rate: .4, depth: 3, mix: 30 }], ["eq", { low: 2, high: -4 }]], "Punchy drums": [["comp", { th: -18, ratio: 4, atk: .02, rel: .1, gain: 3 }], ["eq", { low: 4, mid: -2, freq: 500, high: 3 }]], "Wide and dreamy": [["chorus", { rate: .5, depth: 5, mix: 50 }], ["phaser", { rate: .2, mix: 30 }], ["reverb", { size: 4, mix: 35 }]] };
const MASTERS = { // name, what it does, tone (5 bands), loudness, warmth, width, room, colour. Universal, Fire and Clarity were measured from real BandLab masters
universal: { n: "Universal", d: "Balanced, works for anything", eq: [-.3, -.5, -.3, -.6, .8], gain: 3.9, wide: .45 }, fire: { n: "Fire", d: "Heavy, punchy bass", eq: [.8, -8.9, -9, -8.2, -5.6], gain: 8.9, wide: -.2 }, clarity: { n: "Clarity", d: "Clear, bright highs", eq: [.1, -.5, -1.6, -.4, 2.6], gain: 2.6, wide: .4 }, tape: { n: "Tape", d: "Warm, like old tape", eq: [1.5, 1, 0, -1, -2.5], gain: 2, sat: .9 },
  natural: { n: "Natural", d: "Light touch", eq: [0, 0, 0, 0, .5], gain: 1.5 }, spatial: { n: "Spatial", d: "Wide, with some room", eq: [0, -1, -1, .5, 2], gain: 2.5, wide: .6, room: .12 }, cinematic: { n: "Cinematic", d: "Big and gritty", eq: [2, 0, -1, 1, 2], gain: 2.5, sat: 1.4, wide: .3, room: .06 }, punch: { n: "Punch", d: "Strong bass and highs", eq: [3, -1.5, -1, 1, 3], gain: 3.5 } };
const masterOf = (key, o = {}) => ({ on: true, key, input: -4.5, int: 50, low: 0, mid: 0, high: 0, eq: [...MASTERS[key].eq], gain: MASTERS[key].gain, ...o });
// Beats: 16 steps a bar. x = hit, o = quiet hit. Each line can be longer than one bar.
const BEATS = { Trap: [140, { 36: "x.....x...x.....x.....x..x.x....", 38: "........x.......", 42: "x.x.x.x.x.xxx.x.x.x.x.x.x.x.xxxx", 46: "..............x................." }], Drill: [142, { 36: "x.....x....x....x..x......x.....", 38: "........x...............o...x...", 42: "x..x..x.x..x..x.", 37: "......o.......o." }], "Boom bap": [90, { 36: "x......x..x.....x.x....x..x.....", 38: "....x.......x...", 42: "x.o.x.o.x.o.x.o.", 46: "..............................x." }], House: [124, { 36: "x...x...x...x...", 39: "....x.......x...", 46: "..x...x...x...x.", 42: "o.o.o.o.o.o.o.o." }], Reggaeton: [95, { 36: "x...x...x...x...", 38: "...x..x....x..x.", 42: "x.o.x.o.x.o.x.o." }], Afrobeat: [105, { 36: "x..x..x...x.....", 37: "x..x...x..x.x...", 42: "..x...x...x...x.", 70: "x.oxx.oxx.oxx.ox" }], Rock: [120, { 36: "x.....x.x.......", 38: "....x.......x...", 42: "x.x.x.x.x.x.x.x.", 49: "x..............................." }], "Lo-fi": [80, { 36: "x..x......x.....", 38: "....x.......x..o", 42: "x.xox.x.x.xox.x." }] };
function beatNotes(name) { const out = []; for (const [p, s] of Object.entries(BEATS[name][1])) for (let i = 0; i < 32; i++) { const c = s[i % s.length]; if (c !== ".") out.push({ p: +p, s: i / 4, d: .25, v: c === "x" ? .85 : .4 }); } return out.sort((a, b) => a.s - b.s); }
const chainOf = k => (PRESETS[k] || []).map(([t, v]) => ({ t, on: true, v: { ...v } }));
const fxReady = ctx => ctx.fxReady ??= ctx.audioWorklet.addModule("fx-worklet.js");
const db = x => 10 ** (x / 20), irs = new Map();
function ir(sec) { const k = sec.toFixed(1); if (!irs.has(k)) { const n = Math.ceil(sec * SR), b = new AudioBuffer({ length: n, sampleRate: SR, numberOfChannels: 2 }); let s = 7; for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { s = s * 16807 % 2147483647; const x = s / 1073741823.5 - 1, y = i / n; lp += (x - lp) * (.9 - .65 * y); d[i] = lp * Math.exp(-6.9 * y); } } irs.set(k, b); } return irs.get(k); }
function makeFx(ctx, f, bpm) {
  const v = k => f.v?.[k] ?? FX[f.t].p[k][3], i = ctx.createGain(), o = ctx.createGain(), bq = (type, fr, g, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = fr; if (g != null) b.gain.value = g; if (q) b.Q.value = q; return b; };
  const wet = (first, last) => { const m = v("mix") / 100, w = ctx.createGain(), d = ctx.createGain(); w.gain.value = m; d.gain.value = f.t === "drive" || f.t === "lofi" ? 1 - m : 1 - m * .5; i.connect(d).connect(o); i.connect(first); last.connect(w).connect(o); };
  switch (f.t) {
    case "eq": i.connect(bq("lowshelf", 200, v("low"))).connect(bq("peaking", v("freq"), v("mid"), .9)).connect(bq("highshelf", 5000, v("high"))).connect(o); break;
    case "filter": i.connect(bq("highpass", v("hp"), null, v("q"))).connect(bq("lowpass", v("lp"), null, v("q"))).connect(o); break;
    case "comp": { const c = ctx.createDynamicsCompressor(); c.threshold.value = v("th"); c.ratio.value = v("ratio"); c.attack.value = v("atk"); c.release.value = v("rel"); c.knee.value = 6; o.gain.value = db(v("gain")); i.connect(c).connect(o); break; }
    case "drive": { const w = ctx.createWaveShaper(), k = 1 + v("amt") * .6, n = 2049; w.curve = Float32Array.from({ length: n }, (_, x) => Math.tanh(k * (x / (n - 1) * 2 - 1)) / Math.tanh(k)); w.oversample = "2x"; const g = ctx.createGain(); g.gain.value = 1 / Math.sqrt(1 + v("amt") * .08); w.connect(g); wet(w, g); break; }
    case "chorus": { const d = ctx.createDelay(.05), l = ctx.createOscillator(), g = ctx.createGain(); d.delayTime.value = .015; g.gain.value = v("depth") / 1000; l.frequency.value = v("rate"); l.connect(g).connect(d.delayTime); l.start(); wet(d, d); break; }
    case "delay": { const d = ctx.createDelay(5), g = ctx.createGain(); d.delayTime.value = clamp(v("time") * 60 / bpm, .01, 5); g.gain.value = v("fb") / 100; d.connect(g).connect(d); wet(d, d); break; }
    case "vcomp": case "gate": case "octaver": { const w = new AudioWorkletNode(ctx, f.t, { outputChannelCount: [2], processorOptions: Object.fromEntries(Object.keys(FX[f.t].p).map(k => [k, v(k)])) }); i.connect(w).connect(o); break; }
    case "phaser": { const l = ctx.createOscillator(), g = ctx.createGain(); l.frequency.value = v("rate"); g.gain.value = v("depth") * 24; l.connect(g); l.start(); const a = [350, 700, 1400, 2800].map(fr => { const b = bq("allpass", fr, null, .7); g.connect(b.detune); return b; }); a.reduce((x, y) => x.connect(y)); wet(a[0], a[3]); break; }
    case "trem": { const l = ctx.createOscillator(), g = ctx.createGain(), k = v("depth") / 200; l.frequency.value = v("rate"); g.gain.value = k; o.gain.value = 1 - k; l.connect(g).connect(o.gain); l.start(); i.connect(o); break; }
    case "autopan": { const l = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner(); p.channelCount = 2; p.channelCountMode = "explicit"; l.frequency.value = v("rate"); g.gain.value = v("depth") / 100; l.connect(g).connect(p.pan); l.start(); i.connect(p).connect(o); break; }
    case "lofi": { const w = ctx.createWaveShaper(), n = 2 ** (v("bits") - 1), t = bq("lowpass", v("tone")); w.curve = Float32Array.from({ length: 16385 }, (_, x) => Math.round((x / 8192 - 1) * n) / n); w.connect(t); wet(w, t); break; }
    case "reverb": { const c = ctx.createConvolver(); c.buffer = ir(v("size")); wet(c, c); break; }
  }
  return { i, o };
}
// ---------- end of the chain: optional mastering, then a limiter so nothing blasts ----------
const BANDS = [["lowshelf", 110], ["peaking", 280], ["peaking", 1000], ["peaking", 3500], ["highshelf", 7000]];
function finish(ctx, src, M, dest) {
  let n = src; if (M?.on) { const X = MASTERS[M.key] || {}, q = (M.int ?? 50) / 50, e = q <= 1 ? q : 1 + (q - 1) * .35, flt = (type, f, g) => { if (!g) return; const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = .8; b.gain.value = g; n = n.connect(b); };
    BANDS.forEach(([type, f], i) => flt(type, f, M.eq[i] * e)); flt("lowshelf", 160, M.low); flt("peaking", 1200, M.mid); flt("highshelf", 6000, M.high);
    if (X.sat) { const w = ctx.createWaveShaper(), k = X.sat * q + .01; w.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = (i / 4096 * 2 - 1) * 2; return Math.tanh(k * x) / k; }); w.oversample = "2x"; const a = ctx.createGain(); a.gain.value = .5; n = n.connect(a).connect(w); }
    if (X.room) { const c = ctx.createConvolver(), g = ctx.createGain(), o = ctx.createGain(); c.buffer = ir(1.4); g.gain.value = X.room * q; n.connect(o); n.connect(c).connect(g).connect(o); n = o; }
    if (X.wide) { const W = 1 + X.wide * q, i = ctx.createGain(), s = ctx.createChannelSplitter(2), m = ctx.createChannelMerger(2); i.channelCount = 2; i.channelCountMode = "explicit"; n.connect(i).connect(s); for (const [a, b, g] of [[0, 0, 1 + W], [1, 0, 1 - W], [1, 1, 1 + W], [0, 1, 1 - W]]) { const z = ctx.createGain(); z.gain.value = g / 2; s.connect(z, a); z.connect(m, 0, b); } n = m; }
    const pre = ctx.createGain(), c = ctx.createDynamicsCompressor(), post = ctx.createGain(); pre.gain.value = db(M.input); c.threshold.value = -20; c.ratio.value = Math.max(1, 1 + 1.5 * q); c.knee.value = 12; c.attack.value = .01; c.release.value = .15; post.gain.value = db(M.gain * e + (q < 1 ? (1 - q) * -M.input : (q - 1) * 1.5)); n = n.connect(pre).connect(c).connect(post); }
  const l = ctx.createDynamicsCompressor(), g = ctx.createGain(), w = ctx.createWaveShaper(); l.threshold.value = -1; l.ratio.value = 20; l.knee.value = 0; l.attack.value = .001; l.release.value = .08; g.gain.value = db(-.57) / 4; // -0.57 dB undoes the browser's automatic boost
  w.curve = Float32Array.from({ length: 8193 }, (_, i) => { const x = (i / 8192 * 2 - 1) * 4, a = Math.abs(x); return Math.sign(x) * (a < .9 ? a : .9 + .1 * Math.tanh((a - .9) / .1)); }); n.connect(l).connect(g).connect(w).connect(dest);
}
const rms = b => { let s = 0; for (let k = 0; k < b.numberOfChannels; k++) for (const x of b.getChannelData(k)) s += x * x; return Math.sqrt(s / (b.length * b.numberOfChannels)) + 1e-9; };
async function bandLevels(b) { const o = new OfflineAudioContext(5, b.length, SR), s = o.createBufferSource(), m = o.createChannelMerger(5), mono = o.createGain(), e = [20, 180, 550, 1900, 5000, 20000]; s.buffer = b; mono.channelCount = 1; mono.channelCountMode = "explicit"; s.connect(mono); for (let i = 0; i < 5; i++) { const h = o.createBiquadFilter(), l = o.createBiquadFilter(); h.type = "highpass"; l.type = "lowpass"; h.frequency.value = e[i]; l.frequency.value = e[i + 1]; mono.connect(h).connect(l).connect(m, 0, i); } m.connect(o.destination); s.start(); const r = await o.startRendering(); return [0, 1, 2, 3, 4].map(i => { let t = 0; for (const x of r.getChannelData(i)) t += x * x; return 10 * Math.log10(t / r.length + 1e-9); }); }
// BandLab's own mastering can't be copied, so measure what it did to this song (tone and loudness) and do the same.
async function matchMaster(P, meta, mixPath, eng) {
  if (!meta || meta.bypass || !mixPath) return null; const M = { on: true, preset: meta.preset, input: meta.inputGain || 0, eq: [0, 0, 0, 0, 0], gain: 0, matched: false };
  try { const mix = await eng.load(mixPath), old = P.master; P.master = null; const saved = eng.P; eng.P = () => P; let pre; try { pre = await eng.render(null, true); } finally { eng.P = saved; P.master = old; }
    const L = Math.min(mix.length, pre.length), n = Math.min(L, SR * 40), at = Math.floor((L - n) / 2), cut = b => { const o = new AudioBuffer({ length: n, numberOfChannels: b.numberOfChannels, sampleRate: SR }); for (let i = 0; i < b.numberOfChannels; i++) o.copyToChannel(b.getChannelData(i).subarray(at, at + n), i); return o; }, A = cut(pre), B = cut(mix), want = rms(B), target = await bandLevels(B);
    const run = async () => { const o = new OfflineAudioContext(2, n, SR), s = o.createBufferSource(); s.buffer = A; finish(o, s, M, o.destination); s.start(); return o.startRendering(); };
    for (let k = 0; k < 3; k++) { const r = await run(), d = (await bandLevels(r)).map((x, i) => target[i] - x), avg = 20 * Math.log10(want / rms(r)); M.eq = M.eq.map((x, i) => clamp(x + (d[i] - avg) * .7, -9, 9)); M.gain = clamp(M.gain + avg, -24, 24); }
    for (let k = 0; k < 3; k++) M.gain = clamp(M.gain + 20 * Math.log10(want / rms(await run())), -24, 24); M.matched = true;
  } catch (e) { console.warn("Mastering match:", e.message); } return M;
}
// ---------- audio settings (kept in this browser) ----------
const SET = Object.assign({ mic: "", ch: "mono", gain: 1, ns: false, ec: false, agc: false, out: "", mon: "off", monv: 1, lat: "interactive", fix: 0 }, (() => { try { return JSON.parse(localStorage.audio); } catch { return {}; } })());
function mkCtx() { const c = new AudioContext({ sampleRate: SR, latencyHint: SET.lat }); if (SET.out && c.setSinkId) c.setSinkId(SET.out).catch(() => { }); return c; }
async function openMic(plain) { const a = { echoCancellation: !plain && SET.ec, noiseSuppression: !plain && SET.ns, autoGainControl: !plain && SET.agc, channelCount: { ideal: 2 } }; if (SET.mic) try { return await navigator.mediaDevices.getUserMedia({ audio: { ...a, deviceId: { exact: SET.mic } } }); } catch (e) { if (e.name === "NotAllowedError") throw e; } return navigator.mediaDevices.getUserMedia({ audio: a }); } // falls back if that microphone was unplugged
function micIn(c, st) { const s = c.createMediaStreamSource(st), g = c.createGain(); g.gain.value = SET.gain; if (SET.ch === "left" || SET.ch === "right") { const x = c.createChannelSplitter(2); s.connect(x); x.connect(g, SET.ch === "left" ? 0 : 1); } else { if (SET.ch === "mono") { g.channelCount = 1; g.channelCountMode = "explicit"; } s.connect(g); } return { s, g }; }
const autoLag = (c, st) => (c.outputLatency || 0) + (st.getAudioTracks()[0].getSettings().latency || c.baseLatency || 0);
// ---------- engine ----------
class Engine {
  constructor(getProject, base) { this.P = getProject; this.base = base; this.bufs = new Map(); this.cache = new Map(); this.peaks = new WeakMap(); this.jobs = new Map(); this.ctx = null; this.playing = false; this.pos = 0; this.errors = new Set(); }
  live() { this.ctx ??= mkCtx(); if (this.ctx.state !== "running") this.ctx.resume(); return this.ctx; }
  url(path) { return this.base + path.split("/").map(encodeURIComponent).join("/"); }
  load(path) {
    if (!this.bufs.has(path)) this.bufs.set(path, (async () => { const r = await fetch(this.url(path)); if (!r.ok) throw new Error(`Missing file: ${path}`); return new OfflineAudioContext(1, 1, SR).decodeAudioData(await r.arrayBuffer()); })().catch(e => { this.bufs.delete(path); throw e; }));
    return this.bufs.get(path);
  }
  shifted(path, rate, pitch, tune) {
    const k = JSON.stringify([path, rate, pitch, tune || 0]); if (this.cache.has(k)) return this.cache.get(k);
    const p = (async () => { const b = await this.load(path), chs = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i).slice());
      if (!this.worker) { this.worker = new Worker("stretch-worker.js"); this.worker.onmessage = ({ data }) => { const j = this.jobs.get(data.id); this.jobs.delete(data.id); data.error ? j[1](new Error(data.error)) : j[0](data.chs); }; }
      const id = uid(), r = await new Promise((a, c) => { this.jobs.set(id, [a, c]); this.worker.postMessage({ id, chs, rate, pitch, tune }, chs.map(c => c.buffer)); });
      const o = new AudioBuffer({ length: r[0].length, numberOfChannels: r.length, sampleRate: SR }); r.forEach((c, i) => o.copyToChannel(c, i)); return o; })();
    p.catch(() => this.cache.delete(k)); this.keep(k, p); return p;
  }
  keep(k, p) { this.cache.set(k, p); if (this.cache.size > 160) this.cache.delete(this.cache.keys().next().value); }
  // Can this clip be cut straight from BandLab's own rendered track (exact original sound)?
  original(t, c) { return !!(t.stem && t.useStem && !(t.tune && t.stemOct) && c.stem && !c.edited && c.shift >= -1e-4 && (c.loop > 0 || c.shift + c.len <= c.stem.len + .02)); }
  async kit(t) { const m = new Map(); await Promise.all(Object.entries(t.kit || {}).map(async ([n, s]) => { const x = this.P().src[s]; if (x?.path) try { m.set(+n, await this.load(x.path)); } catch (e) { this.errors.add(e.message); } })); return m; }
  notesIn(c) { // notes this clip plays, in seconds from its start
    const s = this.P().src[c.src], b = 60 / this.P().bpm, out = []; if (!s?.notes) return out;
    const add = (from, base, lim) => { for (const n of s.notes) { const ns = n.s * b - from; if (ns >= -1e-4 && ns < lim - 1e-4) out.push({ p: n.p, v: n.v, at: base + Math.max(0, ns), d: Math.min(n.d * b, lim - ns) }); } };
    if (c.loop > 0) { let x = -(((c.shift % c.loop) + c.loop) % c.loop); for (; x < c.len; x += c.loop) { const cut = Math.max(0, -x); add(c.off + cut, x + cut, Math.min(c.loop - cut, c.len - x - cut)); } } else add(c.off + c.shift, 0, c.len);
    return out;
  }
  async source(t, c) {
    if (this.original(t, c)) { const b = t.tune ? await this.shifted(t.stem, 1, 0, t.tune) : await this.load(t.stem); let L = c.stem.len; if (c.loop > 0) L = Math.max(1, Math.floor((c.stem.len + .01) / c.loop)) * c.loop; return { b, base: c.stem.at, loop: c.loop > 0 && c.shift + c.len > c.stem.len + .01 ? L : 0, shift: c.shift, tail: 0, orig: true }; }
    const s = this.P().src[c.src]; if (!s) return null;
    if (s.notes) {
      const ns = this.notesIn(c), k = "n" + JSON.stringify([t.inst, t.inst === "sampler" ? t.kit : 0, c.len, ns]);
      if (!this.cache.has(k)) this.keep(k, (async () => { const tail = 1.5, oc = new OfflineAudioContext(2, Math.ceil((c.len + tail) * SR), SR), kit = INST[t.inst]?.kit ? await this.kit(t) : null, g = oc.createGain(); g.gain.value = .8; g.connect(oc.destination); ns.forEach(n => playNote(oc, g, t.inst, n, n.at, n.d, kit)); return oc.startRendering(); })());
      return { b: await this.cache.get(k), base: 0, loop: 0, shift: 0, tail: 1.5 };
    }
    if (!s.path) return null; const b = c.rate !== 1 || c.pitch || c.tune || t.tune ? await this.shifted(s.path, c.rate, c.pitch, c.tune || t.tune) : await this.load(s.path);
    return { b, base: c.off, loop: c.loop || 0, shift: c.shift, tail: 0 };
  }
  async prepare(tracks) { // decode everything first, so playback starts in sync
    const m = new Map(); this.errors.clear(); await Promise.all((tracks || this.P().tracks).flatMap(t => t.clips.map(async c => { try { const s = await this.source(t, c); s ? m.set(c.id, s) : this.errors.add(`No sound saved for "${c.name}"`); } catch (e) { this.errors.add(e.message); } }))); return m;
  }
  level(t) { const P = this.P(), solo = P.tracks.some(x => x.solo); if (t.mute || (solo && !t.solo)) return 0; return t.vol; }
  panOf(t) { return clamp(t.pan, -1, 1); }
  static at(pts, x) { if (x <= pts[0].t) return pts[0].v; for (let i = 1; i < pts.length; i++) if (x < pts[i].t) { const a = pts[i - 1], b = pts[i]; return a.v + (b.v - a.v) * (x - a.t) / Math.max(1e-6, b.t - a.t); } return pts.at(-1).v; }
  static ramp(param, pts, from, t0) { param.setValueAtTime(Engine.at(pts, from), t0); for (const p of pts) if (p.t > from) param.linearRampToValueAtTime(p.v, t0 + p.t - from); }
  channel(ctx, t, out, from, t0) {
    const P = this.P(), i = ctx.createGain(), au = ctx.createGain(), vol = ctx.createGain(), pan = ctx.createStereoPanner(); pan.channelCount = 2; pan.channelCountMode = "explicit"; let last = i, raw = i; if (t.bfx?.length && t.clips.some(c => !this.original(t, c))) { raw = ctx.createGain(); let l = raw; for (const f of t.bfx) { const x = makeFx(ctx, f, P.bpm); l.connect(x.i); l = x.o; } l.connect(i); }
    for (const f of t.fx || []) if (f.on) { const x = makeFx(ctx, f, P.bpm); last.connect(x.i); last = x.o; }
    vol.gain.value = this.level(t); pan.pan.value = this.panOf(t); last.connect(au).connect(vol).connect(pan).connect(out);
    if (t.autoVol?.length) Engine.ramp(au.gain, t.autoVol.map(p => ({ t: p.t, v: p.v / Math.max(.001, t.vol0 || 1) })), from, t0);
    if (t.autoPan?.length) Engine.ramp(pan.pan, t.autoPan.map(p => ({ t: p.t, v: clamp(p.v, -1, 1) })), from, t0); return { i, raw, vol, pan };
  }
  sched(ctx, chans, srcs, t0, from, to, reg) {
    for (const t of this.P().tracks) for (const c of t.clips) {
      const s = srcs.get(c.id), ch = chans.get(t.id); if (!s || !ch) continue; const end = c.start + c.len + s.tail; if (end <= from || c.start >= to) continue;
      const a = Math.max(from, c.start), z = Math.min(to, end), when = t0 + a - from; let sh = s.shift + a - c.start; const n = ctx.createBufferSource(), g = ctx.createGain(); n.buffer = s.b;
      if (s.loop > 0) { n.loop = true; n.loopStart = s.base; n.loopEnd = Math.min(s.b.duration, s.base + s.loop); sh = ((sh % s.loop) + s.loop) % s.loop; }
      const pos = s.base + sh; if (pos >= s.b.duration || pos < 0 && -pos >= z - a) continue;
      const e = c.start + c.len, k = s.orig || !c.baked ? { gain: 1, fi: 0, fo: 0 } : c.baked, G = c.gain * k.gain, fi = Math.max(c.fi || 0, k.fi, .002), fo = Math.max(c.fo || 0, k.fo, s.tail ? 0 : .002), pts = [{ t: c.start, v: 0 }, { t: c.start + Math.min(fi, c.len), v: G }]; if (fo) { pts.push({ t: Math.max(e - fo, c.start + Math.min(fi, c.len)), v: G }, { t: e, v: 0 }); }
      Engine.ramp(g.gain, pts, a, when); n.connect(g).connect(s.orig ? ch.i : ch.raw); n.start(when + Math.max(0, -pos), Math.max(0, pos)); n.stop(when + z - a); reg?.add(n); n.onended = () => { reg?.delete(n); g.disconnect(); };
    }
  }
  length() { return Math.max(0, ...this.P().tracks.flatMap(t => t.clips.map(c => c.start + c.len))); }
  async play(from = this.pos, { cycle, onend } = {}) {
    const run = this.run = uid(), ctx = this.live(), [srcs] = await Promise.all([this.prepare(), fxReady(ctx)]); if (this.run !== run) return false; this.halt(); this.run = run;
    if (cycle && (from >= cycle[1] - .01 || from < cycle[0])) from = cycle[0]; this.master = ctx.createGain(); this.master.gain.value = this.P().volume; this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024; finish(ctx, this.master, this.P().master, this.meter); this.meter.connect(ctx.destination);
    const t0 = ctx.currentTime + .08; this.chans = new Map(this.P().tracks.map(t => [t.id, this.channel(ctx, t, this.master, from, t0)])); this.nodes = new Set(); this.segs = [{ t0, from, to: cycle ? cycle[1] : Infinity }]; this.sched(ctx, this.chans, srcs, t0, from, cycle ? cycle[1] : Infinity, this.nodes); this.playing = true;
    let beat = null; const tick = () => { if (this.run !== run) return; const now = ctx.currentTime, P = this.P(); let s = this.segs.at(-1);
      if (cycle && s.t0 + s.to - s.from < now + .2) { s = { t0: s.t0 + s.to - s.from, from: cycle[0], to: cycle[1] }; this.segs.push(s); if (this.segs.length > 3) this.segs.shift(); this.sched(ctx, this.chans, srcs, s.t0, s.from, s.to, this.nodes); beat = null; }
      if (P.click || this.recording) { const b = 60 / P.bpm * 4 / P.sig[1]; beat ??= Math.ceil((Math.max(s.from, s.from + now - s.t0)) / b - 1e-6); for (; ;) { const x = beat * b; if (x >= s.to || s.t0 + x - s.from > now + .15) break; if (s.t0 + x - s.from >= now) this.tock(s.t0 + x - s.from, beat % P.sig[0] === 0); beat++; } } else beat = null;
      if (!cycle && !this.recording && this.now() > this.length() + 1.5) { this.stop(); onend?.(); } };
    this.timer = setInterval(tick, 30); tick(); return true;
  }
  tock(t, hi) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.value = hi ? 1600 : 1100; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .04); o.connect(g).connect(c.destination); o.start(t); o.stop(t + .05); }
  now() { if (!this.playing) return this.pos; const n = this.ctx.currentTime - (this.ctx.outputLatency || 0); let s = this.segs[0]; for (const x of this.segs) if (x.t0 <= n) s = x; return Math.max(s.from, s.from + n - s.t0); }
  halt() { clearInterval(this.timer); this.nodes?.forEach(n => { try { n.stop(); } catch {} }); const m = this.master; if (m) { m.gain.setTargetAtTime(0, this.ctx.currentTime, .01); setTimeout(() => m.disconnect(), 80); } this.master = null; this.nodes = null; this.playing = false; this.run = null; }
  stop() { if (this.playing) this.pos = this.now(); this.halt(); }
  mix() { if (!this.playing) return; const n = this.ctx.currentTime; this.master.gain.setTargetAtTime(this.P().volume, n, .01); for (const t of this.P().tracks) { const c = this.chans.get(t.id); if (c) { c.vol.gain.setTargetAtTime(this.level(t), n, .01); if (!t.autoPan?.length) c.pan.pan.setTargetAtTime(this.panOf(t), n, .01); } } }
  async render(only, raw) { const L = this.length(); if (!L) throw new Error("There's nothing to export yet"); const srcs = await this.prepare(only ? [only] : null), oc = new OfflineAudioContext(2, Math.ceil((L + 2) * SR), SR), m = oc.createGain(); m.gain.value = this.P().volume; await fxReady(oc); only || raw ? m.connect(oc.destination) : finish(oc, m, this.P().master, oc.destination);
    const ch = new Map((only ? [only] : this.P().tracks).map(t => [t.id, this.channel(oc, t, m, 0, 0)])); this.sched(oc, ch, srcs, 0, 0, Infinity); return oc.startRendering(); }
  peak(b) { if (!this.peaks.has(b)) { const c = b.getChannelData(0), n = Math.ceil(c.length / 256), o = new Float32Array(n); for (let i = 0; i < n; i++) { let m = 0; for (let j = i * 256, e = Math.min(j + 256, c.length); j < e; j += 2) { const a = Math.abs(c[j]); if (a > m) m = a; } o[i] = m; } this.peaks.set(b, o); } return this.peaks.get(b); }
}
// ---------- BandLab project -> studio project ----------
function bandlabFx(t) { // the BandLab effects we can recreate, used when a clip no longer plays from BandLab's render
  if (t.preset === "punchyRap") return chainOf("Punchy Rap"); if (/^vocalOctaver/.test(t.preset || "")) return chainOf("Vocal Octaver"); const o = [], on = (k, v) => o.push({ t: k, on: true, v });
  for (const e of t.effects || []) { const p = e.params || {}; if (e.bypass) continue; if (e.slug === "backCompr") on("vcomp", { th: clamp(-(+p.threshold || 9.5), -60, 0), ratio: +p.ratio || 4, atk: +p.attack || .02, rel: +p.release || .5, gain: +p.makeupGain || 0 }); else if (e.slug === "expGate") on("gate", { th: clamp((+p.threshold || -44) + 3, -80, -10), ratio: 4, atk: +p.attack || .03, rel: +p.release || .5 }); else if (e.slug === "threeBandEq") on("eq", { low: +p.lowGain || 0, mid: +p.midGain || 0, freq: +p.midFreq || 1000, high: +p.highGain || 0 }); else if (e.slug === "octaver") on("octaver", { dry: 50, o1: 75, o2: 50, tone: 2500 }); else if (/chorus|dimensionD|bossCE5/.test(e.slug)) on("chorus", { rate: .5, depth: 2, mix: 40 }); else if (/reverb|univerb/i.test(e.slug)) on("reverb", { size: 2, mix: 18 }); else if (/delay/i.test(e.slug)) on("delay", { time: .5, fb: 30, mix: 18 }); else if (/overdrive|tubeScreamer/.test(e.slug)) on("drive", { amt: 12, mix: 60 }); }
  return o; }
const COLORS = ["#e0533d", "#d98a29", "#b9a52b", "#5fa648", "#2fa08c", "#3b8fc9", "#6f78d8", "#a867c9", "#cf5c94"];
const newTrack = (type, i, o = {}) => ({ id: uid(), name: type === "audio" ? "Audio" : type === "drums" ? "Drums" : "Instrument", type, inst: type === "drums" ? "drums" : "piano", vol: 1, vol0: 1, pan: 0, pan0: 0, mute: false, solo: false, color: COLORS[i % COLORS.length], fx: [], clips: [], ...o });
const newClip = o => ({ id: uid(), name: "Clip", start: 0, len: 1, off: 0, shift: 0, loop: 0, rate: 1, pitch: 0, gain: 1, fi: 0, fo: 0, ...o });
const blank = name => ({ v: 1, name, bpm: 120, sig: [4, 4], key: "", lyrics: "", volume: 1, click: false, tracks: [], src: {} });
function guessInst(t) { const s = JSON.stringify([t.soundbank, t.type, t.name]).toLowerCase(); if (t.samplerKit) return "sampler"; const r = [[/drum|kit|percussion|beat/, /trap|808|hip/.test(s) ? "trap" : "drums"], [/808|sub/, "sub"], [/bass/, "bass"], [/rhodes|electric-piano|epiano|e-piano|wurl/, "epiano"], [/piano|grand|keys/, "piano"], [/organ/, "organ"], [/string|violin|cello|orchest/, "strings"], [/pad|choir|ambient|atmos/, "pad"], [/brass|trumpet|horn|sax/, "brass"], [/pluck|harp|kalimba/, "pluck"], [/guitar|uke/, "guitar"], [/bell|music-box|mallet|marimba|vibra/, "bell"], [/square|chip|8-bit/, "square"], [/lead|synth|saw/, "lead"]]; return r.find(([x]) => x.test(s))?.[1] || "piano"; }
async function importBandLab({ project, revision: r, backup }, eng) {
  const f = backup?.files || {}, P = blank(project?.name || "Untitled"), warn = []; if (!r) { P.warn = ["This project's saved state is missing."]; return P; }
  const m = r.metronome || {}; P.bpm = +m.bpm || 120; P.sig = [m.signature?.notesCount || 4, m.signature?.noteValue || 4]; P.key = r.key || ""; P.lyrics = typeof r.lyrics === "string" ? r.lyrics : r.lyrics?.content || ""; P.volume = r.volume ?? 1;
  const used = new Set((r.tracks || []).flatMap(t => [...(t.regions || []).map(x => x.sampleId), ...(t.samplerKit?.sampleIds || [])])); let lost = 0;
  await Promise.all([...used].filter(Boolean).map(async id => { const p = f[`sample:${id}`]?.path, meta = (r.samples || []).find(s => s.id === id); if (!p) { lost++; P.src[id] = meta?.isMidi ? { notes: [] } : { missing: true }; return; }
    if (/\.mid$/i.test(p)) { try { P.src[id] = { notes: parseMidi(await (await fetch(eng.url(p))).arrayBuffer()) }; } catch { lost++; P.src[id] = { notes: [] }; } } else P.src[id] = { path: p }; }));
  const pts = a => (a || []).map(p => ({ t: p.position, v: p.value })).filter(p => isFinite(p.t) && isFinite(p.v)).sort((a, b) => a.t - b.t);
  P.tracks = [...(r.tracks || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((t, i) => {
    const midi = (t.regions || []).some(x => P.src[x.sampleId]?.notes) || (!t.regions?.length && !/voice|audio|guitar/.test(t.type || "")), inst = guessInst(t), stem = f[`stem:${t.id}`]?.path || null, pan = +t.pan || 0, vol = t.volume ?? 1;
    const T = newTrack(midi ? (INST[inst].drum || inst === "sampler" ? "drums" : "inst") : "audio", i, { id: t.id || uid(), name: t.name || "Track", inst, vol, vol0: vol || 1, pan, pan0: pan, mute: !!t.isMuted, solo: !!t.isSolo, stem, useStem: !!stem, autoVol: pts(t.automation?.volume), autoPan: pts(t.automation?.pan), bfx: midi ? [] : bandlabFx(t), stemOct: /octav/i.test(JSON.stringify([t.preset, t.effects])), bandlab: { sound: typeof t.soundbank === "string" ? t.soundbank : t.soundbank?.name || t.soundbank?.slug || "", effects: t.effectsData?.displayName || t.preset || "" } });
    if (t.samplerKit?.sampleIds) T.kit = Object.fromEntries(t.samplerKit.sampleIds.map((s, k) => [36 + k, s]));
    T.clips = (t.regions || []).filter(x => x.endPosition > x.startPosition).map(x => newClip({ id: x.id || uid(), name: x.name || T.name, src: x.sampleId, start: x.startPosition, len: x.endPosition - x.startPosition, off: x.sampleOffset || 0, loop: x.loopLength || 0, rate: x.playbackRate || 1, pitch: x.pitchShift || 0, gain: x.gain ?? 1, fi: x.fadeIn || 0, fo: x.fadeOut || 0, baked: { gain: x.gain ?? 1, fi: x.fadeIn || 0, fo: x.fadeOut || 0 }, o: { rate: x.playbackRate || 1, pitch: x.pitchShift || 0, src: x.sampleId, bpm: P.bpm }, stem: stem ? { at: x.startPosition, len: x.endPosition - x.startPosition } : null }));
    // The rendered track already contains each clip's own volume and fades, so start those at neutral.
    if (stem) T.clips.forEach(c => { c.gain = 1; c.fi = c.fo = 0; }); return T; });
  if (lost) warn.push(`${lost} sound file${lost > 1 ? "s are" : " is"} missing from this backup.`); if (P.tracks.some(t => t.clips.length && !t.stem)) warn.push("Some tracks were saved without their BandLab effects, so they will sound drier than the original.");
  P.master = await matchMaster(P, r.mastering, f["render:original"]?.path || f["render:wav"]?.path, eng); P.warn = warn; return P;
}
