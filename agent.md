# Guaraná — mapa para agentes
- Escopo ativo: atendimento privado fundamentado no FAQ e comentários autorizados em /mod/bot/comments e respostas a menções públicas explícitas; não iniciar IA conversacional local ou gateway VPS. A moderação visual local tem serviço opt-in independente, com escopo exclusivo e Staff.
- Runtime: Node CommonJS, Python stdlib para catálogo, SDK publicado no npm, fixado em package-lock.json, Docker UID/GID 1001. Entrada chat-bot-test/faq-only.js.
- Configuração privada: chat-bot-test/.env; até três chaves NVIDIA e até três Gemini, orçamento compartilhado, sem segredos nos logs.
- Teste: ./test-docker.sh; SDK npm test; backend usa PostgreSQL descartável.
- Documentação canônica: ../../ita-app/docs/funcionalidades/guarana-sdk-ia.md.
- Motor de presença: presence.js consulta referências autorizadas pelo backend; ativação independente via GUARANA_PRESENCE_ENABLED=1, sem ações punitivas.
- Preservar código experimental sem ativar; nenhuma produção/SSH/DB real sem autorização explícita.
