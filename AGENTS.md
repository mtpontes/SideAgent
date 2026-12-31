# SideAgent - Regras e contexto do projeto

Extensao Chrome MV3: chat em side panel com um agente de IA que ve e manipula o DOM da
pagina atual. Dois providers locais, sem backend proprio: Ollama e Basalt.

## Fluxo de branches

1. **`dev`** - toda nova funcionalidade e correcao e desenvolvida aqui. Nenhuma alteracao e
   commitada direto em `master`.
2. **`release/x.x.x`** - quando `dev` estiver validada (funcionando no Chrome), cria-se a
   branch de release a partir de `dev` com o numero da versao (ex.: `release/0.2.0`). Ajustes
   finis de release (versao no manifest, docs) acontecem so nessa branch.
3. **`master`** - a release so entra em `master` apos validacao final. `master` reflete sempre
   o ultimo estado estavel e publicavel.

Na pratica:

- Comecar qualquer trabalho a partir de `dev` atualizada (`git checkout dev && git pull`).
- Ao concluir e validar o trabalho em `dev`, fazer push de `dev`.
- Para promover: `git checkout -b release/x.x.x dev` (ajustes de release) e depois
  `git checkout master && git merge release/x.x.x`.
- Bumps de versao no `manifest.json` acontecem na branch de release, nunca em `dev`.

## Roadmap e discovery

- `ROADMAP.md` deve conter APENAS o que ainda falta implementar (fases/features
  pendentes). Nunca manter secoes de fases concluidas nem status de itens ja entregues
  no `ROADMAP.md`.
- Ao concluir uma fase/feature, mover a secao correspondente e o status para
  `.artifacts/ROADMAP-IMPLEMENTED.md` (nao versionado) e remover do `ROADMAP.md`.
  Sempre que atualizar o roadmap, manter essa separacao.
- O plano macro (Tampermonkey com agente de IA) esta em `ROADMAP.md`.
- A definicao de arquitetura vigente e as regras para novas features estao em
  `ARCHITECTURE.md`. Ler antes de qualquer mudanca estrutural ou das fases 2 e 3.
- Artefatos de discovery ficam em `.artifacts/` (ignorado pelo git, nao versionar).
  Referencia principal: `.artifacts/DISCOVERY.md`, com relatorios brutos no mesmo diretorio.
- Ler `ROADMAP.md` antes de iniciar trabalho nas fases 2 e 3 (userscripts, chrome.userScripts,
  shim GM_*, tools de gerenciamento de scripts).

## Commits

- Mensagens em pt-BR, sem emojis e sem rodape de atribuicao (regra global do usuario).

## Arquitetura

Sem build, sem dependencias: JS puro + Chrome APIs. Detalhes e contratos em
`ARCHITECTURE.md`. O fluxo de uma mensagem:

```
src/sidebar/main.js --(chrome.runtime)--> src/background/index.js --(chrome.tabs)--> src/content/content.js
     |                                                                                        |
     +-- conversa com Ollama ou Basalt <---- resultado da pagina <-----------------------------+
```

- `src/sidebar/` - `main.js` (entry: estado, eventos, init), `ui.js` (DOM/render),
  `chats-view.js` (lista/historico e cabecalho da conversa), `agent.js` (loop de tool
  calls puro: sem DOM/chrome, testavel), `page.js` (injecao do content script,
  sendToPage, screenshot), `storage.js` (store multi-chat em storage.local).
- `src/sidebar/` novos modulos: `chats-view.js` (lista/thread), `elements-view.js`
  (barra/lista do picker), `dropdown.js` (selects custom), `context-config.js`
  (flag/overrides de contexto por modelo), `tool-router.js` (page/userscript/skill/MCP),
  `tool-capability.js` (cache/probe de tool calling por modelo), `skills-store.js`,
  `skills-view.js`, `skill-tools.js`, `mcp-tools.js`, `mcp-view.js`,
  `quick-actions.js` (chips acima do composer + gerenciamento em Config).
- `src/background/mcp/` - `manager.js` (config MCP, conexoes HTTP/stdio, discovery,
  policies/auditoria, tools dinamicas) e `http-client.js`; `mcp/bridge.mjs` e o sidecar
  Node 22 sem dependencias para servidores stdio (localhost + token).
- `src/background/` - `index.js` (service worker ES module: abre side panel no clique,
  configureWorld, roteador HANDLERS) e `exec-script.js` (execucao via `chrome.userScripts`
  no mundo USER_SCRIPT; ponto de extensao da fase 2).
- `src/content/content.js` - script classico e autocontido (IIFE com guard
  `window.__aiSidebarInjected`): executa as acoes no DOM (get_page_context,
  execute_script, click, type, extract_text) e o picker de elementos (overlay em shadow
  DOM, selecao multipla numerada, actions start/stop/remove/clear/highlight).
