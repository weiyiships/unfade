"""HTTP wrapper around pipeline.py, for any Docker host (e.g. a Hugging Face Space).

The Unfade app's `selfhosted` provider talks to it:

    POST /jobs              {"imageUrl": "...", "steps": [{"kind": "restore"}, ...]}
                            -> 202 {"id": "...", "status": "queued"}
    GET  /jobs/{id}         -> {"id", "status": queued|processing|succeeded|failed, "error"?}
    GET  /jobs/{id}/output  -> image/png, once succeeded
    GET  /health            -> {"ok": true} (no auth, for the Space's health check)

Every /jobs call needs `Authorization: Bearer <RESTORER_TOKEN>`. Jobs live in
memory: a Space restart forgets them, and the app then marks the job failed.
One worker runs one job at a time, because the free CPU has 2 cores.
"""

from __future__ import annotations

import hmac
import os
import threading
import time
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Literal, Union

import cv2
import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

import pipeline

TOKEN = os.environ.get("RESTORER_TOKEN", "")
MAX_INPUT_BYTES = 12 * 1024 * 1024
DOWNLOAD_TIMEOUT_S = 30
# Finished jobs are kept this long, so the app has time to copy the output.
JOB_TTL_S = 60 * 60

app = FastAPI(title="Unfade restorer", docs_url=None, redoc_url=None)
executor = ThreadPoolExecutor(max_workers=1)
jobs: dict[str, dict] = {}
jobs_lock = threading.Lock()


class SimpleStep(BaseModel):
    kind: Literal["restore", "faces", "colorize"]


class UpscaleStep(BaseModel):
    kind: Literal["upscale"]
    factor: Literal[2, 4]


class JobRequest(BaseModel):
    imageUrl: str = Field(pattern=r"^https://")
    steps: list[Union[UpscaleStep, SimpleStep]] = Field(min_length=1, max_length=4)


def require_token(authorization: str = Header(default="")) -> None:
    if not TOKEN:
        raise HTTPException(503, "RESTORER_TOKEN is not set on the server")
    expected = f"Bearer {TOKEN}"
    if not hmac.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(401, "Unauthorized")


def download(url: str) -> np.ndarray:
    with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_S) as response:
        data = response.read(MAX_INPUT_BYTES + 1)
    if len(data) > MAX_INPUT_BYTES:
        raise ValueError("Input image is too large")
    bgr = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Input is not an image")
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def run_job(job_id: str, request: JobRequest) -> None:
    with jobs_lock:
        jobs[job_id]["status"] = "processing"
    try:
        rgb = pipeline.shrink(download(request.imageUrl))
        for step in request.steps:
            rgb = pipeline.run_step(rgb, step.model_dump())
        ok, png = cv2.imencode(".png", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
        if not ok:
            raise ValueError("Could not encode the result")
        with jobs_lock:
            jobs[job_id].update(status="succeeded", output=png.tobytes(), finished=time.time())
    except Exception as error:  # noqa: BLE001 - any failure fails the job
        # Never echo the input URL: it is a signed link to a private photo.
        with jobs_lock:
            jobs[job_id].update(
                status="failed", error=type(error).__name__, finished=time.time()
            )


def expire_old_jobs() -> None:
    cutoff = time.time() - JOB_TTL_S
    with jobs_lock:
        for job_id in [k for k, v in jobs.items() if v.get("finished", time.time()) < cutoff]:
            del jobs[job_id]


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/jobs", status_code=202, dependencies=[Depends(require_token)])
def create_job(request: JobRequest) -> dict:
    expire_old_jobs()
    job_id = uuid.uuid4().hex
    with jobs_lock:
        jobs[job_id] = {"status": "queued"}
    executor.submit(run_job, job_id, request)
    return {"id": job_id, "status": "queued"}


def get_job(job_id: str) -> dict:
    with jobs_lock:
        job = jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job")
    return job


@app.get("/jobs/{job_id}", dependencies=[Depends(require_token)])
def job_status(job_id: str) -> dict:
    job = get_job(job_id)
    body = {"id": job_id, "status": job["status"]}
    if job["status"] == "failed":
        body["error"] = job.get("error", "Error")
    return body


@app.get("/jobs/{job_id}/output", dependencies=[Depends(require_token)])
def job_output(job_id: str) -> Response:
    job = get_job(job_id)
    if job["status"] != "succeeded":
        raise HTTPException(409, "Job has not succeeded")
    return Response(content=job["output"], media_type="image/png")

