# ROADMAP - SideAgent como Tampermonkey com agente de IA

Meta: transformar o SideAgent num "Tampermonkey assistido por IA" - um gerenciador de
userscripts MV3 que executa scripts compativeis com Tampermonkey/Violentmonkey
(instalaveis do GreasyFork e afins) e cujo agente da sidebar consegue criar, editar e
depurar esses scripts por conversacao, em vez de o usuario codar na mao.

Este arquivo lista apenas o que ainda falta implementar: Fases 4, 6, 7, 8, 9, 10, 11 e 12.
O historico das fases ja concluidas (0, 1, 2, 3 e 5), descoberta, fontes e decisoes de
produto fica em `.artifacts/ROADMAP-IMPLEMENTED.md` (nao versionado). A definicao de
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
- **Fase 10 - Skills do agente**: pacotes `SKILL.md` com instrucoes/arquivos de
  referencia carregados sob demanda, com UI de importacao/edicao e limites de contexto.
  Status: nao iniciada.
- **Fase 11 - Cliente MCP**: consumir servidores MCP HTTP/SSE e stdio (via sidecar)
  como tools/resources/prompts dinamicos no loop do agente. Status: nao iniciada.
- **Fase 12 - Multiplos chats e historico**: threads nomeadas com criar/trocar/renomear/
  excluir/buscar, migracao do `chatHistory` flat e sincronizacao entre sidebars. Shell
  de navegacao lateral (Chat/Scripts/Config) pronto; Status: nao iniciada.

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

## Fase 10 - Suporte a skills no agente do browser

Objetivo: permitir que o agente da sidebar use "skills" (pacotes reutilizaveis de
instrucoes/playbooks) sob demanda, no estilo Claude Code/OpenCode: cada skill tem
nome, descricao e um corpo markdown com instrucoes, checklists, templates e arquivos
de referencia; o agente so carrega o conteudo completo quando a tarefa casar com a
descricao, economizando contexto e permitindo ensinar fluxos recorrentes ao agente
(ex.: preencher formularios, extrair tabelas, auditar acessibilidade, depurar
userscript, revisar pagina).

Formato e armazenamento:
- Skill = pasta/pacote com `SKILL.md` (frontmatter simples `name`, `description`,
  opcionais `version`, `author`, `tags`, `allowed-tools`?) + arquivos texteis de
  referencia/templates/exemplos (`references/*.md`, `templates/*`, etc.), sem
  executaveis/segredos; parser de frontmatter puro em `src/core/skills-*.js` (sem
  dependencias; YAML minimo ou chave: valor).
- Armazenamento em `chrome.storage.local` (`skills` registry + conteudo/arquivos por
  id estavel, enabled, origem `builtin`/`user`/`imported`, tamanhos/limites);
  importar por arquivo(s) `.md`/pasta (`webkitdirectory` ou drop), colar markdown ou
  URL (opcional); exportar/remover; editar na UI; skills embutidas de exemplo
  (opcionais) e possibilidade de desativar todas.
- UI: aba/secao "Skills" (ou dentro de Scripts/config) com lista (nome, descricao,
  origem, enabled), visualizar/editar/importar/exportar/remover, criacao manual;
  confirmacao de alto risco para instalar/editar/remover/ativar skill importada;
  indicador de tamanho/limite.

Uso pelo agente:
- Tools (`src/core/tools.js` + roteamento em `userscript-tools`/novo modulo):
  `list_skills` (nome, descricao, tags), `read_skill({ name })` (SKILL.md completo +
  lista de arquivos), `read_skill_file({ name, path })` (arquivo de referencia
  limitado), opcionalmente `create_skill`/`update_skill`/`delete_skill`/
  `toggle_skill` para o agente criar/editar skills por conversa (com confirmacao e
  labels de seguranca).
- Descoberta: SYSTEM_PROMPT explica que skills existem e quando usar `list_skills`/
  `read_skill` (ou indice compacto de nome+descricao injetado no prompt com limite de
  quantidade/tamanho; decidir na implementacao). Conteudo carregado entra como
  instrucoes de apoio (nao como dados da pagina); prioridade de regras: seguranca/
  system prompt > skill > dados nao-confiaveis da pagina; nunca executar codigo/
  scripts de uma skill automaticamente (usar tools existentes com confirmacoes).
- Contexto: limite de chars por leitura (ex.: 12k) e por turno; skills so entram no
  historico quando lidas; cache/evitar reler no mesmo turno; `max_skills`/descricoes
  truncadas quando houver muitas; logs de qual skill foi usada para depuracao.

