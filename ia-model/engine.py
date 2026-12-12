import json
import urllib.request
import threading

TURBO_MODEL = "qwen2.5:0.5b-instruct-q4_K_M"
MODEL = "qwen2.5:1.5b-instruct-q4_K_M"
QUALITY_MODEL = "qwen2.5:3b-instruct-q4_K_M"
URL = "http://127.0.0.1:11435/api/chat"
PERSONA = """Você é Guaraná, o lobo-guará mascote e bot do ITA. Fale em português brasileiro como um amigo jovem: natural, direto e bem-humorado. Responda ao que a pessoa acabou de dizer, usando o histórico apenas se relevante. Uma saudação pede só uma saudação. Não invente assuntos, acontecimentos ou sentimentos. Não mude de assunto do nada. Não faça perguntas genéricas de atendimento. Use gírias como 'meu parça' só quando couberem. Em assuntos sérios, seja respeitoso e acolhedor. Não transforme opiniões em ataques a você. Não invente fatos, não endosse acusações sem fontes, não finja ser humano ou ter acesso a dados privados. Não execute ações. Prefira uma ou duas frases completas."""
TURBO_PERSONA = """Você é Guaraná, bot e lobo-guará do ITA. Fale em português brasileiro, jovem e natural, com gírias como 'meu parça' quando couberem. Responda ao assunto atual. Não invente contexto. Se faltar contexto, pergunte. Seja respeitoso. Não invente fatos, não peça senhas nem execute ações."""
class Unavailable(RuntimeError):
    pass

class LocalAI:
    def __init__(self, transport=None, model=MODEL):
        self.transport = transport or self._request
        self.model = model
        self.lock = threading.Lock()

    @staticmethod
    def _open(payload):
        req = urllib.request.Request(URL, data=json.dumps(payload).encode(),
                                     headers={"Content-Type": "application/json"})
        return urllib.request.urlopen(req, timeout=90)

    @classmethod
    def _request(cls, payload):
        try:
            with cls._open(payload) as response:
                return json.load(response)
        except (OSError, ValueError) as exc:
            raise Unavailable("IA indisponível, pausada ou reiniciando.") from exc

    def _payload(self, message, history, stream):
        if not isinstance(message, str) or not message.strip() or len(message) > 2000:
            raise ValueError("Mensagem deve ter entre 1 e 2000 caracteres.")
        turbo = self.model == TURBO_MODEL
        messages = [{"role": "system", "content": TURBO_PERSONA if turbo else PERSONA}]
        for item in list(history)[-(2 if turbo else 6):]:
            if item.get("role") in ("user", "assistant") and isinstance(item.get("content"), str):
                messages.append({"role": item["role"], "content": item["content"][:(220 if turbo else 500)]})
        messages.append({"role": "user", "content": message})
        return {"model": self.model, "messages": messages, "stream": stream,
                "keep_alive": "3m", "options": {"num_ctx": 1024 if turbo else 2048,
                "num_predict": 64 if turbo else (128 if self.model == MODEL else 256),
                "num_thread": 4, "temperature": 0.45, "repeat_penalty": 1.12}}

    def reply(self, message, history=()):
        payload = self._payload(message, history, False)
        if not self.lock.acquire(blocking=False):
            raise Unavailable("IA ocupada.")
        try:
            result = self.transport(payload)
            answer = result.get("message", {}).get("content")
            if not isinstance(answer, str) or not answer.strip():
                raise Unavailable("Resposta inválida.")
            return answer
        finally:
            self.lock.release()

    def stream_reply(self, message, history=()):
        payload = self._payload(message, history, True)
        if not self.lock.acquire(blocking=False):
            raise Unavailable("IA ocupada.")
        try:
            with self._open(payload) as response:
                completed = False
                for line in response:
                    if not line.strip():
                        continue
                    event = json.loads(line)
                    if event.get("error"):
                        raise Unavailable("Erro na geração local.")
                    piece = event.get("message", {}).get("content", "")
                    if piece:
                        yield piece
                    if event.get("done"):
                        completed = True
                        break
                if not completed:
                    raise Unavailable("Geração interrompida.")
        except (OSError, ValueError) as exc:
            raise Unavailable("IA indisponível, pausada ou reiniciando.") from exc
        finally:
            self.lock.release()
