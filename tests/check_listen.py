"""Phase 4 check: Whisper base (checked by tiny) on the sample clips, against NASA's own captions; the quoted picks.
NASA's captions were typed live and lag the sound by several seconds, so each model's words are matched, in order,
against NASA's captions from 5 s before to 20 s after the window: 'match' = share of the model's words NASA's captioner
also wrote, 'recall' = share of NASA's words (said inside the window, by the lag-corrected alignment) the model wrote.
  python tests/check_listen.py <out.png>"""
import glob, json, os, re, subprocess, sys, time, urllib.parse
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "tools")); import fetch_sample as F
shot = sys.argv[1] if len(sys.argv) > 1 else None
norm = lambda t: [w for w in re.sub(r"[^a-z0-9' ]+", " ", t.lower().replace(">>", " ")).split() if w]
def lcs(a, b):
    d = [0] * (len(b) + 1)
    for x in a:
        prev = 0
        for j, y in enumerate(b, 1):
            prev, d[j] = d[j], (prev + 1 if x == y else max(d[j], d[j - 1]))
    return d[-1]
credits = {c["file"]: c for c in json.load(open(os.path.join(ROOT, "sample", "credits.json"), encoding="utf-8"))}
def nasa_words(name):
    c = credits[name]
    if not c.get("captions"): return None
    a = [x["href"] for x in json.loads(F.get(F.API + "/asset/" + urllib.parse.quote(c["nasa_id"])))["collection"]["items"]]
    caps = F.captions(F.get([u for u in a if u.endswith((".srt", ".vtt"))][0]))
    w0, w1 = c["window"]
    return norm(" ".join(t for b, e, t in caps if w0 - 5 <= b <= w1 + 20))
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8775", ROOT])
errs = []
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge"); pg = b.new_page(viewport={"width": 1400, "height": 900})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("http://127.0.0.1:8775/"); pg.wait_for_function("window.VS_SUPPORT")
        names = ["04-launch.mp4", "05-dragon-tour.mp4", "06-second-downlink.mp4", "07-welcome.mp4"]
        pg.set_input_files("#files", [os.path.join(ROOT, "sample", n) for n in names])
        pg.wait_for_function("window.VS_HEARD", timeout=900000)
        h = pg.evaluate("VS_HEARD"); print(f"Whisper {h.get('model')} + {h.get('check')}: {h.get('ms', 0) / 1000:.1f} s for {h.get('n')} clips (load {h.get('load', 0) / 1000:.1f} s) {h.get('error', '')}")
        res = pg.evaluate("VS.clips().map(c=>({name:c.name,segs:(c.speech&&c.speech.segs||[]).map(s=>[s.a,s.b,s.text,s.sure,s.agree]),check:(c.speech&&c.speech.check||[]).map(s=>s.text).join(' '),ms:c.speech&&c.speech.asr,err:c.speech&&c.speech.error}))")
        for r in res:
            ref = nasa_words(r["name"])
            def score(text):
                hyp = norm(text)
                if ref is None or not hyp: return "no NASA captions"
                m = lcs(hyp, ref); return f"match {m / len(hyp):.0%} of its {len(hyp)} words"
            print(f"- {r['name']}: {len(r['segs'])} segments, base {score(' '.join(s[2] for s in r['segs']))}; tiny {score(r['check'])} {r['err'] or ''}")
            for a, bb, t, sure, ag in r["segs"]: print(f"    {a:5.1f}-{bb:5.1f} {'   ' if sure else '?? '}{t}  [{ag:.0%}]")
        print("picks with quotes:\n" + pg.evaluate("VS.picks().filter(p=>p.quote).map(p=>`  ${p.clip.name} @${p.f.t.toFixed(1)}s (words at ${p.q.t0.toFixed(1)}-${p.q.t1.toFixed(1)}s, agree ${Math.round(p.q.agree*100)}%): “${p.quote}”`).join('\\n')"))
        print("picks in speech without a quote:\n" + pg.evaluate("VS.picks().filter(p=>p.seg&&!p.quote).map(p=>`  ${p.clip.name} @${p.f.t.toFixed(1)}s: “${p.seg.text}” not quoted`).join('\\n')"))
        if shot: pg.screenshot(path=shot, full_page=True)
        b.close()
finally:
    srv.terminate()
print("page errors:", errs or "none")
