"""Local-only detector. Input: one image on stdin; output: aggregate result.
No URLs, credentials, disk image files, user identifiers or action privileges.
"""
import io
import json
import math
import os
import sys
import warnings
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))

MAX_BYTES = 15 * 1024 * 1024
MAX_PIXELS = 12_000_000
THRESHOLD = 0.85
EXPLICIT = {"FEMALE_GENITALIA_EXPOSED", "MALE_GENITALIA_EXPOSED", "ANUS_EXPOSED", "FEMALE_BREAST_EXPOSED"}

def summarize(detections):
    score = max((float(d["score"]) for d in detections
                 if isinstance(d, dict) and d.get("class") in EXPLICIT
                 and isinstance(d.get("score"), (int,float))
                 and not isinstance(d["score"], bool)
                 and math.isfinite(d["score"]) and 0 <= d["score"] <= 1), default=0)
    # Detection confidence is not a calibrated probability of a violation.
    return {"status":"ok", "candidate":score >= THRESHOLD, "score":round(score, 4)}

def inspect(data, detector=None, guard=None):
    from PIL import Image, ImageOps
    import numpy as np
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    if not data or len(data) > MAX_BYTES:
        return {"status":"unsupported"}
    try:
        with Image.open(io.BytesIO(data), formats=["PNG","JPEG","WEBP","GIF"]) as im:
            if im.width * im.height > MAX_PIXELS or im.width < 16 or im.height < 16:
                return {"status":"unsupported"}
            if getattr(im,"is_animated",False):
                return {"status":"unsupported"}
            im.load()
            im = ImageOps.exif_transpose(im)
            im.thumbnail((1024,1024))
            rgb = np.asarray(im.convert("RGB"))
            bgr = np.ascontiguousarray(rgb[:,:,::-1])
    except (OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning, SyntaxError):
        return {"status":"unsupported"}
    if detector is None:
        import cv2
        cv2.setNumThreads(1)
        from nudenet import NudeDetector
        detector = NudeDetector()
    result = summarize(detector.detect(bgr))
    if guard is not None:
        scores = guard(rgb)
        scores["sexual_content"] = max(scores["sexual_content"], result["score"])
        result["findings"] = [{"category": category, "score": score}
                              for category, score in scores.items() if score >= THRESHOLD]
        result["score"] = max(scores.values())
        result["candidate"] = bool(result["findings"])
    return result

if __name__ == "__main__":
    try:
        # Bound ONNX's automatic CPU thread pool on Linux. Host supervisor
        # still owns stop/restart and cgroup memory limits.
        if hasattr(os,"sched_getaffinity"):
            available = sorted(os.sched_getaffinity(0))
            os.sched_setaffinity(0, available[:2])
        guard = None
        if os.environ.get("GUARANA_ENABLE_GORE") == "1":
            from guard_model import classify
            guard = classify
        result = inspect(sys.stdin.buffer.read(MAX_BYTES+1),guard=guard)
    except Exception:
        result = {"status":"unavailable"}
    print(json.dumps(result,allow_nan=False))
