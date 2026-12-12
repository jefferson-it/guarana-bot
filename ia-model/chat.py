from engine import LocalAI, Unavailable, MODEL, QUALITY_MODEL, TURBO_MODEL

from quick_replies import quick_reply, contextual_reply
from knowledge import lookup, faq_reply

HELP = ("Comandos: /faq <pergunta>, /faq lista, /turbo, /rapido, "
        "/qualidade, /limpar, /sair. /ajuda mostra esta lista.")
MODES = {"/turbo": TURBO_MODEL, "/rapido": MODEL, "/qualidade": QUALITY_MODEL}

def command_reply(message):
    """Return command output, or None for normal conversation and state commands."""
    if not message.startswith("/"):
        return None
    command, _, args = message.partition(" ")
    command = command.casefold()
    args = args.strip()
    if command in ("/faq", "/fqa"):
        if command == "/fqa" and not args:
            return "Quis dizer /faq? " + faq_reply("")
        if args.casefold() == "ia" or args.casefold().startswith("ia "):
            query = args[2:].strip()
            return ("O FAQ com IA contextual ainda está em desenvolvimento. "
                    "Aqui vai o FAQ oficial:\n" + faq_reply(query))
        return faq_reply(args)
    if command in ("/ajuda", "/help"):
        return HELP
    if command in MODES or command in ("/sair", "/limpar"):
        if not args:
            return None
        return "Esse comando não recebe argumentos. " + HELP
    return f"Não conheço o comando {command}. " + HELP

def main():
    ai = LocalAI(model=QUALITY_MODEL)
    history = []
    print("Guaraná — modo conversa (3B). /faq, /ajuda, /turbo, /rapido, /qualidade, /limpar ou /sair.")
    while True:
        try:
            message = input("Você: ").strip()
            if message.startswith("/"):
                output = command_reply(message)
                if output is not None:
                    print("Guaraná:", output)
                    continue
                message = message.casefold()
            if message == "/sair":
                return
            if message == "/limpar":
                history.clear()
                continue
            if message in MODES:
                ai.model = MODES[message]
                print("Modelo:", ai.model)
                continue
            if not message:
                continue
            print("Guaraná: ", end="", flush=True)
            chunks = []
            direct = quick_reply(message) or lookup(message) or contextual_reply(message)
            for piece in ([direct] if direct else ai.stream_reply(message, history)):
                print(piece, end="", flush=True)
                chunks.append(piece)
            print()
            answer = "".join(chunks)
            history.extend([{"role": "user", "content": message},
                            {"role": "assistant", "content": answer}])
            history = history[-6:]
        except (EOFError, KeyboardInterrupt):
            print()
            return
        except (Unavailable, ValueError) as exc:
            print("\n" + str(exc))

if __name__ == "__main__":
    main()