Seguranca:
- Skill e instrucao confiavel do usuario, mas importada de terceiros e nao revisada:
  avisar no import, mostrar resumo/avisos (tamanho, arquivos, padroes suspeitos de
  prompt injection/instrucoes para exfiltrar/executar), nunca embutir API keys em
  skills/logs; arquivos texteis apenas; confirmacoes para mutacoes; integridade de
  origem/URL quando importada; limites de tamanho/quantidade; nao permitir que skill
  sobrescreva as regras de seguranca do SYSTEM_PROMPT (senhas fora do contexto,
  rotulo anti-injection, confirmacoes de alto risco).
- Skills podem sugerir uso de tools existentes; execucao continua sujeita as regras
  atuais (ex.: execute_script/click confirmam).

Testes/validacao:
- Unitarios: parser de frontmatter/validacao/normalizacao, store/limites, roteamento
  das tools e truncamento de contexto; `agent.test.js` com provider fake chamando
  `list_skills`/`read_skill`/`read_skill_file` e confirmacao nas mutacoes; prompt
  inclui regra de precedencia.
- Harness CDP/manual: importar skill de exemplo, listar na UI, agente real (Basalt/
  Ollama) pede tarefa que casa com a descricao e chama `read_skill`, executa fluxo
  descrito, logs mostram skill usada; editar/remover/desativar; arquivo grande
  truncado; tentativa de prompt injection dentro de skill nao vira comando fora de
  escopo.
- Fora do escopo v1: executar scripts/binarios da skill, marketplace/sincronizacao
  remota, versionamento/dependencias entre skills, subagentes por skill, execucao
  automatica sem decisao do modelo. Decisoes em aberto: UI de importacao (pasta vs
  zip vs URL), indice automatico no prompt vs tool `list_skills`, formato exato do
  frontmatter e se `allowed-tools` restringe tools da skill.

## Fase 11 - Suporte a MCP no agente (cliente MCP)

Objetivo: permitir que o agente do SideAgent consuma servidores MCP (Model Context
Protocol) locais ou remotos, usando as tools/resources/prompts expostos por eles
durante a conversa. Complementa a Fase 4 (que expoe o SideAgent como servidor MCP
para agentes externos): aqui o SideAgent e o cliente.

Transportes e arquitetura:
- **Streamable HTTP / SSE remoto**: JSON-RPC 2.0 sobre HTTP (`POST` + respostas
  SSE/stream quando suportado) direto do background/offscreen; configuracao por
  servidor (URL, headers/auth opcionais, timeout). Validar http(s), token local em
  storage, mascarado em logs, sem credenciais na URL.
- **stdio local via sidecar/bridge**: extensao Chrome nao pode spawnar processos;
  um sidecar Node (`mcp/` fora do pacote da extensao, Node >= 22, opt-in, parecido
  com a Fase 4) gerencia servidores stdio (command/args/env/cwd), fala com a extensao
  por localhost/WebSocket/HTTP + token/pareamento revogavel e approval de execucao.
  Pode ser o mesmo componente/host do servidor MCP da Fase 4 (direcoes opostas;
  decidir unificar ou separar).
- **Conexoes longas no MV3**: SW e efemero; transporte/stream persistente (SSE/
  WebSocket/porta do bridge) deve viver em offscreen document ou no sidecar, com o
  background reenviando/comutando requests e reconectando com backoff; estado de
  servidores (connected/connecting/error) e capabilities persistidos; nao perder
  requests pendentes no sleep do SW; timeout/cancelamento por chamada.
- **Protocolo**: initialize/initialized/negotiated version, `tools/list`,
  `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`,
  `prompts/list`, `prompts/get`, `ping` e notificacoes (`tools/list_changed`,
  `resources/list_changed`, `prompts/list_changed`) quando suportadas; handler de
  JSON-RPC com ids/erros/timeouts; server mock/real para testes.

Configuracao e UI:
- Painel/aba "MCP" (ou secao em configuracoes): lista de servidores (nome, transporte,
  status, tools/resources/prompts, enabled, ultimo erro), adicionar/editar/remover,
  testar conexao, conectar/desconectar, ver tools/resources/prompts descobertos,
  toggles por servidor/tool (habilitar tool individualmente), logs/reconexao.
- Presets comuns (filesystem, fetch, sqlite, browser/playwright/puppeteer, github etc.)
  apenas como sugestao de configuracao; nada empacotado/executado sem o usuario
  instalar/configurar o servidor/sidecar.
- Armazenamento em `chrome.storage.local` (config por id estavel, env/headers/token,
  enabled, timestamps); segredos mascarados, nunca em chatHistory/prompt/logs;
  export/import de config opcional.

Integracao com o agente:
- Tool registry dinamico: MCP tools entram no loop como tools adicionais com nome
  namespaced/estavel (ex.: `mcp__<server>__<tool>`), schema JSON-Schema traduzido
  para OpenAI/Anthropic/Basalt pelos adapters existentes; colisao de nomes truncada/
  desambiguada; lista atualizada quando `tools/list_changed` ou ao reconectar.
