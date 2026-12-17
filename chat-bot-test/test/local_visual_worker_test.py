import importlib.util
import unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("worker",Path(__file__).resolve().parents[1]/"local_visual_worker.py")
worker=importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

class VisualTest(unittest.TestCase):
    def test_decisions(self):
        self.assertEqual(worker.outcome(.96,.1),{"state":"blocked","category":"nudity","score":.96})
        self.assertEqual(worker.outcome(.1,.98)["category"],"gore")
        self.assertEqual(worker.outcome(.94,.1),{"state":"review"})
        self.assertEqual(worker.outcome(.1,.1),{"state":"clear"})
        self.assertEqual(worker.outcome(float("nan"),.1),{"state":"retry"})
    def test_local_only(self):
        for url in ("https://api.itaapps.tech/api/bot/v1/","http://127.0.0.1.evil.example/api/bot/v1/","http://localhost:3000/other"):
            with self.assertRaises(ValueError):worker.Worker(url,"ita_bot_"+"a"*64,None)
        worker.Worker("http://127.0.0.1:3000/api/bot/v1/","ita_bot_"+"a"*64,None)

if __name__=="__main__":unittest.main()
