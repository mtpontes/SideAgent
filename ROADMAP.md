# ROADMAP - SideAgent como Tampermonkey com agente de IA

Meta: transformar o SideAgent num "Tampermonkey assistido por IA" - um gerenciador de
userscripts MV3 que executa scripts compativeis com Tampermonkey/Violentmonkey
(instalaveis do GreasyFork e afins) e cujo agente da sidebar consegue criar, editar e
depurar esses scripts por conversacao, em vez de o usuario codar na mao.

Este arquivo lista apenas o que ainda falta implementar: Fases 4, 7b, 8, 9, 13, 14 e 16.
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
- **Fase 13 - UX do chat**: quick actions, tokens/custo por turno e trilha de atividade
  do agente (pensamento + tool calls/resultados colapsiveis, ocultos por padrao).
  Status: nao iniciada.
- **Fase 14 - Capacidades avancadas do agente**: navegacao multi-abas, cache de tool
  results e `undo_last_action`. Status: nao iniciada.
- **Fase 16 - Seguranca**: validacao de `execute_script` (modo seguro) e rate limiting
  com backoff para providers de nuvem. Status: nao iniciada.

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

## Fase 13 - UX do chat (quick actions, custo por turno e trilha de atividade)

Objetivo: reduzir friccao no uso diario e dar visibilidade ao que o agente fez durante o
turno, sem poluir o chat.

### 13.1 Quick actions

- Botoes de acoes rapidas acima do composer que pre-preenchem o input (nao executam
  direto): "Resumir pagina", "Extrair links", "Tirar screenshot", etc.
- Acoes fixas + derivadas das skills habilitadas (skill vira quick action quando marcado
  como `quickAction: true` no frontmatter, sem novo conceito de UI).
- Implementacao: modulo novo em `src/sidebar/` sem framework, seguindo `components.css`;
  estado persistido em `chrome.storage.local` (ordem/visibilidade das quick actions).

### 13.2 Tokens/custo por turno

- Extender os stats que ja saem do `onContextBudget`/`buildContextBudget` para mostrar,
  por turno: tokens de entrada (estimados), tokens de saida (quando o provider retornar
  `usage`; sem estimativa quando ausente) e custo estimado por provider de nuvem.
- Tabela de precos como dado puro em `src/core/` (mapa provider/modelo -> preco por
  1M tokens, editavel/atualizavel, sem dependencia de API externa); providers locais
  mostram 0/NAO.
- Exibicao: linha compacta no rodape da resposta do assistant (ou no `#context-meter`
  quando a flag de contexto estiver ligada); nada de modal.

### 13.3 Trilha de atividade do agente (pensamento + tool calls)

- Problema atual: o chat mostra apenas a resposta final e uma linha `> tool(args)` por
  tool call; o restante do loop (pensamento do modelo, tool calls, resultados truncados,
  iterações, retry de contexto) e invisivel. Modelos com `thinking`/`reasoning` tem o
  conteudo descartado em `src/core/anthropic.js` (blocos de thinking ignorados).
- Proposta: colapsar a atividade do turno em um card "ATIVIDADE DO AGENTE" (estilo
  chain-of-thought colapsavel de outras UIs), OCULTO por padrao, com expansao sob
  demanda (toggle por turno e/ou preferencia global persistida).
- Conteudo do card, por iteracao do loop:
  - Pensamento do modelo quando existir (blocos `thinking` preservados em vez de
    descartados; texto de reasoning quando o provider expor), com aviso de que e
    Conteudo do modelo, nao instrucao;
  - Cada tool call com nome, args resumidos e STATUS (pendente/confirmada/bloqueada/
    erro) + resultado resumido (primeiros N chars ou resumo por tool, ex.:
    "extract_table: 42 linhas x 5 cols");
  - Iteracao atual e retry de contexto quando ocorrer;
  - Erros de provider com codigo tipado (`provider-errors.js`).
- Contratos: `agent.js` ganha hooks ja existentes (`onToolCall`, `onStatus`) mas
  precisa de um hook de resultado por tool (ex.: `onToolResult`) e de preserve dos
  blocos de thinking na conversao Anthropic; nada disso entra no historico enviado ao
  provider nem no chat salvo (apenas render), mantendo `sanitizeHistory` intacto.
- UI: novo bloco colapsavel em `ui.js`/CSS (`components.css`); persistencia opcional
  apenas da preferencia de expandido/recolhido, nao dos conteudos.
- Testes: unitario do parser/conversao preservando thinking (core), hook de resultado
  no loop (`tests/agent.test.js`) e regressao de que o historico enviado/limpo nao muda.

## Fase 14 - Capacidades avancadas do agente

Objetivo: dar ao agente visao e controle de mais de uma aba e capacidades de seguranca
sobre as proprias acoes.

### 14.1 Navegacao multi-abas

- Tools novas: `list_tabs` (abas com id, titulo, url, ativo), `open_tab(url)` (cria/reusa
  aba, opcionalmente ativa) e `switch_context(tabId?)` (muda a aba de contexto do agente
  para a aba informada ou volta para a aba de contexto atual da sidebar).
