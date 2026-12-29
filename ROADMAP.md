# ROADMAP - SideAgent como Tampermonkey com agente de IA

Meta: transformar o SideAgent num "Tampermonkey assistido por IA" - um gerenciador de
userscripts MV3 que executa scripts compativeis com Tampermonkey/Violentmonkey
(instalaveis do GreasyFork e afins) e cujo agente da sidebar consegue criar, editar e
depurar esses scripts por conversacao, em vez de o usuario codar na mao.

Este arquivo lista apenas o que ainda falta implementar: Fases 4, 7b, 8 e 9.
O historico das fases ja concluidas (0, 1, 2, 3, 5, 6, 7, 10, 11 e 12), descoberta,
fontes e decisoes de produto fica em `.artifacts/ROADMAP-IMPLEMENTED.md` (nao versionado). A definicao de
arquitetura vigente esta em `ARCHITECTURE.md`.

## Sumario das fases pendentes

- **Fase 4 - Servidor MCP local (opcional)**: expor o SideAgent como servidor MCP para
  agentes externos na maquina, via sidecar local com pareamento e autorizacao por aba.
  Status: nao iniciada.
- **Fase 7b - Streaming SSE de respostas (proposta)**: renderizacao incremental de texto e
  tool calls via SSE por provider, botao Parar com AbortController e fallback automatico para
  resposta unica (`stream:false`); nao entra na v1 (Fase 7 entregue sem streaming).
  Status: nao iniciada.
- **Fase 8 - Automacoes estilo Puppeteer**: fluxos programaveis/gravaveis executados na
  extensao, com exportacao/runner Puppeteer/Playwright opcional. Status: nao iniciada.
- **Fase 9 - Schedules/cron**: agendamento local de fluxos, userscripts, prompts ao
  agente e scripts JS, com historico, notificacoes e opt-in de seguranca.
  Status: nao iniciada.

## Fase 4 - Servidor MCP local para agentes externos (opcional, pos-roadmap)

Objetivo: expor as capacidades do SideAgent como tools MCP para qualquer agente
compativel na maquina (Claude Code/Desktop etc.), sem usar o loop de LLM da sidebar.

Arquitetura proposta:
- Servidor MCP local separado (`mcp/`, Node) falando stdio/HTTP com o agente
  (`@modelcontextprotocol/sdk` ou JSON-RPC minimo); fica fora do pacote da extensao
  para manter a extensao sem dependencias/build.
- Ponte extensao <-> servidor local em localhost (WebSocket/HTTP + token) com
  aprovacao explicita do usuario por URL/confirmacao (modelo parecido com
  `@violentmonkey/mcp`).
- Background expoe API interna de tools reaproveitando `US_CMD`/userscript-tools e
  handlers de pagina (get_page_context, execute_script, click, type, extract_text,
  screenshot) para abas autorizadas.
- Tools MCP espelham `src/core/tools.js` (9 de userscript + 6 de pagina) + listar
  abas autorizadas; agente externo substitui o loop/provider da sidebar.

Seguranca/escopo:
- Opt-in explicito; bind apenas localhost; token/pareamento revogavel; autorizacao
  por aba (grant de abas) e por tool; modo read-only por padrao.
- Acoes de alto risco (execute_script, click, type submit, mutacoes de userscript)
  exigem confirmacao no cliente MCP (elicitation) ou liberacao explicita nas
  configuracoes; nunca expor execute_script livre na rede.
- Logs/auditoria das chamadas; desconectar/revogar a qualquer momento.
- v0: tools/list + tools/call sem streaming; chamadas de alto risco recusadas sem
  confirmacao.

Testes/requisitos:
- Unitarios do servidor/JSON-RPC + harness CDP atual; teste real com agente MCP
  (criar/editar userscript e usar tools de pagina).
- Node >= 22/24 para o servidor (fora da extensao); configuracao do cliente MCP
  apontando para o comando stdio.
- Decisoes em aberto: transporte (WebSocket vs HTTP/SSE vs native messaging), SDK
  vs JSON-RPC minimo, escopo read-only vs completo, UI de pareamento/abas autorizadas.

## Fase 8 - Automacoes estilo Puppeteer (fluxos programaveis e exportacao)

Objetivo: permitir "criar um Puppeteer" no contexto do SideAgent: montar, gravar,
executar e depurar automacoes de navegador programaveis (fluxos de passos) pelo
agente/UI, com opcao de exportar/executar como script Puppeteer/Playwright externo.
Duas rotas compativeis:
- **Runner interno (extensao)**: fluxos declarativos executados pelo background/content
  script nas abas (sem Node/bundler), reaproveitando as tools de pagina e o modo de
  selecao de elementos (Fase 6) para gerar seletores.
