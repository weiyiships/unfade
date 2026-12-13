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
small job API, for the Unfade app's optional `selfhosted` provider. See
`server.py` for the API. It needs about 4 GB of RAM or more; any Docker host
works.

**Hosting:** as of December 2026, Hugging Face requires a PRO subscription
to host Docker Spaces, even on CPU basic (the API answers `402`). The free way
to run it is on a team member's own computer, behind a Cloudflare tunnel
(below). Production uses that setup.

## Serve it from your computer (free)

`serve-public.sh` starts the restorer on `127.0.0.1:7860`, opens a free
Cloudflare quick tunnel to it, sets `SELFHOSTED_RESTORER_URL` in Vercel
Production to the tunnel's URL, and redeploys production. It runs until Ctrl+C,
which stops what it started, and keeps a Mac awake meanwhile. Logs go to
`~/Library/Logs/unfade-restorer/`.

One-time setup:

1. Python 3.11 (torch 2.1 has no wheels for newer versions) and the venv:

   ```bash
   cd local-restorer
   uv venv --python 3.11 .venv
   uv pip install --python .venv/bin/python -r requirements.txt
   ```

2. [`cloudflared`](https://github.com/cloudflare/cloudflared/releases) on your
   `PATH`. Quick tunnels need no Cloudflare account.
3. The repo linked to the Vercel project (`npx vercel link`).
4. Run the script once. It creates a token in `~/.config/unfade/restorer-token`
   (readable only by you) and prints the command that copies it into Vercel as
   `SELFHOSTED_RESTORER_TOKEN`, without showing it.
5. In Vercel Production, set `RESTORATION_PROVIDER=selfhosted`.
6. The database needs migration `0010`, which adds `selfhosted` to the
   `restoration_provider` enum. Without it, every restoration fails to start
   with Postgres error `22P02`.

Then, each time:

```bash
local-restorer/serve-public.sh              # restorer + tunnel + point production at it
local-restorer/serve-public.sh --no-deploy  # restorer + tunnel only; Vercel unchanged
```

Limits:

- Restorations work only while the script runs and the computer is on and
  online. When it stops, they fail at start, and users can retry later.
- Quick-tunnel URLs change on every run, so each run redeploys production
  (about 2 minutes) before restorations work again.
- The first run downloads about 1.5 GB of weights (DDColor alone is about
  900 MB). On an M2 Pro (Apple GPU), all four steps on a small photo then take
  about 10 to 40 seconds.

## Deploy to a Hugging Face Space (PRO)

1. Create a Space at https://huggingface.co/new-space: SDK **Docker**, hardware **CPU basic**.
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

- CPU only: a restoration takes from about 30 seconds to several minutes, more
  with colorization. The first run of each step also downloads its weights
  (DDColor is about 900 MB).
- A Space can sleep when idle; the next request wakes it, which takes a few
  minutes.
- Jobs live in memory and are forgotten on restart; the app then marks them failed.

## Run locally

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt
RESTORER_TOKEN=dev .venv/bin/uvicorn server:app --port 7860
```
