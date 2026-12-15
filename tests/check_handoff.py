"""Phase 3 check: five videos -> Download frames -> unzip -> Archive Stories (../archive-stories, served read-only) -> a story.
  python tests/check_handoff.py <out dir>"""
import glob, io, os, subprocess, sys, time, zipfile, base64
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SIS = os.path.join(ROOT, "..", "archive-stories")
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
fdir = os.path.join(out, "frames"); os.makedirs(fdir, exist_ok=True)
for f in glob.glob(os.path.join(fdir, "*")): os.remove(f)
s1 = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8773", ROOT])
s2 = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8774", SIS])
errs = []
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        ctx = b.new_context(accept_downloads=True, viewport={"width": 1400, "height": 900})
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append("video-stories: " + str(e)))
        pg.goto("http://127.0.0.1:8773/"); pg.wait_for_function("window.VS_SUPPORT")
        clips = sorted(glob.glob(os.path.join(ROOT, "sample", "*.mp4")))
        clips = [clips[i] for i in (0, 1, 3, 4, 6)] + sys.argv[2:]
        t0 = time.time()
        pg.set_input_files("#files", clips); pg.wait_for_function("window.VS_LOOK", timeout=600000)
        print(f"page 1: picks ready in {time.time() - t0:.1f} s")
        t1 = time.time()
        with pg.expect_download(timeout=300000) as dl: pg.click("#dl")
        zpath = os.path.join(out, "frames.zip"); dl.value.save_as(zpath)
        print(f"download: {os.path.getsize(zpath) / 1e6:.1f} MB in {time.time() - t1:.1f} s")
        z = zipfile.ZipFile(zpath); names = sorted(n for n in z.namelist() if n.endswith(".jpg")); z.extractall(fdir)
        print("files:", *names, sep="\n  ")
        # page 2: Archive Stories, untouched
        p2 = ctx.new_page(); p2.on("pageerror", lambda e: errs.append("archive-stories: " + str(e)))
        p2.goto("http://127.0.0.1:8774/"); p2.wait_for_selector("#files", state="attached")
        p2.set_input_files("#files", [os.path.join(fdir, n) for n in names])
        p2.wait_for_function("window.AS && AS.reel && AS.reel()", timeout=300000)
        print(f"page 2: story and reel made; {p2.evaluate('AS.photoCount()')} photos; title: {p2.evaluate('archiveStory().title')}")
        p2.click("#t-story"); time.sleep(1)
        sheet = p2.evaluate("""() => { const els = [...document.querySelectorAll('#slides .slide')], w = 270, h = 480, c = document.createElement('canvas'); c.width = w * Math.min(6, els.length); c.height = h * Math.ceil(els.length / 6);
          const x = c.getContext('2d'); els.forEach((el, i) => el.querySelectorAll('canvas').forEach(v => { if (v.classList.contains('pan')) x.drawImage(v, 0, 0, v.height * 9 / 16, v.height, (i % 6) * w, Math.floor(i / 6) * h, w, h); else x.drawImage(v, (i % 6) * w, Math.floor(i / 6) * h, w, h) }));
          return c.toDataURL('image/jpeg', .85) }""")
        open(os.path.join(out, "story_sheet.jpg"), "wb").write(base64.b64decode(sheet.split(",")[1]))
        print("slides:", p2.evaluate("archiveStory().slides.map(s=>s.layout+(s.word?' '+s.word:'')+(s.caption?' | '+s.caption:'')).join('\\n  ')"))
        b.close()
finally:
    s1.terminate(); s2.terminate()
print("page errors:", errs or "none")
