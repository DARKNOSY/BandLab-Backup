"use strict";
const $ = id => document.getElementById(id);
// The login is read from this browser when needed, sent only to www.bandlab.com, and never saved or shown.
const realEnv = {
  api: "https://www.bandlab.com/api", statics: "https://static.bandlab.com",
  async cookie() { return (await chrome.cookies.get({ url: "https://www.bandlab.com/", name: "sessionKey" }))?.value; },
  fresh(t) { try { const p = JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return !p.exp || p.exp > Date.now() / 1000 + 180; } catch { return !!t; } },
  async token(force) {
    const t = await this.cookie(); if (t && !force && this.fresh(t)) return t;
    return this.pending ??= this.renew(t).finally(() => { this.pending = null; });
  },
  async renew(old) { // let BandLab's own page refresh its login
    let [tab] = await chrome.tabs.query({ url: "https://www.bandlab.com/*" }), mine = false;
    if (!tab) { tab = await chrome.tabs.create({ url: "https://www.bandlab.com/library/projects", active: false }); mine = true; await sleep(8000); }
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: async () => { try { await window.renewSession?.(); } catch {} } }); } catch {}
    let t; for (let i = 0; i < 10; i++) { t = await this.cookie(); if (t && t !== old && this.fresh(t)) break; await sleep(1000); }
    if (mine) try { await chrome.tabs.remove(tab.id); } catch {}
    if (!t || !this.fresh(t)) throw new Fatal("You're not logged in. Open bandlab.com in this browser, log in, then try again.");
    return t;
  },
  pick: () => showDirectoryPicker({ id: "bandlab", mode: "readwrite" })
};
const env = window.BL_ENV ?? realEnv; let engine, folder, projects = [], busy = false; const rows = new Map();
const opts = () => ({ wav: $("wav").checked, stems: $("stems").checked, history: $("history").checked });
function refresh() {
  const n = [...rows.values()].filter(r => r.box.checked).length;
  for (const b of ["go", "test"]) $(b).disabled = busy || !folder || !n; $("go").textContent = `Back up selected (${n})`;
  for (const b of ["scan", "pick", "wav", "stems", "history", "all"]) $(b).disabled = busy; rows.forEach(r => { r.box.disabled = busy; }); $("stop").hidden = !busy;
}
$("scan").onclick = async () => {
  busy = true; refresh(); $("who").textContent = "Looking through your library...";
  try {
    engine = new Backup({ env, opts: opts(), log: m => console.warn(m), onStatus: (id, t) => { const r = rows.get(id); if (r) r.st.textContent = t; } });
    projects = await engine.scan(); $("list").textContent = ""; rows.clear();
    for (const p of projects) {
      const li = document.createElement("li"), l = document.createElement("label"), box = Object.assign(document.createElement("input"), { type: "checkbox", checked: !p.deleted }), st = document.createElement("span");
      l.append(box, " " + (p.song.name || "Untitled")); st.textContent = p.deleted ? "In BandLab's trash" : ""; li.append(l, st); $("list").append(li); rows.set(p.song.id, { box, st }); box.onchange = refresh;
    }
    $("listbox").hidden = false; $("count").textContent = `${projects.length} project${projects.length === 1 ? "" : "s"}`;
    $("who").textContent = `Logged in as ${engine.me.username ?? engine.me.name}. Found ${projects.length} projects.` + (engine.scanProblems.length ? ` Some lists could not be read: ${engine.scanProblems.join("; ")}` : "");
  } catch (e) { $("who").textContent = e.message; }
  busy = false; refresh();
};
$("pick").onclick = async () => {
  try { folder = await env.pick(); $("where").textContent = `Saving to: ${folder.name}`; }
  catch (e) { if (e.name !== "AbortError") $("where").textContent = `Could not use that folder: ${e.message}`; } refresh();
};
$("all").onchange = () => { rows.forEach(r => { r.box.checked = $("all").checked; }); refresh(); };
async function start(list) {
  busy = true; refresh(); engine.stop = false; engine.opts = opts(); engine.bytes = 0; engine.blocked.clear(); $("allow").hidden = true; $("bar").hidden = false; $("bar").value = 0;
  let lock; try { lock = await navigator.wakeLock?.request("screen"); } catch {}
  const t = setInterval(() => { $("state").textContent = `Working. ${(engine.bytes / 1e6).toFixed(0)} MB saved so far.`; }, 1000), orig = engine.project; let n = 0;
  engine.project = async function (...a) { try { return await orig.apply(this, a); } finally { $("bar").value = ++n / list.length; } };
  let r; try { r = await engine.run(folder, list); } catch (e) { r = { fatal: e.message, ran: [], blockedHosts: [] }; }
  delete engine.project; clearInterval(t); try { await lock?.release(); } catch {}
  const ok = r.ran.filter(x => x.complete).length, bad = r.ran.length - ok;
  $("state").textContent = (r.fatal ? r.fatal + " " : engine.stop ? "Stopped. " : "Finished. ") + `${ok} complete, ${bad} with something missing. Details are in report.json in your folder.`;
  $("allow").hidden = !r.blockedHosts?.length || !window.chrome?.permissions; busy = false; refresh();
}
const chosen = () => projects.filter(p => rows.get(p.song.id).box.checked);
$("go").onclick = () => start(chosen()); $("test").onclick = () => start(chosen().slice(0, 1));
$("stop").onclick = () => { engine.stop = true; $("state").textContent = "Stopping after the current files..."; };
$("allow").onclick = async () => { const ok = await chrome.permissions.request({ origins: [...engine.blocked].map(o => o + "/*") }); $("state").textContent = ok ? "Allowed. Start the backup again." : "Not allowed, so those files can't be saved."; $("allow").hidden = ok; };
window.addEventListener("beforeunload", e => { if (busy) e.preventDefault(); }); refresh();

if (ABOUT.author) document.getElementById("credit").prepend(`Made by ${ABOUT.author}. `);
if (/^https:/.test(ABOUT.repo)) { const a = document.createElement("a"); a.href = ABOUT.repo; a.target = "_blank"; a.rel = "noopener"; a.textContent = "GitHub"; document.getElementById("credit").append(" ", a); }
