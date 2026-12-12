import unittest
from unittest.mock import patch
from quick_replies import quick_reply, INTRO
from engine import PERSONA, TURBO_PERSONA

class VoiceTests(unittest.TestCase):
    def test_young_introduction(self):
        with patch("quick_replies.random.choice", side_effect=lambda seq: seq[0]):
            answer = quick_reply("Quem eres?")
        self.assertTrue(answer.startswith("Fala, meu parça!"))
        self.assertIn("lobo-guará do ITA", answer)
    def test_variants(self):
        self.assertGreater(len(set(INTRO)), 1)
        for message in ("salve", "e aí", "fala meu parça", "se apresenta"):
            self.assertIsNotNone(quick_reply(message))
    def test_substantive_not_intercepted(self):
        self.assertIsNone(quick_reply("Oi, preciso de ajuda com uma denúncia"))
    def test_prompt(self):
        self.assertIn("meu parça", PERSONA)
        self.assertIn("assuntos sérios", PERSONA)
        self.assertIn("meu parça", TURBO_PERSONA)

    def test_greeting_variants_without_inference(self):
        for message in ("OPa", "Opaaa!", "Oiiii", "Oieeeee!", "E aí, mano?", "Salve, meu parça", "Fala, Guaraná", "Olá, meu rei"):
            with self.subTest(message=message):
                self.assertIsNotNone(quick_reply(message))
    def test_greeting_does_not_swallow_topic(self):
        for message in ("Opa, preciso de ajuda", "Oie, hoje foi osso", "Opa, meu parça, me ajuda", "Fala sobre o ITA", "Salve o arquivo"):
            with self.subTest(message=message):
                self.assertIsNone(quick_reply(message))
