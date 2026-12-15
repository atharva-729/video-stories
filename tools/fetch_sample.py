"""Fetch the sample clips: short windows of public-domain NASA videos, with credits and NASA's own captions.

Reads tools/sample_picks.json. For each clip it asks the NASA Image and Video Library for the video, its date and its
caption file, then cuts a 30 s window with ffmpeg straight from NASA's server (ffmpeg seeks over HTTP, so only the
window is downloaded) and re-encodes it the way a phone records: 1080p H.264, AAC sound, a keyframe every 2 s.

Writes into sample/ (gitignored, never committed):
  NN-slug.mp4    the clip. Its creation time is the day NASA gives (00:00:00 UTC, which the page reads as "day only":
                 NASA does not say the hour). The file's modified time is set to the same day.
  NN-slug.srt    NASA's captions for the same window (the ground truth for the transcript check), when NASA has them
  credits.json   title, author, licence, source page, date, window, caption file, for the page's credits

  python tools/fetch_sample.py              # all clips
  python tools/fetch_sample.py --only 5,7  # only clips 5 and 7 (the rest of credits.json is kept)
  python tools/fetch_sample.py --formats    # also sample/formats/: 10 s of clip 1 as HEVC .mov (like an iPhone),
                                            # HEVC .mp4, VP9 .webm, AV1 .mp4 and Theora .ogv, to see what decodes

Needs: ffmpeg on PATH (truststore is used if installed, for networks that re-sign HTTPS).
"""
import calendar, json, os, re, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

try:
    import truststore; truststore.inject_into_ssl()
except ImportError:
    pass

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "sample")
API = "https://images-api.nasa.gov"
UA = {"User-Agent": "video-stories-sample/1.0"}
LEN = 30


def get(url, tries=5):
    url = url.replace(" ", "%20")
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404 or k == tries - 1: raise
        except Exception:
            if k == tries - 1: raise
        time.sleep(2 * 2 ** k)


def stamp(s):
    h, m, rest = s.strip().replace(",", ".").split(":")
    return int(h) * 3600 + int(m) * 60 + float(rest)


def captions(raw):
    """[(start, end, text)] from an .srt or .vtt file."""
    out = []
    for block in re.split(r"\r?\n\s*\r?\n", raw.decode("utf-8-sig", "replace")):
        lines = [l for l in block.strip().splitlines() if l.strip()]
        for i, l in enumerate(lines):
            m = re.match(r"\s*(\d+:\d\d:\d\d[.,]\d+)\s*-->\s*(\d+:\d\d:\d\d[.,]\d+)", l)
            if m:
                text = " ".join(re.sub(r"<[^>]+>", "", t).strip() for t in lines[i + 1:])
                if text: out.append((stamp(m.group(1)), stamp(m.group(2)), text))
                break
    return out


def speechiest(caps, after, dur):
    """The start of the 30 s window with the most captioned words, at or after `after`. (NASA's captions run back to back,
    each lasting until the next, so the words that start in a window say how much is spoken in it, not the time covered.)"""
    best, bv = after, -1
    starts = sorted({max(after, round(c[0]) - 1) for c in caps if c[0] >= after and c[0] + LEN <= dur})
    for s in starts:
        v = sum(len(t.split()) for b, e, t in caps if s <= b < s + LEN - 2)
        if v > bv: best, bv = s, v
    return best


