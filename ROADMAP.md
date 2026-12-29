# ROADMAP - SideAgent como Tampermonkey com agente de IA

Meta: transformar o SideAgent num "Tampermonkey assistido por IA" - um gerenciador de
userscripts MV3 que executa scripts compativeis com Tampermonkey/Violentmonkey
(instalaveis do GreasyFork e afins) e cujo agente da sidebar consegue criar, editar e
depurar esses scripts por conversacao, em vez de o usuario codar na mao.

Este arquivo lista apenas o que ainda falta implementar: Fases 4, 6, 7, 8 e 9.
O historico das fases ja concluidas (0, 1, 2, 3, 5, 10, 11 e 12), descoberta, fontes e
decisoes de produto fica em `.artifacts/ROADMAP-IMPLEMENTED.md` (nao versionado). A definicao de
arquitetura vigente esta em `ARCHITECTURE.md`.

## Sumario das fases pendentes

- **Fase 4 - Servidor MCP local (opcional)**: expor o SideAgent como servidor MCP para
  agentes externos na maquina, via sidecar local com pareamento e autorizacao por aba.
  Status: nao iniciada.
- **Fase 6 - Modo de selecao de elementos**: inspetor na pagina com selecao multipla
  enumerada e visivel ao agente (`get_page_context`, acoes por "elemento N").
  Status: nao iniciada.
- **Fase 7 - Provedores externos e locais**: OpenAI, Anthropic, Gemini e
  OpenAI-compatible, com forte suporte local-first (presets LM Studio/vLLM/llama.cpp/
  LocalAI/Jan etc.), configuracao/credenciais e streaming. Status: nao iniciada.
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

## Fase 6 - Modo de selecao de elementos (inspector na pagina)

Objetivo: permitir ao usuario ativar na extensao um modo de selecao de elementos
inspirado no inspetor do DevTools, selecionando um ou mais elementos da pagina para
que a extensao e o agente da sidebar vejam exatamente o que foi escolhido. Cada
selecao recebe um numero estavel (1, 2, 3...) para o usuario referenciar na conversa
(ex.: "mude a cor do elemento 2", "clique no elemento 1").

