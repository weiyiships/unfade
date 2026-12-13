---
title: Unfade Restorer
emoji: 🖼️
colorFrom: gray
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
---

# Unfade restorer

Open-source restoration models (SCUNet, GFPGAN, DDColor, Real-ESRGAN) behind a
small job API, for the Unfade app's `selfhosted` provider. Runs on a free
Hugging Face Space (CPU basic, 2 vCPU, 16 GB RAM). See `server.py` for the API.

## Deploy to a Hugging Face Space

1. Create a Space at https://huggingface.co/new-space: SDK **Docker**, hardware **CPU basic (free)**.
2. In the Space's **Settings → Variables and secrets**, add a secret `RESTORER_TOKEN`
   (generate with `openssl rand -hex 32`).
3. Push this folder to the Space repo:

   ```bash
   git clone https://huggingface.co/spaces/<you>/<space> space
   cp Dockerfile .dockerignore README.md requirements.txt pipeline.py server.py space/
   cd space && git add . && git commit -m "Deploy restorer" && git push
   ```

4. In Vercel, set `RESTORATION_PROVIDER=selfhosted`,
   `SELFHOSTED_RESTORER_URL=https://<you>-<space>.hf.space`, and
   `SELFHOSTED_RESTORER_TOKEN` to the same secret.

## In-browser upscaling model

`export_onnx.py` exports Real-ESRGAN x2plus to `weights/realesrgan-x2plus.onnx`
(about 67 MB) and checks it against PyTorch. It needs `onnx` and `onnxruntime`
in the venv (not in the Space image). Upload the file to a Hugging Face model
repo and set `NEXT_PUBLIC_UPSCALE_MODEL_URL` in Vercel to its
`https://huggingface.co/<you>/<repo>/resolve/main/realesrgan-x2plus.onnx` URL.

## Limits

- Free CPU: a restoration takes from about 30 seconds to several minutes, more
  with colorization. The first run of each step also downloads its weights
  (DDColor is about 900 MB).
- A free Space sleeps after 48 hours without traffic; the next request wakes it,
  which takes a few minutes.
- Jobs live in memory and are forgotten on restart; the app then marks them failed.

## Run locally

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt
RESTORER_TOKEN=dev .venv/bin/uvicorn server:app --port 7860
```
