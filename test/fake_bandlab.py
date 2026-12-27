"""Fake BandLab for testing the exporter. Local only: python -I fake_bandlab.py [port]"""
import http.server,json,sys,os,struct,threading,re
from urllib.parse import urlparse,parse_qs
P=int(sys.argv[1]) if len(sys.argv)>1 else 8765;B=f"http://127.0.0.1:{P}"
EXT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","opera-gx-exporter")
wav=b"RIFF"+struct.pack("<I",36+8000)+b"WAVEfmt "+struct.pack("<IHHIIHH",16,1,1,8000,8000,1,8)+b"data"+struct.pack("<I",8000)+b"\x80"*8000
m4a=b"\0\0\0\x20ftypM4A "+b"\1"*3000;mid=b"MThd\0\0\0\6\0\0\0\1\0\x60MTrk\0\0\0\4\0\xff\x2f\0";jpg=b"\xff\xd8\xff\xe0"+b"\2"*900
N=65;hits={};posts=[];lock=threading.Lock();rev_bump={}
def pid(i):return f"{i:08x}-aaaa-4bbb-8ccc-000000000000"
def names(i):return {0:'Same: name?',1:'Same: name?',2:'CON',3:'été 🎵 <mix>/v2...',4:'Empty one'}.get(i,f'Song {i}')
def song(i):return dict(id=pid(i),name=names(i),createdOn="2024-01-01",picture=dict(url=f"{B}/files/pic.jpg"),revision=dict(id=rid(i)),isPublic=False,author=dict(name="Me"))
def rid(i):return f"{i:08x}-{'dddd' if rev_bump.get(i) else 'cccc'}-4bbb-8ccc-000000000000"
def rev(i,old=False):
    if i==4:return dict(id=rid(i),tracks=[],samples=[],mixdown=dict(status="Empty"))
    s=[dict(id=f"wav{i:06d}-1",isMidi=False),dict(id=f"mid{i:06d}-1",isMidi=True)]
    if i==5:s+=[dict(id="missing0-1",isMidi=False)]
    if i==6:s+=[dict(id="htmlpage-1",isMidi=False)]
    if i==7:s+=[dict(id="m4aonly0-1",isMidi=False,file=f"{B}/files/a.m4a?sig=SECRET")]
    return dict(id=rid(i),parentId=None if old else "eeeeeeee-0000-4bbb-8ccc-000000000000",samples=s,lyrics=dict(content="la la"),key="Am",metronome=dict(bpm=120,signature=dict(notesCount=4,noteValue=4)),
     mixdown=dict(status="Ready",file=f"{B}/files/a.m4a",waveform=f"{B}/files/w.json"),
     tracks=[dict(id="t1",name="Vocals/lead",type="voice",preset="none",volume=1,pan=0,regions=[dict(sampleId=s[0]["id"])]),dict(id="t2",name="Drums",type="drums",samplerKit=dict(sampleIds=["kit00000-1"]),regions=[dict(sampleId=s[1]["id"])]),dict(id="t3",name="empty",regions=[])])
class H(http.server.BaseHTTPRequestHandler):
    protocol_version="HTTP/1.1"
    def log_message(s,*a):pass
    def out(s,c,b,t="application/json",h={}):
        if not isinstance(b,bytes):b=json.dumps(b).encode()
        s.send_response(c);s.send_header("Content-Type",t);s.send_header("Content-Length",str(len(b)));[s.send_header(k,v) for k,v in h.items()];s.end_headers();s.wfile.write(b)
    def do_POST(s):s.go("POST")
    def do_GET(s):s.go("GET")
    def go(s,m):
        u=urlparse(s.path);p=u.path;q={k:v[0] for k,v in parse_qs(u.query).items()}
        with lock:hits[m+p]=n=hits.get(m+p,0)+1
        if p=="/hits":return s.out(200,dict(hits=hits,posts=posts))
        if p=="/bump":rev_bump[8]=1;return s.out(200,{})
        if p.startswith("/files/"):
            if s.headers.get("Authorization"):return s.out(500,{"leak":1})
            f=p[7:]
            if f=="flaky.wav" and n%3==1:return s.out(503,{})
            return s.out(200,{"a.wav":wav,"flaky.wav":wav,"a.m4a":m4a,"a.mid":mid,"pic.jpg":jpg,"w.json":b"[1]","bad.wav":b"<html>error</html>"}[f],"application/octet-stream")
        if p.startswith("/api/"):
            if s.headers.get("Authorization")!="Bearer good":return s.out(401,{})
            p=p[4:]
            if p=="/v1.3/me":return s.out(200,dict(id="me1",username="tester"))
            if p=="/v1.3/users/me1/bands":return s.out(200,dict(data=[dict(id="b1",name="Band")],paging=dict(cursors={})))
            if p=="/v1.3/bands/b1/songs":return s.out(200,dict(data=[song(64)],paging=dict(cursors={})))
            if p=="/v1.3/users/me1/songs":
                if q.get("status")=="deleted":return s.out(200,dict(data=[song(63)],paging=dict(cursors={})))
                if q.get("author")=="band":return s.out(403,{})
                a=int(q.get("after",0));e=min(a+30,63);return s.out(200,dict(data=[song(i) for i in range(a,e)],paging=dict(cursors=dict(after=str(e) if e<63 else None))))
            x=re.match(r"/v1.3/songs/(\w{8})",p)
            if x:return s.out(200,song(int(x[1],16)))
            x=re.match(r"/v2.0/uploads/samples/(.+)",p)
            if x:
                i=x[1]
                if i.startswith("missing") or (i.startswith("m4aonly") and q["format"]=="wav"):return s.out(404,{})
                f="bad.wav" if i.startswith("html") else "a.mid" if q["format"]=="mid" else "flaky.wav" if q["format"]=="wav" else "a.m4a"
                return s.out(200,dict(id=i,value=f"{B}/files/{f}?sig=SECRET"))
            x=re.match(r"/v1.3/revisions/([\w-]+)(/.*)?$",p)
            if x and not x[2]:
                if x[1].startswith("eeee"):return s.out(200,rev(9,True))
                i=int(x[1][:8],16)
                if i==9 and n==1:return s.out(429,{},h={"Retry-After":"1"})
                return s.out(200,rev(i))
            if x:
                if m=="POST":posts.append(p);return s.out(202,{})
                if n<2:return s.out(404,{})
                return s.out(200,dict(url=f"{B}/files/{'a.wav' if 'wav-' in p else 'a.m4a'}?sig=SECRET"))
        if p.startswith("/samples-formatted/"):return s.out(403,{})
        f=os.path.join(EXT,os.path.basename(p) or "index.html")
        if os.path.exists(f):
            b=open(f,"rb").read()
            if f.endswith("index.html"):b=b.replace(b'<script src="core.js">',b'''<script>let tk="expired";window.BL_ENV={api:location.origin+"/api",statics:location.origin,pollMs:60,retryMs:30,gapMs:0,async token(f){if(f)tk="good";return tk},pick:async()=>(await navigator.storage.getDirectory()).getDirectoryHandle("out",{create:true})}</script><script src="core.js">''')
            return s.out(200,b,{"html":"text/html","css":"text/css","js":"text/javascript"}.get(f.rsplit(".",1)[1],"application/json"))
        s.out(404,{})
http.server.ThreadingHTTPServer(("127.0.0.1",P),H).serve_forever()