- O contexto de pagina (`currentTabId` em `main.js`) passa a poder apontar para outra
  aba; o indicador de pagina no header passa a mostrar qual aba e o contexto.
- `sendToPage`/injecao ja funcionam por `tabId`; o trabalho e roteamento/estado na
  sidebar + definicoes em `src/core/tools.js` + regras no `SYSTEM_PROMPT` (confirmacao
  para `open_tab`? decidir: leitura livre, `open_tab` automaticas, sem risco de pagina).
- Testes: unidade do roteador (`tool-router.js`) e manual no Chrome (multi-abas real).

### 14.2 Cache de tool results (evitar re-chamada identica)

- Quando o agente chama `get_page_context` (ou outra tool de leitura) com os mesmos
  argumentos e a pagina nao mudou desde a ultima chamada, reusar o resultado anterior em
  vez de re-executar (economiza tokens/iteracao e evita loop de exploracao).
- Assinatura por tool+args; invalidacao por navegacao/recarga de aba (eventos ja
  existentes em `tabs.onUpdated`) e por acao que muta a pagina (`click`, `type`,
  `execute_script`, `select_option`, `press_key`, userscript).
- Implementacao: cache simples em memoria na sidebar (por aba+assinatura, TTL curto),
  sem persistencia; resposta do cache marcada no resultado para o modelo saber.
- Testes: unidade da logica de assinatura/invalidacao (core puro) + integracao no loop.

### 14.3 `undo_last_action`

- Tool nova que reverte a ultima acao de mutacao do agente na aba de contexto
  (ex.: reverter `type` anterior, desfazer mutacoes de DOM via snapshot/registro).
- Escopo v1 (minimo viavel): reverter as ultimas N acoes de `type`/`click`/`select_option`
  guardando estado anterior quando possivel (valor de campo, selecao) e, para mutacoes
  genericas de `execute_script`, um snapshot do `outerHTML` do elemento/alvo afetado
  (limite de tamanho, ex.: 200k chars) taken antes da mutacao; sem snapshot generico do
  DOM inteiro (pesado).
- Confirmacao: `undo_last_action` automaticas (reverter e menos arriscado que mutar,
  mas decidir com o usuario; defaults conservadores).
- Testes: unidade do registro/snapshot (core puro) + manual no Chrome.

## Fase 16 - Seguranca

### 16.1 Validacao de `execute_script` (modo seguro)

- Opcao por turno/global "modo seguro" que valida o codigo de `execute_script` antes de
  executar: bloquear/rejeitar (ou pedir confirmacao) acessos a `chrome.*`, `fetch`/XHR
  para dominios externos, `document.cookie`, `localStorage`/`sessionStorage` e
  injecao de scripts externos.
- Implementacao: parser/validador minimo em modulo puro (`src/core/`) que inspeciona o
  AST ou texto do codigo (regex/estatico simples, sem deps); modo "safe" na sidebar
  aplica a validacao e exige confirmacao quando o codigo toca superficies sensiveis.
- Aviso claro quando bloquear (motivo explicito), sem quebrar o fluxo existente.
- Testes: unidade do validador (casos positivos/negativos) + manual no Chrome.

### 16.2 Rate limiting com backoff para providers de nuvem

- Problema: `src/providers/http.js` so faz retry de 429/5xx em GET (listagem de modelos).
  Um turno longo de tool calls dispara 10-20 POSTs rapidos ao provider e pode estourar
  o rate limit (429), falhando o turno inteiro. Impacto so em providers de nuvem
  (OpenAI, Anthropic, Gemini); locais (Ollama/Basalt) nao tem limite.
- Proposta:
  1. Retry com backoff exponencial no POST `/chat` quando vier 429 (esperar ~1s, 2s, 4s,
     teto de tentativas; respeitar `Retry-After` quando o provider enviar);
  2. Contador local de requisicoes/tokens por minuto por provider (janela deslizante em
     memoria); quando perto do limite configurado, enfileira as chamadas em vez de
     estourar (fila simples por provider, sem deps);
  3. Exibir cota/requisicoes restantes na UI quando o provider expuser headers de rate
     limit (ex.: Anthropic `anthropic-ratelimit-*`); sem header, nada de UI.
- Limites configuraveis por provider em `providers:config` (defaults conservadores por
  kind de provider); locais ignoram o rate limiting.
- Testes: unidade do backoff/fila (mock de fetch, `tests/providers.test.js`) + manual
  com servidor mock.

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
  fluxos, userscript, prompts ao agente e scripts JS, com UI/historico/notificacoes,
  confirmacao/opt-in e limitacao de navegador fechado) - ver secao propria acima; nao
  iniciada.
- Fase 13: UX do chat (quick actions, tokens/custo por turno e trilha de atividade do
  agente com pensamento/tool calls colapsiveis) - ver secao propria acima; nao iniciada.
- Fase 14: capacidades avancadas do agente (multi-abas, cache de tool results,
  `undo_last_action`) - ver secao propria acima; nao iniciada.
- Fase 16: seguranca (modo seguro de `execute_script`, rate limiting com backoff) - ver
  secao propria acima; nao iniciada.
