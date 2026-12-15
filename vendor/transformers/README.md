# Vendored: transformers.js + onnxruntime-web

Copied from npm so the app needs no CDN at runtime (`ml/ml-worker.js` imports them).

| File | From | Version | Licence |
|---|---|---|---|
| `transformers.min.js` | `@huggingface/transformers` `dist/` | 4.3.2 | Apache-2.0 (`LICENSE-transformers.txt`) |
| `ort-wasm-simd-threaded.jsep.mjs`, `.wasm` | `onnxruntime-web` `dist/` (the version transformers.js 4.3.2 pins) | 1.31.0-dev.20260914 | MIT (`LICENSE-onnxruntime.txt`) |

Only the "jsep" runtime is vendored; `ml/ml-worker.js` points onnxruntime at it for plain WASM too, so one 28 MB file covers everything.
WebGPU does not work with this pairing yet (`webgpuInit is not a function`), so the worker asks for WASM. Getting WebGPU would mean also vendoring the matching asyncify/jspi build (17–27 MB).

To update: `npm i @huggingface/transformers@<version>` in a scratch folder, copy the three files above, check the onnxruntime-web version it pulled, re-run the scan check.
