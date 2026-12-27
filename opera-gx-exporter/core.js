// Backup engine. Read-only on BandLab, except asking it to prepare download files (what its own Download button does).
"use strict";
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Stopped extends Error {}
class Fatal extends Error {}
class HttpError extends Error { constructor(status, where) { super(`HTTP ${status} on ${where}`); this.status = status; } }
const cleanUrl = u => String(u).split("?")[0]; // signed links and tokens never reach logs
const id8 = id => String(id).replace(/-/g, "").slice(0, 8);

function safeName(s, max = 60) {
  let n = String(s ?? "").normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_").replace(/\s+/g, " ").trim();
  n = Array.from(n).slice(0, max).join("").replace(/[. ]+$/, "");
  if (!n) n = "Untitled";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? "_" + n : n;
}

async function pool(items, n, fn) {
  const q = items.slice(); let err;
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => {
    while (q.length && !err) { try { await fn(q.shift()); } catch (e) { err ??= e; } }
  }));
  if (err) throw err;
}

// Work out what a file really is from its first bytes, so an error page is never saved as audio.
async function sniff(blob) {
  const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer()), s = String.fromCharCode(...b);
  if (/^(RIFF|RF64)/.test(s) && s.slice(8, 12) === "WAVE") return "wav";
  if (s.startsWith("RIFF") && s.slice(8, 12) === "WEBP") return "webp";
  if (s.startsWith("MThd")) return "mid";
  if (s.slice(4, 8) === "ftyp") return "m4a";
  if (s.startsWith("fLaC")) return "flac";
  if (s.startsWith("OggS")) return "ogg";
  if (s.startsWith("FORM")) return "aif";
  if (s.startsWith("\x89PNG")) return "png";
  if (s.startsWith("GIF8")) return "gif";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (s.startsWith("ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  return null;
}
const AUDIO = ["wav", "m4a", "mp3", "flac", "ogg", "aif"], IMAGE = ["jpg", "png", "webp", "gif"];

class Backup {
  constructor({ env, opts, log = () => {}, onStatus = () => {} }) {
    Object.assign(this, { env, opts, log, onStatus });
    this.stop = false; this.bytes = 0; this.blocked = new Set();
    this.pollMs = env.pollMs ?? 5000; this.pollLimit = env.pollLimit ?? 300000; this.retryMs = env.retryMs ?? 1500;
  }
  check() { if (this.stop) throw new Stopped("Stopped"); }

  async api(path, { method = "GET", retries = 4 } = {}) {
    const url = this.env.api + path; let renewed = false;
    for (let i = 0; ; i++) {
      this.check();
      const token = await this.env.token(false); let r;
      try {
        r = await fetch(url, { method, credentials: "omit", cache: "no-store", headers: {
          Authorization: `Bearer ${token}`, Accept: "application/json", "X-Client-Id": "BandLab-Web", "X-Client-Version": "10.3.24" } });
      } catch (e) {
        if (i >= retries) throw new Error(`No connection to ${cleanUrl(path)}`);
        await sleep(this.retryMs * 2 ** i); continue;
      }
      if (r.ok) { const t = await r.text(); return t ? JSON.parse(t) : {}; }
      if (r.status === 401 && !renewed) { renewed = true; await this.env.token(true); continue; }
      if (r.status === 401) throw new Fatal("BandLab says you're logged out. Log in at bandlab.com in this browser, then start again.");
      if ((r.status === 429 || r.status >= 500) && i < retries) {
        const ra = Number(r.headers.get("Retry-After"));
        await sleep(ra > 0 ? Math.min(ra, 120) * 1000 : this.retryMs * 2 ** i * (r.status === 429 ? 4 : 1)); continue;
      }
      throw new HttpError(r.status, cleanUrl(path));
    }
  }

  async blob(url, kinds) {
    for (let i = 0; ; i++) {
      this.check(); let r;
      try {
        r = await fetch(url, { credentials: "omit", cache: "no-store" });
        if (r.ok) {
          const b = await r.blob(), len = Number(r.headers.get("Content-Length"));
          if (!b.size) throw new Error("empty file");
          if (len && !r.headers.get("Content-Encoding") && len !== b.size) throw new Error("file was cut off");
          const ext = await sniff(b);
          if (kinds && !kinds.includes(ext)) throw Object.assign(new Error(`not the expected kind of file (${ext ?? "unknown"})`), { final: true });
          return { b, ext };
        }
      } catch (e) {
        if (e.final) throw e;
        if (i >= 3) {
          if (e instanceof TypeError) { this.blocked.add(new URL(url).origin); throw new Error(`Could not reach ${new URL(url).host}`); }
          throw e;
        }
        await sleep(this.retryMs * 2 ** i); continue;
      }
      if ((r.status === 429 || r.status >= 500) && i < 3) { await sleep(this.retryMs * 2 ** i); continue; }
      throw new HttpError(r.status, cleanUrl(url));
    }
  }

  async write(dir, name, data) {
    try {
      const h = await dir.getFileHandle(name, { create: true }), w = await h.createWritable();
      try { await w.write(data); await w.close(); } catch (e) { try { await w.abort(); } catch {} throw e; }
      const size = (await h.getFile()).size, want = data.size ?? new Blob([data]).size;
      if (size !== want) throw new Error("saved size does not match");
      this.bytes += size; return size;
    } catch (e) {
      if (e.name === "QuotaExceededError") throw new Fatal("The drive is full. Free up space or pick a folder on another drive, then start again: finished files are kept.");
      if (["NotAllowedError", "NotFoundError"].includes(e.name)) throw new Fatal("I lost access to the backup folder. Pick it again and restart: finished files are kept.");
      throw e;
    }
  }
  async readJson(dir, name) { try { return JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text()); } catch { return null; } }

  // ---------- list everything ----------
  async pages(path) {
    const out = []; let after = null; const seen = new Set();
    do {
      const r = await this.api(`${path}${path.includes("?") ? "&" : "?"}limit=30${after ? `&after=${encodeURIComponent(after)}` : ""}`);
      out.push(...(r.data ?? []));
      after = r.paging?.cursors?.after ?? null;
      if (after && (seen.has(after) || !(r.data ?? []).length)) break;
      seen.add(after);
    } while (after);
    return out;
  }

  async scan() {
    this.me = await this.api("/v1.3/me");
    const u = `/v1.3/users/${this.me.id}`, map = new Map(); this.scanProblems = [];
    const add = (list, from) => list.forEach(s => { const x = map.get(s.id); x ? x.from.push(from) : map.set(s.id, { song: s, from: [from] }); });
    const sources = [["recent", `${u}/songs`], ["mine", `${u}/songs?authorId=${this.me.id}`], ["collaborations", `${u}/songs?collaboration=true`],
      ["bands", `${u}/songs?author=band`], ["deleted", `${u}/songs?status=deleted`]];
    const one = async (n, p, required) => {
      try { add(await this.pages(p), n); }
      catch (e) { if (required || e instanceof Fatal || e instanceof Stopped) throw e; this.scanProblems.push(`${n}: ${e.message}`); }
    };
    for (const [n, p] of sources) await one(n, p, n === "recent");
    try { for (const b of await this.pages(`${u}/bands`)) await one(`band: ${b.name}`, `/v1.3/bands/${b.id}/songs`); }
    catch (e) { if (e instanceof Fatal || e instanceof Stopped) throw e; this.scanProblems.push(`bands list: ${e.message}`); }
    return this.projects = [...map.values()].map(p => ({ ...p, deleted: p.from.every(f => f === "deleted") }));
  }

  // ---------- one project ----------
  async prepared(path) { // ask BandLab to render a file, then wait for its link
    let r = await this.api(path, { method: "POST" }); const end = Date.now() + this.pollLimit;
    while (!r.url) {
      if (Date.now() > end) throw new Error("BandLab took too long to prepare this file");
      await sleep(this.pollMs); this.check();
      try { r = await this.api(path); } catch (e) { if (e instanceof HttpError && [404, 409].includes(e.status)) r = {}; else throw e; }
    }
    return r.url;
  }

  static sampleList(rev) {
    const m = new Map(); (rev.samples ?? []).forEach(s => s?.id && m.set(s.id, s));
    const walk = o => { if (Array.isArray(o)) return o.forEach(walk); if (!o || typeof o !== "object") return;
      for (const [k, v] of Object.entries(o)) {
        if (k === "sampleId" && typeof v === "string") { if (!m.has(v)) m.set(v, { id: v, found: true }); }
        else if (k === "sampleIds" && Array.isArray(v)) v.forEach(x => typeof x === "string" && !m.has(x) && m.set(x, { id: x, found: true }));
        else walk(v);
      } };
    walk(rev.tracks); return [...m.values()].filter(s => /^[\w-]{8,}$/.test(s.id));
  }

  async sample(s) {
    const link = f => this.api(`/v2.0/uploads/samples/${s.id}?format=${f}`).then(r => r.value ?? r.url ?? r.file);
    const tries = s.isMidi ? [[() => s.file, ["mid"]], [() => link("mid"), ["mid"]]]
      : [[() => link("wav"), AUDIO], [() => s.file, AUDIO], [() => link("m4a"), AUDIO], [() => `${this.env.statics}/samples-formatted/${s.id}/${s.id}.m4a`, AUDIO]];
    if (s.found) tries.push([() => link("mid"), ["mid"]]);
    let last;
    for (const [get, kinds] of tries) {
      try { const u = await get(); if (u) return await this.blob(u, kinds); }
      catch (e) { if (e instanceof Fatal || e instanceof Stopped) throw e; last = e; }
    }
    throw last ?? new Error("BandLab gave no download link");
  }

  async getRevision(id) {
    try { return await this.api(`/v1.3/revisions/${id}?edit=true`); }
    catch (e) { if (e instanceof HttpError && [400, 403, 404].includes(e.status)) return this.api(`/v1.3/revisions/${id}?edit=false`); throw e; }
  }

  async project(root, p) {
    const S = p.song, label = S.name || "Untitled", say = t => this.onStatus(S.id, t); say("Reading project");
    let song = S; try { song = await this.api(`/v1.3/songs/${S.id}`); } catch (e) { if (!(e instanceof HttpError)) throw e; }
    const revId = song.revision?.id ?? S.revision?.id ?? S.revisionId;
    if (!revId) throw new Error("BandLab did not give a version to download");
    const rev = await this.getRevision(revId);
    // A project edited since the last backup gets a new folder, so an older good copy is never overwritten.
    const base = `${safeName(label)} [${id8(S.id)}]`; let dir, man, name;
    for (const n of [base, `${base} v-${id8(revId)}`]) {
      name = n; dir = await root.getDirectoryHandle(n, { create: true }); man = await this.readJson(dir, "backup.json");
      if (!man || man.revisionId === revId) break;
    }
    man ??= { projectId: S.id, revisionId: revId, files: {} }; Object.assign(man, { name: label, folder: name, problems: [], notes: [] });
    const save = () => this.write(dir, "backup.json", JSON.stringify(man, null, 1)); let saving = Promise.resolve();
    const has = async k => { const f = man.files[k]; if (!f) return false;
      try { let d = dir; const parts = f.path.split("/"); for (const x of parts.slice(0, -1)) d = await d.getDirectoryHandle(x);
        return (await (await d.getFileHandle(parts.at(-1))).getFile()).size === f.size; } catch { return false; } };
    const put = async (key, sub, stem, get, critical = true) => { // one file: skip if done, record failures, carry on
      if (await has(key)) return;
      try {
        const { b, ext } = await get(), d = sub ? await dir.getDirectoryHandle(sub, { create: true }) : dir, fn = `${stem}.${ext}`;
        const size = await this.write(d, fn, b); man.files[key] = { path: (sub ? sub + "/" : "") + fn, size };
        await (saving = saving.then(save, save));
      } catch (e) {
        if (e instanceof Fatal || e instanceof Stopped) throw e;
        (critical ? man.problems : man.notes).push({ file: key, error: e.message }); this.log(`${label}: ${key}: ${e.message}`);
      }
    };

    await this.write(dir, "project.json", JSON.stringify(song, null, 1));
    await this.write(dir, "revision.json", JSON.stringify(rev, null, 1));
    await this.write(dir, "details.txt", Backup.details(song, rev));
    const lyr = typeof rev.lyrics === "string" ? rev.lyrics : rev.lyrics?.content; if (lyr) await this.write(dir, "lyrics.txt", lyr);

    say("Thumbnail"); if (song.picture?.url) await put("thumbnail", "", "thumbnail", () => this.blob(song.picture.url, IMAGE));
    const tracks = rev.tracks ?? [], filled = tracks.filter(t => (t.regions ?? []).length), samples = Backup.sampleList(rev);

    // BandLab keeps empty placeholders (0 seconds, no file) that no clip uses. Note them, but they aren't missing sounds.
    const inUse = new Set(Backup.sampleList({ tracks: tracks.map(t => ({ regions: t.regions, patterns: t.patterns, samplerKit: t.samplerKit })) }).map(s => s.id));
    const blank = samples.filter(s => s.status === "Empty" && !s.file && !s.duration && !inUse.has(s.id));
    if (blank.length) { man.notes.push({ file: "placeholders", error: `${blank.length} empty BandLab placeholders skipped (no clip uses them)` }); blank.forEach(s => samples.splice(samples.indexOf(s), 1)); }
    let n = 0; say(`Audio and MIDI 0/${samples.length}`);
    await pool(samples, 4, async s => { await put(`sample:${s.id}`, s.isMidi ? "midi" : "audio", s.id, () => this.sample(s)); say(`Audio and MIDI ${++n}/${samples.length}`); });

    const mix = rev.mixdown;
    if (mix && (mix.file || mix.status === "Ready")) {
      say("Final render");
      if (mix.file) await put("render:original", "render", "mixdown-original", () => this.blob(mix.file, AUDIO));
      if (mix.waveform) await put("render:waveform", "render", "waveform", async () => { const r = await fetch(mix.waveform); if (!r.ok) throw new HttpError(r.status, "waveform"); return { b: await r.blob(), ext: "json" }; }, false);
      if (this.opts.wav) await put("render:wav", "render", "mixdown", async () => this.blob(await this.prepared(`/v1.3/revisions/${revId}/mixdown/download-options/wav-44100-16bit`), ["wav"]));
    } else if (filled.length) man.problems.push({ file: "render", error: `BandLab has no finished render (status: ${mix?.status ?? "none"})` });
    else man.notes.push({ file: "render", error: "Empty project, nothing to render" });

    if (this.opts.stems && filled.length) {
      n = 0; say(`Tracks with effects 0/${filled.length}`);
      await pool(filled, 3, async t => {
        const i = tracks.indexOf(t) + 1;
        await put(`stem:${t.id}`, "tracks-with-effects", `${String(i).padStart(2, "0")} ${safeName(t.name || t.type || "Track", 40)}`,
          async () => this.blob(await this.prepared(`/v1.3/revisions/${revId}/tracks/${t.id}/download-options/aac-44100-16bit-192kbps`), AUDIO));
        say(`Tracks with effects ${++n}/${filled.length}`);
      });
    }
    if (this.opts.history) {
      const vd = await dir.getDirectoryHandle("older-versions", { create: true }); let pid = rev.parentId, k = 0; const seen = new Set([revId]);
      while (pid && !seen.has(pid) && k < 200) {
        seen.add(pid); say(`Older versions ${++k}`); let old;
        try { old = (await this.readJson(vd, `${pid}.json`)) ?? await this.getRevision(pid); }
        catch (e) { if (!(e instanceof HttpError)) throw e; man.notes.push({ file: `version:${pid}`, error: e.message }); break; }
        await this.write(vd, `${pid}.json`, JSON.stringify(old, null, 1));
        if (old.mixdown?.file) await put(`version:${pid}`, "older-versions", pid, () => this.blob(old.mixdown.file, AUDIO), false);
        pid = old.parentId;
      }
    }
    man.expected = { samples: samples.length, tracksWithAudio: filled.length }; man.options = { ...this.opts };
    man.complete = man.problems.length === 0; man.finishedOn = new Date().toISOString(); await saving; await save();
    say(man.complete ? "Done" : `Done, ${man.problems.length} missing`);
    return man;
  }

  static details(song, rev) {
    const m = rev.metronome ?? {}, sig = m.signature ? `${m.signature.notesCount}/${m.signature.noteValue}` : "";
    const L = [`Name: ${song.name}`, `Description: ${rev.description ?? song.description ?? ""}`, `Created: ${song.createdOn ?? ""}`, `Last changed: ${rev.createdOn ?? song.modifiedOn ?? ""}`,
      `Tempo: ${m.bpm ?? ""}`, `Time signature: ${sig}`, `Key: ${rev.key ?? ""}`, `Genres: ${(rev.genres ?? []).map(g => g.name ?? g.id).join(", ")}`,
      `Public: ${song.isPublic ? "yes" : "no"}`, `By: ${(song.collaborators ?? []).map(c => c.name).join(", ") || (song.author?.name ?? "")}`, `Mastering: ${rev.mastering?.preset ?? "none"}`, "", "Tracks:"];
    (rev.tracks ?? []).forEach((t, i) => L.push(`${i + 1}. ${t.name || "Track"} | ${t.type ?? ""} | instrument: ${t.soundbank ?? "-"} | effects: ${t.preset ?? "none"} | volume: ${t.volume ?? ""} | pan: ${t.pan ?? ""} | muted: ${t.isMuted ? "yes" : "no"} | clips: ${(t.regions ?? []).length}`));
    return L.join("\r\n") + "\r\n";
  }

  async run(folder, list) {
    const root = await folder.getDirectoryHandle("projects", { create: true }), results = []; let fatal = null;
    for (const p of list) {
      try { this.check(); const m = await this.project(root, p); results.push({ id: p.song.id, name: m.name, folder: m.folder, complete: m.complete, files: Object.keys(m.files).length, problems: m.problems, notes: m.notes }); }
      catch (e) {
        if (e instanceof Stopped) break;
        this.onStatus(p.song.id, `Failed: ${e.message}`); results.push({ id: p.song.id, name: p.song.name, complete: false, files: 0, problems: [{ file: "project", error: e.message }] });
        if (e instanceof Fatal) { fatal = e.message; break; }
      }
      await sleep(this.env.gapMs ?? 400);
    }
    const old = (await this.readJson(folder, "report.json"))?.projects ?? [], merged = new Map(old.map(r => [r.id, r])); results.forEach(r => merged.set(r.id, r));
    const rep = { date: new Date().toISOString(), foundInAccount: this.projects?.length, scanProblems: this.scanProblems, stopped: this.stop, fatal, blockedHosts: [...this.blocked],
      notBackedUp: (this.projects ?? []).filter(p => !merged.get(p.song.id)?.complete).map(p => ({ id: p.song.id, name: p.song.name, deleted: p.deleted })), projects: [...merged.values()] };
    if (typeof ABOUT !== "undefined") try { await this.write(folder, "ABOUT THIS BACKUP.txt", ["This backup was made with BandLab Backup, a free, unofficial project.", ...(ABOUT.author ? [`Made by ${ABOUT.author}`] : []), ...(ABOUT.repo ? [`Get it again here: ${ABOUT.repo}`] : []), "", "The projects folder holds your songs. Open them with the studio to play and edit them."].join("\r\n")); } catch { }
    try { await this.write(folder, "report.json", JSON.stringify(rep, null, 1)); } catch (e) { fatal ??= e.message; }
    return { ...rep, fatal, ran: results };
  }
}
