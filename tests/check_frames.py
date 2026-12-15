"""Phase 1 check: choose videos through the file input, time the frames, note what fails to decode.
  python tests/check_frames.py [seek|play] [n clips] [out.png]"""
import glob, json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
mode = sys.argv[1] if len(sys.argv) > 1 else "seek"
n = int(sys.argv[2]) if len(sys.argv) > 2 else 5
shot = sys.argv[3] if len(sys.argv) > 3 else None
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8766", ROOT])
errs = []
try:
    time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        pg = b.new_page(viewport={"width": 1400, "height": 900})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append("console: " + m.text))
        pg.goto(f"http://127.0.0.1:8766/?mode={mode}")
        pg.wait_for_function("window.VS_SUPPORT")
        print("support:", pg.evaluate("VS_SUPPORT"))
        clips = sorted(glob.glob(os.path.join(ROOT, "sample", "*.mp4")))[:n]
        for run in range(2):
            pg.evaluate("window.VS_TIMING=null")
            pg.set_input_files("#files" if run == 0 else "#files2", clips)
            pg.wait_for_function("window.VS_TIMING", timeout=180000)
            t = pg.evaluate("VS_TIMING")
            print(f"run {run + 1}: {t['frames']} frames from {t['ok']}/{t['clips']} clips ({t['seconds']:.0f} s footage) in {t['ms'] / 1000:.2f} s, mode {t['mode']}")
        print(pg.evaluate("VS.clips().map(c=>`${c.name}: ${c.frames.length} frames, ${c.frames.filter(f=>f.cut).length} cuts at ${c.frames.filter(f=>f.cut).map(f=>f.t.toFixed(1)).join(',')} flat ${c.frames.filter(f=>f.flat).length}, ${(c.ms/1000).toFixed(1)} s, ${c.codec}, date ${new Date(c.date.t).toISOString()} ${c.date.src} dayOnly=${c.date.dayOnly}`).join('\\n')"))
        if shot:
            pg.screenshot(path=shot, full_page=True)
        # formats
        fm = sorted(glob.glob(os.path.join(ROOT, "sample", "formats", "*")))
        if fm and mode == "seek":
            pg.evaluate("window.VS_TIMING=null"); pg.set_input_files("#files2", fm); pg.wait_for_function("window.VS_TIMING", timeout=120000)
            print("formats:\n" + pg.evaluate("VS.clips().map(c=>`  ${c.name} [${c.codec}]: ${c.error?'FAILS: '+c.error.slice(0,90):c.frames.length+' frames, '+c.w+'x'+c.h}`).join('\\n')"))
        b.close()
finally:
    srv.terminate()
print("page errors:", errs or "none")
