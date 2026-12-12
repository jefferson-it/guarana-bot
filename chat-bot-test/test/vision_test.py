"""Safe synthetic images only. Run with .vision-venv/bin/python."""
import io
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from vision_worker import inspect, summarize
from PIL import Image

def synthetic(fmt="PNG", size=(96,96), **kwargs):
    data=io.BytesIO()
    Image.new("RGB",size,"#328566").save(data,format=fmt,**kwargs)
    return data.getvalue()

class Fake:
    def __init__(self, detections):self.detections=detections
    def detect(self, image):
        assert image.ndim==3 and image.shape[2]==3
        return self.detections

class VisionTests(unittest.TestCase):
    def test_summary(self):
        self.assertFalse(summarize([{"class":"FACE_MALE","score":.99}])["candidate"])
        self.assertFalse(summarize([{"class":"FEMALE_BREAST_EXPOSED","score":.84}])["candidate"])
        self.assertTrue(summarize([{"class":"FEMALE_BREAST_EXPOSED","score":.91}])["candidate"])
        self.assertFalse(summarize([{"class":"ANUS_EXPOSED","score":float("nan")}])["candidate"])
    def test_validation(self):
        self.assertEqual(inspect(b"not image",Fake([]))["status"],"unsupported")
        self.assertEqual(inspect(synthetic(size=(2,2)),Fake([]))["status"],"unsupported")
        self.assertEqual(inspect(synthetic(),Fake([])),{"status":"ok","candidate":False,"score":0})
    def test_animated_and_large_rejected(self):
        data=io.BytesIO()
        Image.new("RGB",(32,32),"blue").save(data,format="GIF",save_all=True,append_images=[Image.new("RGB",(32,32),"green")],duration=100)
        self.assertEqual(inspect(data.getvalue(),Fake([]))["status"],"unsupported")
        self.assertEqual(inspect(synthetic(size=(4000,4000)),Fake([]))["status"],"unsupported")
    def test_gore_mapping(self):
        from guard_model import summarize_scores
        self.assertEqual(summarize_scores([.9,.02,.08]),{"violence":.9,"sexual_content":.02})
        with self.assertRaises(ValueError): summarize_scores([.9,.9,.9])
        result=inspect(synthetic(),Fake([]),guard=lambda rgb:{"violence":.95,"sexual_content":.01})
        self.assertEqual(result["findings"],[{"category":"violence","score":.95}])
    def test_real_guard_benign(self):
        from guard_model import classify,MODEL
        if not MODEL.exists():self.skipTest("pesos opcionais não instalados")
        result=inspect(synthetic(),Fake([]),guard=classify)
        self.assertEqual(result["status"],"ok")
        self.assertFalse(result["candidate"])
    def test_real_benign(self):
        self.assertEqual(inspect(synthetic())["candidate"],False)

if __name__=="__main__":
    unittest.main()