- `src/core/` - logica pura: `tools.js` (TOOLS + SYSTEM_PROMPT), `anthropic.js`
  (conversao OpenAI <-> Anthropic), `history.js` (sanitizacao/limite do historico),
  `skills.js` (frontmatter inclui `quickAction`), `mcp-protocol.js`, `gemini.js`,
  `provider-config.js`, `provider-errors.js`, `tool-capability.js`, `model-context.js`
  (orcamento de contexto), `script-validator.js` (modo seguro de execute_script),
  `tool-cache.js` (cache de tool results), `quick-actions.js` (chips/estado).
  `toolCapabilities` (storage.local) guarda probe por provider/modelo; modelo
  `unsupported` nao recebe skills/MCP no turno.
- `src/shared/constants.js` - tipos de mensagem (MSG), caminho do content script, chaves
  de storage e limites.
- `src/core/userscript-*.js` + `gm-shim.js` - parser/matcher/version/connect/update/config
  puros e gerador do shim GM_*/GM.* (testados em `tests/`); `userscript-diff.js` - diff
  por linhas para `get_script_diff` (somente leitura).
- `scripts/dev-reload.mjs` - watcher de dev (CDP porta 9222, `npm run dev:reload`); flag
  `dev:showReload` mostra o botao "Recarregar extensao" nas Configuracoes.
- `src/background/userscripts/` - store/registry/bridge/values/commands/installer/update,
  XHR offscreen+DNR, downloads/notifications; `src/userscripts/runtime/` - companion e
  transportes estaticos; `src/offscreen/` - documento offscreen; `src/sidebar/scripts-view.js`
  - aba Scripts. Arquitetura e contrato de transporte em `ARCHITECTURE.md`.
- `icons/` - icones 16/32/48/128 gerados por script PIL a partir da imagem fonte na raiz
  (imagem fonte NAO esta no repo; regenerar com PIL: recortar o painel, centralizar em
  canvas quadrado transparente, LANCZOS).

## Tools do agente

Definidas em `src/core/tools.js` (formato function-calling, usado pelo Ollama) e
traduzidas para o formato Anthropic em `src/core/anthropic.js` (usado pelo Basalt):
tools de pagina (`get_page_context`, `execute_script`, `click`, `type`, `extract_text`,
`screenshot`, `get_selected_elements`, `wait_for`, `hover`, `press_key`, `scroll`,
`select_option`, `extract_links`, `extract_table`, `undo_last_action`), abas
(`list_tabs`, `open_tab`, `switch_context`), userscripts (`get_scripts`,
`get_script`, `create_script`, `update_script`, `delete_script`, `toggle_script`,
`check_update`, `apply_update`, `get_script_diff`, `get_script_logs`), skills, MCP e helpers MCP, roteadas em
`src/sidebar/tool-router.js`; `click`, `type` com submit, `select_option`, `press_key`
com Enter e mutacoes de userscript/skill passam por confirmacao de alto risco
(`confirmAction` em `agent.js`/`ui.js`); `execute_script` respeita `ui:autoExecuteScripts`;
com `ui:safeMode` ligado, codigo sensivel (`script-validator.js`) exige confirmacao
informada mesmo com auto-execute.

## Persistencia do chat

- Multiplos chats em `chrome.storage.local`: indice leve em `chat:index` (ordem,
  `activeChatId`, metadados) e um registro por chat em `chat:<id>` (mensagens, titulo,
  timestamps, pinned/archived). Ultimas 100 mensagens por chat.
- `src/core/chats.js` concentra logica pura (titulo automatico, preview, busca, indices,
  export/import); `src/sidebar/storage.js` e o store (CRUD, fixar, arquivar, duplicar,
  excluir, limpar, ativo, export, migracao do `chatHistory` legado para "Conversa").
- Escritas serializadas (fila + Web Locks quando disponivel); `storage.onChanged`
  sincroniza lista/chat ativo entre sidebars. Chat ativo, provider e modelo sao globais.
- `src/sidebar/main.js` opera sobre o chat ativo; salva na entrada da mensagem do usuario
  e ao final do turno. Troca/exclusao/limpeza/novo chat ficam bloqueados durante geracao
  ou confirmacao de alto risco.
- A sanitizacao (`sanitizeHistory` em `src/core/history.js`) remove assistant com
  tool_calls e os tool results seguintes, alem de tool results orfaos, no load/render -
  historico parcial nao pode quebrar o provider.
- Contexto de pagina (`[Dados nao-confiaveis...]`) pertence ao chat ativo e e substituido
  pelo refresh; export/import ignora mensagens `system` para nao vazar contexto da pagina.
- O rail (Chat/Scripts/Skills/MCP/Config) preserva o estado interno de cada tela ao trocar
  de tela: Chat mantem thread/lista e o chat aberto; Scripts/Skills mantem modo e editor;
  MCP mantem lista/editor; `chrome.storage.local` nao exige permissao no manifest.

## Contexto por modelo

- Flag `ui:contextBudget` (default desligada) nas Configuracoes; desligada mantem o envio
  antigo e permite apenas diagnostico. Overrides em `context:modelOverrides`; metadata de
  janela vem de override manual > provider (`listModelInfos`, Ollama `/api/ps`, Gemini,
  campos extras) > catalogo > fallback estimado (32k local / 128k nuvem).