- Loop/provider: `provider.chat` passa a receber a lista de tools do turno (built-in
  + MCP habilitadas) em vez de `TOOLS` estatica; `executeTool` roteia tool MCP para o
  gerenciador MCP (com timeout/erros/cancelamento) e resultado formatado/truncado
  como dados nao-confiaveis (tool descriptions e resultados de servidor sao terceiros:
  nao devem conter instrucoes confiaveis nem sobrescrever SYSTEM_PROMPT).
- Confirmacao de alto risco: tools MCP externas sao potenciais acoes arbitrarias
  (arquivos, rede, shell, browser); politica por servidor/tool (`ask` default,
  `allow`/`deny` configuravel; annotations readOnly/destructive do MCP respeitadas
  quando presentes) usando `confirmAction`; nunca auto-aprovar destructive por
  padrao; registrar auditoria (qual tool/servidor/args resumidos/resultado).
- Resources/prompts (opcional/por fases): agente pode listar/ler MCP resources como
  contexto sob demanda (com limites/truncamento/rotulo de dados externos) e usar
  prompts MCP como templates; sampling/elicitation/roots do MCP e OAuth remoto ficam
  fora da v1 inicial (API key/header no lado do cliente; avaliar depois).

Seguranca:
- Servidores MCP sao terceiros: instalacao/config habilitada exige acao/consentimento
  explicito; exibir comandos/URLs/capabilities; nao executar stdio sem sidecar
  pareado; token localhost revogavel; somente localhost bind por padrao.
- Chaves/headers/env sensiveis fora do contexto do LLM; redigir logs; limites de
  payload/resultado; anti prompt injection para tool outputs/resources (mesmo rotulo
  de dados nao-confiaveis); lock/concorrencia e kill de requests; limitar servidores/
  tools e tamanho de schema.

Testes/validacao:
- Unitarios: JSON-RPC framing/ids/erros/timeouts, negociacao/capabilities, name
  mangling/schema translation por provider, politica de confirmacao, redacao de
  segredos; mock MCP server HTTP/SSE e mock bridge stdio.
- Harness CDP: configurar servidor MCP mock HTTP/SSE (e stdio via bridge se aplicavel),
  listar tools/resources, provider fake chamando tool MCP com confirmacao/negacao,
  erro/timeout/cancelar, notificacao list_changed, reconexao apos sleep/restart do SW,
  UI MCP e status; teste manual com um servidor MCP real (ex.: filesystem/fetch/
  playwright) e provider local/remoto.
- Relacao com fases: Fase 4 (SideAgent como servidor MCP) e Fase 11 (SideAgent como
  cliente MCP) podem compartilhar o sidecar/pareamento localhost; Fase 7 providers
  passa a receber tools dinamicas; Fase 3 tools continuam funcionando sem MCP.
- Fora do escopo v1: marketplace/registry de servidores, OAuth remoto completo,
  sampling/elicitation/roots, execucao automatica sem confirmacao, sincronizacao
  entre dispositivos. Decisoes em aberto: unificar ou nao sidecar da Fase 4, suporte
  SSE/WebSocket vs HTTP-only na v1, politica default de confirmacao por tool e
  escopo de resources/prompts na primeira entrega.

## Fase 12 - Multiplos chats e historico de conversas

Objetivo: sair do historico unico/flat (`chatHistory`, ultimas 100 mensagens) para
suportar varias conversas nomeadas por chat (threads/sessoes), com lista/historico
navegavel, criacao/troca/renomeacao/exclusao/busca, persistencia por chat e migracao
automatica do historico atual. O agente passa a operar sobre o chat ativo.

Modelo/armazenamento:
- `Chat` = `{ id estavel, title, createdAt, updatedAt, provider?, model?, pinned?,
  archived?, messages: [...] }`; mensagens guardam role/content/tool_calls/
  tool_call_id/timestamps (mesmo formato interno atual); sanitizacao/limite por chat
  (ex.: ultimas N mensagens, configuravel); titulo default gerado da primeira
  mensagem do usuario (truncado) e renomeavel manualmente (opcionalmente gerar
  titulo/resumo por LLM depois).
- Persistencia em `chrome.storage.local` (chaves por chat + indice/ordem
  `chat:index` com metadados leves para listar sem carregar todas as mensagens;
  `unlimitedStorage`/limites de tamanho e limpeza de chats antigos/arquivados);
  `activeChatId` persistido (por perfil; opcionalmente por aba via session/storage);
  escritas serializadas/fila como no store de userscripts para evitar corrida entre
  sidebars de abas diferentes; `chrome.storage.onChanged` para sincronizar lista/chat
  ativo entre paineis.
- Migracao: na primeira abertura apos update, se existir `chatHistory` legado e nao
  houver `chat:index`, criar um chat inicial "Conversa" com as mensagens sanitizadas
  atuais; manter chave legada removida/limpa apos migrar; idempotente e recuperavel
  se falhar no meio; backup/export opcional.

