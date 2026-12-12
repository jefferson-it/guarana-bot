import io
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout
from chat import command_reply, main
from knowledge import faq_reply
from quick_replies import quick_reply

class CommandTests(unittest.TestCase):
    def test_faq_exact(self):
        answer = command_reply("/faq como criar uma comunidade?")
        self.assertIn("Minhas comunidades > Criar comunidade", answer)
        self.assertIn("slug", answer)
    def test_typo(self):
        self.assertIn("Quis dizer /faq", command_reply("/fqa"))
        self.assertIn("Minhas comunidades", command_reply("/fqa como criar uma comunidade?"))
    def test_unknown_command(self):
        self.assertIn("Não conheço", command_reply("/correio"))
        self.assertIn("Não conheço", command_reply("/inventado"))
    def test_faq_not_found(self):
        self.assertIn("não encontrei", faq_reply("fotossintese de um cacto marciano").lower())
    def test_identity(self):
        self.assertIn("lobo-guará", quick_reply("Quem eres?"))
    def test_faq_ai_status(self):
        self.assertIn("em desenvolvimento", command_reply("/faq ia como criar uma comunidade?"))
    def test_offline_cli(self):
        with patch("builtins.input", side_effect=["/fqa", "/faq como criar uma comunidade?", "/inventado", "Quem eres?", "/sair"]), patch("chat.LocalAI.stream_reply", side_effect=AssertionError("Não deve chamar inferência")), redirect_stdout(io.StringIO()) as output:
            main()
        self.assertIn("Minhas comunidades", output.getvalue())
        self.assertIn("lobo-guará", output.getvalue())
    def test_regular_message(self):
        self.assertIsNone(command_reply("como criar uma comunidade?"))

    def test_cli_default_conversation_model(self):
        from engine import QUALITY_MODEL
        with patch("builtins.input", side_effect=["/sair"]), patch("chat.LocalAI") as ai, redirect_stdout(io.StringIO()):
            main()
        ai.assert_called_once_with(model=QUALITY_MODEL)
