"""Formats in a visible browser (GPU on): which of sample/formats/ decode in Edge and Chrome."""
import glob, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8768", ROOT])
try:
    time.sleep(1)
    with sync_playwright() as p:
        for ch in ["msedge", "chrome"]:
            try: b = p.chromium.launch(channel=ch, headless=False)
            except Exception as e: print(ch, "not available"); continue
            pg = b.new_page(); pg.goto("http://127.0.0.1:8768/"); pg.wait_for_function("window.VS_SUPPORT")
            pg.set_input_files("#files", sorted(glob.glob(os.path.join(ROOT, "sample", "formats", "*")))); pg.wait_for_function("window.VS_TIMING", timeout=120000)
            print(ch, "headed:", pg.evaluate("VS_SUPPORT"), "\n" + pg.evaluate("VS.clips().map(c=>`  ${c.name}: ${c.error?'FAILS':'ok, '+c.frames.length+' frames'}`).join('\\n')"))
            b.close()
finally: srv.terminate()
