"""Local studio server. Only reachable from this PC. Never changes the original backup files."""
import http.server, io, json, os, re, shutil, subprocess, sys, threading, time, uuid, webbrowser, mimetypes, zipfile
from urllib.parse import urlparse, parse_qs, unquote
HERE = os.path.dirname(os.path.abspath(__file__)); BASE = os.path.dirname(HERE)
CONF = os.environ.get("STUDIO_CONF") or os.path.join(HERE, "settings.json"); PORT = int(os.environ.get("STUDIO_PORT", 8770))
LOCK = threading.Lock(); CTYPES = {".m4a": "audio/mp4", ".mid": "audio/midi", ".wav": "audio/wav", ".js": "text/javascript", ".json": "application/json"}

def rj(p):
    try:
        with open(p, encoding="utf-8") as f: return json.load(f)
    except (OSError, ValueError): return None
def wj(p, o): wb(p, json.dumps(o, ensure_ascii=False).encode())
def wb(p, b):  # write fully, then swap in, so a crash never leaves half a file
    t = f"{p}.{uuid.uuid4().hex[:6]}.tmp"
    with open(t, "wb") as f: f.write(b); f.flush(); os.fsync(f.fileno())
    os.replace(t, p)
def root():
    p = (rj(CONF) or {}).get("folder") or os.path.join(BASE, "my-projects")
    s = os.path.join(p, "projects")
    return s if os.path.isdir(s) else p
def inside(base, rel):
    b = os.path.realpath(base); p = os.path.realpath(os.path.join(b, rel))
    if p != b and not p.startswith(b + os.sep): raise PermissionError
    return p
def proj(f):
    if not f or f in (".", "..") or re.search(r'[\\/:]', f): raise PermissionError
    return inside(root(), f)
def safe(n):
    n = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", str(n)).strip()[:60].rstrip(". ") or "Untitled"
    return "_" + n if re.match(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\.|$)", n) else n
def show(p):
    if os.name == "nt": os.startfile(p)
    else: subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", p])
def listing():
    r = root(); out = []
    for d in (os.scandir(r) if os.path.isdir(r) else []):
        if not d.is_dir() or d.name.endswith(".tmp"): continue
        st, sg, bk = (rj(os.path.join(d.path, x)) for x in ("studio.json", "project.json", "backup.json"))
        if not (st or sg): continue
        fs = (bk or {}).get("files", {}); sj = os.path.join(d.path, "studio.json")
        out.append(dict(folder=d.name, name=(st or sg).get("name") or d.name, thumb=fs.get("thumbnail", {}).get("path"),
            mix=(fs.get("render:original") or fs.get("render:wav") or {}).get("path"), edited=os.path.getmtime(sj) if os.path.exists(sj) else 0,
            changed=(sg or {}).get("modifiedOn") or "", missing=len((bk or {}).get("problems", []))))
    return dict(folder=r, exists=os.path.isdir(r), projects=out)

def pack(out, names, tracks):  # songs in one zip, streamed, without the large WAV copies
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        for n in names:
            d = proj(n)
            for b, ds, fs in os.walk(d):
                rel = os.path.relpath(b, d).replace(os.sep, "/"); rel = "" if rel == "." else rel + "/"
                ds[:] = [x for x in ds if x not in ("exports", "studio-history") and (tracks or rel or x == "render")]
                for f in fs:
                    if f.endswith(".tmp") or (rel == "render/" and f.endswith(".wav") and any(x.endswith(".m4a") for x in fs)) or (f == "studio.json" and not tracks): continue
                    z.write(os.path.join(b, f), f"{n}/{rel}{f}")
def unpack(body):  # songs coming back from the phone. Never replaces a file, except studio.json, which keeps its old version
    try: z = zipfile.ZipFile(io.BytesIO(body))
    except zipfile.BadZipFile: raise ValueError("That isn't a complete zip file")
    names = [i for i in z.infolist() if not i.is_dir()]; roots = sorted({i.filename.rpartition("/")[0] for i in names if re.search(r"/(project|studio)\.json$", i.filename)}, key=len)
    if not roots: raise ValueError("There are no BandLab Backup songs in that file")
    if sum(i.file_size for i in names) > 3 << 30: raise ValueError("That file is too big. Send fewer songs at a time")
    kept = 0
    for r in roots:
        d = proj(r.rpartition("/")[2]); os.makedirs(d, exist_ok=True)
        for i in sorted((i for i in names if i.filename.startswith(r + "/")), key=lambda i: bool(re.search(r"/(project|studio)\.json$", i.filename))):
            rel = i.filename[len(r) + 1:]
            if rel.startswith(("exports/", "studio-history/")) or not re.search(r"(?i)\.(json|txt|m4a|mp3|wav|mid|jpe?g|png|webp)$", rel): continue
            t = inside(d, rel); old = os.path.exists(t)
            if old and rel != "studio.json": continue
            b = z.read(i)
            if old:
                with open(t, "rb") as f: o = f.read()
                if o == b: continue
                h = os.path.join(d, "studio-history"); os.makedirs(h, exist_ok=True); wb(os.path.join(h, time.strftime("%Y%m%d-%H%M%S.json")), o); kept += 1
            os.makedirs(os.path.dirname(t), exist_ok=True); wb(t, b)
    return dict(songs=len(roots), kept=kept)