- **Exportacao/local runner (opcional)**: exportar o fluxo como script
  Puppeteer/Playwright (Node) e/ou executar em sidecar local (`automation/` fora do
  pacote da extensao, como a ideia do MCP na Fase 4), util para headless/isolado e
  para rodar sem a sidebar aberta; dependencia Node fica fora da extensao.

Modelo de fluxo proposto:
- Passos tipados: `goto`, `waitFor`, `click`, `type`, `select`, `extract`,
  `evaluate`/`script`, `screenshot`, `assert`, `sleep`, `loop`/`foreach` simples,
  `if`/branch futuro; variaveis/parametros de entrada e resultados; timeouts/retry
  por passo; tratamento de erro (`stop`/`continue`).
- Gravacao assistida (opcional): iniciar gravacao, usuario interage/seleciona
  elementos (Fase 6), extensao registra passos com selector estavel e permite editar;
  agente pode criar/editar fluxos por conversa (tools `get_flows`, `get_flow`,
  `create_flow`, `update_flow`, `delete_flow`, `run_flow` + `get_flow_logs`).
- Armazenamento: fluxos em `chrome.storage.local` (schema proprio, id estavel,
  versao, enabled, parametros, escopo de dominio permitido), logs/artefatos recentes
  por execucao; UI em aba/painel "Automacoes" (lista, editor/JSON, testar passos,
  executar, cancelar, historico).
- Execucao: background orquestra passos via content script/scripting; aba alvo
  criada/reutilizada com timeout, limpeza e limite de passos; estado/cancelamento
  (AbortController/flag); resultado por passo; screenshots/artefatos opcionais;
  `execute_script`/avaliacao de pagina seguem a politica de confirmacao de alto risco
  (para execucao nao supervisionada ver Fase 9).
- Exportacao: botao "Exportar Puppeteer/Playwright" gera script Node com passos
  equivalentes, selectors/variaveis documentados; sidecar local opcional (Node >= 22)
  com dependencia Puppeteer/Playwright declarada no subprojeto, falando com a extensao
  por localhost/token (mesmo modelo de seguranca da Fase 4) ou executando o arquivo
  exportado diretamente pelo usuario.
- Seguranca: fluxos sao codigo/acoes arbitrarias na pagina (mesma classe de risco de
  userscript/execute_script); confirmar criacao/edicao/execucao manual; escopo de URLs
  permitido por fluxo; sem credenciais embutidas; logs redigidos; limites de passos,
  tempo e tamanho; confirmacoes/opt-in para acoes destrutivas.
- Testes: unitarios do modelo/validador de passos, exportador Puppeteer/Playwright
  (snapshot textual), parser de seletores/variaveis; harness CDP gravando/exercitando
  fluxo real (goto/click/type/extract/assert/screenshot), loop/erro/timeout/cancelar,
  exportacao gerada e sidecar mockado; teste manual com script exportado rodando no
  Chromium/Node.
- Fora do escopo v1: IDE visual completa, branching complexo/paralelismo, gravacao de
  requisicoes de rede/DOM mutations como eventos, emulacao de dispositivo, mobile.

## Fase 9 - Agendamento de tarefas (schedules/cron)

Objetivo: permitir agendar tarefas para rodar automaticamente em horarios/intervalos
definidos, sem a sidebar aberta: executar automacoes/fluxos (Fase 8), userscripts
(Fase 2) ou pedidos ao agente/provider (Fase 7), com historico e notificacao de
resultado.

Tipos de tarefa propostos:
- **Fluxo de automacao** (Fase 8) em URL/aba alvo;
- **Userscript(s)**: abrir URL(s) e garantir/executar scripts habilitados;
- **Prompt ao agente**: executar um prompt com provider/modelo configurado (runner
  de agente no background com as tools permitidas), guardando resposta/logs;
- **Script/JavaScript**: executar codigo JS em URL alvo (equivalente a
  `execute_script`), com opt-in explicito;
- **Webhook/HTTP** (opcional/pos-v1) para integrar com automacoes externas.

Comportamento:
- Agendamento por `chrome.alarms`: intervalo (minutos/horas/dias), diario em horario
  local, dias da semana, one-shot; timezone local do navegador; calculo puro de
  proxima execucao (testavel, incluindo DST/virada de dia); limites minimos do Chrome.
- Persistencia em `chrome.storage.local` (`schedule` id estavel, tipo, config, enabled,
  nextRun, ultimo resultado, criado/atualizado); `chrome.alarms` recria/limpa ao
  reconciliar inicio/restart/update da extensao (SW MV3 e efemero; alarm acorda o SW).
- Execucao no background: criar/reutilizar aba com timeout, rodar tarefa, capturar
  logs/resultado, notificar sucesso/erro (`chrome.notifications`), salvar historico
  recente (limite N, limpeza); lock por tarefa (nao sobrepor execucoes); pular/adiar
  se navegador/aba nao estiver disponivel; retry/backoff configuravel; botao "Executar
  agora" e "Proximo horario".