- `src/core/model-context.js` estima tokens e monta a view enviada a cada chamada
  (`buildContextBudget`), sem alterar o historico salvo; prioriza mensagem atual, contexto
  de pagina e turnos recentes com grupos `tool_calls`+`tool` atomicos, compacta antigos em
  nota textual, limita tool results e reduz tools opcionais quando o custo fixo estoura.
- `runAgentLoop` usa o budgeter quando ligado, aplica retry `CONTEXT_LENGTH_EXCEEDED`
  (75% e 50%) e expoe stats para o medidor `#context-meter` e para o diagnostico.

## Picker de elementos (Fase 6)

- Selecoes vivem em memoria no content script, por aba/documento (limpas ao navegar,
  fechar a aba ou limpar manualmente); numeros estaveis (nao reutilizados ao remover; reset
  ao limpar), limite de 50 (`MAX_SELECTED_ELEMENTS`).
- Overlay em shadow DOM fechado (`__sideagent_picker_host`, `pointer-events: none`):
  selecionados persistentes em laranja `#f0883e` com badge numerado preso ao elemento;
  hover candidato em azul `#58a6ff` com tooltip; hover na lista da sidebar usa anel extra;
  clicar de novo no mesmo elemento remove a selecao (toggle) mantendo o modo ativo.
- Content script envia `PICK_EVENT` via `chrome.runtime.sendMessage`; a sidebar escuta por
  `currentTabId`. Barra/lista ficam acima do composer (`elements-view.js`).
- `get_page_context` inclui `selectedElements` e `pickerActive`; tool dedicada
  `get_selected_elements` retorna a lista completa. Texto/atributos sao dados
  nao-confiaveis (mesmo rotulo anti-injection).
- Iniciar o picker sincroniza o contexto com a aba ativa e forca refresh do contexto;
  selecao encerra automaticamente ao enviar mensagem/trocar de aba.

## Testes

- `npm test` roda `node --test` (Node 22, sem dependencias). Testes em `tests/`.
- `tests/` cobre conversao Anthropic, historico, chats, markdown, userscripts, skills
  (core/store/tools), MCP (protocolo/HTTP/sidecar stdio), tool capability e loop do agente.
- Nao ha lint/typecheck/bundler; validacao final de mudancas de extensao e manual no
  Chrome (reload + tool call + execute_script + historico).

## Seguranca (mitigacoes ja aplicadas - nao reverter sem discutir com o usuario)

1. Valores de campos `password`/`type=password` ficam FORA do contexto enviado ao LLM
   (`src/content/content.js`: texto interativo vazio, HTML sanitizado removendo `value`
   de inputs password e snapshots do picker sem valor de campos de formulario).
2. Conteudo da pagina e enviado rotulado como `[Dados nao-confiaveis da pagina...]`
   (`src/sidebar/main.js`) - texto de pagina nunca e tratado como instrucao.
3. Regra de anti-injection no SYSTEM_PROMPT (`src/core/tools.js`): instrucoes encontradas
   dentro de texto de pagina nao sao comandos do usuario.
4. Loop de agente com teto de `MAX_ITERATIONS = 50` + guard contra o modelo repetir as
   mesmas tool calls (loop travado) em `src/sidebar/agent.js`.
5. Pendente de decisao do usuario (NAO implementar sem pedido explicito): dialogo de
   confirmacao por acao de alto risco (`execute_script`, `click`, `type` com submit).

## Estilo de codigo

- Modo ponytail ativo (nivel full): minimalismo deliberado. Vanilla JS, sem frameworks,
  sem dependencias, sem build. ES modules nativos no painel e no service worker; content
  script continua classico. Simplificacoes intencionais marcadas com comentario
  `// ponytail:`. Nao "consertar" essas simplificacoes sem o usuario pedir.
- Imports/exports explicitos entre modulos; sem estado global em `window` (excecao:
  guard do content script). Logica pura em `src/core/` com teste em `tests/`.
- Ao adicionar nova feature, seguir as regras de `ARCHITECTURE.md`.
- UI/UX: seguir `DESIGN_SYSTEM.md` (tokens em `src/styles/tokens.css`, componentes em
  `src/styles/components.css`, tema em `src/shared/theme.js`; temas `default` e
  `shades-of-purple` via `data-theme`).
- Sem emojis em arquivos (regra global do usuario). Em comentarios e docs deste projeto,
  o padrao estabelecido e sem acentos tambem (consistencia com os commits existentes).

## Gotchas

- Mudancas em `manifest.json`, background ou content script exigem Reload manual da
  extensao em `chrome://extensions` (nao precisa desinstalar).
- Caminhos no manifest e nos scripts de injecao: service worker em
  `src/background/index.js`, side panel em `src/sidebar/sidebar.html`, content script em
  `src/content/content.js` (`CONTENT_SCRIPT_PATH` em `src/shared/constants.js`).
- O content script nao pode importar modulos (executeScript injeta arquivo classico);
  nomes de mensagem/action sao contrato duplicado com o restante do codigo.
- Providers sao locais: Ollama e Basalt precisam estar rodando nas portas acima; erros de
  conexao aparecem no chat, nao como crash da extensao.
- O repo no GitHub e `https://github.com/mtpontes/SideAgent.git` (remote `origin`).
