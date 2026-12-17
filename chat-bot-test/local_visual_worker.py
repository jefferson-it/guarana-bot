"""Dedicated local-only post moderation worker. No external AI or user identifiers."""
import io
import json
import math
import os
import re
import signal
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

MAX_IMAGE = 15 * 1024 * 1024
MAX_VIDEO = 1_999_999_999
THRESHOLD = .95
REVIEW_THRESHOLD = .85
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

def outcome(nudity, gore):
    if not all(math.isfinite(v) and 0 <= v <= 1 for v in (nudity, gore)):
        return {"state":"retry"}
    if max(nudity, gore) >= THRESHOLD:
        return {"state":"blocked", "category":"nudity" if nudity >= gore else "gore", "score":max(nudity,gore)}
    return {"state":"review" if max(nudity,gore) >= REVIEW_THRESHOLD else "clear"}

class Detector:
    def __init__(self):
        import hashlib
        import cv2
        import onnxruntime as ort
        from nudenet import NudeDetector
        from guard_model import MODEL, SIZE, SHA256
        if MODEL.stat().st_size != SIZE or hashlib.sha256(MODEL.read_bytes()).hexdigest() != SHA256:
            raise ValueError("model integrity")
        cv2.setNumThreads(1)
        options=ort.SessionOptions()
        options.intra_op_num_threads=2
        options.inter_op_num_threads=1
        self.guard=ort.InferenceSession(str(MODEL),sess_options=options,providers=["CPUExecutionProvider"])
        self.nude=NudeDetector()

    def scores(self, im):
        import numpy as np
        from guard_model import classify
        from vision_worker import summarize
        im.thumbnail((1024,1024))
        rgb=np.asarray(im.convert("RGB"))
        nude=summarize(self.nude.detect(np.ascontiguousarray(rgb[:,:,::-1])))["score"]
        guard=classify(rgb,session=self.guard)
        # Automatic nudity requires the explicit anatomical detector, not a generic NSFW label.
        # Generic NSFW alone is only a review signal.
        gore=guard["violence"]
        if guard["sexual_content"]>=REVIEW_THRESHOLD and nude<REVIEW_THRESHOLD:
            nude=REVIEW_THRESHOLD
        return nude,gore

def analyze_image(data, detector):
    from PIL import Image, ImageOps
    import warnings
    Image.MAX_IMAGE_PIXELS=12_000_000
    warnings.simplefilter("error",Image.DecompressionBombWarning)
    n=g=0.0
    with Image.open(io.BytesIO(data),formats=["PNG","JPEG","WEBP","GIF"]) as im:
        if im.width*im.height>12_000_000 or im.width<16 or im.height<16:
            return {"state":"review"}
        frames=getattr(im,"n_frames",1)
        if frames>1200:
            return {"state":"review"}
        for i in range(frames):
            im.seek(i)
            a,b=detector.scores(ImageOps.exif_transpose(im).convert("RGB"))
            n,g=max(n,a),max(g,b)
            result=outcome(n,g)
            if result["state"]=="blocked":return result
    return outcome(n,g)

def analyze_video(path, detector):
    import cv2
    from PIL import Image
    cap=cv2.VideoCapture(str(path))
    n=g=0.0
    try:
        fps=cap.get(cv2.CAP_PROP_FPS)
        count=cap.get(cv2.CAP_PROP_FRAME_COUNT)
        width=cap.get(cv2.CAP_PROP_FRAME_WIDTH)
        height=cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
        if not cap.isOpened() or not all(math.isfinite(x) for x in (fps,count,width,height)):
            return {"state":"review"}
        if not 0<fps<=120 or not 0<count<=fps*601 or not 0<width*height<=12_000_000:
            return {"state":"review"}
        # At least two samples per second, including the last frame.
        step=max(1,int(fps/2))
        frames=sorted(set(range(0,int(count),step))|{int(count)-1})
        for index in frames:
            if not cap.set(cv2.CAP_PROP_POS_FRAMES,index):return {"state":"review"}
            ok,frame=cap.read()
            if not ok or frame is None:return {"state":"review"}
            a,b=detector.scores(Image.fromarray(cv2.cvtColor(frame,cv2.COLOR_BGR2RGB)))
            n,g=max(n,a),max(g,b)
            result=outcome(n,g)
            if result["state"]=="blocked":return result
        return outcome(n,g)
    finally:
        cap.release()

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

class Worker:
    def __init__(self,base,key,detector):
        u=urllib.parse.urlsplit(base)
        if u.scheme!="http" or u.hostname not in ("localhost","127.0.0.1","::1") or u.username or u.password or u.query or u.fragment or u.path.rstrip("/")!="/api/bot/v1":
            raise ValueError("local API required")
        if not re.fullmatch(r"ita_bot_[a-f0-9]{64}",key):
            raise ValueError("dedicated credential required")
        self.base=base.rstrip("/")+"/official/vision/"
        self.key=key
        self.detector=detector
        self.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())

    def request(self,path,method="GET",lease=None,data=None):
        headers={"Authorization":"Bearer "+self.key}
        if lease:headers["X-ITA-Vision-Lease"]=lease
        if data is not None:
            headers["Content-Type"]="application/json"
            data=json.dumps(data).encode()
        return self.opener.open(urllib.request.Request(self.base+path,data=data,headers=headers,method=method),timeout=60)

    def process(self,job):
        jid,lease=job["uuid"],job["lease"]
        if not UUID.fullmatch(jid) or not UUID.fullmatch(lease):raise ValueError("invalid lease")
        mime,size=job["mime_type"],job["size_bytes"]
        video=mime.startswith("video/")
        limit=MAX_VIDEO if video else MAX_IMAGE
        if not isinstance(size,int) or not 0<size<=limit:
            result={"state":"review"}
        else:
            try:
                with self.request(jid+"/media",lease=lease) as response:
                    if int(response.headers.get("Content-Length","-1"))!=size:raise ValueError("size mismatch")
                    if video:
                        # A single bounded temporary file, deleted even on classifier failure.
                        with tempfile.TemporaryFile(dir="/state") as media:
                            remaining=size
                            while remaining:
                                chunk=response.read(min(1024*1024,remaining))
                                if not chunk:raise ValueError("truncated media")
                                media.write(chunk);remaining-=len(chunk)
                            media.flush()
                            result=analyze_video("/proc/self/fd/"+str(media.fileno()),self.detector)
                    else:
                        data=response.read(size+1)
                        if len(data)!=size:raise ValueError("truncated media")
                        result=analyze_image(data,self.detector)
            except urllib.error.HTTPError as err:
                result={"state":"review" if err.code==422 else "retry"}
            except Exception:
                result={"state":"retry"}
        with self.request(jid+"/finish","POST",lease,result) as response:
            return json.loads(response.read(4096))["state"]

    def tick(self):
        with self.request("claim","POST",data={}) as response:
            job=json.loads(response.read(8192))["job"]
        if job is None:return False
        self.process(job)
        return True

def main():
    os.umask(0o077)
    if hasattr(os,"sched_getaffinity"):
        os.sched_setaffinity(0,sorted(os.sched_getaffinity(0))[:2])
    worker=Worker(os.environ.get("ITA_BOT_BASE_URL","http://127.0.0.1:3000/api/bot/v1/"),os.environ.get("GUARANA_VISION_BOT_KEY",""),Detector())
    while True:
        try:
            worked=worker.tick()
            time.sleep(3 if worked else 10)
        except Exception:
            print("visual_worker: operação adiada",flush=True)
            time.sleep(30)

if __name__=="__main__":
    main()
