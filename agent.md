# Guaraná — mapa para agentes
- Escopo ativo: atendimento privado fundamentado no FAQ e comentários autorizados em /mod/bot/comments e respostas a menções públicas explícitas; não iniciar IA local, moderação autônoma ou gateway VPS.
- Runtime: Node CommonJS, Python stdlib para catálogo, SDK publicado no npm, fixado em package-lock.json, Docker UID/GID 1001. Entrada chat-bot-test/faq-only.js.
- Configuração privada: chat-bot-test/.env; até três chaves NVIDIA, orçamento compartilhado, sem segredos nos logs.
- Teste: ./test-docker.sh; SDK npm test; backend usa PostgreSQL descartável.
- Documentação canônica: ../../ita-app/docs/funcionalidades/guarana-sdk-ia.md.
- Preservar código experimental sem ativar; nenhuma produção/SSH/DB real sem autorização explícita.
