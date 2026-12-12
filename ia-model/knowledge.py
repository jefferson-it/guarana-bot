"""Read-only curated FAQ snapshot. No account data or network calls."""
import json
from pathlib import Path
from collections import Counter
from faq_search import find_faq, suggest_faq, injection
from quick_replies import normalize

DATA = json.loads(Path(__file__).with_name("knowledge.json").read_text(encoding="utf-8"))
def lookup(message):
    if injection(message):
        return None
    q = normalize(message)
    tokens = set(q.split())
    if "novidades" in tokens or "novidade" in tokens or "atualizacao" in tokens or "4 0" in q:
        if ("ita" in tokens or "4 0" in q) and not tokens.intersection({"onde","ver","vejo","encontro","consultar"}):
            if tokens.intersection({"novidades","novidade","atualizacao"}) or q in ("ita 4 0","ita 4 0 0"):
                return DATA["release_summary"]
    match = find_faq(message, DATA)
    return match[2] if match else None


def faq_reply(question, command="/faq"):
    """Format help from the canonical catalog."""
    question = question.strip()
    if not question:
        return (
            "🐺 **Bora tirar sua dúvida!**\n\n"
            "Escreva sua pergunta depois do comando.\n\n"
            f"**Exemplo:**\n{command} como criar uma comunidade?\n\n"
            f"📚 Use {command} lista para conhecer as categorias."
        )
    if normalize(question) in ("lista", "categorias", "ajuda"):
        categories = Counter(item["titles"][0] for item in DATA["faq"] if "titles" in item)
        lines = ["📚 **Central de Ajuda do ITA**", "",
                 f"Tenho {len(DATA['faq'])} perguntas oficiais em {len(categories)} categorias:", ""]
        lines.extend(f"• {title} ({count})" for title, count in categories.items())
        lines.extend(["", "**Como consultar?**", f"{command} [sua pergunta]", "",
                      "**Exemplo:**", f"{command} como criar uma comunidade?"])
        return "\n".join(lines)
    answer = lookup(question)
    if answer:
        return answer
    suggestions = suggest_faq(question, DATA)
    lines = ["🔎 **Não encontrei uma resposta oficial para essa dúvida.**"]
    if suggestions:
        lines.extend(["", "Talvez você esteja procurando por:"])
        lines.extend(f"• {suggestion}" for suggestion in suggestions)
    lines.extend(["", f"Tente reformular a pergunta com {command} ou consulte a Central de Ajuda do ITA.",
                  "", "🐺 Prefiro não inventar informações!"])
    return "\n".join(lines)

def format_release(summary):
    _, sep, rest = summary.partition(" Tem o ")
    body, end, note = rest.partition(". Quer saber mais de qual? ")
    if not sep or not end or ";" not in body:
        return summary
    items = body.split("; ")
    return ("🐺 **Novidades do ITA 4.0**\n\n" +
            "\n".join("• " + item[0].upper() + item[1:] for item in items if item) +
            "\n\n" + note + "\n\nQuer saber mais? Use /faq seguido da sua dúvida.")
