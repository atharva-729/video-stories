/* Whisper on the device: 16 kHz mono audio in, text with timestamps out. Module worker.
   Weights: models/ next to the page if present (python tools/fetch_models.py), else the Hugging Face hub; cached by the browser.
   Runtime: the same vendored transformers.js + onnxruntime-web as CLIP (ml/ml-worker.js), on WASM. */
import { env, pipeline } from '../vendor/transformers/transformers.min.js';

env.allowLocalModels = true;
env.localModelPath = new URL('../models/', import.meta.url).href;
env.allowRemoteModels = true;
const V = new URL('../vendor/transformers/', import.meta.url).href;
env.backends.onnx.wasm.wasmPaths = { mjs: V + 'ort-wasm-simd-threaded.jsep.mjs', wasm: V + 'ort-wasm-simd-threaded.jsep.wasm' };

let asr = null;
self.onmessage = async e => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      const t0 = performance.now(), seen = {};
      asr = await pipeline('automatic-speech-recognition', `Xenova/whisper-${m.model || 'tiny'}.en`, {
        device: 'wasm', dtype: { encoder_model: m.encoder || 'fp32', decoder_model_merged: 'q8' },
        progress_callback: p => { if (p.status === 'progress' && p.total) { seen[p.file] = [p.loaded, p.total]; const v = Object.values(seen), l = v.reduce((a, b) => a + b[0], 0), t = v.reduce((a, b) => a + b[1], 0); self.postMessage({ type: 'progress', f: l / t, mb: t / 1e6 }) } } });
      self.postMessage({ type: 'ready', ms: performance.now() - t0 });
    } else if (m.type === 'run') {
      const t0 = performance.now();
      const r = await asr(m.audio, { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true });
      self.postMessage({ type: 'text', id: m.id, text: r.text, chunks: (r.chunks || []).map(c => ({ t: c.timestamp, text: c.text })), ms: performance.now() - t0 });
    }
  } catch (err) { self.postMessage({ type: 'error', id: m.id, err: String(err && err.message || err) }) }
};