def srt_of(caps, s):
    def ts(t):
        t = max(0, t); ms = round(t * 1000)
        return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"
    out, n = [], 0
    for b, e, text in caps:
        if e <= s or b >= s + LEN: continue
        n += 1; out.append(f"{n}\n{ts(b - s)} --> {ts(min(LEN, e - s))}\n{text}\n")
    return "\n".join(out)


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def main():
    picks = json.load(open(os.path.join(ROOT, "tools", "sample_picks.json"), encoding="utf-8"))["clips"]
    os.makedirs(OUT, exist_ok=True)
    only = {int(a) for a in sys.argv[sys.argv.index("--only") + 1].split(",")} if "--only" in sys.argv else None
    old = {c["file"]: c for c in json.load(open(os.path.join(OUT, "credits.json"), encoding="utf-8"))} if only and os.path.exists(os.path.join(OUT, "credits.json")) else {}
    credits = []
    for i, p in enumerate(picks, 1):
        if only and i not in only:
            credits.append(old[f"{i:02d}-{p['slug']}.mp4"]); continue
        nid = p["nasa_id"]
        meta = json.loads(get(f"{API}/search?" + urllib.parse.urlencode({"nasa_id": nid})))["collection"]["items"][0]["data"][0]
        assets = [a["href"] for a in json.loads(get(f"{API}/asset/" + urllib.parse.quote(nid)))["collection"]["items"]]
        mp4 = [a for a in assets if a.endswith(".mp4")]
        src = next((a for k in ("~large.mp4", "~orig.mp4", "~medium.mp4") for a in mp4 if a.endswith(k)), mp4[0])
        cap_url = next((a for a in assets if a.endswith((".srt", ".vtt"))), None)
        caps = captions(get(cap_url)) if cap_url else []
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src.replace(" ", "%20")],
                                   capture_output=True, text=True, check=True).stdout.strip())
        start = p["start"] if isinstance(p["start"], (int, float)) else speechiest(caps, p.get("after", 0), dur)
        start = max(0, min(start, dur - LEN))
        day = meta.get("date_created", "")[:10]
        name = f"{i:02d}-{p['slug']}"
        out = os.path.join(OUT, name + ".mp4")
        ffmpeg("-ss", str(start), "-i", src.replace(" ", "%20"), "-t", str(LEN), "-map", "0:v:0", "-map", "0:a:0?",
               "-vf", "scale=-2:'min(1080,ih)'", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-g", "60", "-pix_fmt", "yuv420p",
               "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart",
               "-metadata", f"creation_time={day}T00:00:00Z", "-metadata", f"title={meta.get('title', '')}", out)
        t = calendar.timegm(time.strptime(day, "%Y-%m-%d"))
        os.utime(out, (t, t))
        srt = srt_of(caps, start) if caps else ""
        if srt:
            open(os.path.join(OUT, name + ".srt"), "w", encoding="utf-8").write(srt)
        credits.append({"file": name + ".mp4", "title": meta.get("title", ""), "author": "NASA", "licence": "Public domain (NASA)",
                        "licence_url": "https://www.nasa.gov/nasa-brand-center/images-and-media/",
                        "source": "https://images.nasa.gov/details/" + urllib.parse.quote(nid), "date": day,
                        "window": [round(start, 2), round(start + LEN, 2)], "captions": name + ".srt" if srt else None, "nasa_id": nid})
        print(f"{name}.mp4  {day}  from {start:.0f}s of {dur:.0f}s  captions: {'yes' if srt else 'no'}  {meta.get('title', '')[:60]}")
    json.dump(credits, open(os.path.join(OUT, "credits.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)

    if "--formats" in sys.argv and credits:
        fdir = os.path.join(OUT, "formats"); os.makedirs(fdir, exist_ok=True)
        first = os.path.join(OUT, credits[0]["file"])
        enc = subprocess.run(["ffmpeg", "-v", "error", "-encoders"], capture_output=True, text=True).stdout
        av1 = next((e for e in ("libsvtav1", "libaom-av1") if e in enc), None)
        jobs = [("h264.mp4", ["-c:v", "libx264", "-crf", "23", "-c:a", "aac"]),
                ("hevc-iphone.mov", ["-c:v", "libx265", "-crf", "26", "-tag:v", "hvc1", "-c:a", "aac"]),
                ("hevc.mp4", ["-c:v", "libx265", "-crf", "26", "-tag:v", "hvc1", "-c:a", "aac"]),
                ("vp9.webm", ["-c:v", "libvpx-vp9", "-crf", "34", "-b:v", "0", "-c:a", "libopus"]),
                ("theora.ogv", ["-c:v", "libtheora", "-q:v", "7", "-c:a", "libvorbis"])]
        if av1: jobs.append(("av1.mp4", ["-c:v", av1, "-crf", "35", "-c:a", "aac"]))
        for fname, codec in jobs:
            try:
                ffmpeg("-i", first, "-t", "10", *codec, "-metadata", "creation_time=" + credits[0]["date"] + "T00:00:00Z", os.path.join(fdir, fname))
                print("formats/" + fname)
            except subprocess.CalledProcessError:
                print("formats/" + fname + ": this ffmpeg cannot write it, skipped")


if __name__ == "__main__":
    main()
