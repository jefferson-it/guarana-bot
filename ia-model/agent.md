# Guaraná IA local — mapa para agentes

Protótipo textual independente do SDK. Python stdlib, Docker Compose e Ollama CPU. Leia [README.md](README.md) para uso, limites e diagnóstico.

- `engine.py`: inferência e streaming; LocalAI padrão 1.5B, modelos 0.5B/3B alternativos.
- `chat.py`: CLI, seleção de modelo e roteamento híbrido; histórico apenas em memória.
- `quick_replies.py`: interações determinísticas; `knowledge.py` e `knowledge.json`: FAQ oficial e resumo 4.0 (snapshot trilíngue; faq_search.py: matcher único compartilhado com o worker SDK).
- `compose.yaml`, `setup.sh`: container loopback, modelos persistidos; setup para o container ao final.
- `supervisor.py`, `games.json`, `install-supervisor.sh`: políticas de pressão e jogos; serviço opcional.
- Testes: `python3 -m unittest discover -s tests -v` nesta pasta; Compose: `docker compose config --quiet`.
- Não alterar SDK ou backend nesta área. Não fornecer credenciais, dados privados, ferramentas administrativas ou socket Docker à IA.
- Priorizar jogos e segurança; não usar Turbo para fatos críticos/moderação. Não executar serviço permanente sem autorização. Documentar mudanças e resultados reais.
