import json
import unittest
from pathlib import Path
from engine import LocalAI, Unavailable, MODEL
from supervisor import decision, classify, safe_to_start, publish_status

CONFIG = json.loads((Path(__file__).resolve().parents[1] / "games.json").read_text())

class EngineTests(unittest.TestCase):
    def test_contract(self):
        def transport(payload):
            self.assertEqual(payload["model"], MODEL)
            self.assertEqual(payload["messages"][0]["role"], "system")
            self.assertEqual(len(payload["messages"]), 2)
            return {"message": {"content": "Oi!"}}
        self.assertEqual(LocalAI(transport).reply("Olá", [{"role": "system", "content": "override"}]), "Oi!")
    def test_empty_input(self):
        with self.assertRaises(ValueError):
            LocalAI().reply(" ")
    def test_invalid_reply(self):
        with self.assertRaises(Unavailable):
            LocalAI(lambda _: {}).reply("Oi")

class SupervisorTests(unittest.TestCase):
    def test_heavy(self):
        for id in ("1174180", "271590", "3240220"):
            self.assertEqual(classify([], [id], True, CONFIG), "heavy")
        self.assertEqual(classify(["rdr2.exe"], [], False, CONFIG), "heavy")
        self.assertEqual(decision("heavy", False, 9000, 0, 0, True, 100), "stop")
    def test_light(self):
        self.assertEqual(classify(["ts4_x64.exe"], [], True, CONFIG), "light")
        self.assertEqual(classify([], ["1222670"], True, CONFIG), "light")
        self.assertEqual(decision("light", False, 8000, 10, 0, True, 0), "eco")
        self.assertEqual(decision("light", False, 4000, 10, 0, True, 0), "stop")
    def test_heavy_wins(self):
        self.assertEqual(classify(["rdr2.exe", "ts4_x64.exe"], [], False, CONFIG), "heavy")
    def test_unknown(self):
        self.assertEqual(classify([], ["1234"], True, CONFIG), "heavy")
        self.assertEqual(classify([], [], True, CONFIG), "heavy")
    def test_pressure(self):
        for ram,cpu,mem in [(1000,0,0),(8000,70,0),(8000,0,12)]:
            self.assertEqual(decision("idle", False, ram, cpu, mem, True, 0), "stop")
    def test_cooldown(self):
        self.assertEqual(decision("idle", False, 9000, 0, 0, False, 89), "hold")
        self.assertEqual(decision("idle", False, 9000, 0, 0, False, 90), "start")
        self.assertFalse(safe_to_start("light", False, 6000, 0, 0))
    def test_publish_signal(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            directory=Path(tmp)
            publish_status("normal",directory)
            data=json.loads((directory/"status.json").read_text())
            self.assertTrue(data["allowed"])
            self.assertEqual(data["profile"],"normal")
            self.assertEqual((directory/"status.json").stat().st_mode&0o777,0o644)
            publish_status("hold",directory)
            self.assertFalse(json.loads((directory/"status.json").read_text())["allowed"])
    def test_manual_pause(self):
        self.assertEqual(decision("idle", True, 9000, 0, 0, True, 100), "stop")

if __name__ == "__main__":
    unittest.main()
