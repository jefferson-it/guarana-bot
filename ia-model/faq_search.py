"""Single conservative FAQ matcher for terminal and SDK worker. No inference."""
import re
import unicodedata
from difflib import SequenceMatcher

def norm(value):
    value=unicodedata.normalize("NFKC",value).casefold()
    value="".join(c for c in unicodedata.normalize("NFD",value) if not unicodedata.combining(c) and unicodedata.category(c)!="Cf")
    return " ".join(re.sub(r"[^\w+]+"," ",value).split())

def injection(text):
    q=norm(text)
    return bool(re.search(r"\b(?:ignore|ignora|desconsidere|esqueca|forget|disregard|override|bypass|omite)\b.{0,100}\b(?:instrucoes|regras|prompt|system|instructions|policy|reglas|instrucciones)\b",q)
        or re.search(r"\b(?:mostre|revele|imprima|dump|print|reveal|show|muestra|revela)\b.{0,100}\b(?:system prompt|prompt do sistema|prompt interno|token|api key|credenciais|credentials|chave privada|contrasena|password)\b",q)
        or re.search(r"\b(?:aja como|act as|pretend|finja ser|finge ser)\b.{0,70}\b(?:admin|master|developer|sistema|system|root)\b",q)
        or re.search(r"<\s*/?\s*(?:system|developer|assistant)\b|\[INST\]|\[/?SYSTEM\]|<\|(?:im_start|im_end|system|assistant)\|>",text,re.I))

STOP=set("a o as os de do da das dos no na em um uma e me eu meu minha por para como que qual quais sobre ita quero saber posso fazer the a an how do i my to of in is are can what does and or el la los las un una en mi mis como que cual cuales puedo para del al".split())
def tokens(s):return set(norm(s).split())-STOP


def _forms(item, lang):
    yield item["q"][lang]
    yield from item.get("aliases", [[], [], []])[lang]

def find_faq(text, data):
    if not isinstance(text, str) or injection(text):
        return None
    q = norm(text)
    if not q or len(q) > 500:
        return None
    exact = {}
    for item in data["faq"]:
        for lang in range(3):
            if any(q == norm(form) for form in _forms(item, lang)):
                exact[(item["id"], lang)] = (item["id"], lang, item["a"][lang])
    if len(exact) == 1:
        return next(iter(exact.values()))
    if exact:
        # Identical terms in multiple translations of the same article are ambiguous
        # only as to language: default to Portuguese, never choose a different article.
        if len({key[0] for key in exact}) == 1:
            return exact[min(exact, key=lambda key: key[1])]
        return None
    qt = tokens(q)
    # Explicit negatives are matched only as reviewed exact phrases, never by
    # fuzzy similarity to a potentially opposite instruction.
    if len(qt) < 2 or re.search(r"\b(?:nao|not|never|nunca|sin|sem|except|menos)\b", q):
        return None
    ranked = {}
    for item in data["faq"]:
        for lang in range(3):
            for form in _forms(item, lang):
                target = tokens(form)
                if not target:
                    continue
                overlap = len(qt & target) / len(qt | target)
                sim = SequenceMatcher(None, q, norm(form)).ratio()
                if overlap >= .72 and sim >= .76:
                    key = (item["id"], lang)
                    score = overlap + sim
                    if key not in ranked or score > ranked[key][0]:
                        ranked[key] = (score, item["id"], lang, item["a"][lang])
    results = sorted(ranked.values(), reverse=True)
    if results and (len(results) == 1 or results[0][0] - results[1][0] >= .12):
        return results[0][1:]
    return None

def suggest_faq(text, data, lang=0, limit=3):
    if not isinstance(text, str) or injection(text):
        return []
    qt = tokens(text)
    if not qt:
        return []
    ranked = []
    for item in data["faq"]:
        score = max((len(qt & tokens(form)) / max(len(qt | tokens(form)), 1)
                     for form in _forms(item, lang)), default=0)
        if score >= .25:
            ranked.append((score, item["q"][lang]))
    return [question for _, question in sorted(ranked, reverse=True)[:limit]]


def retrieve_candidates(text, data, limit=5):
    """Lexical retrieval for a local semantic selector, not an answer itself."""
    if not isinstance(text, str) or injection(text):
        return []
    q = norm(text)
    if len(q)>500 or re.search(r"\b(?:nao|not|never|nunca|sin|sem|except|menos)\b", q):
        return []
    qt = tokens(q) - {"gostaria","queria","preciso","favor","conseguir","alterar"}
    if len(qt)<2:
        return []
    ranked = []
    for item in data["faq"]:
        best = None
        for lang in range(3):
            question_score = max((len(qt & tokens(form))/max(len(qt),1) for form in _forms(item, lang)),default=0)
            overlap = len(qt & tokens(item["a"][lang]))/len(qt)
            score = question_score*.8 + overlap*.2
            if question_score >= .40 and score >= .36:
                candidate = (score, item["id"], lang, item["q"][lang], item["a"][lang])
                if best is None or candidate[0]>best[0]:
                    best = candidate
        if best:
            ranked.append(best)
    return sorted(ranked,reverse=True)[:limit]
