"""The restoration models, one function per pipeline step.

Steps take and return RGB uint8 numpy arrays (H, W, 3). Models load lazily on
first use and stay in memory. Weights download on first use into ./weights
(and ~/.cache/modelscope for DDColor).

| Step     | Model                                   | License    |
| -------- | --------------------------------------- | ---------- |
| restore  | SCUNet (real-world blind denoising)     | Apache-2.0 |
| faces    | GFPGAN v1.4 (+ facexlib face detection) | Apache-2.0 |
| colorize | DDColor (ModelScope build)              | Apache-2.0 |
| upscale  | Real-ESRGAN x2plus / x4plus             | BSD-3      |

SCUNet removes noise, grain, and JPEG damage. It does NOT fill in large
scratches or tears the way Replicate's "Bringing Old Photos Back to Life" does.
"""

from __future__ import annotations

import threading
import urllib.request
from pathlib import Path
from typing import Any, Callable

import cv2
import numpy as np
import torch

WEIGHTS_DIR = Path(__file__).parent / "weights"

WEIGHT_URLS = {
    "scunet": "https://github.com/cszn/KAIR/releases/download/v1.0/scunet_color_real_psnr.pth",
    "gfpgan": "https://github.com/TencentARC/GFPGAN/releases/download/v1.3.0/GFPGANv1.4.pth",
    "esrgan2": "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth",
    "esrgan4": "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth",
    # About 900 MB. ModelScope's official DDColor (large) weights.
    "ddcolor": "https://modelscope.cn/api/v1/models/damo/cv_ddcolor_image-colorization/repo?Revision=master&FilePath=pytorch_model.pt",
}

# Inputs are shrunk to this long side first, so a local run stays fast and
# within memory. Upscaling then runs on the smaller image (CLAUDE.md decision 6).
# The app shows the expected output size from this cap: keep it equal to
# SELFHOSTED_MAX_INPUT_SIDE in src/lib/restoration/output-size.ts (a test checks).
MAX_SIDE = 1280
TILE = 384
TILE_PAD = 16


def pick_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


DEVICE = pick_device()
_models: dict[str, Any] = {}
_load_lock = threading.Lock()


def _weights(name: str) -> Path:
    WEIGHTS_DIR.mkdir(exist_ok=True)
    url = WEIGHT_URLS[name]
    path = WEIGHTS_DIR / f"{name}.pth"
    if not path.exists():
        tmp = path.with_suffix(".part")
        urllib.request.urlretrieve(url, tmp)
        tmp.rename(path)
    return path


def _model(name: str, load: Callable[[], Any]) -> Any:
    with _load_lock:
        if name not in _models:
            _models[name] = load()
        return _models[name]


def _spandrel(name: str) -> Any:
    def load() -> Any:
        from spandrel import ModelLoader

        return ModelLoader(device=DEVICE).load_from_file(_weights(name)).eval()

    return _model(name, load)


@torch.inference_mode()
def _run_tiled(model: Any, rgb: np.ndarray) -> np.ndarray:
    """Runs an image-to-image model in overlapping tiles, to bound memory."""
    scale = int(model.scale)
    h, w = rgb.shape[:2]
    x = torch.from_numpy(rgb).permute(2, 0, 1).float().div(255).unsqueeze(0)
    out = torch.zeros(1, 3, h * scale, w * scale)
    for top in range(0, h, TILE):
        for left in range(0, w, TILE):
            t0, l0 = max(top - TILE_PAD, 0), max(left - TILE_PAD, 0)
            t1, l1 = min(top + TILE + TILE_PAD, h), min(left + TILE + TILE_PAD, w)
            tile = x[:, :, t0:t1, l0:l1].to(DEVICE)
            result = model(tile).float().cpu()
            # Keep only the unpadded part of the tile.
            bh, bw = min(TILE, h - top), min(TILE, w - left)
            ot, ol = (top - t0) * scale, (left - l0) * scale
            out[:, :, top * scale : (top + bh) * scale, left * scale : (left + bw) * scale] = result[
                :, :, ot : ot + bh * scale, ol : ol + bw * scale
            ]
    return (out.squeeze(0).clamp(0, 1).permute(1, 2, 0).numpy() * 255).round().astype(np.uint8)


def restore(rgb: np.ndarray) -> np.ndarray:
    return _run_tiled(_spandrel("scunet"), rgb)


def faces(rgb: np.ndarray) -> np.ndarray:
    def load() -> Any:
        from gfpgan import GFPGANer

        return GFPGANer(
            model_path=str(_weights("gfpgan")),
            upscale=1,
            arch="clean",
            channel_multiplier=2,
            bg_upsampler=None,
            device=DEVICE,
        )

    restorer = _model("gfpgan", load)
    # GFPGAN works in OpenCV's BGR order: convert in and out, or colors swap.
    _, _, bgr = restorer.enhance(
        cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), has_aligned=False, paste_back=True
    )
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


DDCOLOR_SIZE = 512


@torch.inference_mode()
def colorize(rgb: np.ndarray) -> np.ndarray:
    """DDColor: predicts the a/b color channels and keeps the photo's own lightness.

    Mirrors ModelScope's ddcolor_image_colorization_pipeline, minus the
    pipeline machinery (which pulls in dozens of unrelated dependencies).
    """

    def load() -> Any:
        from modelscope.models.cv.image_colorization.ddcolor.ddcolor import DDColor

        net = DDColor("convnext-l", (DDCOLOR_SIZE, DDCOLOR_SIZE), 100)
        state = torch.load(_weights("ddcolor"), map_location="cpu")
        state = state.get("params", state)
        net.load_state_dict({k.removeprefix("module."): v for k, v in state.items()})
        return net.eval().to(DEVICE)

    net = _model("ddcolor", load)
    h, w = rgb.shape[:2]
    img = rgb.astype(np.float32) / 255
    orig_l = cv2.cvtColor(img, cv2.COLOR_RGB2Lab)[:, :, :1]
    small_l = cv2.cvtColor(cv2.resize(img, (DDCOLOR_SIZE, DDCOLOR_SIZE)), cv2.COLOR_RGB2Lab)[:, :, :1]
    gray_lab = np.concatenate([small_l, np.zeros_like(small_l), np.zeros_like(small_l)], -1)
    gray_rgb = cv2.cvtColor(gray_lab, cv2.COLOR_LAB2RGB)
    tensor = torch.from_numpy(gray_rgb.transpose(2, 0, 1)).unsqueeze(0).to(DEVICE)
    ab = torch.nn.functional.interpolate(net(tensor).float().cpu(), size=(h, w))
    lab = np.concatenate([orig_l, ab[0].numpy().transpose(1, 2, 0)], -1)
    out = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
    return (out.clip(0, 1) * 255).round().astype(np.uint8)


def upscale(rgb: np.ndarray, factor: int) -> np.ndarray:
    return _run_tiled(_spandrel("esrgan4" if factor == 4 else "esrgan2"), rgb)


def shrink(rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    side = max(h, w)
    if side <= MAX_SIDE:
        return rgb
    ratio = MAX_SIDE / side
    return cv2.resize(rgb, (round(w * ratio), round(h * ratio)), interpolation=cv2.INTER_AREA)


def run_step(rgb: np.ndarray, step: dict[str, Any]) -> np.ndarray:
    kind = step["kind"]
    if kind == "restore":
        return restore(rgb)
    if kind == "faces":
        return faces(rgb)
    if kind == "colorize":
        return colorize(rgb)
    if kind == "upscale":
        return upscale(rgb, int(step["factor"]))
    raise ValueError(f"Unknown step {kind}")
