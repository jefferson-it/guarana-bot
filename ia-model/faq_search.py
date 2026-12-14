"""Single conservative FAQ matcher for terminal and SDK worker. No inference."""
import re
import unicodedata
from difflib import SequenceMatcher

def norm(value):
    value=unicodedata.normalize("NFKC",value).casefold()
    value="".join(c for c in unicodedata.normalize("NFD",value) if not unicodedata.combining(c) and unicodedata.category(c)!="Cf")
    return " ".join(re.sub(r"[^\w+]+"," ",value).split())

# Normalize only introductory framing. Never strip the question's subject,
# qualifiers, negations, or the middle of a sentence.
_GREETING_PREFIX = re.compile(r"^(?:o+i+e*|o+l+a+|o+p+a+|s+a+l+v+e+|e+ *a+(?:i+|e+)|bom dia|boa tarde|boa noite|hello|hi|hey|hola|buenos dias|buenas tardes|buenas noches)(?: |$)")
_VOCATIVE_PREFIX = re.compile(r"^(?:guarana|meu parca|mano|meu amigo|parca|vei|irmao)(?: |$)")
def question_norm(text):
    q = norm(text)
    rest = q
    # Do not remove a standalone mascot name, or an entire greeting.
    while True:
        prefix = _GREETING_PREFIX.match(rest) or _VOCATIVE_PREFIX.match(rest)
        if not prefix:
            break
        rest = rest[prefix.end():].strip()
    return rest or q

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

# Remove only conversational framing, not substantive terms or negations.
_FILLER = set("oi ola opa mano guarana parca favor gostaria queria quero preciso saber ajuda voce vc ce pode poderia consegue me explica explicar diz dizer fala falar ai por gentileza pra".split())
_SYNONYMS = {"fotografia":"foto", "fotografias":"foto", "fotos":"foto", "trocar":"alterar", "mudar":"alterar", "altero":"alterar", "mudo":"alterar", "troco":"alterar", "edito":"editar", "crio":"criar", "cria":"criar", "publico":"publicar", "apagar":"excluir", "deletar":"excluir", "apago":"excluir", "atualizo":"atualizar", "instalo":"instalar", "compro":"comprar", "consigo":"conseguir", "cartinha":"carta", "cartinhas":"carta"}

def intent_tokens(text):
    return {_SYNONYMS.get(word, word) for word in tokens(text) - _FILLER}

def conversational_match(text, data):
    """Only match a complete known intent; competing articles remain ambiguous."""
    if injection(text) or re.search(r"\b(?:nao|not|never|nunca|sin|sem|except|menos)\b", norm(text)):
        return None
    query = intent_tokens(question_norm(text))
    if len(query) < 2:
        return None
    matches = {}
    for item in data["faq"]:
        for lang in range(3):
            if any(intent_tokens(form) == query for form in _forms(item, lang)):
                matches[(item["id"], lang)] = (item["id"], lang, item["a"][lang])
    if len({key[0] for key in matches}) == 1:
        return matches[min(matches, key=lambda key: key[1])]
    return None

def find_faq(text, data):
    if not isinstance(text, str) or injection(text):
        return None
    original = norm(text)
    q = question_norm(text)
    if not q or len(original) > 500:
        return None
    exact = {}
    for item in data["faq"]:
        for lang in range(3):
            if any(norm(form) in (original, q) for form in _forms(item, lang)):
                exact[(item["id"], lang)] = (item["id"], lang, item["a"][lang])
    if len(exact) == 1:
        return next(iter(exact.values()))
    if exact:
        # Identical terms in multiple translations of the same article are ambiguous
        # only as to language: default to Portuguese, never choose a different article.
        if len({key[0] for key in exact}) == 1:
            # Spanish inverted punctuation or an explicit Spanish greeting
            # resolves otherwise identical Portuguese/Spanish normalized phrases.
            if "¿" in text or "¡" in text or re.match(r"^(?:hola|buenos dias|buenas tardes|buenas noches)\b", original):
                spanish = next((entry for key,entry in exact.items() if key[1] == 1), None)
                if spanish:
                    return spanish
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

_GENERIC_QUERY_TERMS = set("funciona funcionar serve usar uso aplicativo app plataforma work works used use application sirve aplicacion significa significado acontece problema ajuda help".split())

def suggest_faq(text, data, lang=0, limit=3):
    if not isinstance(text, str) or injection(text):
        return []
    qt = intent_tokens(question_norm(text)) - _GENERIC_QUERY_TERMS
    if not qt:
        return []
    ranked = []
    for item in data["faq"]:
        score = max((len(qt & (intent_tokens(form) - _GENERIC_QUERY_TERMS)) / max(len(qt | (intent_tokens(form) - _GENERIC_QUERY_TERMS)), 1)
                     for form in _forms(item, lang)), default=0)
        if score >= .25:
            ranked.append((score, item["q"][lang]))
    return [question for _, question in sorted(ranked, reverse=True)[:limit]]


def retrieve_candidates(text, data, limit=5):
    """Lexical retrieval for a local semantic selector, not an answer itself."""
    if not isinstance(text, str) or injection(text):
        return []
    q = question_norm(text)
    if len(norm(text))>500 or re.search(r"\b(?:nao|not|never|nunca|sin|sem|except|menos)\b", q):
        return []
    qt = tokens(q) - {"gostaria","queria","preciso","favor","conseguir","alterar"}
    if not (qt - _GENERIC_QUERY_TERMS):
        return []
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
