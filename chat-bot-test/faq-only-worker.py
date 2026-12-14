"""FAQ lookup only. No model, network, history or credentials in this process."""
import sys,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/"ia-model"))
from knowledge import DATA,faq_reply,format_release
from faq_search import find_faq,conversational_match,retrieve_candidates,injection,norm,tokens,question_norm
from quick_replies import quick_reply, social_intent, SOCIAL_FALLBACKS
# The public help center describes the mascot in third person. Inside his
# own chat, present the same official facts in the speaker's own voice.
IDENTITY_ID = "quem-e-o-guarana"
IDENTITY_REPLIES = (
    "Sou o Guaraná, o lobo-guará, mascote e bot oficial do ITA! Estou por aqui para dar boas-vindas, ajudar com dúvidas, cuidar do correio e contar as novidades. Não sou um atendente humano. 🐺",
    "¡Soy Guaraná, el aguará guazú, mascota y bot oficial de ITA! Estoy aquí para dar la bienvenida, ayudar con dudas, gestionar cartas y compartir novedades. No soy un agente humano. 🐺",
    "I'm Guaraná, a maned wolf and ITA's official mascot and bot! I'm here to welcome you, answer questions, help with mail and share updates. I'm not a human support agent. 🐺",
)

def chat_answer(faq_id, lang, answer):
    return IDENTITY_REPLIES[lang] if faq_id == IDENTITY_ID else answer

def run(q):
    if not isinstance(q,str) or len(q)>500 or injection(q):
        return {"text":"📚 Consulte a Central de Ajuda do ITA e não compartilhe dados pessoais no atendimento."}
    if not q.strip() or norm(q) in ("lista","categorias","ajuda"):
        return {"text":faq_reply(q)}
    intent=social_intent(q)
    if intent:
        reply=quick_reply("tudo e tu") if intent=="reciprocal" else SOCIAL_FALLBACKS[intent]
        return {"text":reply,"social":True,"social_intent":intent}
    # The real catalog takes priority over casual canned replies.
    entry=find_faq(q,DATA) or conversational_match(q,DATA)
    if entry:
        faq_id, lang, answer = entry
        result = {"text":chat_answer(faq_id, lang, answer),"faq_id":faq_id}
        if faq_id == IDENTITY_ID:
            result["social"] = True
            if lang == 0:
                result["social_intent"] = "identity"
        return result
    social=quick_reply(q)
    if social:return {"text":social,"social":True}
    if norm(q) in ("novidades do ita","novidades do ita 4 0","ita 4 0","o que mudou no ita 4 0"):
        return {"text":format_release(DATA["release_summary"])}
    result={"text":faq_reply(q),"unmatched":True}
    # Only canonical public words and questions leave the local process.
    # Never return original user text, aliases, arbitrary strings or identifiers.
    public=set()
    for item in DATA["faq"]:
        for title in item["q"]:public.update(tokens(title))
    qt=tokens(question_norm(q))
    terms=sorted(qt & public)
    if not qt or len(terms)<2 or len(terms)/len(qt)<.8 or any(c.isdigit() for c in q):
        return result
    matches=retrieve_candidates(q,DATA)
    if not matches:return result
    result["terms"]=terms[:12]
    result["candidates"]=[{"question":row[3],"answer":chat_answer(row[1],row[2],row[4]),"faq_id":row[1]} for row in matches]
    return result
if __name__=="__main__":
    try:print(json.dumps(run(json.load(sys.stdin)),ensure_ascii=False))
    except Exception:print(json.dumps({"text":"Não consegui consultar o FAQ agora. Tente novamente mais tarde."}))
