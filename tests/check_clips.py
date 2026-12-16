"""Phase 6 check: five videos -> clips with their own sound -> one MP4, and one MP4 per clip.
  python tests/check_clips.py <out dir> [listen: 1|0]
Checks every clip edge is outside the sentences (Whisper's segments) and not within a second of a scene cut, then
records both ways, probes the files with ffprobe and draws a contact sheet of the one-video MP4 (a frame every 2 s)."""
import glob, json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
listen = (sys.argv[2] if len(sys.argv) > 2 else "1") != "0"
srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests", "serve.py"), "8777", ROOT])
errs = []
INFO = """() => VS.cuts().map(k => ({ ci: k.ci, name: k.clip.name, a: k.a, b: k.b, why: k.why,
  segs: (k.clip.speech ? k.clip.speech.segs : []).map(s => [s.a, s.b]),
  cuts: k.clip.frames.map((f, i) => f.cut ? [k.clip.frames[i - 1].t, f.t] : null).filter(Boolean) }))"""
probe = lambda f: json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration", "-of", "json", f], capture_output=True, text=True).stdout)
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge", args=["--autoplay-policy=no-user-gesture-required"])
        ctx = b.new_context(accept_downloads=True, viewport={"width": 1400, "height": 900})
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("http://127.0.0.1:8777/" + ("" if listen else "?listen=0")); pg.wait_for_function("window.VS_SUPPORT")
        clips = sorted(glob.glob(os.path.join(ROOT, "sample", "*.mp4"))); clips = [clips[i] for i in (0, 1, 3, 4, 6)]
        t0 = time.time(); pg.set_input_files("#files", clips)
        pg.wait_for_function("window.VS_HEARD" if listen else "window.VS_LOOK", timeout=900000); time.sleep(1)
        print(f"clips ready {time.time() - t0:.0f} s after choosing the videos")
        cs = pg.evaluate(INFO); bad = 0
        for k in cs:
            notes = []
            for e in (k["a"], k["b"]):
                if any(s[0] + .05 < e < s[1] - .05 for s in k["segs"]): notes.append(f"EDGE {e:.1f} INSIDE A SENTENCE"); bad += 1
            if any(p0 < k["a"] < q and k["a"] < q - .01 for p0, q in k["cuts"]): notes.append("START BEFORE A CUT"); bad += 1
            if any(p0 < k["b"] - .01 and q > k["b"] and k["b"] - p0 > .01 for p0, q in k["cuts"] if p0 > k["a"]): notes.append("END AFTER A CUT"); bad += 1
            print(f"  {k['name']:22} {k['a']:5.1f}-{k['b']:5.1f} s ({k['b'] - k['a']:4.1f}) {' · '.join(k['why'])} {' '.join(notes)}")
        total = sum(k["b"] - k["a"] for k in cs)
        print(f"{len(cs)} clips, {total:.1f} s in all; edges inside a sentence or across a cut: {bad}")
        pg.screenshot(path=os.path.join(out, "page.png"), full_page=True)
        # one video
        t1 = time.time()
        with pg.expect_download(timeout=300000) as dl: pg.click("#csave")
        one = os.path.join(out, dl.value.suggested_filename); dl.value.save_as(one)
        pg.wait_for_function("!document.querySelector('#csave').disabled && document.querySelector('#csave').textContent.includes('one')", timeout=60000)
        pr = probe(one); print(f"one video: {os.path.basename(one)} {os.path.getsize(one) / 1e6:.1f} MB in {time.time() - t1:.0f} s;",
                               [s["codec_name"] + (f" {s.get('width')}x{s.get('height')}" if s.get("width") else "") for s in pr["streams"]], f"{float(pr['format']['duration']):.1f} s")
        # one video per clip
        t1 = time.time(); got = []
        pg.on("download", lambda d: got.append(d))
        pg.click("#ceach")
        pg.wait_for_function("!document.querySelector('#ceach').disabled && document.querySelector('#ceach').textContent.includes('each') && window.VS_CLIPFILES && window.VS_CLIPFILES.length", timeout=400000)
        time.sleep(1.5 + .5 * len(cs))
        for d in got:
            f = os.path.join(out, d.suggested_filename); d.save_as(f); pr = probe(f)
            print(f"  {d.suggested_filename}: {float(pr['format']['duration']):.1f} s, {'/'.join(s['codec_name'] for s in pr['streams'])}")
        print(f"each clip: {len(got)} files in {time.time() - t1:.0f} s")
        b.close()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", one, "-vf", "fps=1/2,scale=216:384,tile=8x4", "-frames:v", "1", os.path.join(out, "sheet.jpg")])
    print("page errors:", errs or "none")
finally:
    srv.terminate()
