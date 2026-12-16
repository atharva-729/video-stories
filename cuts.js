/* Cuts: the good stretches of each video, as clips with their own sound (Phase 6). Nothing leaves the device.

   Cuts.find(clips, {talk}) -> [{ci, clip, a, b, s, why: [...], words}] in filmed order: 3–6 clips of 5–12 s, at most 60 s in all.
     Uses each frame's score from Picks.choose (f.score) and, when there is a transcript, its sentence times (clip.speech.segs).
   Cuts.play({canvas, cuts, record, each, subs, label(cut), onp(t, total, i)}) plays them back to back on a 1080x1920
     canvas with their own sound; with record, returns MP4 files (one, or one per clip with each).
   Cuts.stop() ends a playback or recording early.

   Where the edges go: a window of 6, 8 or 10 s is slid over each video on a half-second grid. An edge that falls just
   before or after a scene cut moves onto the cut (no flash of the neighbouring shot), then an edge inside a sentence moves
   to that sentence's start or end (nobody is cut off mid-word). The sound fades in and out over 80 ms so the cuts don't click. */
(() => {
  const MIN = 5, MAX = 12, LENS = [6, 8, 10], TOTAL = 60, GRID = .5;
  const fs = f => f.flat ? -3 : (f.score == null ? 0 : f.score);
  const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);

  /* move the edges of [a, b] off scene cuts and out of sentences; null if what is left is too short or too long */
  function edges(c, a, b) {
    const why = [], fr = c.frames, segs = c.speech && c.speech.segs || [];
    const cuts = []; for (let i = 1; i < fr.length; i++) if (fr[i].cut) cuts.push([fr[i - 1].t, fr[i].t]);   // a cut lies somewhere between these two frames
    const inSay = e => segs.some(sg => e > sg.a + .05 && e < sg.b - .05);
    // snap, a few rounds: moving an edge out of one sentence can put it next to a cut, or into the next sentence
    for (let round = 0; round < 3; round++) {
      for (const [p, q] of cuts) {
        if (q > a && p < a + 1.5) { a = q; why.push('starts on a scene cut') }
        if (p < b && q > b - 1.5 && p > a) { b = p; why.push('ends before a scene cut') }
      }
      for (const sg of segs) {
        if (a > sg.a + .05 && a < sg.b - .05) { if (a - sg.a <= 3) a = Math.max(0, sg.a - .15); else a = sg.b + .05; why.push('starts between sentences') }
        if (b > sg.a + .05 && b < sg.b - .05) { if (sg.b - b <= 3.5) b = Math.min(c.duration, sg.b + .3); else b = sg.a - .05; why.push('ends between sentences') }
      }
      a = Math.max(0, a); b = Math.min(c.duration, b);
    }
    // still inside a sentence, or a cut just after the start or just before the end: not a clean clip, skip it
    if (inSay(a) || inSay(b) || cuts.some(([p, q]) => (q > a && p < a + 1) || (p > a && p < b && q > b - 1))) return null;
    if (b - a < MIN || b - a > MAX) return null;
    return { a, b, edge: [...new Set(why)] };
  }
  /* how good a stretch is: its frames' mean score, pulled down by its worst frame (a dark or blurred second spoils a clip),
     a bonus for sure speech, a nudge towards 8 s and against cuts inside it */
  function score(c, a, b) {
    const fr = c.frames.filter(f => f.t >= a - .01 && f.t < b);
    if (!fr.length) { const n = c.frames.reduce((m, f) => Math.abs(f.t - (a + b) / 2) < Math.abs(m.t - (a + b) / 2) ? f : m, c.frames[0]); fr.push(n) }
    const v = fr.map(fs), segs = c.speech && c.speech.segs || [];
    const said = segs.filter(sg => sg.sure !== false).reduce((s, sg) => s + Math.max(0, Math.min(b, sg.b) - Math.max(a, sg.a)), 0) / (b - a);
    const cuts = fr.filter((f, i) => i > 0 && f.cut).length;
    return { s: mean(v) + .3 * Math.min(...v) + .6 * Math.min(1, said) - .04 * Math.abs(b - a - 8) - .1 * cuts, said, shots: new Set(fr.map(f => f.shot)) };
  }
  function candidates(c, ci) {
    const out = [];
    for (let a0 = 0; a0 <= c.duration - MIN + 1e-6; a0 += GRID) for (const L of LENS) {
      const e = edges(c, a0, Math.min(c.duration, a0 + L)); if (!e) continue;
      if (out.some(o => Math.abs(o.a - e.a) < .05 && Math.abs(o.b - e.b) < .05)) continue;
      out.push(Object.assign({ ci, clip: c, a: e.a, b: e.b, edge: e.edge }, score(c, e.a, e.b)));
    }
    return out.sort((x, y) => y.s - x.s);
  }
  function find(clips) {
    const ok = clips.map((c, ci) => ({ c, ci })).filter(o => !o.c.error && o.c.frames && o.c.frames.length && o.c.duration >= MIN);
    if (!ok.length) return [];
    const cand = ok.map(o => candidates(o.c, o.ci)), want = ok.length >= 3 ? Math.min(6, ok.length) : 4, out = [];
    const clash = (x, y) => x.ci === y.ci && x.a < y.b + 1 && y.a < x.b + 1;
    // every video's best stretch first
    cand.forEach(cs => { if (cs[0]) { cs[0].first = true; out.push(cs[0]) } });
    // only one or two videos: more stretches from them, preferring shots not used yet
    let guard = 0;
    while (out.length < want && guard++ < 20) {
      let best = null, bv = -1e9;
      for (const cs of cand) for (const x of cs) {
        if (out.some(y => y === x || clash(x, y))) continue;
        const v = x.s - (out.some(y => y.ci === x.ci && [...x.shots].some(s => y.shots.has(s))) ? .3 : 0);
        if (v > bv) { bv = v; best = x }
      }
      if (!best) break; out.push(best);
    }
    // more than six videos, or over a minute: drop the weakest
    out.sort((x, y) => y.s - x.s);
    while (out.length > 6 || (out.length > 3 && out.reduce((t, x) => t + x.b - x.a, 0) > TOTAL)) out.pop();
    while (out.reduce((t, x) => t + x.b - x.a, 0) > TOTAL) { const l = out.reduce((m, x) => x.b - x.a > m.b - m.a ? x : m); l.b = l.a + Math.max(MIN, l.b - l.a - 1) }
    out.sort((x, y) => x.ci - y.ci || x.a - y.a);   // clips are already in filmed order
    for (const x of out) {
      const why = [];
      if (x.first) why.push('the best stretch of this video'); else why.push('another good stretch');
      if (x.said > .3) why.push('someone is talking');
      why.push(...x.edge);
      x.why = why; x.a0 = x.a; x.b0 = x.b;
    }
    return out;
  }

  /* ---- playing and recording ---- */
  let AC = null, RUN = null;
  const VID = new WeakMap();
  function vidFor(cut) {
    let v = VID.get(cut);
    if (!v) {
      v = document.createElement('video'); v.src = cut.clip.url; v.playsInline = true; v.preload = 'auto';
      v.style.cssText = 'position:fixed;left:-10px;top:-10px;width:8px;height:8px;opacity:0;pointer-events:none';
      document.body.append(v); VID.set(cut, v);
    }
    if (!v._g) { v._src = AC.createMediaElementSource(v); v._g = AC.createGain(); v._src.connect(v._g); v._g.gain.value = 0 }
    return v;
  }
  const seekTo = (v, t) => new Promise(ok => { if (Math.abs(v.currentTime - t) < .02 && v.readyState >= 2) return ok(); const k = setTimeout(ok, 4000); v.addEventListener('seeked', () => { clearTimeout(k); ok() }, { once: true }); v.currentTime = t });
  const BG = document.createElement('canvas'); BG.width = 108; BG.height = 192;
  /* one frame: a portrait video fills the frame; a landscape one sits in the middle on a blurred, darkened copy of itself */
  function frame(x, v, W, H) {
    const vw = v.videoWidth, vh = v.videoHeight; if (!vw) return;
    const b = BG.getContext('2d'), r = Math.max(BG.width / vw, BG.height / vh);
    if (vh >= vw * 1.3) { const s = Math.max(W / vw, H / vh); x.drawImage(v, (W - vw * s) / 2, (H - vh * s) / 2, vw * s, vh * s); return }
    b.filter = 'blur(4px)'; b.drawImage(v, (BG.width - vw * r) / 2, (BG.height - vh * r) / 2, vw * r, vh * r); b.filter = 'none';   // blurred while small: smooth when enlarged, not blocky
    x.imageSmoothingQuality = 'high'; x.drawImage(BG, 0, 0, W, H); x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, 0, W, H);
    const s = W / vw, h = vh * s; x.drawImage(v, 0, (H - h) / 2, W, h);
  }
  function wrap(x, t, w) { const ws = t.split(/\s+/), lines = []; let l = ''; for (const k of ws) { const n = l ? l + ' ' + k : k; if (x.measureText(n).width > w && l) { lines.push(l); l = k } else l = n } if (l) lines.push(l); return lines }
  function subtitle(x, text, W, H) {
    x.font = '600 50px system-ui, "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const lines = wrap(x, text, W - 200).slice(-3), lh = 66, y0 = H * .8 - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => { const w = x.measureText(l).width + 36, y = y0 + i * lh; x.fillStyle = 'rgba(0,0,0,.62)'; x.beginPath(); x.roundRect(W / 2 - w / 2, y - 31, w, 62, 12); x.fill(); x.fillStyle = '#fff'; x.fillText(l, W / 2, y + 2) });
  }
  function tag(x, text) { if (!text) return; x.font = '600 38px system-ui, "Segoe UI", sans-serif'; x.textAlign = 'left'; x.textBaseline = 'top'; x.shadowColor = 'rgba(0,0,0,.7)'; x.shadowBlur = 10; x.fillStyle = '#fff'; x.fillText(text, 60, 150); x.shadowBlur = 0 }
  const saidAt = (c, t) => { const sg = c.speech && c.speech.segs.find(s => s.sure !== false && t >= s.a && t <= s.b + .2); return sg ? sg.text.trim() : '' };

  async function run(list, o, rec) {
    const W = 1080, H = 1920, c = o.canvas, x = c.getContext('2d');
    const ds = list.map(k => k.b - k.a), starts = ds.map((_, i) => ds.slice(0, i).reduce((p, q) => p + q, 0)), total = starts[starts.length - 1] + ds[ds.length - 1];
    const vs = list.map(vidFor), ac = AC, dest = ac.createMediaStreamDestination(), out = ac.createGain(); out.connect(dest); if (!rec || !o.quiet) out.connect(ac.destination);
    vs.forEach((v, i) => { v.pause(); v.muted = false; try { v._g.disconnect() } catch (_) {} v._g.connect(out); v._g.gain.cancelScheduledValues(0); v._g.gain.value = 0 });
    await Promise.all(vs.map((v, i) => seekTo(v, list[i].a)));
    let mr = null, parts = [], stream = null, stopped = null, type = '';
    if (rec) {
      type = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
      if (!type) throw new Error('no recorder');
      stream = c.captureStream(30); dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6, audioBitsPerSecond: 160e3 }); mr.ondataavailable = e => { if (e.data.size) parts.push(e.data) };
      stopped = new Promise(ok => mr.onstop = ok);
    }
    const T0 = ac.currentTime + .2;
    // the sound: each clip fades in over 80 ms at its start and out over 80 ms at its end
    list.forEach((k, i) => { const g = vs[i]._g.gain, at = T0 + starts[i], en = at + ds[i]; g.setValueAtTime(0, at); g.linearRampToValueAtTime(1, at + .08); g.setValueAtTime(1, Math.max(at + .08, en - .08)); g.linearRampToValueAtTime(0, en) });
    const me = RUN; let cur = -1;
    const draw = t => {
      const i = Math.max(0, Math.min(list.length - 1, starts.findLastIndex(s0 => s0 <= t))), k = list[i], v = vs[i];
      if (i !== cur) { if (cur >= 0) vs[cur].pause(); cur = i; v.play().catch(() => {}); if (o.onclip) o.onclip(i) }
      if (v.currentTime >= k.b) v.pause();
      x.fillStyle = '#000'; x.fillRect(0, 0, W, H); frame(x, v, W, H);
      tag(x, o.label ? o.label(k) : '');
      if (o.subs) { const s = saidAt(k.clip, v.currentTime); if (s) subtitle(x, s, W, H) }
    };
    draw(0); if (mr) mr.start(1000);
    try {
      await new Promise(ok => { const step = () => { if (me.stop) return ok(); const t = ac.currentTime - T0; if (t >= total) return ok(); draw(Math.max(0, t)); if (o.onp) o.onp(Math.max(0, t), total, cur); requestAnimationFrame(step) }; requestAnimationFrame(step) });
    } finally { vs.forEach(v => { v.pause(); v._g.gain.cancelScheduledValues(0); v._g.gain.value = 0 }); out.disconnect() }
    if (!mr) return null;
    mr.stop(); await stopped; stream.getTracks().forEach(t => t.stop());
    const mp4 = type.startsWith('video/mp4');
    return new File([new Blob(parts, { type: mp4 ? 'video/mp4' : 'video/webm' })], `${o.name || 'clips'}.${mp4 ? 'mp4' : 'webm'}`, { type: mp4 ? 'video/mp4' : 'video/webm' });
  }
  const slug = s => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clip';
  const mmss = t => `${Math.floor(t / 60)}m${String(Math.floor(t % 60)).padStart(2, '0')}s`;
  async function play(o) {
    if (!o.cuts || !o.cuts.length) return [];
    AC = AC || new AudioContext(); await AC.resume();
    RUN = { stop: false }; const me = RUN;
    try {
      if (!o.record) { await run(o.cuts, o, false); return [] }
      if (!o.each) return [await run(o.cuts, o, true)].filter(Boolean);
      const files = [];
      for (let i = 0; i < o.cuts.length && !me.stop; i++) {
        const k = o.cuts[i];
        const f = await run([k], Object.assign({}, o, { name: `${String(i + 1).padStart(2, '0')}-${slug(k.clip.name)}-${mmss(k.a)}`, onp: (t, n) => o.onp && o.onp(t, n, i) }), true);
        if (f && !me.stop) files.push(f);
      }
      return files;
    } finally { if (RUN === me) RUN = null }
  }
  const stop = () => { if (RUN) RUN.stop = true };

  window.Cuts = { find, play, stop, MIN, MAX };
})();
