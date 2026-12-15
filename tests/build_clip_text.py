"""Rebuild ml/clip-text.json headless: serves the repo, opens tools/build-clip-text.html, saves what it makes."""
import os, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8765", ROOT])
try:
    time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge"); pg = b.new_page()
        pg.on("pageerror", lambda e: print("PAGE ERROR", e))
        pg.goto("http://127.0.0.1:8765/tools/build-clip-text.html")
        pg.wait_for_function("window.__clipText", timeout=300000)
        open(os.path.join(ROOT, "ml", "clip-text.json"), "w", encoding="utf-8").write(pg.evaluate("window.__clipText"))
        print(pg.inner_text("#s")); b.close()
finally:
    srv.terminate()