Comportamento proposto:
- Toggle "Selecionar elementos" na sidebar (Chat) ativa o modo na aba atual via content
  script; overlay proprio com `pointer-events: none` e destaque no hover + tooltip
  (tag#id.classes) similar ao DevTools; clique captura o elemento em vez de acionar a
  pagina (listeners em fase de captura, preventDefault/stopPropagation); Esc encerra o
  modo; status/botao indicam modo ativo.
- Multi-selecao enumerada: cada clique adiciona um elemento na ordem (1..N); elemento
  ja selecionado nao duplica; badge/numero exibido sobre o elemento na pagina e lista
  numerada na sidebar; remover selecao individual e limpar todas; hover na lista pode
  destacar o elemento correspondente; limite configuravel (ex.: 50) e estado por aba
  (limpo ao navegar/fechar a aba ou manualmente).
- Captura por elemento: numero, ref, selector CSS unico (evoluir o `buildSelector` do
  content script), tag, id, classes, texto visivel truncado (sem valor de campos
  password/input sensivel), role/aria-label/placeholder/href/name, atributos
  relevantes e rect/visibilidade; posicao atualizada ao rolar/redimensionar.
- Extensao/agente: selecoes vivem no content script/estado da sidebar por aba e sao
  sincronizadas com a sidebar/background; `get_page_context` inclui
  `selectedElements` numerados (ou tool dedicada `get_selected_elements`, decidir na
  implementacao); o chat/agente recebe as selecoes rotuladas como dados nao-confiaveis
  (mesmo rotulo anti-injection atual) e o SYSTEM_PROMPT explica que "elemento N"
  refere-se a lista; acoes do agente (`execute_script`/`click`/`type`) podem usar o
  selector capturado.
- Isolamento/seguranca: overlay proprio fora do DOM semantico da pagina (shadow DOM ou
  id reservado ignorado pelo picker); nunca capturar valores de campos password;
  limitar texto/quantidade de selecoes; funciona em paginas http/https com injecao
  permitida; iframes/shadow DOM tratados como extensao posterior (v1 top frame,
  documentar).
- Arquitetura/UI: content script continua classico e autocontido (novas actions como
  `start_element_pick`/`stop_element_pick`/`get_selected_elements`/
  `clear_selected_elements` ou protocolo dedicado no mesmo listener); sidebar ganha
  toggle + lista de selecoes na aba Chat; estado mantido no content script e
  sincronizado por mensagem; CSS da sidebar para toggle/lista/badges; sem build e sem
  dependencias.
- Testes: unitarios para numeracao/formatacao/selector puro extraido se aplicavel;
  harness CDP selecionando elementos reais por coordenadas (1, 2, 3), hover/Esc,
  remocao/limpeza, navegacao limpando estado, password nao exposto, contexto do agente
  com `selectedElements`; teste manual visual (destaque/badges/lista).
- Fora do escopo v1: inspecao de variaveis JS do elemento, edicao direta pelo
  inspector, selecao em iframes cross-origin e anotacoes persistentes entre sessoes.

## Fase 7 - Integracao com provedores externos e forte suporte a integracoes locais

Objetivo: permitir usar a sidebar/agente com provedores de LLM hospedados (nuvem) e
outros endpoints compativeis, com **forte prioridade para integracoes locais** (alem
dos atuais Ollama e Basalt), mantendo o contrato de provider do `ARCHITECTURE.md` e o
resto da extensao sem depender de um provider especifico.

Suporte local robusto (prioritario):
- Presets locais prontos: Ollama nativo (`localhost:11434`), Basalt
  (`127.0.0.1:8090`), LM Studio (`localhost:1234`), vLLM (`localhost:8000`),
  llama.cpp server (`localhost:8080`), LocalAI (`localhost:8080`), Jan
  (`localhost:1337`), text-generation-webui (`localhost:5000`), KoboldCpp
  (`localhost:5001`), alem de host/porta custom (inclusive `127.0.0.1`, `[::1]` e
  maquinas na LAN).
- Descoberta/health local: detectar/consultar provedores locais com timeout curto,
  mostrar online/offline por provider, listar modelos automaticamente
  (`GET /v1/models`, `/api/tags`), nao exigir API key para loopback (key opcional
  quando o servidor local pedir), permitir http em localhost/LAN privada com aviso
  para baseURL remota.
- OpenAI-compatible local: seletor de preset + baseURL custom + headers extras;
  adaptacao a servidores que nao suportam tools/streaming ou usam variacoes do
  formato (capability detection + fallback: modo sem tools/chat simples quando o
  servidor nao aceitar; endpoint `/v1/chat/completions` e `/v1/models`).
- Experiencia local-first: Ollama/Basalt/endpoints locais sao default quando
  disponiveis; provider de nuvem so e usado se selecionado/configurado; estado dos
  servidores locais visivel sem bloquear a sidebar; ultimo provider/modelo local
  lembrado.
- Ollama nativo continua suportando tools; desejavel avaliar gestao basica de
  modelos locais na UI (listar/baixar/remover via API do Ollama) e diagnostico de
  CORS (`OLLAMA_ORIGINS`) com mensagem clara.
- Testes: servidores HTTP locais mockados (loopback/LAN, sem auth, com auth
  opcional, health/models/chat/tools/streaming/erros), descoberta/offline,
  regressao Ollama/Basalt e teste manual com servidores locais reais.

Provedores propostos:
- **OpenAI**: API oficial (`api.openai.com`), Chat Completions com tools (formato
  interno atual) e endpoint `/v1/models`; prever suporte a Responses API se fizer
  sentido na epoca (tool calls/streaming tem formatos diferentes).
- **Anthropic**: API oficial (`api.anthropic.com`, `/v1/messages`, modelo e tool_use
  via `src/core/anthropic.js` ja existente; `/v1/models`), headers `x-api-key` +
  `anthropic-version`.
- **Google Gemini**: Generative Language API (`generativelanguage.googleapis.com`),
  `generateContent`/`streamGenerateContent` com function declarations e traducao de
  tool calls para o formato interno; chave via header `x-goog-api-key` (nao na URL).
- **OpenAI-compatible generico**: um adapter configuravel com `baseURL` + API key +
  headers opcionais, cobrindo presets/uso real: OpenRouter, Groq, Together, DeepSeek,
  Mistral, xAI, LM Studio, vLLM, llama.cpp server, LocalAI e afins; lista de modelos
  com fallback para modelo digitado manualmente/lista do preset.
- **Azure OpenAI** (opcional, se o adapter OpenAI-compatible nao cobrir): endpoint por
  deployment, `api-version`, header `api-key`.
- **Manter locais**: Ollama (API nativa) e Basalt continuam como estao; o registry
  passa a incluir todos com a mesma interface e permite escolher o default.

Configuracao e credenciais:
- Tela/configuracao de provedores na sidebar (aba/modal proprio ou secao dentro de
  Chat/Scripts; decidir na implementacao): selecionar provider, API key (input
  password), baseURL custom, headers extras quando suportado, modelo padrao,
  testar conexao/health, listar/atualizar modelos, salvar/limpar configuracao.
- API keys persistidas em `chrome.storage.local` (ou `storage.session` quando o
  usuario optar por nao salvar), nunca no `chatHistory`, nunca enviadas a pagina/
  content script/LLM/log; mascaradas na UI; aviso de armazenamento local em texto
  claro do Chrome; opcao de remover chave.
- Host permissions: `<all_urls>` atual ja cobre os endpoints; validar baseURL custom
  apenas http(s) (preferir https, permitir localhost/http local) e nunca montar URL
  com credenciais; documentar que provedores externos recebem o contexto da pagina
  como qualquer provider atual (dados nao-confiaveis/anti-injection continuam).

Arquitetura/contrato:
- `src/providers/` ganha adapters para cada provider, registry com metadados
  (label, id, capabilities: tools, streaming, vision?, maxContext?, configSchema)
  e configuracao persistida por provider; `getProvider(id)` continua fonte unica,
  sem `if/else` de provider no loop/UI.
- Adapter implementa `listModels()` e `chat(messages, model, options?)` retornando
  o mesmo `{ role:'assistant', content, tool_calls? }`; helper comum para HTTP
  (timeout, abort, erro com status/body resumido, retry/backoff para 429/5xx
  quando seguro), traducao de tools/resultados e streaming SSE opcional.
- Erros claros para 401/403 (chave invalida), 404/modelo inexistente, 429/limite,
  timeout/falha de rede, sem derrubar a sidebar.
- Ajustes na UI da sidebar: provider/model dropdowns continuam; configuracao
  especifica do provider (key/baseURL) aparece quando aplicavel; estado de
  conexao/erro por provider; chave nunca aparece em log/console/erro.

Itens desejaveis/avaliar junto:
- Streaming de respostas (SSE) com botao Parar integrado ao AbortController;
  fallback para resposta unica quando o provider nao suportar.
- Suporte a imagem no `screenshot` para provedores multimodais (hoje o tool result
  e textual); depende de capability/vision do modelo.
- Contagem/estimativa de tokens e aviso de contexto quando suportado.
- Presets de modelos e defaults por provider; retomar ultimo provider/modelo usado.
- Testes de contrato dos adapters com `fetch` mockado (texto, tool calls, erros
  HTTP, resposta malformada, SSE, abort) e fixtures por provider; harness CDP/manual
  com chaves reais opcionais (skip sem key); regressao Ollama/Basalt.
- Seguranca: chaves fora do historico/contexto do LLM; nunca logar headers; validar
  que `baseURL` custom nao aponta para esquema invalido; manter mitigacoes atuais.

Fora de escopo inicial:
- Login OAuth/assinatura ChatGPT/Claude (usar API keys oficiais), AWS Bedrock/Vertex
  (assinatura/Auth complexa; possivel pos-roadmap), billing/gestao de custos,
  sincronizacao de chaves entre dispositivos.
- Decisoes em aberto: configuracao em modal vs aba dedicada; streaming na v1 ou
  depois; OpenAI Responses API vs Chat Completions; Azure/Bedrock na v1; quais
  provedores OpenAI-compatible entram como presets prontos.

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

## Status e proximos passos

- Fase 4 (opcional): servidor MCP local para agentes externos - ver secao propria acima;
  nao iniciada.
- Fase 6 (feature pedida pelo usuario): modo de selecao de elementos/inspector com
  selecao multipla enumerada e visivel ao agente - ver secao propria acima; nao
  iniciada.
- Fase 7 (feature pedida pelo usuario): integracao com provedores externos (OpenAI,
  Anthropic, Gemini, OpenAI-compatible; configuracao de API keys/baseURL/modelos,
  streaming/erros/seguranca), com forte suporte a integracoes locais (presets
  Ollama/Basalt/LM Studio/vLLM/llama.cpp/LocalAI/Jan etc., descoberta/health local,
  local-first) - ver secao propria acima; nao iniciada.
- Fase 8 (feature pedida pelo usuario): automacoes estilo Puppeteer (fluxos
  programaveis/gravaveis, execucao interna + exportacao/runner Puppeteer/Playwright
  opcional, tools do agente, logs) - ver secao propria acima; nao iniciada.
- Fase 9 (feature pedida pelo usuario): agendamento de tarefas (alarms/cron local para
  fluxos, userscripts, prompts ao agente e scripts JS, com UI/historico/notificacoes,
  confirmacao/opt-in e limitacao de navegador fechado) - ver secao propria acima; nao
  iniciada.
