import io
import unittest
from unittest.mock import patch
from engine import LocalAI, Unavailable, MODEL, QUALITY_MODEL

class StreamTests(unittest.TestCase):
    def test_stream(self):
        ai=LocalAI()
        with patch.object(ai, "_open", return_value=io.BytesIO(b'{"message":{"content":"Oi"}}\n{"message":{"content":"!"},"done":true}\n')) as req:
            self.assertEqual(list(ai.stream_reply("Oi")), ["Oi", "!"])
            self.assertTrue(req.call_args.args[0]["stream"])
            self.assertEqual(req.call_args.args[0]["model"], MODEL)
    def test_interruption_releases_lock(self):
        ai=LocalAI()
        with patch.object(ai, "_open", return_value=io.BytesIO(b'')):
            with self.assertRaises(Unavailable): list(ai.stream_reply("Oi"))
        self.assertFalse(ai.lock.locked())
    def test_modes(self):
        self.assertEqual(LocalAI()._payload("Oi", [], True)["options"]["num_predict"], 128)
        self.assertEqual(LocalAI(model=QUALITY_MODEL)._payload("Oi", [], True)["options"]["num_predict"], 256)
