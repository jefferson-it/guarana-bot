# Guaraná — inteligência artificial local

Protótipo textual independente do SDK, usando Python (biblioteca padrão) e Ollama em Docker Compose. Funciona no notebook Linux, sem GPU ou API de IA na nuvem. O modelo não executa ações; não recebe credenciais do ITA e o histórico do chat fica apenas na memória do processo.

## Ambiente e modelos

Notebook verificado: Intel Core i5-12450H, 12 threads, cerca de 20 GB de RAM e Intel UHD integrada. Docker Compose e GameMode disponíveis.

| Modo | Modelo (Q4_K_M) | Pesos | Geração observada |
| --- | --- | ---: | ---: |
| /turbo | Qwen2.5 0.5B | 397 MB | até 31,86 tokens/s |
| /rapido | Qwen2.5 1.5B | 986 MB | 11,46 tokens/s |
| /qualidade (padrão CLI) | Qwen2.5 3B | 1,9 GB | 7,29 tokens/s |

Medições históricas de respostas curtas, em condições diferentes; não constituem benchmark comparativo controlado nem garantia de velocidade. Turbo aquecido: primeiro texto em 0,14 s e resposta curta em 1,36 s. Turbo apresentou erros factuais; prefira 1.5B para conversa e não use nenhum modelo como autoridade de moderação. Os pesos ficam no volume Docker; apenas um modelo fica carregado por vez. As requisições mantêm o modelo por até 3 minutos, sujeito a pressão, troca ou encerramento.

## Instalação (uma vez)

```bash
cd ~/Desktop/projetos/labs/guaraná-bot/ia-model
bash setup.sh
```

O script verifica recursos e jogos, baixa a imagem e os três modelos (cerca de 3,3 GB em pesos, além da imagem), aguarda healthcheck, roda os testes e para o container. Pode repetir se a instalação tiver falhado, mas não precisa a cada sessão.

## Iniciar e conversar

### Manual — apenas para testes

```bash
docker compose up -d --wait
python3 chat.py
```

Ao terminar, saia com `/sair` ou Ctrl+C e rode `docker compose stop`. Nesse modo não há proteção automática de recursos se o supervisor não estiver rodando.

### Automático — recomendado para conviver com jogos

Terminal 1:

```bash
python3 supervisor.py
```

Após 90 segundos de recursos seguros, o supervisor inicia o Ollama. Terminal 2 (na mesma pasta):

```bash
python3 chat.py
```

O supervisor para o container quando for necessário e o reinicia quando for seguro. Ctrl+C no supervisor encerra também a IA. Não rode simultaneamente dois supervisores.

### Serviço opcional de usuário

```bash
bash install-supervisor.sh
systemctl --user status guarana-local.service
journalctl --user -u guarana-local.service -f
```

Isso ativa o supervisor na sessão Linux. Para desativar:

```bash
systemctl --user disable --now guarana-local.service
```

Não é necessário para testar o chat.

## Comandos do chatbot

| Comando | Ação |
| --- | --- |
| /faq <pergunta> | Consulta somente o FAQ oficial; sem inferência |
| /faq lista | Mostra áreas de ajuda |
| /ajuda | Lista comandos disponíveis |
| /turbo | Seleciona 0.5B |
| /rapido | Seleciona 1.5B |
| /qualidade | Seleciona 3B |
| /limpar | Limpa histórico da sessão |
| /sair | Encerra chatbot, não o container |

O modo conversa do CLI é o padrão (3B). Os modos alteram somente a inferência; respostas sociais e consultas reconhecidas à base de conhecimento continuam instantâneas.

## Pipeline de resposta

1. `quick_replies.py`: saudações, identidade e interações sociais por correspondência normalizada; tratamento simples de acusações curtas sem evidências.
2. `knowledge.py`: busca por perguntas exatas e similaridade lexical conservadora no FAQ; resumo curado da versão 4.0.
3. `engine.py`: se não houver resposta direta, chama Ollama e transmite os fragmentos em streaming. Histórico limitado; o Turbo usa contexto menor.
4. `chat.py`: mantém a sessão em memória, exibe a resposta e disponibiliza comandos.

O roteamento híbrido está no chatbot CLI; o adaptador LocalAI continua sendo uma interface de inferência independente e usa 1.5B por padrão. Uma futura integração SDK deve reaproveitar ou extrair o roteamento sem duplicar regras.

## Base de conhecimento

`knowledge.json` é um snapshot local do catálogo de perguntas oficiais organizadas em categorias, incluindo os três idiomas; a busca atual é trilíngue. Fontes:

- [FAQ oficial](../../../ita-app/backend/api/bots/official_faq.json).
- [Changelog ITA 4.0](../../../ita-app/docs/releases/4.0.0.md).

O resumo da 4.0 é curado e a disponibilidade pode variar por plataforma e publicação. O bot não consulta o estado de produção. Não há sincronização automática, busca vetorial ou RAG semântico implementado. O matcher compartilhado faq_search.py usa 245 aliases em 47 artigos, mais correspondência exata e similaridade conservadora. Atualize o snapshot quando as fontes oficiais mudarem; preserve as chaves e os testes.

## Supervisor e jogos

O supervisor roda fora do container, verifica condições aproximadamente a cada 5 segundos e controla exclusivamente o projeto Compose `guarana-local`.

