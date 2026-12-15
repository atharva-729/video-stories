/* Frames: videos in, frames out, in the browser. Nothing leaves the device.

   Frames.read(file, opt) -> clip
     clip = {name, file, url, w, h, duration, codec, date: {t, src, dayOnly}, step, ms, mode,
             frames: [{t, c (canvas, 224 px on the short side), sharp, lum, std, colour, diff, cut, shot, flat}], error}
   opt  = {step: seconds between frames (default 1; longer clips are sampled more sparsely, see stepFor),
           mode: 'seek' (set currentTime, wait for "seeked", draw) or 'play' (play muted at 16x and grab frames as they pass),
           onFrame(clip, frame)}

   A scene cut is a big jump between two frames next to each other (colour histogram + small grey picture), well above
   the clip's usual frame-to-frame change. Frames between cuts form a shot.

   Frames.grab(clip, t, maxSide) -> a full-size canvas of the frame at t (for picks and slides).
   Frames.dateOf(file) -> {t, src: 'apple'|'mp4'|'name'|'file', dayOnly, codec} from the file's own boxes (MP4/MOV), else its name, else its modified time.
   Frames.support() -> what this browser says it can decode (HEVC especially). */
(function () {
  'use strict';
  const THUMB = 224, MAXF = 90;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c };

  /* ---- dates and codec from the MP4 / MOV boxes ---- */
  const EPOCH1904 = 2082844800;
  async function bytes(file, a, b) { return new Uint8Array(await file.slice(a, b).arrayBuffer()) }
  const u32 = (d, o) => (d[o] << 24 | d[o + 1] << 16 | d[o + 2] << 8 | d[o + 3]) >>> 0;
  const fourcc = (d, o) => String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);
  function* kids(d, a, b) {             // boxes inside d[a..b)
    let o = a;
    while (o + 8 <= b) {
      let size = u32(d, o), head = 8; const type = fourcc(d, o + 4);
      if (size === 1) { size = u32(d, o + 8) * 4294967296 + u32(d, o + 12); head = 16 } else if (size === 0) size = b - o;
      if (size < head || o + size > b) return;
      yield { type, a: o + head, b: o + size }; o += size;
    }
  }
  const find = (d, a, b, type) => { for (const k of kids(d, a, b)) if (k.type === type) return k; return null };
  async function moovOf(file) {
    let o = 0;
    for (let i = 0; i < 64 && o + 8 <= file.size; i++) {
      const h = await bytes(file, o, o + 16); if (h.length < 8) break;
      let size = u32(h, 0); const type = fourcc(h, 4);
      if (size === 1) size = u32(h, 8) * 4294967296 + u32(h, 12); else if (size === 0) size = file.size - o;
      if (size < 8) break;
      if (type === 'moov') return size > 64e6 ? null : bytes(file, o, o + size);
      o += size;
    }
    return null;
  }
  function parseMoov(d) {
    const out = {}, root = find(d, 0, d.length, 'moov'); if (!root) return out;
    const mvhd = find(d, root.a, root.b, 'mvhd');
    if (mvhd) { const v = d[mvhd.a], s = v === 1 ? u32(d, mvhd.a + 4) * 4294967296 + u32(d, mvhd.a + 8) : u32(d, mvhd.a + 4); if (s > EPOCH1904) out.mvhd = (s - EPOCH1904) * 1000 }
    for (const trak of kids(d, root.a, root.b)) {
      if (trak.type !== 'trak') continue;
      const mdia = find(d, trak.a, trak.b, 'mdia'); if (!mdia) continue;
      const hdlr = find(d, mdia.a, mdia.b, 'hdlr'); if (!hdlr || fourcc(d, hdlr.a + 8) !== 'vide') continue;
      const minf = find(d, mdia.a, mdia.b, 'minf'), stbl = minf && find(d, minf.a, minf.b, 'stbl'), stsd = stbl && find(d, stbl.a, stbl.b, 'stsd');
      if (stsd) out.codec = fourcc(d, stsd.a + 12);
      break;
    }
    // QuickTime metadata (iPhone): moov/meta/keys + ilst, key com.apple.quicktime.creationdate -> "2024-10-12T18:32:11+0530"
    const meta = find(d, root.a, root.b, 'meta');
    if (meta) {
      let a = meta.a; if (u32(d, a) === 0 && !/^[a-z©]{4}$/i.test(fourcc(d, a + 4))) a += 4;   // ISO meta is a full box
      const keys = find(d, a, meta.b, 'keys'), ilst = find(d, a, meta.b, 'ilst');
      if (keys && ilst) {
        const names = []; let o = keys.a + 8;
        for (let i = 0, n = u32(d, keys.a + 4); i < n && o + 8 <= keys.b; i++) { const sz = u32(d, o); names.push(String.fromCharCode(...d.subarray(o + 8, o + sz))); o += sz }
        for (const it of kids(d, ilst.a, ilst.b)) {
          const k = (d[it.a - 8] << 24 | d[it.a - 7] << 16 | d[it.a - 6] << 8 | d[it.a - 5]) >>> 0;
          if (names[k - 1] !== 'com.apple.quicktime.creationdate') continue;
          const data = find(d, it.a, it.b, 'data'); if (data) out.apple = new TextDecoder().decode(d.subarray(data.a + 8, data.b));
        }
      }
    }
    return out;
  }
  /* no date inside: many phones write it into the file name (as archive-stories reads photos) */
  function fromName(name) {
    const m = name.match(/(?:^|[^\d])((?:19|20)\d\d)[-_.]?(\d\d)[-_.]?(\d\d)(?:(?:[ _T-]|\s+at\s+)(\d\d)[-_.:]?(\d\d)[-_.:]?(\d\d)(?:\d{3})?)?(?!\d)/i);
    if (!m) return null;
    const [, y, mo, d, h, mi, se] = m;
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || (h != null && (+h > 23 || +mi > 59 || +se > 59))) return null;
    const t = Date.parse(`${y}-${mo}-${d}T${h != null ? `${h}:${mi}:${se}` : '00:00:00'}${h != null ? '' : 'Z'}`);
    return isNaN(t) ? null : { t, src: 'name', dayOnly: h == null };
  }
  async function dateOf(file) {
    let m = {};
    try { const d = await moovOf(file); if (d) m = parseMoov(d) } catch (_) {}
    if (m.apple) { const s = m.apple.trim().replace(/([+-]\d\d)(\d\d)$/, '$1:$2'), t = Date.parse(s); if (!isNaN(t)) return { t, src: 'apple', dayOnly: false, codec: m.codec } }
    if (m.mvhd) { const dt = new Date(m.mvhd), mid = !dt.getUTCHours() && !dt.getUTCMinutes() && !dt.getUTCSeconds();   // 00:00:00 UTC: a day with no hour
      return { t: m.mvhd, src: 'mp4', dayOnly: mid, codec: m.codec } }
    return { ...(fromName(file.name) || { t: file.lastModified, src: 'file', dayOnly: false }), codec: m.codec };
  }

  /* ---- what this browser can decode ---- */
  /* a 64x64 HEVC clip (two pink frames): browsers that say they play HEVC sometimes still cannot (Edge on Windows without
     hardware decoding), so the page tries to decode it rather than trust isTypeSupported */
  const HEVC = 'data:video/mp4;base64,' + 'AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAADJ5tb292AAAAbG12aGQAAAAAAAAAAAAAAAAAAAPoAAAAyAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAALyXRyYWsAAABcdGtoZAAAAAMAAAAAAAAAAAAAAAEAAAAAAAAAyAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAQAAAAEAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAAMgAAAAAAAEAAAAAC0FtZGlhAAAAIG1kaGQAAAAAAAAAAAAAAAAAACgAAAAIAFXEAAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAArsbWluZgAAABR2bWhkAAAAAQAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAKrHN0YmwAAAosc3RzZAAAAAAAAAABAAAKHGh2YzEAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAQABAAEgAAABIAAAAAAAAAAEUTGF2YzYzLjEuMTAyIGxpYngyNjUAAAAAAAAAAAAAAAAY//8AAAmYaHZjQwEBYAAAAJAAAAAAAB7wAPz9+PgAAA8EoAABABhAAQwB//8BYAAAAwCQAAADAAADAB6VmAmhAAEAKEIBAQFgAAADAJAAAAMAAAMAHqAggQWWVmkkyvAWgIAAAAMAgAAABQSiAAEAB0QBwXK0IkAnAAEJHk4BBf///////////xksot4JtRdH27tVpP5/wvxOeDI2NSAoYnVpbGQgMjE3KSAtIDQuMys0NS0xMTZiODc1OltXaW5kb3dzXVtHQ0MgMTYuMi4wXVs2NCBiaXRdIDhiaXQrMTBiaXQrMTJiaXQgLSBILjI2NS9IRVZDIGNvZGVjIC0gQ29weXJpZ2h0IDIwMTMtMjAxOCAoYykgTXVsdGljb3Jld2FyZSwgSW5jIC0gaHR0cDovL3gyNjUub3JnIC0gb3B0aW9uczogY3B1aWQ9MTExMTAzOSBmcmFtZS10aHJlYWRzPTEgbnVtYS1wb29scz0xMiBuby13cHAgbm8tcG1vZGUgbm8tcG1lIG5vLXBzbnIgbm8tc3NpbSBsb2ctbGV2ZWw9LTEgYml0ZGVwdGg9OCBpbnB1dC1jc3A9MSBmcHM9MTAvMSBpbnB1dC1yZXM9NjR4NjQgaW50ZXJsYWNlPTAgdG90YWwtZnJhbWVzPTAgbGV2ZWwtaWRjPTAgaGlnaC10aWVyPTEgdWhkLWJkPTAgcmVmPTMgbm8tYWxsb3ctbm9uLWNvbmZvcm1hbmNlIG5vLXJlcGVhdC1oZWFkZXJzIGFubmV4YiBuby1hdWQgbm8tZW9iIG5vLWVvcyBuby1ocmQgaW5mbyBoYXNoPTAgdGVtcG9yYWwtbGF5ZXJzPTAgb3Blbi1nb3AgbWluLWtleWludD0xMCBrZXlpbnQ9MjUwIGdvcC1sb29rYWhlYWQ9MCBiZnJhbWVzPTQgYi1hZGFwdD0yIGItcHlyYW1pZCBiZnJhbWUtYmlhcz0wIHJjLWxvb2thaGVhZD0yMCBsb29rYWhlYWQtc2xpY2VzPTAgc2NlbmVjdXQ9NDAgbm8taGlzdC1zY2VuZWN1dCByYWRsPTAgbm8tc3BsaWNlIG5vLWludHJhLXJlZnJlc2ggY3R1PTY0IG1pbi1jdS1zaXplPTggbm8tcmVjdCBuby1hbXAgbWF4LXR1LXNpemU9MzIgdHUtaW50ZXItZGVwdGg9MSB0dS1pbnRyYS1kZXB0aD0xIGxpbWl0LXR1PTAgcmRvcS1sZXZlbD0wIGR5bmFtaWMtcmQ9MC4wMCBuby1zc2ltLXJkIHNpZ25oaWRlIG5vLXRza2lwIG5yLWludHJhPTAgbnItaW50ZXI9MCBuby1jb25zdHJhaW5lZC1pbnRyYSBzdHJvbmctaW50cmEtc21vb3RoaW5nIG1heC1tZXJnZT0zIGxpbWl0LXJlZnM9MSBuby1saW1pdC1tb2RlcyBtZT0xIHN1Ym1lPTIgbWVyYW5nZT01NyB0ZW1wb3JhbC1tdnAgbm8tZnJhbWUtZHVwIG5vLWhtZSB3ZWlnaHRwIG5vLXdlaWdodGIgbm8tYW5hbHl6ZS1zcmMtcGljcyBkZWJsb2NrPTA6MCBzYW8gbm8tc2FvLW5vbi1kZWJsb2NrIHJkPTMgc2VsZWN0aXZlLXNhbz00IGVhcmx5LXNraXAgcnNraXAgbm8tZmFzdC1pbnRyYSBuby10c2tpcC1mYXN0IG5vLWN1LWxvc3NsZXNzIGItaW50cmEgbm8tc3BsaXRyZC1za2lwIHJkcGVuYWx0eT0wIHBzeS1yZD0yLjAwIHBzeS1yZG9xPTAuMDAgbm8tcmQtcmVmaW5lIG5vLWxvc3NsZXNzIGNicXBvZmZzPTAgY3JxcG9mZnM9MCByYz1jcmYgY3JmPTI4LjAgcWNvbXA9MC42MCBxcHN0ZXA9NCBzdGF0cy13cml0ZT0wIHN0YXRzLXJlYWQ9MCBpcHJhdGlvPTEuNDAgcGJyYXRpbz0xLjMwIGFxLW1vZGU9MiBhcS1zdHJlbmd0aD0xLjAwIGN1dHJlZSB6b25lLWNvdW50PTAgbm8tc3RyaWN0LWNiciBxZy1zaXplPTMyIG5vLXJjLWdyYWluIHFwbWF4PTY5IHFwbWluPTAgbm8tY29uc3QtdmJ2IHNhcj0xIG92ZXJzY2FuPTAgdmlkZW9mb3JtYXQ9NSByYW5nZT0wIGNvbG9ycHJpbT0yIHRyYW5zZmVyPTIgY29sb3JtYXRyaXg9MiBjaHJvbWFsb2M9MCBkaXNwbGF5LXdpbmRvdz0wIGNsbD0wLDAgbWluLWx1bWE9MCBtYXgtbHVtYT0yNTUgbG9nMi1tYXgtcG9jLWxzYj04IHZ1aS10aW1pbmctaW5mbyB2dWktaHJkLWluZm8gc2xpY2VzPTEgbm8tb3B0LXFwLXBwcyBuby1vcHQtcmVmLWxpc3QtbGVuZ3RoLXBwcyBuby1tdWx0aS1wYXNzLW9wdC1ycHMgc2NlbmVjdXQtYmlhcz0wLjA1IG5vLW9wdC1jdS1kZWx0YS1xcCBuby1hcS1tb3Rpb24gbm8taGRyMTAgbm8taGRyMTAtb3B0IG5vLWRoZHIxMC1vcHQgbm8taWRyLXJlY292ZXJ5LXNlaSBhbmFseXNpcy1yZXVzZS1sZXZlbD0wIGFuYWx5c2lzLXNhdmUtcmV1c2UtbGV2ZWw9MCBhbmFseXNpcy1sb2FkLXJldXNlLWxldmVsPTAgc2NhbGUtZmFjdG9yPTAgcmVmaW5lLWludHJhPTAgcmVmaW5lLWludGVyPTAgcmVmaW5lLW12PTEgcmVmaW5lLWN0dS1kaXN0b3J0aW9uPTAgbm8tbGltaXQtc2FvIGN0dS1pbmZvPTAgbm8tbG93cGFzcy1kY3QgcmVmaW5lLWFuYWx5c2lzLXR5cGU9MCBjb3B5LXBpYz0xIG1heC1hdXNpemUtZmFjdG9yPTEuMCBuby1keW5hbWljLXJlZmluZSBuby1zaW5nbGUtc2VpIG5vLWhldmMtYXEgbm8tc3Z0IG5vLWZpZWxkIHFwLWFkYXB0YXRpb24tcmFuZ2U9MS4wMCBzY2VuZWN1dC1hd2FyZS1xcD0wY29uZm9ybWFuY2Utd2luZG93LW9mZnNldHMgcmlnaHQ9MCBib3R0b209MCBkZWNvZGVyLW1heC1yYXRlPTAgbm8tdmJ2LWxpdmUtbXVsdGktcGFzcyBuby1tY3N0ZiBuby1zYnJjIG5vLWZyYW1lLXJjgAAAAApmaWVsAQAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAFyAAAAAAAAAAYc3R0cwAAAAAAAAABAAAAAgAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAAgAAAAEAAAAcc3RzegAAAAAAAAAAAAAAAgAAABcAAAAOAAAAFHN0Y28AAAAAAAAAAQAADMoAAABhdWR0YQAAAFltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAACxpbHN0AAAAJKl0b28AAAAcZGF0YQAAAAEAAAAATGF2ZjYzLjEuMTAyAAAACGZyZWUAAAAtbWRhdAAAABMoAa8RgPWSqH/2qRyYBdaC40TwAAAACgIB0Al+EMYj+go=';
  function decodes(src) {
    return new Promise(ok => {
      const v = document.createElement('video'), t = setTimeout(() => done(false), 4000);
      const done = r => { clearTimeout(t); v.removeAttribute('src'); v.load(); ok(r) };
      v.muted = true; v.preload = 'auto'; v.onerror = () => done(false);
      v.onloadeddata = () => { try { const c = mk(8, 8), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, 8, 8); const d = x.getImageData(4, 4, 1, 1).data; done(v.videoWidth > 0 && d[0] > 150 && d[1] < 120) } catch (_) { done(false) } };
      v.src = src;
    });
  }
  async function support() {
    const out = {}, ms = t => !!(window.MediaSource && MediaSource.isTypeSupported(t));
    out.h264 = ms('video/mp4; codecs="avc1.640028"');
    out.hevcSays = ms('video/mp4; codecs="hvc1.1.6.L120.90"') || ms('video/mp4; codecs="hev1.1.6.L120.90"');
    out.hevc = await decodes(HEVC);
    out.vp9 = ms('video/webm; codecs="vp9"'); out.av1 = ms('video/mp4; codecs="av01.0.08M.08"');
    out.webcodecs = !!window.VideoDecoder;
    return out;
  }
  const CODEC = { avc1: 'H.264', avc3: 'H.264', hvc1: 'HEVC', hev1: 'HEVC', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4' };

  /* ---- pixel scores on one thumbnail ---- */
  function score(c) {
    const w = c.width, h = c.height, x = c.getContext('2d', { willReadFrequently: true }), d = x.getImageData(0, 0, w, h).data, n = w * h, g = new Float32Array(n);
    let sum = 0, sum2 = 0, rg = 0, yb = 0, rg2 = 0, yb2 = 0;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const r = d[j], gg = d[j + 1], b = d[j + 2], l = .299 * r + .587 * gg + .114 * b; g[i] = l; sum += l; sum2 += l * l;
      const a = r - gg, bb = .5 * (r + gg) - b; rg += a; yb += bb; rg2 += a * a; yb2 += bb * bb;
    }
    const mrg = rg / n, myb = yb / n, srg = Math.sqrt(Math.max(0, rg2 / n - mrg * mrg)), syb = Math.sqrt(Math.max(0, yb2 / n - myb * myb));
    let lap = 0, lap2 = 0, m = 0;      // variance of the Laplacian: low = soft, out of focus or motion-blurred
    for (let y = 1; y < h - 1; y++) for (let X = 1; X < w - 1; X++) { const i = y * w + X, L = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; lap += L; lap2 += L * L; m++ }
    const lm = lap / m, lum = sum / n, std = Math.sqrt(Math.max(0, sum2 / n - lum * lum));
    // a 16x9 grey picture and a colour histogram, for the jump from one frame to the next
    const t = mk(16, 9), tx = t.getContext('2d', { willReadFrequently: true }); tx.drawImage(c, 0, 0, 16, 9);
    const td = tx.getImageData(0, 0, 16, 9).data, tiny = new Float32Array(144), hist = new Float32Array(24);
    for (let i = 0; i < 144; i++) tiny[i] = .299 * td[i * 4] + .587 * td[i * 4 + 1] + .114 * td[i * 4 + 2];
    for (let j = 0; j < d.length; j += 16) { hist[d[j] >> 5]++; hist[8 + (d[j + 1] >> 5)]++; hist[16 + (d[j + 2] >> 5)]++ }
    const hs = hist.reduce((a, b) => a + b, 0) / 3; for (let i = 0; i < 24; i++) hist[i] /= hs;
    return { lum, std, colour: Math.sqrt(srg * srg + syb * syb) + .3 * Math.sqrt(mrg * mrg + myb * myb), sharp: lap2 / m - lm * lm, tiny, hist };
  }
  /* how far apart two neighbouring frames are: the colour histogram (hd) barely moves when the camera follows something,
     the small grey picture (td) does; a cut changes both. Checked on the samples: real cuts hd >= .19, a tracking shot of a
     passing car hd <= .15 with td up to .3 */
  const jump = (a, b) => { let hd = 0, td = 0; for (let i = 0; i < 24; i++) hd += Math.abs(a.hist[i] - b.hist[i]); for (let i = 0; i < 144; i++) td += Math.abs(a.tiny[i] - b.tiny[i]); return [hd / 6, td / 144 / 255 * 1.5] };
  const median = a => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0 };
  function cuts(frames) {
    frames.forEach((f, i) => { [f.hd, f.td] = i ? jump(frames[i - 1], f) : [0, 0]; f.diff = f.hd + f.td / 3 });
    const base = median(frames.slice(1).map(f => f.hd));
    let shot = 0;
    frames.forEach((f, i) => {
      f.flat = f.lum < 22 || f.std < 9;                         // black, a fade, or a plain card
      f.cut = i > 0 && (f.hd > Math.max(.18, base * 5) || (f.hd > .1 && f.td > .45));
      if (f.cut) shot++; f.shot = shot;
    });
  }
  // a clip of n seconds is read at 1 frame a second up to 90 frames; longer clips more sparsely
  const stepFor = (dur, want = 1) => Math.max(want, dur / MAXF);

  function sized(w, h, short) { const s = short / Math.min(w, h); return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))] }
  function open(file) {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    v.style.cssText = 'position:fixed;left:-10px;top:-10px;width:8px;height:8px;opacity:0;pointer-events:none';
    document.body.append(v);
    return new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('timeout')), 20000);
      v.onloadeddata = () => { clearTimeout(t); ok({ v, url }) };
      v.onerror = () => { clearTimeout(t); v.remove(); no(v.error || new Error('error')) };
    });
  }
  const seekTo = (v, t) => new Promise(ok => { const done = () => { v.removeEventListener('seeked', done); ok() }; v.addEventListener('seeked', done); v.currentTime = t });
  async function durationOf(v) {
    if (isFinite(v.duration) && v.duration > 0) return v.duration;
    await seekTo(v, 1e7); const d = v.currentTime || v.duration; await seekTo(v, 0); return d;   // some WebM files only know it at the end
  }

  async function read(file, opt = {}) {
    const t0 = performance.now(), clip = { name: file.name, file, frames: [], mode: opt.mode || 'seek' };
    clip.date = await dateOf(file); clip.codec = CODEC[clip.date.codec] || clip.date.codec || (/\.webm$/i.test(file.name) ? 'WebM' : /\.og[gv]$/i.test(file.name) ? 'Theora (Ogg)' : '');
    let v;
    try { ({ v, url: clip.url } = await open(file)) }
    catch (e) { clip.error = why(file, clip.codec, e); clip.ms = performance.now() - t0; return clip }
    if (!v.videoWidth) { clip.error = why(file, clip.codec, { code: 4 }, true); v.remove(); clip.ms = performance.now() - t0; return clip }
    clip.w = v.videoWidth; clip.h = v.videoHeight; clip.duration = await durationOf(v); clip.video = v;
    const step = clip.step = stepFor(clip.duration, opt.step || 1), n = Math.max(1, Math.floor(clip.duration / step + 1e-6));
    const [tw, th] = sized(clip.w, clip.h, THUMB), times = Array.from({ length: n }, (_, k) => Math.min(clip.duration - .05, (k + .5) * step));
    const take = t => { const c = mk(tw, th); c.getContext('2d').drawImage(v, 0, 0, tw, th); const f = { t, c, ...score(c) }; clip.frames.push(f); if (opt.onFrame) opt.onFrame(clip, f) };
    if (clip.mode === 'play') {
      // play muted at 16x and grab each frame time as the playhead passes it
      v.playbackRate = 16; let k = 0;
      await new Promise(ok => {
        const tick = () => { while (k < n && v.currentTime >= times[k]) { take(v.currentTime); k++ } if (k >= n || v.ended) { v.pause(); ok(); return } requestAnimationFrame(tick) };
        v.onended = () => { while (k < n) { take(v.currentTime); k++ } ok() };
        v.play().then(() => requestAnimationFrame(tick), () => ok());
      });
      if (clip.frames.length < n) { for (let i = clip.frames.length; i < n; i++) { await seekTo(v, times[i]); take(times[i]) } }
    } else {
      for (const t of times) { await seekTo(v, t); take(t) }
    }
    cuts(clip.frames);
    clip.ms = performance.now() - t0;
    return clip;
  }
  function why(file, codec, e, nopic) {
    const name = file.name.toLowerCase(), mov = /\.(mov|hevc)$/.test(name), code = e && e.code;
    if (codec === 'HEVC' || mov) return `${codec === 'HEVC' ? 'HEVC (H.265)' : 'This .mov'} video does not decode in this browser${nopic ? ' (sound only, no picture)' : ''}. iPhones record HEVC by default. On Windows, Edge or Chrome need the HEVC Video Extensions from the Microsoft Store (and hardware support); Safari plays it. Or export it from the phone as "Most Compatible" (H.264).`;
    if (code === 4 || code === 3) return `${codec || 'This'} video does not decode in this browser${nopic ? ' (no picture)' : ''}.`;
    return 'Could not open this video here.';
  }

  /* one frame at full size (long side at most maxSide); a second element so the reading one is not disturbed */
  async function grab(clip, t, maxSide = 1920) {
    if (!clip.full) clip.full = (await open(clip.file)).v;
    const v = clip.full; await seekTo(v, Math.max(0, Math.min(clip.duration - .05, t)));
    const s = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight)), c = mk(Math.round(v.videoWidth * s), Math.round(v.videoHeight * s));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return c;
  }
  /* the sharpest frame within +-span of t (5 tries), at full size: the pick that goes in the story */
  async function sharpest(clip, t, span = .4, maxSide = 1920) {
    let best = null, bv = -1;
    for (const dt of [0, -span, span, -span / 2, span / 2]) {
      const tt = Math.max(.02, Math.min(clip.duration - .05, t + dt)), c = await grab(clip, tt, maxSide);
      const s = mk(...sized(c.width, c.height, THUMB)); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height); const sc = score(s);
      if (sc.std > 9 && sc.sharp > bv) { bv = sc.sharp; best = { c, t: tt } }
    }
    return best || { c: await grab(clip, t, maxSide), t };
  }
  function close(clip) { for (const k of ['video', 'full']) if (clip[k]) { clip[k].removeAttribute('src'); clip[k].load(); clip[k].remove(); clip[k] = null } }

  window.Frames = { read, grab, sharpest, dateOf, support, close, stepFor, score, sized, THUMB };
})();
