/* CLIP on the device: a frame in, 512-number image embedding out (normalised). Module worker. (From archive-stories; takes an ImageBitmap too.)
   Weights: models/ next to the page if present (local runs), else the Hugging Face hub; cached by the browser.
   Runtime: vendored transformers.js + onnxruntime-web (vendor/transformers), WebGPU when available, else WASM. */
import { env, AutoProcessor, AutoTokenizer, CLIPVisionModelWithProjection, CLIPTextModelWithProjection, RawImage } from '../vendor/transformers/transformers.min.js';

const MODEL = 'Xenova/clip-vit-base-patch32';
env.allowLocalModels = true;
env.localModelPath = new URL('../models/', import.meta.url).href;
env.allowRemoteModels = true;
// one runtime file for both WebGPU and plain WASM (the "jsep" build), so only one 28 MB file is vendored
const V = new URL('../vendor/transformers/', import.meta.url).href;
env.backends.onnx.wasm.wasmPaths = { mjs: V + 'ort-wasm-simd-threaded.jsep.mjs', wasm: V + 'ort-wasm-simd-threaded.jsep.wasm' };

let vision = null, processor = null, device = 'wasm';
const norm = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, x => x / s) };

// download progress, summed over the files (the first copy downloads; the others read the browser's cache)
const seen = {};
const prog = p => { if (p.status === 'progress' && p.total) { seen[p.file] = [p.loaded, p.total]; const v = Object.values(seen), l = v.reduce((a, b) => a + b[0], 0), t = v.reduce((a, b) => a + b[1], 0); self.postMessage({ type: 'progress', f: l / t, mb: t / 1e6 }) } };
async function loadVision(want) {
  const tries = want === 'wasm' ? ['wasm'] : (self.navigator?.gpu ? ['webgpu', 'wasm'] : ['wasm']);
  let last;
  for (const d of tries) {
    try { vision = await CLIPVisionModelWithProjection.from_pretrained(MODEL, { device: d, dtype: 'q8', progress_callback: prog }); device = d; break }
    catch (e) { last = e }
  }
  if (!vision) throw last;
  processor = await AutoProcessor.from_pretrained(MODEL);
}

async function embed(file, w, h) {
  // decode straight to ~224 px on the short side: the processor would shrink it to that anyway (a video frame arrives as a small ImageBitmap)
  const s = 224 / Math.min(w || 224, h || 224), opt = w && h ? { resizeWidth: Math.max(1, Math.round(w * s)), resizeHeight: Math.max(1, Math.round(h * s)), resizeQuality: 'medium' } : {};
  const bm = file instanceof ImageBitmap ? file : await createImageBitmap(file, opt);
  const c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0); bm.close();
  const img = new RawImage(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, 4);
  const inputs = await processor(img);
  const { image_embeds } = await vision(inputs);
  return norm(image_embeds.data);
}

self.onmessage = async e => {
  const m = e.data;
  try {
    if (m.type === 'init') { const t0 = performance.now(); await loadVision(m.device); self.postMessage({ type: 'ready', device, ms: performance.now() - t0 }) }
    else if (m.type === 'embed') { const t0 = performance.now(); const v = await embed(m.bitmap || m.file, m.w, m.h); self.postMessage({ type: 'emb', id: m.id, emb: v, ms: performance.now() - t0 }, [v.buffer]) }
    else if (m.type === 'text') {   // only used by tools/build-clip-text.html
      const tok = await AutoTokenizer.from_pretrained(MODEL), tm = await CLIPTextModelWithProjection.from_pretrained(MODEL, { device: 'wasm', dtype: 'q8' });
      const out = {};
      for (const t of m.texts) { const { text_embeds } = await tm(tok([t], { padding: true, truncation: true })); out[t] = Array.from(norm(text_embeds.data), v => +v.toFixed(5)) }
      self.postMessage({ type: 'text', out });
    }
  } catch (err) { self.postMessage({ type: 'error', id: m.id, err: String(err && err.message || err) }) }
};
