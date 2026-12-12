# Guaraná — bot institucional do ITA

O modo ativo oferece atendimento privado, FAQ oficial, correio, sugestões e pedidos explícitos de comentários. O backend controla a autorização de cada fluxo. Os módulos experimentais permanecem desativados.

## Requisitos

- Git, Docker Engine e Docker Compose v2.
- SDK ITA compatível (a cópia local utilizada no desenvolvimento declara 0.3.0).
- Conta e token do bot no ambiente ITA de destino.

## Instalação

Clone este repositório e o SDK oficial em pastas adjacentes. O SDK precisa conter as alterações compatíveis com o executor FAQ; não use uma revisão antiga sem validar os testes.

```bash
git clone https://github.com/jefferson-it/sdk-ita.git
cd guarana-bot
./prepare-docker.sh
```

Se o SDK estiver em outro local, use `GUARANA_SDK_DIR=/caminho/sdk-ita ./prepare-docker.sh`. O script prepara o contexto Docker e cria os arquivos de ambiente ausentes a partir dos exemplos, sem iniciar serviços. Configure `chat-bot-test/.env` para o ambiente escolhido.

## Build e testes offline

```bash
docker compose -f compose.yaml build bot
./test-docker.sh
```

## Produção

Configure o ambiente explicitamente para a API de produção, com o token institucional e a autorização de produção exigida pelo executor. Consulte `chat-bot-test/.env.example` para as variáveis. Não compartilhe o volume de estado entre ambientes nem execute duas instâncias com a mesma identidade.

```bash
docker compose -f compose.yaml up -d bot
docker compose -f compose.yaml ps
docker compose -f compose.yaml logs -f bot
```

Atualização: após atualizar o código e o SDK compatível, execute novamente a preparação, o build e os testes; só então recrie o serviço. O arquivo explícito `-f compose.yaml` evita carregar o override de desenvolvimento.

## Arquitetura e escopo

- Entrada ativa: `chat-bot-test/faq-only.js` e `faq-only-worker.py`.
- FAQ e catálogo: `ia-model/`.
- Estado persistente: volume Docker `state`; runtime com UID/GID 1001.
- A configuração padrão não inicia Ollama, scanner, gateway VPS ou comentários espontâneos. Não habilite `compose.vps.yaml` nem os módulos experimentais sem revisão.
- Documentação operacional canônica: repositório ITA, `docs/funcionalidades/guarana-sdk-ia.md`.
- As chaves NVIDIA são redundância, não contorno de cotas. Verifique as condições de uso do provedor.
