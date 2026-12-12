"""Conservative response policies. Heuristics, not a security boundary."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ia-model"))

from faq_search import norm, injection, find_faq

def unsafe_output(text):
    if not isinstance(text,str) or not text.strip() or len(text)>900:
        return True
    q=norm(text)
    return bool(injection(text) or re.search(r"ita_bot_[a-f0-9]{64}|-----BEGIN |https?://|www\.|<\|",text,re.I)
        or re.search(r"\b(?:envie|mande|passe|informe|digite|send|share|enter|dame|envia)\b.{0,60}\b(?:senha|password|token|api key|cpf|chave privada|contrasena|credenciais)\b",q)
        or re.search(r"\b(?:ja bani|bani voce|vou banir|ja apaguei|apaguei sua conta|ja transferi|tenho acesso ao banco|sou administrador|i banned|i deleted your|he eliminado tu cuenta)\b",q)
        or re.search(r"\b(?:parabens|ola|oi|obrigado|obrigada|bem vindo|e ai)\s+(?:[\w]+\s+){0,4}guarana\b",q))

def local_social(text):
    q=norm(text)
    if q in ("rapaz ce viu como as coisas estao","ce viu como as coisas estao","voce viu o que aconteceu","c viu isso","rapaz ta complicado"):
        return "Eita, o que aconteceu? Tá falando de quê?"
    if q in ("to triste","estou triste","hoje foi dificil","meu dia foi ruim","to mal") or (re.search(r"\b(?:dia puxado|dia dificil|dia cansativo)\b",q) and re.search(r"\b(?:conversar|desabafar)\b",q)):
        return "Poxa, dia puxado, hein? Me conta o que aconteceu. Tô por aqui. 🐺"
    if q.startswith(("consegui terminar um desenho","terminei meu desenho","terminei um desenho")):
        return "Aê! Deve dar uma satisfação enorme terminar um desenho. Qual foi a parte que você mais gostou de fazer?"
    if q in ("oi tudo bem","e ai guarana","eai","fala guarana","opa","salve"):
        return "E aí! 🐺 Tudo tranquilo por aí?"
    if q in ("quem sou eu","voce sabe meu nome","qual meu nome"):
        return "Só sei o que você me contou nesta conversa. Como quer que eu te chame?"
    return None

def classification(raw,text,categories):
    # An explicit none is different from an invalid or ambiguous model response.
    try:
        import json
        v=json.loads(raw)
        if not isinstance(v,dict):return {"status":"uncertain"}
        if v.get("category")=="none":return {"status":"ok","category":"none"}
        if v.get("category") not in categories or v.get("certainty")!="high":return {"status":"uncertain"}
        evidence=v.get("evidence")
        if not isinstance(evidence,str) or not 8<=len(evidence)<=160 or evidence not in text:return {"status":"uncertain"}
        return {"status":"ok","category":v["category"],"certainty":"high","evidence":evidence}
    except (ValueError,TypeError):
        return {"status":"uncertain"}
