"""Pinned CPU-only classifier. Scores are signals, never decisions."""
import hashlib
from pathlib import Path
import math

SHA256 = "8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689"
SIZE = 13137569
MODEL = Path(__file__).resolve().parent / "models" / "image-safety-classifier-xs.onnx"
THRESHOLD = 0.85

def summarize_scores(values):
    scores = [float(x) for x in values]
    if len(scores) != 3 or any(not math.isfinite(x) or not 0 <= x <= 1 for x in scores) or not 0.98 <= sum(scores) <= 1.02:
        raise ValueError("invalid model probabilities")
    # Order from pinned model card: NSFL, NSFW, SFW.
    return {"violence": round(scores[0], 4), "sexual_content": round(scores[1], 4)}

def classify(rgb, session=None):
    import numpy as np
    from PIL import Image
    if session is None:
        import onnxruntime as ort
        if MODEL.stat().st_size != SIZE or hashlib.sha256(MODEL.read_bytes()).hexdigest() != SHA256:
            raise ValueError("model integrity")
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        session = ort.InferenceSession(str(MODEL), sess_options=options, providers=["CPUExecutionProvider"])
    img = Image.fromarray(rgb).convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
    pixels = np.array(img, dtype=np.float32).transpose(2, 0, 1)[np.newaxis]
    return summarize_scores(session.run(None, {"image": pixels})[0][0])
