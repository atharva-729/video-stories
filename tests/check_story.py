"""Phase 5 check: five videos -> the story on this page (live slides) -> Save video -> an MP4 with sound.
  python tests/check_story.py <out dir> [sound: both|clip|music|none]"""
import base64, glob, json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
sound = sys.argv[2] if len(sys.argv) > 2 else "both"
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8776", ROOT])
errs = []
SHEET = """() => { const els = [...document.querySelectorAll('#slides .slide')], w = 216, h = 384, cols = Math.min(6, els.length), c = document.createElement('canvas'); c.width = w * cols; c.height = h * Math.ceil(els.length / cols);
  const x = c.getContext('2d'); x.fillStyle = '#222'; x.fillRect(0, 0, c.width, c.height);
  els.forEach((el, i) => el.querySelectorAll('canvas').forEach(v => { const X = (i % cols) * w, Y = Math.floor(i / cols) * h; if (v.classList.contains('pan')) x.drawImage(v, 0, 0, v.height * 9 / 16, v.height, X, Y, w, h); else x.drawImage(v, X, Y, w, h) }));
  return c.toDataURL('image/jpeg', .85) }"""
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge", args=["--autoplay-policy=no-user-gesture-required"])
        ctx = b.new_context(accept_downloads=True, viewport={"width": 1400, "height": 900})
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type in ("error", "warning") and errs.append(f"console {m.type}: {m.text}"))
        pg.goto("http://127.0.0.1:8776/"); pg.wait_for_function("window.VS_SUPPORT")
        clips = sorted(glob.glob(os.path.join(ROOT, "sample", "*.mp4"))); clips = [clips[i] for i in (0, 1, 3, 4, 6)]
        t0 = time.time(); pg.set_input_files("#files", clips)
        pg.wait_for_function("window.VS_HEARD", timeout=900000); pg.evaluate("window.VS_STORY=null"); pg.wait_for_function("window.VS_STORY", timeout=300000)
        print(f"story ready {time.time() - t0:.0f} s after choosing the videos")
        st = pg.evaluate("VS_STORY"); print("title:", st["title"])
        for i, s in enumerate(st["slides"]):
            print(f"  {i + 1:2}. {s['layout']:9} {('%.1f-%.1fs of clip %d' % (s['t0'], s['t1'], s['clip'] + 1)) if s['layout'] == 'live' else ''} {'SOUND' if s.get('sound') else ''} word={s.get('word', '')!r} caption={s.get('caption', '')!r} {s.get('dur', 4500) / 1000}s")
        time.sleep(2)
        open(os.path.join(out, "slides.jpg"), "wb").write(base64.b64decode(pg.evaluate(SHEET).split(",")[1]))
        pg.screenshot(path=os.path.join(out, "page.png"))
        # a live slide moves in the player
        li = next(i for i, s in enumerate(st["slides"]) if s["layout"] == "live")
        pg.evaluate(f"Story.go({li})"); time.sleep(1.2)
        a = pg.evaluate("document.querySelectorAll('#slides .slide')[%d].querySelector('canvas.live').toDataURL('image/jpeg',.5).length" % li); time.sleep(1.0)
        b2 = pg.evaluate("document.querySelectorAll('#slides .slide')[%d].querySelector('canvas.live').toDataURL('image/jpeg',.5)" % li)
        print("live slide changes while it plays:", a != len(b2))
        pg.select_option("#sound", sound)
        t1 = time.time()
        with pg.expect_download(timeout=400000) as dl: pg.click("#save")
        mp4 = os.path.join(out, dl.value.suggested_filename); dl.value.save_as(mp4)
        print(f"saved {os.path.basename(mp4)} {os.path.getsize(mp4) / 1e6:.1f} MB after {time.time() - t1:.0f} s; page says: {pg.inner_text('#storys')}")
        b.close()
finally:
    srv.terminate()
print("page errors:", errs or "none")
pr = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration", "-of", "json", mp4], capture_output=True, text=True).stdout)
print("ffprobe:", [(s["codec_type"], s["codec_name"], s.get("width"), s.get("height")) for s in pr["streams"]], "duration", pr["format"].get("duration"))
# frames at the middle of each slide, and loudness per slide
starts = [0]
for s in st["slides"]: starts.append(starts[-1] + s.get("dur", 4500) / 1000)
fr = os.path.join(out, "frames"); os.makedirs(fr, exist_ok=True)
for i in range(len(st["slides"])):
    for k, f in enumerate((.3, .8)):
        t = starts[i] + (starts[i + 1] - starts[i]) * f
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", mp4, "-frames:v", "1", "-vf", "scale=216:384", os.path.join(fr, f"s{i:02d}_{k}.png")])
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(fr, "s%02d_0.png"), "-vf", "tile=12x1", os.path.join(out, "mp4_a.png")])
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(fr, "s%02d_1.png"), "-vf", "tile=12x1", os.path.join(out, "mp4_b.png")])
import numpy as np
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", mp4, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True).stdout
a = np.frombuffer(raw, dtype=np.float32)
print("audio seconds:", round(len(a) / 16000, 1))
for i, s in enumerate(st["slides"]):
    seg = a[int(starts[i] * 16000):int(starts[i + 1] * 16000)]
    db = 20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9) if len(seg) else -999
    print(f"  slide {i + 1:2} {s['layout']:9} {'SOUND' if s.get('sound') else '     '} {db:6.1f} dBFS")
# the sound slides carry their own clip's sound: the loudness of the recording follows the clip's (r near 1)
env = lambda x: np.sqrt(np.convolve(x * x, np.ones(400) / 400, "same")[::200])   # every 25 ms at 8 kHz
rec = env(np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", mp4, "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], capture_output=True).stdout, dtype=np.float32).astype(np.float64))
names = sorted(glob.glob(os.path.join(ROOT, "sample", "*.mp4"))); names = [names[i] for i in (0, 1, 3, 4, 6)]
for i, s in enumerate(st["slides"]):
    if not s.get("sound"): continue
    src = env(np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-ss", str(s["t0"]), "-i", names[s["clip"]], "-t", str(s["t1"] - s["t0"] - .1), "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], capture_output=True).stdout, dtype=np.float32).astype(np.float64))
    best = max((np.corrcoef(src, rec[int(starts[i] * 40) + g:int(starts[i] * 40) + g + len(src)])[0, 1], g / 40) for g in range(40) if len(rec[int(starts[i] * 40) + g:]) >= len(src))
    print(f"  slide {i + 1}: its clip's sound, r={best[0]:.2f}, starting {best[1]:.2f} s into the slide")
