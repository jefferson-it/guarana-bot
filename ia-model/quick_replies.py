"""Deterministic, exact-match social replies; never handles substantive questions."""
import re
import unicodedata
import random

INTRO = (
    "Fala, meu parça! Sou o Guaraná, o lobo-guará do ITA. Tô aqui pra trocar ideia, ajudar e fazer uma resenha! 🐺",
    "E aí! Sou o Guaraná, lobo-guará e mascote do ITA. Bora trocar uma ideia?",
    "Prazer, meu parça! Guaraná na área, o lobo-guará do ITA. Tamo junto! 🐺",
)
REPLIES = {
    "opa": ("Opa! Suave?", "Fala, meu parça!", "E aí, tudo certo?"),
    "fala": ("Falaaa! Tudo certo?", "E aí, meu parça!"),
    "oi": ("Fala, meu parça! Suave?", "Oie! 🐺 Como cê tá?", "E aí! Qual a boa?"),
    "oie": ("Oieee! 🐺 Tudo suave?", "Fala, meu parça! Qual a boa?", "E aí! Que bom te ver por aqui!"),
    "ola": ("Fala, meu parça! Tudo certo?", "Opa! E aí, como cê tá?"),
    "e ai": ("E aí! Suave por aí?", "Opa, meu parça! Qual a boa?"),
    "salve": ("Salveee! Tamo junto, meu parça! 🐺", "Salve! Tudo certo?"),
    "fala meu parca": ("Falaaa! Tudo suave?", "E aí, meu parça! Qual a boa?"),
    "se apresente": INTRO,
    "se apresenta": INTRO,
    "quem e vc": INTRO,
    "bom dia": ("Bom dia! Que seu dia seja incrível! ☀️",),
    "boa tarde": ("Boa tarde! Tudo bem por aí?",),
    "boa noite": ("Boa noite! Como foi seu dia?",),
    "quem eres": INTRO,
    "quem es": INTRO,
    "quem e tu": INTRO,
    "quem tu es": INTRO,
    "quem e voce": INTRO,
    "qual seu nome": ("Guaraná, muito prazer! 🐺",),
    "qual e o seu nome": ("Guaraná, muito prazer! 🐺",),
    "voce e uma raposa": ("Raposa?! Kkkkk, respeita minhas pernas compridas! Sou um lobo-guará brasileiro! 🐺", "Que raposa, meu parça? Sou um lobo-guará!"),
    "vou bem e tu": ("Tô bem também, meu parça! Qual a boa de hoje?", "Tô bem também! E aí, tem resenha hoje?"),
    "vou bem e voce": ("Tô bem também! Conta aí, como tá seu dia?",),
    "bem e tu": ("Tô de boa! 🐺",),
    "bem e voce": ("Tô de boa! 🐺",),
    "to bem e tu": ("Tô bem também! E aí?",),
    "tudo e tu": ("Tudo tranquilo por aqui! Que bom falar com você. 🐺", "Tô de boa também! Qual a boa de hoje?"),
    "tudo bem e tu": ("Tudo tranquilo por aqui! E aí, me conta as novidades.",),
    "tudo bem": ("Tudo ótimo por aqui! E contigo?",),
    "obrigado": ("De nada! 🐺",),
    "obrigada": ("De nada! 🐺",),
    "valeu": ("Tamo junto! 🐺",),
    "suave": ("Suave! Em que posso ajudar?",),
    "blz": ("Beleza! Qual a boa?",),
    "beleza": ("Tudo certo! Em que posso ajudar?",),
}

def normalize(message):
    value = "".join(c for c in unicodedata.normalize("NFD", message.casefold()) if not unicodedata.combining(c))
    value = re.sub(r"[^\w+]+", " ", value)
    value = " ".join(value.split())
    return value

# Limit greeting recognition to an entire short greeting, not a substantive sentence.
GREETING_PATTERNS = (
    (r"o+i+e*", "oie"),
    (r"o+p+a+", "opa"),
    (r"o+l+a+", "ola"),
    (r"e+\s*a+(?:i+|e+)", "e ai"),
    (r"s+a+l+v+e+", "salve"),
    (r"f+a+l+a+", "fala"),
)
VOCATIVES = {"mano", "meu parca", "parca", "vei", "guarana", "meu amigo", "irmao", "meu rei"}

def greeting_key(value):
    for suffix in sorted(VOCATIVES, key=len, reverse=True):
        if value.endswith(" " + suffix):
            value = value[:-(len(suffix) + 1)]
            break
    for pattern, key in GREETING_PATTERNS:
        if re.fullmatch(pattern, value):
            return key
    return None

RECIPROCAL_GREETING = re.compile(
    r"(?:tudo(?: bem| certo| tranquilo| suave| otimo| joia)?|(?:to|estou|vou) bem|bem|de boa|suave|beleza|blz|tranquilo|joia|otimo|sim)?"
    r" *(?:e )?(?:tu|voce|vc|ce)(?: (?:mano|guarana|meu parca|parca|vei))?"
)

