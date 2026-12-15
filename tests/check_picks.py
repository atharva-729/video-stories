"""Phase 2 check: picks from all sample clips, next to every frame. python tests/check_picks.py [n] [out.png]"""
import glob, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
n = int(sys.argv[1]) if len(sys.argv) > 1 else 7
shot = sys.argv[2] if len(sys.argv) > 2 else None
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8769", ROOT])
errs = []
try:
    time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        pg = b.new_page(viewport={"width": 1400, "height": 900})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append("console: " + m.text))
        pg.goto("http://127.0.0.1:8769/"); pg.wait_for_function("window.VS_SUPPORT")
        pg.set_input_files("#files", sorted(glob.glob(os.path.join(ROOT, "sample", "*.mp4")))[:n])
        pg.wait_for_function("window.VS_LOOK", timeout=600000)
        print("timing:", pg.evaluate("VS_TIMING"), "\nlook:", pg.evaluate("VS_LOOK"))
        print(pg.evaluate("VS.picks().map((p,i)=>`${i+1}. ${p.clip.name} ${p.f.t.toFixed(1)}s s=${p.s.toFixed(2)} aes=${p.f.aes&&p.f.aes.toFixed(2)} worth=${p.f.worth&&p.f.worth.toFixed(2)} ppl=${p.f.people&&p.f.people.toFixed(2)} | ${p.why.join('; ')}`).join('\\n')"))
        if shot: pg.screenshot(path=shot, full_page=True)
        b.close()
finally:
    srv.terminate()
print("page errors:", errs or "none")
