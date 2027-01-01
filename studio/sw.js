"use strict";
// Phone version only. Does the job server.py does on a computer: songs live in this browser's private storage, and the app works offline.
const SHELL = "bandlab-backup", FILES = ["./", "index.html", "style.css", "about.js", "phone.js", "engine.js", "app.js", "visual.js", "fx-worklet.js", "rec-worklet.js", "stretch-worker.js", "app.webmanifest", "icon-192.png", "icon-512.png"];
const TYPES = { m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", mid: "audio/midi", json: "application/json", txt: "text/plain;charset=utf-8", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
addEventListener("install", e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => skipWaiting())));
addEventListener("activate", e => e.waitUntil(clients.claim()));
const songs = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("songs", { create: true });
const missing = () => new DOMException("", "NotFoundError"), ok = o => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }), err = (c, m) => new Response(JSON.stringify({ error: m }), { status: c, headers: { "Content-Type": "application/json" } });
async function song(f) { if (!f || /[\\/]/.test(f) || f === "." || f === "..") throw missing(); return (await songs()).getDirectoryHandle(f); }
async function read(d, path) { const s = path.split("/"), n = s.pop(); for (const x of s) d = await d.getDirectoryHandle(x); return (await d.getFileHandle(n)).getFile(); }
const json = async (d, p) => { try { return JSON.parse(await (await read(d, p)).text()); } catch { return null; } }, has = (d, n) => d.getDirectoryHandle(n).then(() => true, () => false);
async function write(d, n, data) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); try { await w.write(data); await w.close(); } catch (e) { try { await w.abort(); } catch { } throw e; } } // the old file stays until the new one is complete
const safe = n => String(n).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 60).replace(/[. ]+$/, "") || "Untitled", id8 = () => crypto.randomUUID().slice(0, 8);
const stamp = () => { const d = new Date(), z = (x, n = 2) => String(x).padStart(n, "0"); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.json`; };
async function listing() {
  const r = await songs(), all = []; for await (const d of r.values()) if (d.kind === "directory") all.push(d);
  const out = await Promise.all(all.map(async d => { const [st, sg, bk, rv] = await Promise.all(["studio.json", "project.json", "backup.json", "revision.json"].map(x => json(d, x))); if (!st && !sg) return null; const fs = bk?.files || {}, mix = (fs["render:original"] || fs["render:wav"])?.path;
    return { folder: d.name, name: (st || sg).name || d.name, thumb: fs.thumbnail?.path, mix, edited: st ? (await read(d, "studio.json")).lastModified / 1000 : 0, changed: sg?.modifiedOn || "", missing: (bk?.problems || []).length, lite: !!mix && !st && !!rv?.tracks?.some(t => t.regions?.length) && !await has(d, "audio") && !await has(d, "tracks-with-effects") && !await has(d, "midi") }; }));
  return { folder: "", exists: true, projects: out.filter(Boolean) };
}
const versions = async d => { const o = []; try { for await (const x of (await d.getDirectoryHandle("studio-history")).values()) if (/^\d{8}-\d{6}\.json$/.test(x.name)) o.push(x.name); } catch { } return o.sort(); };
async function copyDir(a, b, top) { for await (const x of a.values()) { if (top && (x.name === "exports" || x.name === "studio-history")) continue; if (x.kind === "file") await write(b, x.name, await x.getFile()); else await copyDir(x, await b.getDirectoryHandle(x.name, { create: true })); } }
let line = Promise.resolve(); const inTurn = f => { const p = line.then(f); line = p.catch(() => { }); return p; };
async function api(p, q, req) {
  if (req.method === "GET") {
    if (p === "projects") return ok(await listing());
    const d = await song(q.get("f")); if (p === "history") return ok((await versions(d)).reverse());
    if (p === "project") { const k = ["project", "revision", "backup", "studio"], v = await Promise.all(k.map(x => json(d, x + ".json"))); return ok(Object.fromEntries(k.map((x, i) => [x, v[i]]))); }
    return err(404, "Not found");
  }
  if (p === "new") { const f = `${safe((await req.json()).name || "New song")} [${id8()}]`; await (await songs()).getDirectoryHandle(f, { create: true }); return ok({ folder: f }); }
  if (p === "pick" || p === "show") return ok({});
  const d = await song(q.get("f"));
  if (p === "save") { const t = await req.text(); JSON.parse(t); return inTurn(async () => { const old = await read(d, "studio.json").catch(() => null); if (old) { const h = await versions(d), l = h.at(-1), at = l ? new Date(+l.slice(0, 4), l.slice(4, 6) - 1, +l.slice(6, 8), +l.slice(9, 11), +l.slice(11, 13), +l.slice(13, 15)) : 0; if (q.get("manual") || Date.now() - at > 3e5) { const hd = await d.getDirectoryHandle("studio-history", { create: true }); await write(hd, stamp(), await old.text()); for (const x of h.slice(0, -29)) await hd.removeEntry(x); } } await write(d, "studio.json", t); return ok({ ok: 1 }); }); }
  if (p === "upload") { const to = q.get("to"); if (to !== "studio-audio" && to !== "exports") return err(403, "Not allowed"); const b = await req.blob(); return inTurn(async () => { const s = await d.getDirectoryHandle(to, { create: true }), full = safe(q.get("name") || "audio.wav"), i = full.lastIndexOf("."), a = i > 0 ? full.slice(0, i) : full, e = i > 0 ? full.slice(i) : ""; let n = full; for (let k = 2; await s.getFileHandle(n).then(() => true, () => false); k++) n = `${a} (${k})${e}`; await write(s, n, b); return ok({ path: `${to}/${n}` }); }); }
  if (p === "copy") { const name = String((await req.json()).name || "Copy"), r = await songs(), f = `${safe(name)} [${id8()}]`, t = await r.getDirectoryHandle(f, { create: true }); try { await copyDir(d, t, true); for (const x of ["studio.json", "project.json"]) { const o = await json(t, x); if (o) { o.name = name; await write(t, x, JSON.stringify(o)); } } } catch (e) { await r.removeEntry(f, { recursive: true }).catch(() => { }); throw e; } return ok({ folder: f }); }
  return err(404, "Not found");
}
async function file(path, req) {
  const i = path.indexOf("/"), f = await read(await song(path.slice(0, i)), path.slice(i + 1)), h = { "Content-Type": TYPES[path.split(".").pop().toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-cache" }, m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("Range") || "");
  if (!m) return new Response(f, { headers: { ...h, "Content-Length": f.size } }); const a = +m[1], b = Math.min(m[2] ? +m[2] : f.size - 1, f.size - 1); if (a >= f.size) return new Response(null, { status: 416 });
  return new Response(f.slice(a, b + 1), { status: 206, headers: { ...h, "Content-Length": b - a + 1, "Content-Range": `bytes ${a}-${b}/${f.size}` } });
}
async function shell(req) { // newest version when online, saved version when offline or slow
  const c = await caches.open(SHELL), old = await c.match(req, { ignoreSearch: true }), net = fetch(req.url, { cache: "no-cache" }).then(async r => { if (r.ok) await c.put(req.url.split(/[?#]/)[0], r.clone()); return r; });
  if (!old) return net; net.catch(() => { }); return Promise.race([net.then(r => r.ok ? r : old, () => old), new Promise(r => setTimeout(r, 2500, old))]);
}
addEventListener("fetch", e => {
  const u = new URL(e.request.url), base = new URL(registration.scope); if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return; let p; try { p = decodeURIComponent(u.pathname.slice(base.pathname.length)); } catch { return; }
  const own = p.startsWith("api/") ? () => e.request.method === "POST" && e.request.headers.get("X-Studio") !== "1" ? err(403, "Not allowed") : api(p.slice(4), u.searchParams, e.request) : p.startsWith("p/") ? () => file(p.slice(2), e.request) : null;
  if (own) e.respondWith((async () => { try { return await own(); } catch (x) { return x.name === "NotFoundError" || x.name === "TypeMismatchError" ? err(404, "Not found") : x.name === "QuotaExceededError" ? err(507, "Your phone is out of space") : err(500, x.message); } })());
  else if (e.request.method === "GET") e.respondWith(shell(e.request));
});
