"""Download the on-device model weights into models/ (gitignored), so local runs need no network.

Without models/ the page loads the same files from the Hugging Face hub and the browser caches them,
so this is only for local runs and tests.

  python tools/fetch_models.py            # CLIP + Whisper tiny.en + Whisper base.en
  python tools/fetch_models.py clip       # only CLIP

Needs: nothing beyond the standard library (truststore is used if installed, for networks that re-sign HTTPS).
"""
import os, sys, time, urllib.request

try:
    import truststore; truststore.inject_into_ssl()
except ImportError:
    pass

HUB = "https://huggingface.co/{repo}/resolve/main/{file}"
UA = {"User-Agent": "video-stories-models/1.0"}
TOK = ["config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json"]
WHISPER = TOK + ["generation_config.json", "added_tokens.json", "normalizer.json", "vocab.json", "merges.txt",
                 "onnx/encoder_model.onnx", "onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"]
MODELS = {
    "clip": ("Xenova/clip-vit-base-patch32", TOK + ["onnx/vision_model_quantized.onnx", "onnx/text_model_quantized.onnx"]),
    "whisper-tiny": ("Xenova/whisper-tiny.en", WHISPER),
    "whisper-base": ("Xenova/whisper-base.en", WHISPER),
}


def fetch(repo, file, root):
    out = os.path.join(root, repo, *file.split("/"))
    if os.path.exists(out) and os.path.getsize(out) > 0:
        return "have"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(HUB.format(repo=repo, file=file), headers=UA), timeout=300) as r:
                data = r.read()
            with open(out + ".part", "wb") as f:
                f.write(data)
            os.replace(out + ".part", out)
            return f"{len(data) / 1e6:.1f} MB"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return "not on the hub (optional)"
            if k == 3: raise
        except Exception:
            if k == 3: raise
        time.sleep(2 * 2 ** k)


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "models")
    want = sys.argv[1:] or list(MODELS)
    for key in want:
        repo, files = MODELS[key]
        for f in files:
            print(f"{repo}/{f}: {fetch(repo, f, root)}")


if __name__ == "__main__":
    main()
