# Guaraná — executor ativo
- faq-only.js: chat privado, saudações, consulta oficial e fila de rascunhos de comentários.
- faq-only-worker.py: pesquisa canônica sem rede; só termos do catálogo público seguem para seleção externa.
- support.js: contexto temporário e consultas SDK.
- state.js: recibos idempotentes sem conteúdo.
- Testes ativos: node --test test/faq-only.test.js test/support.test.js.
- O executor não publica rascunhos administrativos; painel publica após autorização. Respostas a menções públicas usam mentionOnly e recibos idempotentes. Nunca encaminhar conversa privada ao provedor.
- index.js, worker.py e gateway antigos são históricos; não iniciar na configuração padrão. local_visual_worker.py é o serviço opt-in independente de moderação visual, sem Gemini.
