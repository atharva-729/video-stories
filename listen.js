/* Listen: what was said in each video, and when, on this device. Nothing is uploaded.

   Listen.run(clips, {model: 'base'|'tiny', onp}) sets clip.speech = {model, segs: [{a, b, text}], check: [...], words, ms, error}
     The sound is decoded by the browser at 16 kHz (decodeAudioData on an OfflineAudioContext resamples), then Whisper
     (ml/whisper-worker.js) writes it down with timestamps. A segment is kept only if there is sound under it (Whisper writes
     "Thank you." over silence and "[Music]" over music) and it has words.
     The other Whisper (tiny for base, base for tiny) writes it down too, in parallel workers: under loud noise (a rocket)
     Whisper writes confident nonsense, and two models rarely agree on the same nonsense. Words are quoted only where both agree.
   Listen.talkAt(clip, t) -> the segment being spoken at t (with half a second either side), or null.
   Listen.quote(clip, t) -> {text, a, b, sure} the sentence being said at t, as said: a long one is cut at word boundaries
     to the dozen or so words around t, with "…" where it was cut. sure: the other model wrote the same words (>= 75% in order).
     Nothing is reworded. */
(function () {
  'use strict';
  const SR = 16000, WK = {};

  async function audioOf(file) {
    if (file.size > 600e6) throw new Error('too big to listen to here');
    const ac = new OfflineAudioContext(1, SR, SR), ab = await ac.decodeAudioData(await file.arrayBuffer());
    const out = new Float32Array(ab.length);
    for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / ab.numberOfChannels }
    return out;
  }
  // loudness every 0.1 s, for "is anything there under this segment"
  function rmsOf(a) { const n = SR / 10, out = new Float32Array(Math.ceil(a.length / n)); for (let k = 0; k < out.length; k++) { let s = 0, m = 0; for (let i = k * n; i < Math.min(a.length, (k + 1) * n); i++) { s += a[i] * a[i]; m++ } out[k] = Math.sqrt(s / (m || 1)) } return out }
  const loud = (rms, a, b) => { let s = 0, n = 0; for (let k = Math.floor(a * 10); k < Math.min(rms.length, Math.ceil(b * 10)); k++) { s += rms[k]; n++ } return n ? s / n : 0 };

  const NOISE = /^[\s\-–—.,!?…]*$|^\s*[\[(♪*][^\])]*[\])♪*]?\s*$/;
  const SILENT = /^(thank you\.?|thanks for watching!?|you|bye\.?|\.+)$/i;
  function clean(chunks, dur, rms) {
    const segs = [], seen = {};
    for (const c of chunks) {
      let [a, b] = c.t || [0, dur]; if (b == null || b < a) b = Math.min(dur, a + 5);
      const text = c.text.replace(/\s+/g, ' ').replace(/\s*[\[(](music|applause|laughter|silence|blank_audio|inaudible)[\])]\s*/gi, ' ').trim();
      if (!text || NOISE.test(text)) continue;
      const lv = loud(rms, a, b);
      if (lv < .004 || (SILENT.test(text) && lv < .02)) continue;        // ~-48 dBFS: nothing there to say it
      seen[text] = (seen[text] || 0) + 1; if (seen[text] > 2) continue;   // Whisper repeating itself
      segs.push({ a, b, text });
    }
    return segs;
  }
  // every word with a time (spread evenly over its segment: Whisper gives segment times)
  function wordsOf(segs) { const out = []; for (const s of segs) { const ws = s.text.split(/\s+/).filter(Boolean); ws.forEach((w, i) => out.push({ w, t: s.a + (i + .5) / ws.length * (s.b - s.a), seg: s })) } return out }
  const norm = w => w.toLowerCase().replace(/[^a-z0-9']/g, '');

  function workerFor(model, onprog) {
    if (WK[model]) return WK[model];
    const w = new Worker('ml/whisper-worker.js', { type: 'module' });
    return WK[model] = new Promise((ok, no) => { w.onmessage = e => { if (e.data.type === 'ready') ok(w); else if (e.data.type === 'error') { delete WK[model]; w.terminate(); no(new Error(e.data.err)) } else if (e.data.type === 'progress') onprog(e.data) }; w.postMessage({ type: 'init', model }) });
  }
  const transcribe = (w, audio) => new Promise((ok, no) => { w.onmessage = e => { if (e.data.type === 'text') ok(e.data); else if (e.data.type === 'error') no(new Error(e.data.err)) }; w.postMessage({ type: 'run', id: 0, audio }) });

  async function run(clips, o = {}) {
    const model = o.model || 'base', other = model === 'base' ? 'tiny' : 'base', onp = o.onp || (() => {}), t0 = performance.now();
    const todo = clips.filter(c => !c.error && !(c.speech && c.speech.model === model));
    if (!todo.length) return { ms: 0, model };
    const prog = {}; onp('load', 0);
    const [wm, wo] = await Promise.all([model, other].map(m => workerFor(m, d => { prog[m] = d; const v = Object.values(prog); onp('load', v.reduce((a, b) => a + b.f, 0) / 2, v.reduce((a, b) => a + b.mb, 0)) })));
    const load = performance.now() - t0;
    // the sound of each clip, decoded once
    const audio = new Map(), sound = async c => { if (!audio.has(c)) audio.set(c, audioOf(c.file).then(a => ({ a, rms: rmsOf(a) }))); return audio.get(c) };
    let done = 0;
    const pass = (w, m, key) => (async () => {
      for (const c of todo) {
        const s0 = performance.now();
        try {
          const { a, rms } = await sound(c), r = await transcribe(w, a);
          if (key === 'main') c.speech = Object.assign(c.speech && c.speech.model === model ? c.speech : {}, { model, segs: clean(r.chunks, c.duration, rms), ms: performance.now() - s0, asr: r.ms });
          else c.checked = { model: m, segs: clean(r.chunks, c.duration, rms), asr: r.ms };
        } catch (e) { if (key === 'main') c.speech = { model, segs: [], error: /decode|EncodingError|Unable/i.test(String(e)) ? 'no sound track this browser can read' : String(e.message || e), ms: performance.now() - s0 } }
        onp('listen', ++done / (2 * todo.length), c.name);
      }
    })();
    await Promise.all([pass(wm, model, 'main'), pass(wo, other, 'check')]);
    for (const c of todo) if (c.speech) { c.speech.check = c.checked ? c.checked.segs : null; c.speech.checkModel = other; c.speech.words = wordsOf(c.speech.segs); c.speech.checkWords = c.checked ? wordsOf(c.checked.segs) : [];
      for (const sg of c.speech.segs) { sg.agree = c.checked ? agree(c, c.speech.words.filter(x => x.seg === sg), sg.a, sg.b) : 1; sg.sure = sg.agree >= .75 } }
    onp('listen', 1);
    return { ms: performance.now() - t0, load, model, check: other, n: todo.length };
  }

  const talkAt = (c, t, slack = .5, sure = false) => c && c.speech ? c.speech.segs.find(s => t >= s.a - slack && t <= s.b + slack && (!sure || s.sure !== false)) || null : null;

  // how many of these words the other model also wrote, in the same order, within 3 s
  function agree(c, ws, a, b) {
    const ref = (c.speech.checkWords || []).filter(x => x.t >= a - 3 && x.t <= b + 3).map(x => norm(x.w)).filter(Boolean), hyp = ws.map(x => norm(x.w)).filter(Boolean);
    if (!hyp.length) return 0;
    const d = Array.from({ length: hyp.length + 1 }, () => new Array(ref.length + 1).fill(0));
    for (let i = 1; i <= hyp.length; i++) for (let j = 1; j <= ref.length; j++) d[i][j] = hyp[i - 1] === ref[j - 1] ? d[i - 1][j - 1] + 1 : Math.max(d[i - 1][j], d[i][j - 1]);
    return d[hyp.length][ref.length] / hyp.length;
  }
  const END = /[.!?]["”']?$/, WEAK = /^(and|but|so|or|the|a|an|to|of|that|we|i|is|in|on|with|for|you|too|very|our|my|your|their|this)$/i;
  /* the sentence around word k: up to . ! ? and never across a change from words both models agree on to words they do not */
  function sentence(W, k) {
    const same = i => W[i].seg.sure === W[k].seg.sure;
    let s = k; while (s > 0 && !END.test(W[s - 1].w) && same(s - 1)) s--;
    let e = k; while (e < W.length - 1 && !END.test(W[e].w) && same(e + 1)) e++;
    return [s, e];
  }
  function quote(c, t, max = 16) {
    const W = c && c.speech && c.speech.words; if (!W || !W.length) return null;
    // the sentences being said within 2.5 s of t; the nearest one both models agree on, else the nearest
    const near = W.map((x, i) => [i, Math.abs(x.t - t)]).filter(([, d]) => d <= 2.5).sort((p, q) => p[1] - q[1]);
    if (!near.length) return null;                               // nobody is talking at t
    const k = (near.find(([i]) => W[i].seg.sure !== false) || near[0])[0];
    const [s, e] = sentence(W, k);
    const partialStart = !/^[A-Z0-9"“']/.test(W[s].w) || (s > 0 && !END.test(W[s - 1].w)), partialEnd = !END.test(W[e].w);
    let a = s, b = e + 1;
    if (b - a > max) {                                           // too long for a caption: end at the sentence end if t is near it, else start at its start, else the words around t
      if (e - k < max - 2 && b - Math.max(s, b - max - 4) <= max + 4 && b - (max + 4) <= k) a = Math.max(s, b - max - 4);
      else if (k - s < max - 2) b = s + max;
      else { a = Math.max(s, Math.min(e + 1 - max, k - Math.floor(max / 2))); b = a + max }
      for (let i = a; i < Math.min(a + 4, k); i++) if (/,$/.test(W[i].w)) { a = i + 1; break }
      if (b <= e) for (let i = b - 1; i > Math.max(a + 5, k); i--) if (/,$/.test(W[i].w)) { b = i + 1; break }
      if (b <= e) for (let i = b - 1; i > Math.max(a + 5, k); i--) if (/^(and|but|so)$/i.test(W[i].w)) { b = i; break }   // stop before a new clause
    }
    const cutA = a > s || partialStart, cutB = b <= e || partialEnd;
    if (cutB) while (b - a > 3 && WEAK.test(norm(W[b - 1].w))) b--;   // not "…and" at the end
    const ws = W.slice(a, b);
    const text = (cutA ? '…' : '') + ws.map(x => x.w).join(' ').replace(/[,;:]$/, '') + (cutB && !END.test(ws[ws.length - 1].w) ? '…' : '');
    const sure = agree(c, ws, ws[0].t, ws[ws.length - 1].t);
    return { text, a: ws[0].seg.a, b: ws[ws.length - 1].seg.b, t0: ws[0].t, t1: ws[ws.length - 1].t, sure: sure >= .75, agree: sure };
  }

  window.Listen = { run, talkAt, quote, audioOf };
})();
