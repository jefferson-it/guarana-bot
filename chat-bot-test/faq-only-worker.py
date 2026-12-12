"""FAQ lookup only. No model, network, history or credentials in this process."""
import sys,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/"ia-model"))
from knowledge import DATA,faq_reply,format_release
from faq_search import find_faq,retrieve_candidates,injection,norm,tokens
from quick_replies import greeting_key
def run(q):
    if not isinstance(q,str) or len(q)>500 or injection(q):
        return {"text":"📚 Consulte a Central de Ajuda do ITA e não compartilhe dados pessoais no atendimento."}
    if not q.strip() or norm(q) in ("lista","categorias","ajuda"):
        return {"text":faq_reply(q)}
    key=norm(q)
    if greeting_key(key) or key in ("oi","ola","opa","fala","salve","bom dia","boa tarde","boa noite","tudo bem","suave","beleza","blz"):
        return {"text":"🐺 Opa, meu parça! Tudo bem? Em que posso ajudar no ITA?","social":True}
    if key in ("obrigado","obrigada","valeu","valeu mano","muito obrigado","muito obrigada"):
        return {"text":"Tamo junto, meu parça! 🐺 Se precisar de ajuda com o ITA, é só chamar.","social":True}
    if key in ("perdao","desculpa","desculpe","foi mal","me desculpa","me perdoa"):
        return {"text":"Tudo certo, meu parça! Vamos manter o respeito. Em que posso ajudar? 🐺","social":True}
    entry=find_faq(q,DATA)
    if entry:return {"text":entry[2],"faq_id":entry[0]}
    if norm(q) in ("novidades do ita","novidades do ita 4 0","ita 4 0","o que mudou no ita 4 0"):
        return {"text":format_release(DATA["release_summary"])}
    result={"text":faq_reply(q)}
    # Only canonical public words and questions leave the local process.
    # Never return original user text, aliases, arbitrary strings or identifiers.
    public=set()
    for item in DATA["faq"]:
        for title in item["q"]:public.update(tokens(title))
    qt=tokens(q)
    terms=sorted(qt & public)
    if not qt or len(terms)<2 or len(terms)/len(qt)<.8 or any(c.isdigit() for c in q):
        return result
    matches=retrieve_candidates(q,DATA)
    if not matches:return result
    result["terms"]=terms[:12]
    result["candidates"]=[{"question":row[3],"answer":row[4],"faq_id":row[1]} for row in matches]
    return result
if __name__=="__main__":
    try:print(json.dumps(run(json.load(sys.stdin)),ensure_ascii=False))
    except Exception:print(json.dumps({"text":"Não consegui consultar o FAQ agora. Tente novamente mais tarde."}))