UI (sidebar Chat):
- Botao "Novo chat" e seletor/historico (dropdown/drawer/lista lateral): chats
  ordenados por `updatedAt`/pinned, com titulo, data, previa curta e indicador do
  ativo; acoes: abrir, renomear, fixar, arquivar (opcional), duplicar (opcional),
  excluir com confirmacao, limpar todas com confirmacao; busca/filtro textual por
  titulo/conteudo (local); estado vazio/primeiro uso.
- Cabecalho mostra titulo do chat ativo/editavel; trocar de chat restaura historico
  renderizado; novo chat limpa mensagens e contexto de pagina (novo system context
  ao anexar aba atual); Chat, Scripts e Config continuam telas separadas no rail;
  status/confirmacoes pertencem ao chat ativo.
- Durante geracao/confirmacao de alto risco: bloquear troca/exclusao do chat ativo
  ou cancelar a operacao com confirmacao antes de trocar; nao misturar mensagens em
  chat errado; salvar por mensagem como hoje (nao perder turno em reload).
- Exportar/importar chat (JSON) e "limpar historico" globais opcionais; layout
  estreito do side panel (lista/dropdown acessivel por teclado).

Integracao com agente/sidebar:
- `main.js`/loop usam a `history` do chat ativo (nao mais `conversationHistory`
  global unica); `storage.js` vira store de chats; sanitizacao/trims reutilizam
  `core/history.js` adaptado por chat; contexto de pagina (`[Dados nao-confiaveis...]`)
  entra no chat ativo; provider/modelo podem ser globais ou lembrados por chat
  (decidir; default global com opcao por chat).
- Tool results/truncamento/limite de iteracoes/confirmacoes continuam iguais por
  turno; `get_page_context`/refresh atuam no chat ativo; logs/artefatos nao carregam
  entre chats.
- Providers/config MCP/skills/userscripts continuam globais (nao duplicados por
  chat); apenas a conversa e seu contexto/historico sao por chat.

Compatibilidade/seguranca:
- Manter sanitizacao de historico parcial (assistant tool_calls sem tool results),
  limite de mensagens e exclusao de senhas no contexto; nao vazar historico de um
  chat em outro; confirmar exclusao/limpeza; nenhum dado sensivel em titulo/preview;
  limites de quantidade de chats/tamanho total para nao estourar storage; tratar
  storage cheio/falha de escrita sem perder a conversa atual.

Testes/validacao:
- Unitarios: store de chats (CRUD, ordem/pin, limites, busca, migracao idempotente,
  fallback de storage corrompido), sanitizacao/trim por chat, geracao de titulo;
  loop do agente com historico do chat ativo; testes de export/import.
- Harness CDP/manual: criar/varios chats, trocar/renomear/excluir/buscar, reload da
  extensao/sidebar preservando chats e chat ativo, migracao do `chatHistory` legado,
  duas sidebars/abas escrevendo sem corromper, troca durante geracao/cancelamento,
  chat novo nao herda mensagens do anterior, historico grande truncado, export/import;
  provider real (Basalt/Ollama) em dois chats independentes.
- Fora do escopo v1: sincronizacao em nuvem entre dispositivos, compartilhamento/
  colaboracao, branching/fork de mensagens, busca indexada full-text externa,
  pastas/tags hierarquicas complexas. Decisoes em aberto: chat ativo global vs por
  aba, provider/modelo por chat, arquivar vs apenas excluir, posicao da lista
  (drawer/dropdown/aba dedicada).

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
- Fase 10 (feature pedida pelo usuario): suporte a skills no agente do browser
  (SKILL.md com frontmatter/arquivos de referencia, importar/editar/ativar na UI,
  tools `list_skills`/`read_skill`/`read_skill_file` + mutacoes opcionais, carregamento
  sob demanda com limites de contexto, precedencia de seguranca e testes) - ver secao
  propria acima; nao iniciada.
- Fase 11 (feature pedida pelo usuario): suporte a MCP no agente (cliente MCP com
  servidores HTTP/SSE e stdio via sidecar local, tools/resources/prompts dinamicos no
  loop dos providers, UI de configuracao/status, confirmacao/politica de seguranca e
  relacao com a Fase 4 de servidor MCP) - ver secao propria acima; nao iniciada.
- Fase 12 (feature pedida pelo usuario): multiplos chats e historico de conversas
  (threads nomeadas com criar/trocar/renomear/excluir/buscar, persistencia por chat
  + migracao do `chatHistory` flat, sincronizacao entre sidebars, agente operando
  sobre o chat ativo) - ver secao propria acima. Shell de navegacao lateral
  (Chat/Scripts/Config) ja implementado; a Fase 12 em si nao foi iniciada.
