# Guaraná — bot institucional do ITA

O modo ativo oferece atendimento privado, FAQ oficial, correio, sugestões e pedidos explícitos de comentários. O backend controla a autorização de cada fluxo. Os módulos experimentais permanecem desativados.

## Requisitos

- Git, Docker Engine e Docker Compose v2.
- Acesso ao registro público npm durante o build (sdk-ita fixado em 0.3.0 no manifesto e lockfile).
- Conta e token do bot no ambiente ITA de destino.

## Instalação

Clone apenas este repositório. O Docker instala o SDK oficial diretamente do npm usando npm ci e o lockfile versionado; nenhuma cópia local do SDK é necessária.

```bash
git clone https://github.com/jefferson-it/guarana-bot.git
cd guarana-bot
./prepare-docker.sh
```

O script cria os arquivos de ambiente ausentes a partir dos exemplos, sem iniciar serviços. Configure `chat-bot-test/.env` para o ambiente escolhido.

## Build e testes offline

```bash
docker compose -f compose.yaml build bot
./test-docker.sh
```

## Desenvolvimento com Gemini

Para testes privados do desenvolvedor adulto no ITA local, configure o token do bot dev e a URL loopback em `chat-bot-test/.env`, e a chave em `chat-bot-test/.env.gemini-lab`. Execute `./start-dev.sh` e converse com o Guaraná pelo chat local. O script bloqueia a API de produção e usa estado separado. Um classificador social local compartilhado resolve cumprimentos compostos antes da busca de FAQ. Conversas sem assunto identificável recebem uma solicitação amigável de contexto; /faq mantém a consulta explícita. A NVIDIA continua responsável pela seleção do FAQ oficial; o Gemini recebe somente prompts fixos de saudações, agradecimentos, despedidas, acolhimento e entretenimento, ou o post fictício de teste descrito em gemini-dev.js, sem mensagens privadas, UUIDs ou histórico. Os outros posts mantêm a rota existente. O limite experimental é de 15 chamadas por dia por processo; não habilitar para usuários reais nem em produção. Para testar sem Gemini, use o executor normal com ambiente local.

## Produção

Configure o ambiente explicitamente para a API de produção, com o token institucional e a autorização de produção exigida pelo executor. Consulte `chat-bot-test/.env.example` para as variáveis. Não compartilhe o volume de estado entre ambientes nem execute duas instâncias com a mesma identidade.

```bash
docker compose -f compose.yaml up -d bot
docker compose -f compose.yaml ps
docker compose -f compose.yaml logs -f bot
```

Atualização: após atualizar o código (incluindo manifesto e lockfile quando houver nova versão do SDK), execute novamente a preparação, o build e os testes; só então recrie o serviço. O arquivo explícito `-f compose.yaml` evita carregar o override de desenvolvimento.

## Arquitetura e escopo

- Entrada ativa: `chat-bot-test/faq-only.js` e `faq-only-worker.py`.
- FAQ e catálogo: `ia-model/`. O snapshot `knowledge.json` deve acompanhar `backend/api/bots/official_faq.json` do ITA (achatar os itens de cada categoria, preservando seus campos, `category` e `titles`). A busca local resolve intenções inequívocas mesmo sem NVIDIA.
- Estado persistente: volume Docker `state`; runtime com UID/GID 1001.
- A configuração padrão não inicia Ollama, scanner, gateway VPS ou comentários espontâneos. Não habilite `compose.vps.yaml` nem os módulos experimentais sem revisão.
- Documentação operacional canônica: repositório ITA, `docs/funcionalidades/guarana-sdk-ia.md`.
- As chaves NVIDIA são redundância, não contorno de cotas. Verifique as condições de uso do provedor.


## Presença pública (opt-in)

O executor padrão consulta o novo motor do backend ITA com `GUARANA_PRESENCE_ENABLED=1`. O `./start-dev.sh` já define esta variável; a chave global, as autorizações comunitárias e dos chats e o consentimento dos autores continuam desligados por padrão. Requer backend atualizado com migrations 625–627 e escopos de posts, interações, denúncias, presença, leitura e envio de chat. A API decide frequência, elegibilidade e conteúdo local; o bot envia somente IDs e revisões. Nenhum conteúdo é repassado a um provedor externo neste fluxo. Sem sanções automáticas.

Nos chats públicos autorizados, `@guarana silêncio` pausa interações espontâneas por 24h. Consulte a documentação canônica do ITA para limites e critérios.

### Moderação visual local (opt-in)

No backend local, habilite `GUARANA_VISUAL_MODERATION_ENABLED=1`, aplique a migration 680 e emita uma credencial exclusiva com escopo `official.vision.moderate`. Configure `chat-bot-test/.env.vision` a partir do exemplo (não versione a chave). O container vision usa apenas a API loopback e os modelos locais NudeNet e NSFL/NSFW; não usa Gemini. Prepare os pesos existentes conforme a configuração Docker e execute `docker compose --profile vision up -d --build vision` quando autorizado. Não iniciar na VPS. O grupo Staff já vinculado recebe alertas com o UUID do post, sem anexos. A análise amostral de vídeo não garante detectar todos os quadros; casos inconclusivos não são bloqueados automaticamente. A API registra bloqueio reversível somente para achados com score >= 0,95. Apenas anexos novos e públicos elegíveis. Para Gemini social/comentários, configure até três chaves privadas: GEMINI_API_KEY, GEMINI_API_KEY_2, GEMINI_API_KEY_3; 429 interrompe o fluxo, não alterna credenciais para contornar cota.
