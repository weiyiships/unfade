"""Exports Real-ESRGAN x2plus to ONNX, for in-browser upscaling (onnxruntime-web).

    .venv/bin/python export_onnx.py   # writes weights/realesrgan-x2plus.onnx

Input: float32 NCHW RGB in [0, 1], height and width even (x2plus pixel-unshuffles
its input). Output: float32 NCHW RGB, twice the size. Upload the file to a
Hugging Face model repo and point NEXT_PUBLIC_UPSCALE_MODEL_URL at its
`resolve/main/...` URL.
"""

from __future__ import annotations

import numpy as np
import torch

import pipeline

OUT = pipeline.WEIGHTS_DIR / "realesrgan-x2plus.onnx"


def main() -> None:
    from spandrel import ModelLoader

    model = ModelLoader(device="cpu").load_from_file(pipeline._weights("esrgan2")).eval()
    net = model.model
    sample = torch.rand(1, 3, 64, 64)
    torch.onnx.export(
        net,
        sample,
        OUT,
        input_names=["input"],
        output_names=["output"],
        dynamic_axes={"input": {2: "height", 3: "width"}, "output": {2: "height2", 3: "width2"}},
        opset_version=17,
    )

    # Check the ONNX graph matches PyTorch on a fresh input.
    import onnxruntime as ort

    check = torch.rand(1, 3, 48, 80)
    with torch.inference_mode():
        expected = net(check).numpy()
    session = ort.InferenceSession(str(OUT), providers=["CPUExecutionProvider"])
    (actual,) = session.run(None, {"input": check.numpy()})
    assert actual.shape == (1, 3, 96, 160), actual.shape
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.1f} MB), max diff {np.abs(actual - expected).max():.2e}")


if __name__ == "__main__":
    main()
