/* Picks: from every frame, the 10-15 moments worth a story, on this device.

   Picks.look(clips, onp) runs CLIP (ml/ml-worker.js, the same on-device model as archive-stories) over every frame that is not
   dark or blank: an embedding (for variety and near-duplicates), the LAION aesthetic score (1-10) and two zero-shot scores
   from ml/clip-text.json: "worth showing" (a good photo against blurry, dark, text-on-screen, the floor...) and "people in it".
   Without the model (it failed to load), picks fall back to pixel maths only.

   Picks.choose(clips, {k, talk}) -> [{ci, fi, clip, f, s, why: [...]}] in the order filmed (clip date, then time in the clip).
   Each frame's score: look (aesthetic, z-scored over all frames) + worth + sharpness within its clip + a bonus just after a
   scene cut (a fresh shot) + a bonus where people talk (talk(ci, t) from the transcript, Phase 4). Then greedy: every clip's
   best frame first, then the best of the rest, minus a penalty for looking like a pick already made; near-duplicates, frames
   within 1.5 s of a pick and a third frame from one shot are not taken. */
(function () {
  'use strict';
  let TEXT = null, HEAD = null, POOL = null, DEVICE = '';
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s };
  const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1), sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))) || 1 };
  const soft = (yes, no) => { const z = [...yes, ...no], m = Math.max(...z), e = z.map(v => Math.exp(v - m)), s = e.reduce((a, b) => a + b, 0); return e.slice(0, yes.length).reduce((a, b) => a + b, 0) / s };

  let onload = () => {};
  async function pool(n) {
    if (POOL && POOL.length >= n) return POOL;
    if (POOL) POOL.forEach(w => w.terminate());
    [TEXT, HEAD] = await Promise.all(['ml/clip-text.json', 'ml/aesthetic-head.json'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json() })));
    const ws = [], start = () => { const w = new Worker('ml/ml-worker.js', { type: 'module' }); ws.push(w); return new Promise((ok, no) => { w.onmessage = e => { if (e.data.type === 'ready') { DEVICE = e.data.device; ok() } else if (e.data.type === 'error') no(new Error(e.data.err)); else if (e.data.type === 'progress') onload(e.data) }; w.postMessage({ type: 'init', device: 'wasm' }) }) };
    // one copy first: on a fresh browser it downloads the model (~89 MB) into the browser's cache; the others then load
    // from that cache instead of each downloading the same file at once (six copies = ~530 MB, which looked like a hang)
    await start();
    await Promise.all(Array.from({ length: n - 1 }, start));
    return POOL = ws;
  }
  function tag(f) {
    const e = f.emb, sm = ts => ts.map(t => 100 * dot(e, TEXT.emb[t]));
    f.aes = dot(HEAD.w, e) + HEAD.b;
    const P = TEXT.prompts;
    f.worth = soft(sm(P.worth.yes), sm(P.worth.no));
    f.people = soft(sm(P.people.yes), sm(P.people.no));
  }
  /* Which frames the model looks at: the first of each shot and any frame that has changed since the last one it looked at
     in that shot (the small grey picture moved by more than .05). A frame of a still shot shares the scores of the frame
     before it: a 30 s talking head is two or three looks, not thirty. */
  const MOVED = .05;
  function keyframes(c) {
    const out = []; let last = null;
    c.frames.forEach(f => { if (f.flat) return; if (!last || f.shot !== last.shot || tinyDiff(f, last) > MOVED) { out.push(f); last = f } else f.same = last });
    return out;
  }
  const tinyDiff = (a, b) => { let d = 0; for (let i = 0; i < 144; i++) d += Math.abs(a.tiny[i] - b.tiny[i]); return d / 144 / 255 };
  /* Workers: each runs the model on one CPU core (a static host cannot turn on WASM threads), so several run side by side:
     half the cores, at most 6, at most 2 on a phone-sized device memory */
  const workers = () => Math.max(1, Math.min(6, Math.floor((navigator.hardwareConcurrency || 4) / 2), (navigator.deviceMemory || 8) <= 4 ? 2 : 6));
  async function look(clips, onp = () => {}) {
    const t0 = performance.now(), jobs = [];
    clips.forEach(c => { if (!c.error) keyframes(c).forEach(f => { if (!f.emb) jobs.push(f) }) });
    const share = () => clips.forEach(c => !c.error && c.frames.forEach(f => { if (f.same && f.same.emb) { f.emb = f.same.emb; f.aes = f.same.aes; f.worth = f.same.worth; f.people = f.same.people } }));
    if (!jobs.length) { share(); return { ms: 0, n: 0 } }
    const n = Math.min(workers(), jobs.length);
    onp(0, jobs.length, 'load');
    onload = d => onp(Math.round(d.f * 100), 100, 'load');   // the bar follows the download
    const ws = await pool(n), tl = performance.now();
    let i = 0, done = 0;
    await Promise.all(ws.map(w => (async () => {
      while (i < jobs.length) {
        const f = jobs[i++], bm = await createImageBitmap(f.c);
        f.emb = await new Promise((ok, no) => { w.onmessage = e => { if (e.data.type === 'emb') ok(e.data.emb); else if (e.data.type === 'error') no(new Error(e.data.err)) }; w.postMessage({ type: 'embed', id: 0, bitmap: bm }, [bm]) });
        tag(f); onp(++done, jobs.length, 'embed');
      }
    })()));
    share();
    return { ms: performance.now() - t0, load: tl - t0, n: jobs.length, workers: ws.length, device: DEVICE };
  }

  // likeness of two frames: CLIP when both have it, else their small grey pictures
  function like(a, b) {
    if (a.emb && b.emb) return dot(a.emb, b.emb);
    let d = 0; for (let i = 0; i < 144; i++) d += Math.abs(a.tiny[i] - b.tiny[i]); return 1 - d / 144 / 255 * 2.2;
  }

  function choose(clips, o = {}) {
    const talk = o.talk || (() => false), all = [];
    clips.forEach((c, ci) => { if (!c.error) c.frames.forEach((f, fi) => all.push({ ci, fi, clip: c, f })) });
    const ok = all.filter(p => !p.f.flat), ml = ok.length && ok.every(p => p.f.emb);
    if (!ok.length) return [];
    const K = Math.max(1, Math.min(ok.length, o.k || Math.max(10, Math.min(15, Math.round(ok.length / 12)))));
    // scores
    const aes = ml ? ok.map(p => p.f.aes) : [], ma = mean(aes), sa = sd(aes), col = ok.map(p => p.f.colour), mc = mean(col), sc = sd(col);
    const sharpZ = new Map();
    // sharpness against the other frames of the same shot (motion blur, a focus hunt), not against other shots: a busy shot is not a better one
    clips.forEach(c => { if (c.error) return; const shots = new Map(); c.frames.forEach(f => { if (!f.flat) { if (!shots.has(f.shot)) shots.set(f.shot, []); shots.get(f.shot).push(f) } });
      for (const fs of shots.values()) { const v = fs.map(f => Math.log(1 + f.sharp)), m = mean(v), s = Math.max(.08, sd(v)); fs.forEach(f => sharpZ.set(f, fs.length < 3 ? 0 : Math.max(-2, Math.min(1, (Math.log(1 + f.sharp) - m) / s)))) } });
    for (const p of ok) {
      const f = p.f, prev = p.clip.frames[p.fi - 1], fresh = f.cut || (prev && prev.cut);
      p.parts = { look: ml ? (f.aes - ma) / sa : .4 * (f.colour - mc) / sc, worth: ml ? 2 * (f.worth - .5) : 0, sharp: .5 * (sharpZ.get(f) || 0), cut: fresh ? .3 : 0, talk: talk(p.ci, f.t) ? .35 : 0, people: ml && f.people > .6 ? .15 : 0 };
      p.s = Object.values(p.parts).reduce((a, b) => a + b, 0); f.score = p.s;   // kept on the frame: cuts.js scores stretches with it
    }
    // quotas: each clip gets a share by its length, at least 1, at most about 1.5x its share
    const good = clips.map((c, ci) => ok.filter(p => p.ci === ci)), dur = clips.map((c, ci) => good[ci].length ? c.duration : 0), D = dur.reduce((a, b) => a + b, 0) || 1;
    const cap = dur.map(d => d ? Math.max(2, Math.ceil(K * d / D * 1.5)) : 0);
    const picks = [], perShot = new Map(), cnt = new Array(clips.length).fill(0);
    const sim = p => picks.reduce((m, q) => Math.max(m, like(p.f, q.f)), -1);
    const allowed = p => {
      if (picks.includes(p) || cnt[p.ci] >= cap[p.ci]) return false;
      if (picks.some(q => q.ci === p.ci && Math.abs(q.f.t - p.f.t) < 1.5)) return false;
      if ((perShot.get(p.ci + ':' + p.f.shot) || 0) >= 2) return false;
      return sim(p) < (ml ? .93 : .9);
    };
    const take = p => { picks.push(p); cnt[p.ci]++; const k = p.ci + ':' + p.f.shot; perShot.set(k, (perShot.get(k) || 0) + 1) };
    // every video's best frame first; for a video where people talk, its best frame while someone is talking
    good.forEach((g, ci) => { const tk = o.mustTalk && o.mustTalk(ci) ? g.filter(p => o.sureTalk(ci, p.f.t)) : [], b = [...(tk.length ? tk : g)].sort((a, b) => b.s - a.s)[0]; if (b && picks.length < K) { b.first = true; take(b) } });
    while (picks.length < K) {
      let best = null, bv = -1e9;
      for (const p of ok) { if (!allowed(p)) continue; const v = p.s - 4 * Math.max(0, sim(p) - (ml ? .82 : .75)); if (v > bv) { bv = v; best = p } }
      if (!best) break; take(best);
    }
    // reasons, in words
    for (const p of picks) {
      const g = good[p.ci], f = p.f, why = [];
      if (ml && f.aes >= Math.max(...g.map(q => q.f.aes))) why.push('best-looking frame of this video');
      else if (ml && p.parts.look > .8) why.push('looks good (aesthetic ' + f.aes.toFixed(1) + '/10)');
      const shot = g.filter(q => q.f.shot === f.shot);
      if (shot.length > 2 && f.sharp >= Math.max(...shot.map(q => q.f.sharp))) why.push(`sharpest of its shot (${shot.length} frames)`);
      if (p.parts.cut) why.push('a fresh shot, just after a cut');
      if (p.parts.talk) why.push('someone is talking here');
      if (p.parts.people) why.push('people in it');
      if (!why.length) why.push(p.first ? 'the best of this video' : 'adds variety');
      p.why = why;
    }
    picks.sort((a, b) => a.ci - b.ci || a.f.t - b.f.t);   // clips are already in filmed order
    return Object.assign(picks, { ml, K });
  }

  window.Picks = { look, choose };
})();