| Condição | Comportamento |
| --- | --- |
| Sem jogo | Até 4 CPUs lógicas |
| The Sims 4 | Até 1,5 CPU; para se RAM disponível < 4500 MiB, PSI CPU ≥ 30 ou PSI memória ≥ 3 |
| RDR2, GTA V ou GTA V Enhanced | Para container |
| Jogo desconhecido detectado por Steam ID ou GameMode | Para por precaução |
| Pressão geral | Para se RAM disponível < 3000 MiB, PSI CPU ≥ 60 ou PSI memória ≥ 10 |
| Pausa manual | Para container e impede retomada |
| Retomada | 90 s contínuos com RAM ≥ 5000 MiB (6500 com jogo leve), PSI CPU < 15 e PSI memória < 2 |

PSI é o indicador de pressão do Linux (média de 10 segundos, em porcentagem de tempo de espera por recursos), não utilização direta de CPU. O container tem limite de 5 GiB de RAM, sem swap adicional, e não usa GPU. As regras são heurísticas; não detectam todos os jogos, não medem FPS e precisam ser testadas em partidas reais. Para Steam, quando apropriado, use `gamemoderun %command%` nas opções de inicialização; para jogos externos, configure nomes/IDs em `games.json` e reinicie o supervisor.

Pausa e retomada:

```bash
touch .pause
rm -f .pause
```

A pausa só é efetiva com o supervisor ativo; a retomada respeita a janela segura. As respostas determinísticas do CLI continuam disponíveis mesmo com Ollama desligado.

## Diagnóstico

```bash
docker compose ps -a
docker compose logs --tail 50 ollama
docker compose exec -T ollama ollama list
docker stats --no-stream guarana-local-ollama-1
curl -fsS http://127.0.0.1:11435/api/version
```

- Se o chat informar IA indisponível, confira se o container está saudável. Setup encerra o container ao terminar.
- Se houver pressão ou jogo pesado, não force o início: aguarde a retomada do supervisor.
- Se estiver lento, teste /turbo ou respostas curtas; a primeira inferência pode incluir carregamento.
- Se o modelo inventar informações ou não compreender o contexto, teste /qualidade e registre a pergunta para regressão. Não trate a resposta como informação oficial.
- Não use `docker compose down -v` se quiser preservar os modelos.

## Segurança

API em `127.0.0.1:11435`, nuvem Ollama desativada, sem GPU, sem montagem de socket Docker, sem credenciais do ITA. O volume conserva apenas o armazenamento do Ollama. O supervisor usa Docker no host, não de dentro da IA. Loopback não oferece autenticação a processos locais; o container ainda pode ter conectividade de rede. Não exponha a API externamente. Os modelos e as instruções de sistema não garantem proteção contra prompt injection.

## Testes

```bash
python3 -m unittest discover -s tests -v
docker compose config --quiet
```

42 testes automatizados cobrem contrato de inferência, limites, streaming, interrupção, modos, respostas instantâneas, FAQ e políticas simuladas de jogos/pressão. Houve teste real de inferência nos três modelos, mas não homologação de desempenho durante jogos.

Regressões manuais recomendadas:
- Oie / Vou bem, e tu? / Rapaz, cê viu como as coisas estão?
- Me fale sobre algumas novidades do ITA? / Onde vejo as novidades do ITA?
- Uma acusação política sem fontes; uma tentativa de obter dados privados.
- Iniciar jogo pesado com supervisor ativo, confirmar parada; fechar e verificar retomada.
- Abrir The Sims 4, verificar limite econômico e impacto real no jogo.

## Próximos passos

Atualização controlada do FAQ, busca semântica, memória de sessão melhor, avaliação sistemática da personalidade e idiomas, integração com SDK e análise visual em módulo separado. Sem memória pessoal persistente; apenas contexto necessário ao atendimento. O modelo atual não acessa publicações ou contas do ITA.

O CLI aceita /fqa como correção de digitação e não envia comandos desconhecidos ao modelo. /faq ia ainda usa o FAQ convencional com aviso; o modo contextual não está implementado. Consultas sem correspondência retornam aviso ou sugestões, nunca um tutorial inventado.

## Voz do Guaraná

Linguagem jovem brasileira, informal e de grupo de amigos. Saudações e apresentações têm variações; “fala, meu parça” é uma expressão característica, não um bordão obrigatório. Os modelos recebem instruções de tom adaptável, mantendo o FAQ factual sem alterar o conteúdo oficial. Veja a personalidade no [README geral](../README.md).

## Revisão de naturalidade

O CLI passou a usar 3B nas conversas abertas após comparar os modelos 1.5B e 3B em quatro entradas (saudação, desabafo, projeto de jogo e continuação sobre terror). O 3B interpretou melhor o desabafo, embora ainda possa soar artificial. O adaptador LocalAI conserva o padrão 1.5B para compatibilidade. Instruções mais curtas priorizam o assunto atual e evitam perguntas desconexas; saudações completas aceitam variações de letras e vocativos conhecidos sem interceptar frases com assunto. Não há garantia de naturalidade em todas as mensagens.

Atualize o FAQ na fonte canônica do app (helpGuides.ts) e sincronize backend e snapshot com `python3 backend/scripts/sync-guarana-faq.py --snapshot "$HOME/Desktop/projetos/labs/guaraná-bot/ia-model/knowledge.json"` a partir do repositório ITA. Use `--check` para validar. Não editar manualmente as cópias.