class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def send(self, c, b=b"", t="application/json", **h):
        if not isinstance(b, bytes): b = json.dumps(b, ensure_ascii=False).encode()
        self.send_response(c); self.send_header("Content-Type", t); self.send_header("Content-Length", str(len(b))); self.send_header("Cache-Control", "no-store"); self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in h.items(): self.send_header(k.replace("_", "-"), v)
        self.end_headers(); self.wfile.write(b)
    def ok_host(self): return self.headers.get("Host") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")
    def do_GET(self): self.guard(self.get)
    def do_POST(self): self.guard(self.post)
    def guard(self, fn):
        if not self.ok_host(): return self.send(403, {"error": "Not allowed"})
        try: fn()
        except PermissionError: self.send(403, {"error": "That file isn't allowed, or it's in use by another program"})
        except FileNotFoundError: self.send(404, {"error": "Not found"})
        except (ConnectionError, BrokenPipeError): pass
        except OSError as e: self.send(507 if e.errno == 28 else 500, {"error": "The drive is full" if e.errno == 28 else str(e)})
    def file(self, p):
        if not os.path.isfile(p): return self.send(404, {"error": "Not found"})
        ext = os.path.splitext(p)[1].lower(); t = CTYPES.get(ext) or mimetypes.guess_type(p)[0] or "application/octet-stream"; n = os.path.getsize(p)
        m = re.match(r"bytes=(\d+)-(\d*)$", self.headers.get("Range", "")); a, b = 0, n - 1
        if m: a = int(m[1]); b = min(int(m[2] or n - 1), n - 1)
        if m and a >= n: return self.send(416)
        self.send_response(206 if m else 200); self.send_header("Content-Type", t); self.send_header("Content-Length", str(b - a + 1)); self.send_header("Accept-Ranges", "bytes"); self.send_header("Cache-Control", "no-cache")
        if m: self.send_header("Content-Range", f"bytes {a}-{b}/{n}")
        self.end_headers()
        with open(p, "rb") as f:
            f.seek(a); left = b - a + 1
            while left > 0:
                c = f.read(min(1 << 18, left))
                if not c: break
                self.wfile.write(c); left -= len(c)
    def get(self):
        u = urlparse(self.path); p = unquote(u.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if p == "/api/projects": return self.send(200, listing())
        if p == "/api/project":
            d = proj(q.get("f"))
            if not os.path.isdir(d): raise FileNotFoundError
            return self.send(200, {k: rj(os.path.join(d, k + ".json")) for k in ("project", "revision", "backup", "studio")})
        if p == "/api/history":
            hd = os.path.join(proj(q.get("f")), "studio-history")
            return self.send(200, sorted((x for x in (os.listdir(hd) if os.path.isdir(hd) else []) if re.fullmatch(r"\d{8}-\d{6}\.json", x)), reverse=True))
        if p == "/api/pack":
            n = parse_qs(u.query).get("f", [])
            if not n or not all(os.path.isdir(proj(x)) for x in n): raise FileNotFoundError
            self.close_connection = True; self.send_response(200); self.send_header("Content-Type", "application/zip"); self.send_header("Content-Disposition", 'attachment; filename="BandLab songs.zip"'); self.send_header("Connection", "close"); self.end_headers()
            return pack(self.wfile, n, q.get("tracks") == "1")
        if p.startswith("/p/"):
            f, _, rel = p[3:].partition("/"); return self.file(inside(proj(f), rel))
        return self.file(inside(HERE, "index.html" if p == "/" else p.lstrip("/")) if p == "/" or re.fullmatch(r"/[\w-]+\.(js|css|html)", p) else "")
    def post(self):
        n = int(self.headers.get("Content-Length") or 0)
        if self.headers.get("X-Studio") != "1": self.close_connection = True; return self.send(403, {"error": "Not allowed"})
        if n > 1 << 30: self.close_connection = True; return self.send(413, {"error": "File is too big"})
        body = self.rfile.read(n); u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}; p = u.path
        if p == "/api/save":
            d = proj(q.get("f")); o = json.loads(body); t = os.path.join(d, "studio.json")
            with LOCK:
                if os.path.exists(t):  # keep earlier saves: one per 5 minutes, plus every manual save
                    hd = os.path.join(d, "studio-history"); os.makedirs(hd, exist_ok=True); hs = sorted(x for x in os.listdir(hd) if re.fullmatch(r"\d{8}-\d{6}\.json", x))
                    if q.get("manual") or not hs or time.time() - os.path.getmtime(os.path.join(hd, hs[-1])) > 300:
                        with open(t, "rb") as f: wb(os.path.join(hd, time.strftime("%Y%m%d-%H%M%S.json")), f.read())
                        for x in hs[:-59]: os.remove(os.path.join(hd, x))
                wj(t, o)
            return self.send(200, {"ok": 1})
        if p == "/api/upload":
            d = proj(q.get("f")); sub = q.get("to"); 
            if sub not in ("studio-audio", "exports") or not os.path.isdir(d): raise PermissionError
            os.makedirs(os.path.join(d, sub), exist_ok=True); s, e = os.path.splitext(safe(q.get("name", "audio.wav"))); i = 1; name = s + e
            while os.path.exists(os.path.join(d, sub, name)): i += 1; name = f"{s} ({i}){e}"
            wb(os.path.join(d, sub, name), body); return self.send(200, {"path": f"{sub}/{name}"})
        if p == "/api/import":
            try:
                with LOCK: return self.send(200, unpack(body))
            except (ValueError, zipfile.BadZipFile) as e: return self.send(400, {"error": str(e)})
        if p == "/api/new":
            name = str(json.loads(body).get("name") or "New project"); r = root(); os.makedirs(r, exist_ok=True); f = f"{safe(name)} [{uuid.uuid4().hex[:8]}]"
            os.makedirs(os.path.join(r, f)); return self.send(200, {"folder": f})
        if p == "/api/copy":
            d = proj(q.get("f")); name = str(json.loads(body).get("name") or "Copy")
            if not os.path.isdir(d): raise FileNotFoundError
            f = f"{safe(name)} [{uuid.uuid4().hex[:8]}]"; t = os.path.join(root(), f); half = t + ".tmp"
            try:
                shutil.copytree(d, half, ignore=lambda b, ns: [n for n in ns if n in ("exports", "studio-history") or n.endswith(".tmp")] if b == d else [])
                for x in ("studio.json", "project.json"):
                    o = rj(os.path.join(half, x))
                    if o: o["name"] = name; wj(os.path.join(half, x), o)
                os.rename(half, t)
            except BaseException: shutil.rmtree(half, ignore_errors=True); raise
            return self.send(200, {"folder": f})
        if p == "/api/show":
            d = proj(q.get("f")); e = os.path.join(d, "exports"); show(e if os.path.isdir(e) else d); return self.send(200, {})
        if p == "/api/pick":
            code = "import tkinter as t,sys;from tkinter import filedialog as f;r=t.Tk();r.withdraw();r.attributes('-topmost',1);sys.stdout.buffer.write((f.askdirectory(title='Choose your BandLab backup folder') or '').encode())"
            c = subprocess.run([sys.executable, "-c", code], capture_output=True)
            if c.returncode: return self.send(500, {"error": "The folder window could not open. Put your backup in the my-projects folder next to the studio instead."})
            c = c.stdout.decode().strip()
            if c: wj(CONF, {"folder": os.path.normpath(c)})
            return self.send(200, listing())
        self.send(404, {"error": "Not found"})
class S(http.server.ThreadingHTTPServer):
    daemon_threads = True; allow_reuse_address = False
    def handle_error(self, request, client_address):  # browsers drop connections all the time (skipping, closing a tab)
        if not isinstance(sys.exc_info()[1], ConnectionError): super().handle_error(request, client_address)
if __name__ == "__main__":
    url = f"http://127.0.0.1:{PORT}/"
    try: s = S(("127.0.0.1", PORT), H)
    except OSError: print("The studio is already running."); webbrowser.open(url); sys.exit()
    print(f"Studio is running at {url}\nKeep this window open while you use it. Close it to quit.")
    if not os.environ.get("STUDIO_QUIET"): webbrowser.open(url)
    try: s.serve_forever()
    except KeyboardInterrupt: pass