- UI: aba/painel "Tarefas" (lista com enabled, descricao, tipo, proxima execucao,
  ultimo resultado/status, editar/duplicar/remover/executar agora/historico de logs);
  criacao guiada por tipo (selecionar fluxo/userscript/URL/prompt/provider/modelo/
  timeouts/escopo); pausar/desativar todas.
- Agente: tools opcionais para listar/criar/editar/remover/rodar agendamentos
  (`get_schedules`, `create_schedule`, `update_schedule`, `delete_schedule`,
  `run_schedule_now`, `get_schedule_logs`), sempre com confirmacao de alto risco na
  criacao/edicao/execucao e aviso de que rodarao sem supervisao.
- Seguranca/privacidade: agendamento roda sem usuario presente -> criacao exige
  confirmacao explicita e resumo claro (URLs/acoes/grants/prompt/provider); escopo de
  dominios permitido; acoes de alto risco (execute_script/click/type submit/script JS)
  exigem opt-in no agendamento (nunca liberar por padrao); sem chaves/segredos em
  prompts/logs; limite de concorrencia/tempo/execucoes; notificar e registrar falhas;
  possibilidade de desligar tudo (kill switch) e pausar agendamentos; navegador
  precisa estar aberto (ver limitacao abaixo).
- Limitacao conhecida: extensao Chrome nao roda com o navegador fechado; para rodar
  em horarios sem o navegador aberto usar sidecar local/OS scheduler (opcional,
  integrado ao exporter/runner da Fase 8) ou compute externo; documentar claramente.
- Testes: unitarios do calculo de proxima execucao (intervalo/diario/semanal/one-shot/
  DST/virada), validacao de config e reconciliacao de alarms; harness CDP com
  intervalo curto (1 min) e "executar agora" para fluxo/userscript/prompt com
  provider fake, concorrencia/cancelamento, falha/timeout/notificacao, restart/update
  da extensao e persistencia; teste manual com alarm diario e navegador reiniciado.
- Fora do escopo v1: rodar com navegador fechado sem sidecar, cron cloud,
  distribuicao entre maquinas, dependencias entre tarefas/pipelines (pos-v1), UI de
  calendario completa.

## Fase 7b - Streaming SSE de respostas (proposta pos-v1)

Objetivo: renderizar respostas do modelo incrementalmente no chat usando Server-Sent Events
(SSE), reduzindo a latencia percebida e permitindo interromper a geracao no meio.

Estado: nao iniciada. A Fase 7 foi entregue sem streaming (resposta unica), com o contrato
`provider.chat(messages, model, options)` preparado para extensao.

Escopo proposto:
- Suporte opcional a streaming no contrato de provider (callback/iterador de deltas) e
  capability `streaming` por provider/modelo.
- Adapters: OpenAI-compatible (`stream:true`, chunks de `delta.content` e `tool_calls`),
  Anthropic (eventos de message/content_block/tool_use), Gemini
  (`streamGenerateContent`/SSE) e Ollama (`stream:true`); Basalt conforme suporte do servidor.
- Loop do agente monta texto incremental e argumentos de tool call fragmentados; UI atualiza
  a mensagem em andamento e o botao Parar usa AbortController para cancelar a requisicao.
- Fallback automatico para requisicao unica (`stream:false`) quando provider/endpoint nao
  suportar streaming ou retornar erro; tool calling nao pode quebrar por causa do stream.
- Testes com SSE mockado por provider, tool calls fragmentados, abort, fallback e regressao
  do modo sem streaming.

Fora do escopo: WebSocket, streaming de resultados de tools e cancelamento colaborativo.

## Status e proximos passos

- Fase 4 (opcional): servidor MCP local para agentes externos - ver secao propria acima;
  nao iniciada.
- Fase 7b (proposta pos-v1): streaming SSE de respostas (texto incremental, tool_calls
  fragmentados, Parar/abort no meio da geracao e fallback `stream:false` para providers/
  endpoints sem suporte). Nao iniciada; a Fase 7 foi entregue com resposta unica.
- Fase 8 (feature pedida pelo usuario): automacoes estilo Puppeteer (fluxos
  programaveis/gravaveis, execucao interna + exportacao/runner Puppeteer/Playwright
  opcional, tools do agente, logs) - ver secao propria acima; nao iniciada.
- Fase 9 (feature pedida pelo usuario): agendamento de tarefas (alarms/cron local para
  fluxos, userscripts, prompts ao agente e scripts JS, com UI/historico/notificacoes,
  confirmacao/opt-in e limitacao de navegador fechado) - ver secao propria acima; nao
  iniciada.