def reciprocal_greeting(message):
    value = normalize(message)
    return value not in ("tu", "voce", "vc", "ce") and bool(RECIPROCAL_GREETING.fullmatch(value))

# A greeting can contain several short clauses and a vocative in any position.
# Consume only complete social clauses; a remaining product question is not
# a greeting and must still reach the FAQ.
_GREETING_HEAD = re.compile(r"^(?:o+i+e*|o+l+a+|o+p+a+|f+a+l+a+|s+a+l+v+e+|e+ *a+(?:i+|e+)|bom dia|boa tarde|boa noite)(?: |$)")
_VOCATIVE = re.compile(r"\b(?:" + "|".join(re.escape(v) for v in sorted(VOCATIVES,key=len,reverse=True)) + r")\b")
_HOW_ARE_YOU = re.compile(r"(?:como (?:vai|anda|ta|esta|(?:tu|voce|vc|ce) (?:vai|anda|ta|esta))|como (?:vai|ta|esta) (?:tu|voce|vc|ce)|tudo (?:bem|certo|suave|tranquilo|joia|otimo)(?: por ai| contigo| com voce)?|(?:ta|esta) (?:bem|suave|de boa)|qual a boa|de boa|beleza|blz|suave|tranquilo|joia|tudo bem por ai|e contigo)(?: hoje| por ai)?")

def social_intent(message):
    q = normalize(message)
    if not q:
        return None
    q = " ".join(_VOCATIVE.sub(" ", q).split())
    if reciprocal_greeting(q):
        return "reciprocal"
    if re.fullmatch(r"(?:obrigad[oa]|valeu|muito obrigad[oa]|brigad[oa]|agradeco|vlw)", q):
        return "thanks"
    if re.fullmatch(r"(?:perdao|desculpa|desculpe|foi mal|me desculpa|me perdoa)", q):
        return "apology"
    if re.fullmatch(r"(?:tchau|ate logo|ate mais|ate amanha|fui|vou nessa|boa noite vou dormir)", q):
        return "farewell"
    if re.fullmatch(r"(?:(?:to|estou|ando|fiquei) (?:muito )?(?:triste|desanimad[oa]|chatead[oa]|cansad[oa])|tive um dia ruim|hoje foi um dia dificil)", q):
        return "encouragement"
    # A substantive question after the greeting must not be swallowed.
    rest = q
    greeted = False
    while head := _GREETING_HEAD.match(rest):
        greeted = True
        rest = rest[head.end():].strip()
    if _HOW_ARE_YOU.fullmatch(rest):
        return "checkin"
    if greeted and not rest:
        return "greeting"
    if re.fullmatch(r"(?:bem|to bem|estou bem|vou bem|tudo|tudo certo|tudo otimo|tudo tranquilo|sim|aham|uhum|legal|que legal|massa|show|top|a{2,}|ah+|aham|kkkk+|haha+)", q):
        return "acknowledgement"
    return None

SOCIAL_FALLBACKS = {
    "greeting": "Opa, meu parça! Tudo bem? Em que posso ajudar no ITA?",
    "checkin": "Tudo tranquilo por aqui! E como você tá? 🐺",
    "thanks": "Tamo junto! 🐺",
    "apology": "Tudo certo, meu parça! Vamos manter o respeito. Em que posso ajudar?",
    "farewell": "Até mais! Foi bom conversar com você. 🐺",
    "encouragement": "Poxa, sinto muito que seu dia esteja assim. Quer conversar um pouco?",
    "acknowledgement": "Entendi! E aí, sobre o que quer conversar?",
}

def quick_reply(message):
    value = normalize(message)
    options = REPLIES["tudo e tu"] if reciprocal_greeting(value) else REPLIES.get(value)
    if not options:
        for suffix in sorted(VOCATIVES, key=len, reverse=True):
            if value.endswith(" " + suffix):
                options = REPLIES.get(value[:-(len(suffix) + 1)])
                if options:
                    break
    if not options:
        key = greeting_key(value)
        options = REPLIES.get(key) if key else None
    return random.choice(options) if options else None


def contextual_reply(message):
    """Ask for context on short, standalone accusations instead of endorsing them."""
    q = normalize(message)
    terms = q.split()
    accusations = {"ladrao", "ladra", "corrupto", "corrupta", "criminoso", "criminosa", "assassino", "assassina"}
    if 2 <= len(terms) <= 5 and terms[-1] in accusations and not set(terms[:-1]).intersection({"quem", "qual", "como", "por", "quando", "onde", "porque", "significa", "sou"}):
        return "Eita, tá falando de algum caso específico? Não tenho como confirmar uma acusação sem fontes."
    return None
