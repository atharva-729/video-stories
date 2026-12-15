import glob, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8770", ROOT])
JS = """async (n) => {
  const fr = VS.clips().flatMap(c => c.frames).slice(0, 36);
  const ws = Array.from({length: n}, () => new Worker('ml/ml-worker.js', {type: 'module'}));
  await Promise.all(ws.map(w => new Promise(ok => { w.onmessage = e => e.data.type === 'ready' && ok(); w.postMessage({type: 'init', device: 'wasm'}) })));
  const t0 = performance.now(); let i = 0; const per = [];
  await Promise.all(ws.map(w => (async () => { while (i < fr.length) { const f = fr[i++], bm = await createImageBitmap(f.c);
    await new Promise(ok => { w.onmessage = e => { if (e.data.type === 'emb') { per.push(e.data.ms); ok() } }; w.postMessage({type: 'embed', id: 0, bitmap: bm}, [bm]) }) } })()));
  const ms = performance.now() - t0; ws.forEach(w => w.terminate());
  return {n, total: Math.round(ms), perFrameWall: Math.round(ms / fr.length), perEmbed: Math.round(per.reduce((a, b) => a + b) / per.length), coi: self.crossOriginIsolated, hc: navigator.hardwareConcurrency};
}"""
try:
    time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge"); pg = b.new_page()
        pg.goto("http://127.0.0.1:8770/"); pg.wait_for_function("window.VS_SUPPORT")
        pg.set_input_files("#files", sorted(glob.glob(os.path.join(ROOT, "sample", "*.mp4")))[:2]); pg.wait_for_function("window.VS_TIMING", timeout=120000)
        pg.evaluate("window.Picks.look=async()=>({})")
        for n in [1, 3, 6]: print(pg.evaluate(JS, n))
        b.close()
finally: srv.terminate()
