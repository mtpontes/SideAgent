# SideAgent - Arquitetura

Definicao de arquitetura vigente e registro da Fase 0 (fundacao + refactor geral).
Este documento e a referencia para novas features, incluindo as fases 2 e 3 do `ROADMAP.md`.

## Principios

- **Sem build, sem dependencias, sem framework.** Extensao Chrome MV3 carregada direto
  como pasta (`Load unpacked`), JS puro + Chrome APIs. O `package.json` existe apenas
  para rodar `node --test` e nao tem dependencias.
- **ES modules nativos.** O painel usa `<script type="module">` e o service worker usa
  `"type": "module"` no manifest. Imports/exports explicitos, sem bundler.
- **Content script classico e autocontido.** `chrome.scripting.executeScript` injeta
  arquivo classico, entao `src/content/content.js` nao importa modulos. E envolvido num
  IIFE com guard de re-injecao no topo.
- **Logica pura separada.** `src/core/` nao toca DOM nem Chrome APIs; pode ser importado
  por testes em Node (`node --test`). `src/sidebar/agent.js` tambem e puro (recebe
  provider/executor/hooks).
- **Chrome APIs so na borda.** `chrome.*` aparece em `src/sidebar/page.js`,
  `src/sidebar/storage.js`, `src/background/*` e `src/content/content.js`.
- **Navegacao por rail:** a sidebar usa um rail lateral fixo (`Chat`, `Scripts`, `Config`)
  que troca telas em `ui.switchScreen`; `Config` virou tela dedicada (sem popover no header).
- **Sem globais.** Estado da UI vive em `src/sidebar/main.js`; nada e pendurado em
  `window` (unica excecao: o guard `window.__aiSidebarInjected` do content script).
- **Seguranca preservada.** As mitigacoes listadas em `AGENTS.md` continuam obrigatorias.

## Estrutura

```
manifest.json                  manifest MV3; background.type=module
package.json                   apenas "type": "module" e script de teste (sem deps)
icons/                         icones 16/32/48/128
src/
  shared/
    constants.js               MSG, CONTENT_SCRIPT_PATH, STORAGE_KEYS, LIMITS
  core/
    tools.js                   TOOLS (function calling) + SYSTEM_PROMPT
    anthropic.js               toAnthropicTools / toAnthropicMessages / fromAnthropicResponse
    history.js                 sanitizeHistory / trimHistory
    chats.js                   titulos, preview, ordenacao/busca, indice, export/import
    element-selection.js       normalizacao/rotulo/limites de elementos selecionados
    markdown.js                parser minimo para mensagens do agente
    model-context.js           janela/catalogo/override, estimativa de tokens, budgeter
  providers/
    index.js                   PROVIDERS (registry) + getProvider; ordem = ordem na UI
    ollama.js                  adapter Ollama (API nativa, localhost:11434)
    basalt.js                  adapter Basalt (API Anthropic local, 127.0.0.1:8090)
  sidebar/
    sidebar.html / sidebar.css UI do side panel
    main.js                    entry: estado, eventos, init, orquestracao
    ui.js                      refs DOM + render (mensagens, acoes copiar/regenerar,
                               code block com copiar, toast, status, selects, modal,
                               oferta de script permanente addScriptOffer/clearScriptOffer)
    chats-view.js              lista/historico de chats e cabecalho da conversa
    elements-view.js           barra/lista de elementos selecionados (picker)
    context-config.js          flag ui:contextBudget e overrides context:modelOverrides
    agent.js                   loop de tool calls (provider-agnostic, testavel)
    page.js                    injecao do content script, sendToPage, screenshot, tool call
    storage.js                 store multi-chat em chrome.storage.local + migracao
  background/
    index.js                   entry do service worker: configureWorld, onClicked, roteador
    exec-script.js             execInPage via chrome.userScripts (ponto de extensao da fase 2)
  content/
    content.js                 acoes no DOM + picker de elementos (overlay/acoes/selectedElements)
tests/
  anthropic.test.js
  history.test.js
  agent.test.js
```

## Responsabilidades

- `shared/constants.js` - fonte unica dos tipos de mensagem, caminho do content script,
  chave do histórico e limites (`MAX_ITERATIONS=50`, `MAX_TOOL_RESULT_CHARS=3000`,
  `MAX_SAVED_MESSAGES=100`).
- `core/tools.js` - definicao das tools e prompt do sistema. Nao depende de provider.
- `core/anthropic.js` - traducao pura entre formato interno (estilo OpenAI) e Anthropic:
  tools, mensagens (agrupa `tool_result` consecutivos numa unica mensagem user) e resposta
  (ignora blocos de thinking).
- `core/history.js` - `sanitizeHistory` remove assistant com `tool_calls` e os `tool`
  seguintes, alem de `tool` orfaos; `trimHistory` limita as ultimas 100 mensagens.
- `providers/*` - cada provider expoe o mesmo contrato; o registry centraliza selecao e
  ordem no dropdown (primeiro = default = Basalt).
- `sidebar/main.js` - cria listeners, mantem estado da conversa, chama `runAgentLoop`,
  salva/restaura histórico e contexto inicial da aba; `regenerateLastTurn` remove o
  ultimo turno (preservando mensagens system de contexto) e reusa `processUserMessage`.
- `sidebar/agent.js` - loop de tool calls com hooks (`onToolCall`, `onAssistant`,
  `onError`, `onStatus`), guard de loop repetido, teto de iteracoes, truncamento e
  cancelamento. Nao conhece DOM, chrome nem provider concreto.
- `sidebar/page.js` - re-injeta o content script antes de cada chamada (auto-recuperacao
  apos reload da aba), envia `TO_PAGE` e trata `screenshot` via `captureVisibleTab`.
- `core/chats.js` - funcoes puras de chat (titulo automatico, preview, busca/ordenacao,
  normalizacao de indice, export/import).
- `sidebar/storage.js` - store multi-chat: indice `chat:index` + registros `chat:<id>`,
  CRUD/pin/archive/duplicate/clear/export/import, migracao do legado, fila + Web Locks,
  sync por `storage.onChanged`, sanitizacao no load e limite no save.
- `background/index.js` - roteador `HANDLERS` por `msg.type`: `TO_PAGE` (repassa para a
  aba) e `EXEC_SCRIPT` (delega para `exec-script.js`); abre side panel e injeta content
  script no clique do icone.
- `background/exec-script.js` - executa código arbitrario no mundo `USER_SCRIPT` via
  `chrome.userScripts.execute` (isento do CSP da pagina); retorna `needFallback` com
  motivo explicito quando a API nao esta disponivel.
- `content/content.js` - executa as acoes no DOM; `execute_script` tenta primeiro o
  background e cai no `eval` local como fallback.

## Fluxos

### Mensagem do usuario

```
sidebar/main.js
  -> salva mensagem do usuario no chat ativo (chat:<id> + chat:index)
  -> runAgentLoop (sidebar/agent.js)
       -> monta [system, ...history]
       -> provider.chat(messages, model)   (providers/ollama.js | basalt.js)
       -> push assistant no history
       -> para cada tool_call:
            ui.addMessage('tool-call', ...)
            executeTool(tc) -> sidebar/page.js
              -> screenshot: chrome.tabs.captureVisibleTab (direto)
              -> demais: injectContentScript -> runtime.sendMessage(TO_PAGE)
                   -> background/index.js -> chrome.tabs.sendMessage(FROM_SIDEBAR)
                        -> content/content.js ACTION[name]
              -> push tool result (truncado em 3000 chars, screenshot vira texto)
       -> repete ate resposta final, teto, loop repetido ou cancelamento
  -> salva chat ativo, ui.setProcessing(false), chatsView.setBusy(false)
```

Regenerar: `regenerateLastTurn` corta a historia a partir do ultimo user (mantendo
mensagens system de contexto), re-renderiza o chat e chama `processUserMessage` com o
mesmo texto.

### execute_script

```
content/execute_script
  -> chrome.runtime.sendMessage({ type: 'EXEC_SCRIPT', code })
     -> background/exec-script.js execInPage
        -> chrome.userScripts.execute no mundo USER_SCRIPT (configureWorld libera unsafe-eval so nesse mundo)
        -> sucesso: { success, result }
        -> indisponivel/erro: { needFallback, reason/error }
  -> fallback: eval(code) local no content script
     -> se falhar, erro inclui o motivo do userScripts
```

### Injecao do content script e idempotencia

- `sidebar/page.js` injeta `src/content/content.js` antes de cada `TO_PAGE`.
- `background/index.js` injeta tambem no clique do icone (abertura do painel).
- `content.js` e um IIFE: se `window.__aiSidebarInjected` ja existe, retorna sem
  redeclarar nada nem duplicar listener.

### Persistencia (Fase 12)

- `chat:index` em `chrome.storage.local`: `{ version, activeChatId, order, entries }`
  com metadados leves (titulo, timestamps, pinned, archived, messageCount, preview).
- `chat:<id>`: registro do chat com `messages` (ultimas 100), titulo e flags.
- Chat ativo, provider e modelo sao globais; escritas serializadas (fila + Web Locks) e
  `storage.onChanged` sincroniza lista/chat ativo entre sidebars.
- Migracao idempotente: `chatHistory` legado vira chat "Conversa" quando `chat:index`
  ainda nao existe; registro e gravado antes do indice e a chave legada e removida
  depois. Indice invalido e tolerado sem crash.
- Titulo automatico vem da primeira mensagem do usuario (se ainda for "Novo chat");
  `nextAutoTitle` fica em `core/chats.js`.
- Contexto de pagina `[Dados nao-confiaveis...]` vive no chat ativo e e substituido pelo
  refresh; export/import filtra mensagens `system`. Troca/exclusao/limpeza/novo chat sao
  bloqueados enquanto `isProcessing`; gravacao acontece na entrada do usuario e no fim do
  turno. No load, `sanitizeHistory` remove turnos parciais antes de renderizar.
- Rail: cada tela mantem seu estado (Chat: lista/thread e chat ativo em memoria; Scripts:
  modo/editor/editSource) ao trocar de tela.

## Contratos

### Provider

```js
{
  id: string,
  label: string,
  preferredModel?: string,        // modelo pre-selecionado se existir na lista
  listModels(): Promise<{ ok: boolean, models: string[], error?: string }>,
  chat(messages, model): Promise<{ role: 'assistant', content: string, tool_calls?: Array }>,
}
```

- Mensagens no formato interno (estilo OpenAI): roles `system`, `user`, `assistant`
  (com `tool_calls`) e `tool` (com `tool_call_id` e `content` string).
- Novo provider: criar adapter em `src/providers/`, registrar em `PROVIDERS` em
  `src/providers/index.js`. Nao adicionar `if/else` de provider fora do registry.

### Mensagens sidebar <-> background <-> content

- Tipos em `MSG` (`src/shared/constants.js`): `TO_PAGE`, `FROM_SIDEBAR`, `EXEC_SCRIPT`.
- `TO_PAGE`: `{ type, tabId, payload: { action, params } }`; background repassa
  `FROM_SIDEBAR` com o mesmo payload para a aba.
- `content.js` e classico e nao importa `constants.js`: os literais `FROM_SIDEBAR`,
  `EXEC_SCRIPT` e os nomes das actions/tools (`get_page_context`, `execute_script`,
  `click`, `type`, `extract_text`, `wait_for`, `hover`, `press_key`, `scroll`,
  `select_option`, `extract_links`, `extract_table`; `screenshot` e tratado na sidebar) sao contrato
  duplicado proposital. Ao mudar um nome, atualize ambos os lados.

### Resultados das actions do content

- Sucesso: `{ success: true, ... }`; falha: `{ success: false, error }` (exceto
  `get_page_context`, que retorna o objeto de contexto direto, e `extract_text`.
- Erros do roteamento no background chegam como `{ error }` (comportamento preservado
  da versao anterior; normalizar isso e debito opcional).

### Storage e limites

- `MSG.PICK_EVENT` e emitido pelo content script apos selecao/limite/stop do picker e
  ouvido pela sidebar via `chrome.runtime.onMessage` (o background ignora).
- `STORAGE_KEYS.CHAT_INDEX = 'chat:index'`; `STORAGE_KEYS.CHAT_HISTORY = 'chatHistory'`
  (legado, migrado para "Conversa").
- `LIMITS`: `MAX_ITERATIONS=50`, `MAX_TOOL_RESULT_CHARS=3000`, `MAX_SAVED_MESSAGES=100`,
  `MAX_CHATS=100`, `MAX_CHAT_TITLE=80`, `MAX_CHAT_PREVIEW=140`,
  `MAX_CHAT_IMPORT_BYTES=2 MB`.
- A sanitizacao remove `assistant` com `tool_calls` junto com os `tool` seguintes;
  `tool` orfao tambem sai. Isso evita `tool_use` sem `tool_result` no provider.

## Onde entram as fases 2 e 3 (mapa)

- Parser de metadata block: `src/core/metadata-parser.js` (puro, com teste).
- Store de scripts e dados GM: chaves proprias em `chrome.storage.local` (id interno
  estavel como chave, nunca nome+versao); `chrome.storage.local` e a fonte de verdade
  porque o service worker MV3 e efemero.
- Registry/injecao `chrome.userScripts`: evoluir `src/background/exec-script.js` ou criar
  `src/background/user-scripts.js` (register/unregister/updateScripts, re-registro em
  `onInstalled`/`onStartup`, checagem de disponibilidade). Adicionar handlers no mapa
  `HANDLERS` de `src/background/index.js` e listeners
  `chrome.runtime.onUserScriptMessage`/`onUserScriptConnect` (nunca `onMessage` para
  mensagens de userscript).
- Shim `GM_*`: gerador de string puro em `src/core/gm-shim.js` (versionavel e testavel)
  + handlers no background (`storage`, `fetch`, `downloads`, `notifications`, etc.);
  storage sincrono do GM segue o padrao de cache em memoria na pagina + commit debounced.
- UI de gestao de scripts: novos modulos/views em `src/sidebar/` (ex.:
  `scripts-view.js`), sem framework; o chat atual continua em `main.js`/`ui.js`/`agent.js`.
- Tools de gerenciamento do agente: definir em `src/core/tools.js` e rotear no
  `sidebar/main.js`/`page.js` ou no background, conforme a acao.
- Permissoes novas (downloads, notifications, offscreen etc.) entram no manifest apenas
  quando a feature correspondente for implementada.

## Tools de pagina (revisao)

- Implementadas no content script (`src/content/content.js`) e definidas em
  `src/core/tools.js`; `screenshot` e tratado em `src/sidebar/page.js`.
- `get_page_context`: parametros opcionais `selector`, `include_html` (default false),
  `include_text` (default true), `interactive_limit` (1..200, default 80), `max_chars`
  (500..20000, default 8000); retorno inclui `url/title/domReady/pickerActive/selectedElements`,
  `target` ou `viewport/scroll`, `textContent`+`textTruncated`, `interactiveElements`
  enriquecidos (role/label/disabled/checked/selector), `metaDescription` e `html`
  sanitizado quando pedido.
- `execute_script`: aceita `timeout_ms` (100..15000, default 5000), aguarda Promise/async,
  serializa objetos como JSON (ate 4000 chars) e aplica timeout no caminho
  `chrome.userScripts` (`src/background/exec-script.js`) e no fallback eval.
- `click`: valida existencia/visibilidade/disabled, rola para viewport e retorna
  `{ success, tag, selector, text, urlChanged }`.
- `type`: input/textarea/contenteditable; `clear` default true (`false` faz append);
  `submit` dispara Enter/requestSubmit; nunca retorna valor de campo sensivel/password.
- `extract_text({selector?, max_chars?})`; `extract_links({selector?, limit?})`;
  `extract_table({selector})` (headers/rows/rowCount/truncated, limites 200x50/celula 160).
- `wait_for({selector?, text?, state?: visible|attached|hidden, timeout_ms?})`: polling
  120 ms + MutationObserver, timeout 50..15000 (default 5000); retorno
  `{ success, found, waited_ms, ... }` ou erro de timeout.
- `hover({selector})` (pointer/mouse over/enter/move); `scroll({selector?, direction?, amount?})`;
  `press_key({key, selector?, modifiers?})`; `select_option({selector, value?, label?})`.
- `screenshot({format?, quality?})`: captura a aba de contexto; se ela nao estiver ativa,
  retorna erro claro; PNG/JPEG com quality.
- Confirmacao de alto risco: `select_option` e `press_key` com `Enter`/`NumpadEnter`
  confirmam; `get_page_context`, `extract_*`, `wait_for`, `scroll`, `hover`, `screenshot`,
  `get_selected_elements` sao automaticos; `click`/`type submit`/`execute_script` mantem
  a politica anterior.
- Resultados/dados de pagina continuam nao-confiaveis (anti-injection no prompt);
  `page.js` normaliza `{ error }` de roteamento para `{ success:false, error }`.

## Contexto por modelo (experimental)

- Desligado por padrao (`ui:contextBudget = false`): o pipeline de envio permanece igual
  ao comportamento anterior; o diagnostico funciona apenas como leitura.
- Metadata (`src/core/model-context.js`): `{ providerId, modelId, contextWindow,
  maxOutputTokens, maxInputTokens, source, confidence }`; precedencia manual > provider >
  catalogo > fallback estimado (local 32000, nuvem 128000). Overrides em
  `context:modelOverrides` (chave `providerId::modelId`).
- Descoberta: `providers/*` expoem `listModelInfos` (mantendo `listModels` retornando IDs):
  Ollama usa `/api/ps` (`context_length` carregado), Gemini/Anthropic/OpenAI-compatible
  parseiam campos extras (`extractContextWindowFromModelObject`); OpenAI oficial nao expoe
  janela e cai em catalogo/override.
- Estimativa conservadora: `chars/3` + overhead por mensagem/tool; tools schemas contados;
  orcamento `min(contextWindow - reservaSaida - margem, maxInputTokens)`; se custo fixo
  estourar, reduz tools opcionais (MCP/skills/scripts antes das de pagina).
- `buildContextBudget` e chamado a cada iteracao do provider em `runAgentLoop` quando a
  flag esta ligada: mantem mensagem atual, contexto de pagina mais recente, turnos recentes
  com grupos `assistant tool_calls + tool results` atomicos, limita tool results conforme a
  janela, omite antigos e adiciona nota de compactacao deterministica. Historico salvo no
  chat nunca e alterado.
- Troca de modelo: cada turno captura `contextMeta`; o proximo turno recalcula a view para
  a nova janela (aviso pelo medidor/diagnostico). Erros `CONTEXT_LENGTH_EXCEEDED` tentam
  novamente com escalas 0.75 e 0.5 antes de reportar erro.
- UI: Config ganha toggle, status, diagnostico textual e overrides (janela/saida/teto);
  chat ganha `#context-meter` quando ligado; titulo do select de modelo mostra a janela.
- Testes: `tests/context-budget.test.js`, `tests/context-agent.test.js`, `tests/providers.test.js`
  (metadados Ollama) e harness CDP da flag/diagnostico/override.

## Picker de elementos (Fase 6)

- Estado de selecao no content script (memoria, por documento/aba): `selections` com
  `{ number, selector, el, fallback }`; numeros sequenciais estaveis (nao reutilizados ao
  remover; resetam ao limpar), limite `LIMITS.MAX_SELECTED_ELEMENTS = 50`.
- Overlay em shadow DOM fechado no host reservado `__sideagent_picker_host`, com
  `pointer-events: none` e z-index maximo. Selecionados persistentes (laranja `#f0883e`,
  borda/fundo/anel + badge numerado no canto do elemento); hover candidato (azul
  `#58a6ff` + tooltip `tag#id.classes`); hover na lista (anel/brilho extra). Posicoes
  atualizadas em scroll/resize/RAF + ResizeObserver dos selecionados; badges sao ocultados
  se o elemento sair da viewport/for desconectado.
- Captura em fase de captura (`pointerdown` seleciona/remove, demais eventos de mouse/click
  sao bloqueados com preventDefault/stopImmediatePropagation); `Esc` encerra o modo via
  `stopPicker(true)` e notifica a sidebar; clicar em elemento ja selecionado remove a
  selecao (toggle) e envia `PICK_EVENT` com `action: 'deselected'`, mantendo o modo ativo
  e os numeros dos demais estaveis.
- Selector unico evoluido em `buildSelector`: id -> name -> data-testid/aria-label -> caminho
  com `nth-of-type`/classes escapadas, validando unicidade via `querySelectorAll`.
- Snapshot: `number`, `ref` (`sel_N`), `selector`, `tag`, `id`, `classes`, `text` (max 160,
  vazio para campos de formulario/password/contenteditable), `role`, `ariaLabel`,
  `placeholder`, `href`, `name`, `type`, `attributes` relevantes, `visible`, `rect`.
  `value` nunca e capturado; HTML do contexto tambem remove `value` de inputs password.
- Actions do content: `start_element_pick`, `stop_element_pick`, `get_selected_elements`,
  `remove_selected_element`, `clear_selected_elements`, `highlight_selected_element`.
  `get_page_context` inclui `pickerActive` e `selectedElements` antes de `html/textContent`.
- Sidebar: `main.js` guarda `pickerActive`/`selectedElements`, sincroniza via
  `refreshPageContext`/`syncPickerFromPage`, escuta `PICK_EVENT` e bloqueia inicio durante
  `isProcessing`; iniciar picker sincroniza a aba ativa e forca refresh do contexto.
  Navegacao (`tabs.onUpdated` loading/url) e `tabs.onRemoved` limpam estado local.
- UI: `elements-view.js` + `#element-picker` acima do composer (botao toggle, contador,
  estado "Escolhendo...", lista numerada com hover/remover/limpar).
- Agente: tool `get_selected_elements` (page tool, sem confirmacao) + regra no
  `SYSTEM_PROMPT`; resultado nao e truncado no limite comum (12k); dados do elemento sao
  nao-confiaveis (anti-injection).

## Regras para novas features

1. Logica pura (parser, conversao, sanitizacao, shim) vai para `src/core/` e ganha
   teste em `tests/` com `node --test`.
2. Codigo que depende de `chrome.*` ou DOM fica em modules de borda (`sidebar/page.js`,
   `sidebar/storage.js`, `sidebar/ui.js`, `background/*`, `content/content.js`).
3. Nada de novo global em `window`; estado novo mora no modulo que o possui.
4. Novo provider = adapter + entrada no registry. Novo tipo de mensagem = constante em
   `MSG` + handler no mapa `HANDLERS`.
5. Nao introduzir bundler, framework ou dependencia sem necessidade concreta; o projeto
   e deliberadamente vanilla e sem build.
6. Alterar nomes de actions/tools exige atualizar `src/core/tools.js`,
   `src/content/content.js` e, se aplicavel, `src/sidebar/page.js`.
7. Manter as mitigacoes de seguranca de `AGENTS.md` (senhas fora do contexto, rotulo de
   dados nao-confiaveis, anti-injection, teto/guard do loop, caps de contexto).
8. Comentarios, docs e strings de codigo seguem o padrao do projeto: sem emojis e, em
   comentarios/docs, sem acentos.

## Decisoes da Fase 0

- **ES modules nativos** em vez de bundler: Chrome MV3 suporta modules no painel e no
  service worker; ganhamos imports explicitos e testabilidade sem build step. O content
  script permanece classico por limitacao do `executeScript`.
- **Layout `src/` por camada** (`core`, `providers`, `sidebar`, `background`, `content`,
  `shared`), mantendo `manifest.json` na raiz para Load unpacked direto.
- **`test-basalt.html` removido**: duplicava o cliente Basalt e estava defasado. Testes
  unitarios viraram `tests/*.test.js` (`node --test`); health check manual do Basalt pode
  ser feito com `curl http://127.0.0.1:8090/v1/models`.
- **Bug de sanitizacao corrigido**: o loop de remocao de `assistant` com `tool_calls`
  removia zero itens e podia travar a restauracao do historico; agora remove o assistant
  e os tool results seguintes (coberto por testes).
- **Guard do content script corrigido**: todo o arquivo virou IIFE com o guard no topo,
  entao a re-injecao nao lanca erro de redeclaracao nem duplica listener.
- **Sem bump de versao**: `manifest.json` permanece em 0.1.0; bump acontece so na branch
  de release, conforme `AGENTS.md`.

## Debitos conhecidos (nao bloqueiam a Fase 2)

- Resultados de actions do content ainda tem formatos heterogeneos; o agente ja convive
  com isso, normalizar e opcional.
- Nomes de actions/tools sao contrato duplicado entre `core/tools.js` e `content.js`
  (content nao pode importar modulo).
- Sem lint/typecheck/CI; cobertura atual e unitaria de core + loop de agente.
- Sem validacao visual automatizada no Chrome; o checklist manual de reload/validacao
  continua necessario para mudancas de manifest/background/content.

## Fase 2 - Userscripts (arquitetura decidida em 2026-12-29)

Decisoes fechadas a partir do review do discovery e do spike real no Chrome 159
(`.artifacts/spike-results.md` e `.artifacts/discovery-closure.md`, nao versionados).

Extensoes pos-v1 implementadas em 2026-12-29: `window.onurlchange` (evento `urlchange`
via `chrome.webNavigation.onHistoryStateUpdated`/`onReferenceFragmentUpdated`, `window.onurlchange = null`
quando concedido, info `{oldURL,newURL}` tambem em `event.oldURL/newURL` e `detail`);
`GM_audio`/`GM.audio` (setMute/getState/addStateChangeListener/removeStateChangeListener
via `chrome.tabs` + `tabs.onUpdated`, estado `{isMuted, muteReason?, isAudible}`); e
interceptacao automatica de `.user.js` (`webNavigation.onBeforeNavigate` redireciona para
`src/install/install.html?url=...`, com toggle "Interceptar .user.js" nas Configuracoes (header);
coexiste com Tampermonkey mas ambos podem tentar interceptar a mesma navegacao). Restam
fora do escopo documentado: `GM_cookie`, `GM_getTab`/`GM_saveTab`/`GM_getTabs`,
`GM_webRequest`, `GM_mcp`, menu nativo de contexto.

Fase 3 (implementada em 2026-12-29): o agente ganhou as tools `get_scripts`, `get_script`,
`create_script`, `update_script`, `delete_script`, `toggle_script`, `check_update`,
`apply_update` e `get_script_logs` em `src/core/tools.js`, roteadas por
`src/sidebar/userscript-tools.js` -> `US_CMD` (sem passar pelo content script). Mutacoes
(`create/update/delete/toggle/apply_update`) sao de alto risco e passam por
`confirmAction`/`ui.confirmDialog` (exceto quando liberadas nas Configuracoes:
`ui:autoExecuteScripts` cobre `execute_script` temporario e `ui:autoSaveScripts` cobre
`create_script`/`update_script`/`apply_update`; default desligados); leitura (`get_scripts/get_script/check_update/
get_script_logs`) e livre. `get_script`/`get_script_logs` usam limite de resultado maior
(`MAX_SCRIPT_RESULT_CHARS = 12000`). `GM_log`/`GM.log` agora tambem envia `log` pelo
transporte; o background guarda buffer em memoria por `tabId:scriptId` (100 eventos) e o
comando `logs` alimenta `get_script_logs`. Testado via harness CDP (log capturado por
`US_CMD logs`).

Fase 15 (2026-12-30): `get_script_diff` (somente leitura, nao alto risco) baixa a versao
remota via `getScriptDiff` em `update.js` e compara com o codigo instalado usando
`src/core/userscript-diff.js` (LCS por linhas, `serializeDiff` truncado em 8000 chars);
resumo (versoes, tamanhos, linhas +/-, truncado) + diff textual. A aba Scripts mostra
botao "Ver diff" (modal `ui.diffDialog`) quando ha `pendingUpdate`; `apply_update`
continua alto risco. Fase 17 (2026-12-30): hot reload de dev via flag
`dev:showReload` (botao "Recarregar extensao" nas Configuracoes) e watcher
`scripts/dev-reload.mjs` via CDP na porta 9222.

Fase 16.1 (2026-12-30): modo seguro de `execute_script` — `src/core/script-validator.js`
(validador heuristico por regex, puro) + flag `ui:safeMode` (default off). Codigo sensivel
forca `confirmAction` mesmo com `ui:autoExecuteScripts`; achados sao listados no dialogo.
Fase 14.2 (2026-12-30): cache em memoria de tool results (`src/core/tool-cache.js`,
chave tabId + assinatura canonica dos args, TTL 15s, `cached: true` no hit, erros nao
cacheados) integrado ao `runAgentLoop`; invalidacao por mutacoes e `tabs.onUpdated`/
`onRemoved`. Fase 13.1 (2026-12-30): quick actions (`src/core/quick-actions.js` +
`src/sidebar/quick-actions.js`) — botao de acoes no composer abre menu vertical acima
dele ("Selecionar elementos"/picker + quick actions); itens preenchem o input sem
enviar; estado `ui:quickActions` (ordem/ocultas) gerenciado em Config; skills com
`quickAction: true` no frontmatter viram itens do menu. Ajustes pos-revisao
(2026-12-30): Config agrupada em `<details>` recolhiveis com toggle de diagnostico;
trilha de atividade (Fase 13.3) com hooks `onIteration`/`onToolResult` no
`runAgentLoop` (status ok/blocked/cancelled) e helpers de formatacao em
`src/core/activity.js`; Fase 14.3 com `execute_script` aceitando `target` (seletor
CSS, snapshot `outerHTML` ate 200k) e `undo_last_action` por elemento; Fase 16.2 com
cota em memoria por label (`getRateLimitInfo`/`clearRateLimitInfo` em
`src/providers/http.js`) exposta em `provider.getRateLimitInfo()` e indicador
compacto `#rate-limit-info` (`formatRateLimitInfo` em `src/core/rate-limiter.js`
trunca reset longo no label e guarda o texto completo no `title`).

Ajustes de 2026-12-31: oferta de script permanente — `src/core/userscript-draft.js`
gera metadata derivada de titulo/URL + codigo verbatim; `main.js` captura o ultimo
`execute_script` bem-sucedido do turno no wrapper de `executeTool`, suprime/limpa a
oferta quando `create_script`/`update_script`/`apply_update` concluem com sucesso e
mantem `activeScriptOffer` entre turnos (re-render no fim do turno), instalando via
`US_CMD install`; `SYSTEM_PROMPT` orienta o agente a nao persistir na mesma resposta
de um `execute_script` temporario. Quick actions: bolinha `.quick-fab` + item picker
no menu + `#context-meter` dentro de `.quick-actions-row`.

Status (2026-12-29): etapas 1-4 implementadas. Modulos reais: `src/core/userscript-*`,
`src/core/gm-shim.js`, `src/background/userscripts/{store,values,registry,bridge,commands,installer,update,xhr,downloads,notifications,offscreen}.js`,
`src/userscripts/runtime/{companion,main-transport,user-script-transport,match-runtime}.js`,
`src/offscreen/{offscreen.html,offscreen.js}` e `src/sidebar/scripts-view.js`. Chaves de
storage reais: `us:registry`, `us:<id>:{meta,metaStr,code,requires,resources,values}`,
`us:companionToken`. Testado no Chromium 159 (headless): install por URL/parse, MAIN e
USER_SCRIPT, snapshot sincrono, persistencia entre abas, @require/@resource, XHR basico via
offscreen+DNR, menu commands/invoke, UI Scripts, toggle/disable. QAs residuais: reload/restart
do navegador, download/notification/clipboard em execucao real, redirect/@connect deny e
update remoto (cobertos por testes unitarios puros ou design; validar manualmente).

### Premissas

- **Chrome/Chromium 138+**: `minimum_chrome_version: "138"`; sem caminhos legados de
  Developer Mode. Checar disponibilidade com `chrome.userScripts.getScripts()` em
  try/catch (ou `chrome.userScripts === undefined`) e instruir o usuario a ativar
  "Allow User Scripts" em `chrome://extensions/?id=<id>`.
- Spike Chrome 159 (headless, `Extensions.loadUnpacked`) confirmou:
  - `update([{id, js}])` aceita codigo novo, mas move o script para o fim da ordem de
    execucao; `RegisteredUserScript` nao tem `enabled`; desativar = `unregister({ids})`.
  - `configureWorld({worldId, csp, messaging:true})` funciona; worlds com `worldId`
    diferente sao isolados; `chrome.runtime.sendMessage` so existe no `USER_SCRIPT` com
    `messaging:true`; `MAIN` nao tem `chrome.runtime`/`chrome.storage`; `USER_SCRIPT`
    nao tem `chrome.storage`/`chrome.userScripts`.
  - Scripts registrados em `USER_SCRIPT` e em `MAIN` executam mesmo em pagina com
    `Content-Security-Policy: script-src 'none'` (Chrome 159).
  - `CustomEvent.detail` nao cruza worlds; bridge sincrono funciona via estado no DOM
    compartilhado (dataset/atributo + evento); a pagina consegue observar eventos/DOM.
  - Storage sincrono em `document_start` via snapshot embutido no codigo registrado
    funciona (`readyState: loading`, sem head/body); `update(js)` vale para novos
    documentos.
  - `includeGlobs` nao substitui `matches` (continua obrigatorio e nao vazio).
  - Script registrado sobrevive ao encerramento do service worker; desligar o toggle
    "Allow User Scripts" impede a execucao dos scripts ja registrados e deixa a API
    `undefined` em novo contexto de extensao.

### Modulos da Fase 2

```
src/core/
  userscript-meta.js         parser de metadata block (puro, testavel)
  userscript-match.js        matcher de URLs (@match/@include/@exclude/@exclude-match)
  userscript-version.js      compareVersion (estilo VM/TM)
  gm-shim.js                 gerador do preludio/shim GM_* e GM.* (strings + testes)
src/background/userscripts/
  store.js                   schema/props em chrome.storage.local
  registry.js                reconcile register/update/unregister ordenado + worlds
  bridge.js                  onUserScriptMessage/Connect, autenticacao por token, roteador
  values.js                  snapshot, commit debounced, broadcast, listeners remotos
  menu.js                    GM_registerMenuCommand por tab/frame/script
  xhr.js                     GM_xmlhttpRequest via offscreen + DNR + keepAlive
  update.js                  checks de update + chrome.alarms
src/offscreen/
  offscreen.html / offscreen.js / xhr.js
src/sidebar/
  scripts-view.js / scripts-ui.js   aba Scripts (lista, editor, install, warnings)
  (confirmacao de alto risco integrada em ui.js/agent.js)
tests/
  userscript-meta.test.js / userscript-match.test.js / userscript-version.test.js /
  gm-shim.test.js (e testes de integracao manual no Chromium)
```

- `content.js` continua responsavel apenas pelas tools do agente; userscripts sao
  injetados via `chrome.userScripts`, nao pelo content script.
- Modulos de logica pura (parser, matcher, version, shim) ficam em `src/core/` com
  testes em `tests/` (`node --test`). Chrome APIs ficam em `background/userscripts/*`,
  `offscreen/*` e modulos de UI.
- Sem build/dependencias; manifests e shim sao gerados como strings em runtime
  (userscripts ja sao codigo remoto por design via User Scripts API).

### Worlds e bridge

- **Default `MAIN`** (pagina): compativel com TM `@sandbox raw` (default no Chrome) e VM
  `auto` (pagina primeiro). `window` e o da pagina; `unsafeWindow = window` quando o
  script declara `@grant unsafeWindow` (scripts que usam o token `unsafeWindow` sao
  classificados como MAIN). `@grant none`: MAIN sem GM_* (apenas `GM_info`). Sem
  `@grant`: lista vazia, apenas `GM_info`.
- **`USER_SCRIPT`**: quando `@inject-into content` ou `@sandbox DOM` (ou override futuro
  de configuracao). Cada script recebe `worldId = "us:" + internalId` e
  `configureWorld({worldId, csp, messaging:true})` antes do registro. CSP do world:
  `script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src * 'unsafe-inline' data: blob:`.
- **Bridge**: userscript companion estatico registrado uma vez em `<all_urls>`,
  `allFrames: true`, `runAt: document_start`, world `USER_SCRIPT` default com
  `messaging:true`, carregando o shim/bridge. Scripts em `MAIN` nao tem `chrome.runtime`
  (spike); falam com o companion pelo DOM compartilhado:
  - leituras sincronas de GM storage usam o snapshot local embutido no proprio codigo;
  - chamadas que precisam da extensao (xhr, persistir valor, menu, tab, clipboard etc.)
    usam um canal DOM com nomes aleatorios por script (evento em DOM + payload em
    dataset/atributo; `detail` de CustomEvent nao cruza worlds);
  - `MAIN` e tratado como nao isolado da pagina (mesma classe de risco do TM raw): a
    pagina pode observar/forjar o canal; nunca colocar segredos confiaveis no shim MAIN
    alem do necessario; documentar no README/UI que scripts com `unsafeWindow`/raw rodam
    no contexto da pagina;
  - `USER_SCRIPT` fala direto via `chrome.runtime.sendMessage`/`connect` (porta longa
    para push) e mantem o token do script no closure do shim.
- **Identidade/autenticacao**: `scriptId` e um id interno estavel (gerado no install);
  cada shim possui token aleatorio associado ao script; mensagens ao background levam
  `{ scriptId, token, ... }` e o background valida o par (sender nao traz scriptId nem
  worldId). `scriptId` nunca deriva de nome/versao.

### Contrato do transporte do shim (Etapa 1)

`src/core/gm-shim.js` gera o codigo do script (preludio + `@require` + codigo do usuario)
e espera no contexto global:

```js
globalThis.__sideagentTransport = {
  send({ scriptId, token, method, args }): Promise<any>,
  onMessage(handler): void,
}
```

- Metodos usados pelo shim: `values.set` (`args: {key, value: raw|null}`), `xhr`,
  `xhrAbort`, `download`, `downloadAbort`, `menu.register`, `menu.unregister`,
  `tab.open`, `tab.close`, `clipboard`, `notification`, `window.close`, `window.focus`.
- Mensagens do transporte para o shim:
  `{ type: 'values', values: { key: raw|null } }` (dispara listeners com `remote=true`);
  `{ type: 'callback', id, event, data }` (eventos de xhr/download/tab/menu/notification).
- Codigos de valor GM: `n` numero, `b` booleano, `s` string, `o` JSON; `null` = remocao.
- Implementacao concreta do transporte fica na Etapa 2 (USER_SCRIPT: messaging/porta;
  MAIN: companion + DOM bridge). O shim e testado em `tests/gm-shim.test.js` com
  transporte fake em `node:vm`.

### Storage e valores GM

- `chrome.storage.local` + permissao `unlimitedStorage` (quota base 10 MB nao limita
  scripts/recursos/valores). Chaves:
  - `us:registry` (ordem/ids/config habilitado),
  - `us:<id>:meta`, `us:<id>:code`, `us:<id>:require` (mapa url->conteudo),
    `us:<id>:resources` (mapa nome->{url,dataBase64}), `us:<id>:values`,
  - chats usam `chat:index` + `chat:<id>` (separados do espaco `us:*`).
- **Valores sincronos**: no registro de cada script o preludio embute um snapshot JSON
  de `values`; `GM_getValue`/`getValues`/`listValues` leem da memoria local. Escritas
  (`GM_setValue`/`setValues`/`deleteValue`/`deleteValues`) atualizam a memoria local e
  enviam ao background, que persiste com debounce (~200 ms), atualiza o snapshot
  registrado para documentos futuros e faz broadcast para portas abertas (abas/frames)
  com `remote=true`.
- **Ordem no update**: como `update()` reposiciona o script no fim (spike), o registry
  reconcilia em lote na ordem desejada (registrar/atualizar a lista ordenada) e a ordem
  resultante deve ter teste de integracao no Chromium. Alterar valores nao pode mudar a
  ordem efetiva de execucao.
- **Formato de valor**: JSON com tipos preservados como VM (`n` numero, `b` booleano,
  `o` objeto, `s` string); `undefined`/`null` em `setValue` = delecao (documentar e
  testar). Values persistem em update de codigo/versao e somem ao remover o script.

### Registro e matching

- Um `register` estatico por script gerenciado: `id: "us-" + internalId`,
  `allFrames: !@noframes`, `runAt` mapeado (`document-start` -> `document_start`,
  `document-end` -> `document_end`, `document-idle` -> `document_idle`; default
  `document_idle` do TM). `document-body`: mapear para `document_end` com warning na v1;
  `document-context-menu`: avisar/rejeitar na v1.
- **Padroes**: derivar `matches` Chrome quando os `@match`/`@include` forem
  representaveis; para extensoes TM/VM (`http*://`, `*` no host, `.tld`, `@include`
  glob/regex, query/hash) registrar com `matches` amplo (`<all_urls>`) e preludio de
  matcher proprio que retorna sem executar o codigo do usuario quando nao casar.
  `includeGlobs` nao e usado para restringir (spike: `matches` obrigatorio e
  `includeGlobs` e OR). `matches` derivado sozinho tambem leva o matcher no preludio
  para garantir semantica exata de exclusao/query/hash.
- **Semantica do matcher** (`userscript-match.js`, base VM `tester.js` + docs TM):
  remover `#hash` da URL; `@match`/`@exclude-match`: scheme `*` = http/https, `http*`
  aceito, host exato/`*.host`/`*`/wildcards, `.tld` por sufixo de dominio valido,
  path com `*`, porta ausente/`:*` = qualquer porta, query/hash ignorados;
  `@include`/`@exclude`: `/.../` = regex case-insensitive, senao glob case-insensitive
  na URL completa sem hash (`*` qualquer sequencia; sem `*` = URL exata; `.tld`
  suportado; includes com `://` tratam host como match); precedencia: excluir por
  `@exclude`/`@exclude-match` > se ha `@match`, usar apenas matches > senao se ha
  `@include`, usar includes > senao casa tudo. Padroes invalidos geram warning/erro de
  instalacao.
- **Ordem**: ordem de instalacao/posicao; registry reconcilia a lista ordenada em lote;
  SPA/soft navigation nao reinjeta (como TM/VM).

### Parser de metadata (`userscript-meta.js`)

- Normalizar BOM/CRLF; aceitar bloco `// ==UserScript==` ... `// ==/UserScript==` com
  texto ao redor (warning); linha `^\s*//\s*@([^\s]+)(?:\s+(.*?))?\s*$`; chaves
  conhecidas com aliases (homepage/homepageURL/website/source; icon/iconURL/defaulticon;
  icon64/icon64URL); desconhecidas ignoradas com warning.
- Localizacao `base:locale` (locale case-insensitive): guardar `i18n` por campo; default
  sem sufixo; consumidor escolhe locale com fallback default.
- Arrays acumulam (`match`, `include`, `exclude`, `exclude-match`, `require`, `resource`,
  `grant`, `connect`, `antifeature`, `compatible`, `tag`); escalares primeiro valor vence;
  flags sem valor (`noframes`, `unwrap`, `top-level-await`); `@resource nome URL` split
  por whitespace; validar `name`, avisar sem `version`, warning para `grant none` junto
  com outros grants; resolver URLs relativas contra URL de instalacao; rejeitar `file:`.
- Contrato: `parseUserscriptMeta(text)` -> `{ meta, metaStr, errors, warnings }` com
  `meta` pluralizado para `GM_info.script` + `options` TM-like; testado com fixtures da
  amostra N=60 (localizacao, SRI, multiplos grants, @include regex/glob).
- `compareVersion(a, b)` estilo VM: chunks separados por `.`, comparacao numerica pelo
  prefixo numerico, pre-release (`-`) menor que release; sem `@version` nao atualiza.

### @require e @resource

- Download no install/update (timeout e limite de tamanho; falha reporta erro);
  resolver relativo a URL de instalacao; rejeitar `file:`; validar fragmentos SRI
  `#sha256=`/`#md5=` quando presentes (falha aborta install/update).
- Bundle do script: preludio do shim + cada `@require` concatenado na ordem declarada
  (separado por `\n`, com `;` quando necessario) + codigo do usuario em IIFE com o
  wrapper do sandbox; headers de metadata em required sao ignorados; GM_* acessivel nos
  requires por compartilharem o mesmo wrapper.
- `@resource nome URL`: baixar no install/update; `GM_getResourceText` devolve texto
  UTF-8; `GM_getResourceURL` devolve `data:<mime>;base64,...` (forma TM). Re-baixar no
  update; em falha manter versao atual.

### Matriz GM_* / GM.* (v1)

| API (aliases `GM.*`) | v1 | Decisao/transporte |
|---|---|---|
| `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_listValues`, `GM_getValues`, `GM_setValues`, `GM_deleteValues` | sim | Snapshot local sincrono + persistencia/broadcast no background; `GM.*` e Promise (`async:true`). |
| `GM_addValueChangeListener`, `GM_removeValueChangeListener` | sim | Diff local + broadcast por porta (`remote=true`); retorna id. |
| `GM_xmlhttpRequest` | sim | `{abort()}`; bridge -> background -> offscreen XHR; DNR de sessao (`declarativeNetRequestWithHostAccess`) para headers/UA/Origin/Cookie e remocao de resposta; keepAlive enquanto pendente; responseTypes text/json/arraybuffer/blob (chunking/base64 ou blob URL); eventos `onload/onerror/ontimeout/onabort/onprogress/onreadystatechange` (onloadstart/loadend best effort); `@connect` enforcement (dominio + subdominios, `self`, `localhost`, IP, `*`; checar URL inicial e final; negar com erro claro). |
| `GM_download` | sim | `{abort()}`; `chrome.downloads`; `(url,name)` ou `details`; callbacks onload/onerror/ontimeout/onprogress. |
| `GM_openInTab` | sim | `chrome.tabs.create`; options `active` (default false TM), `insert`, `loadInBackground`; retorna `{close(), onclose, closed}` correlacionado ao tabId. |
| `GM_setClipboard` | sim | copia via DOM no companion/offscreen (execCommand/navigator.clipboard) com `clipboardWrite`; info texto/html; retorno vazio. |
| `GM_addStyle` | sim | cria `<style>` no DOM da pagina; retorna elemento. |
| `GM_addElement` | sim | cria elemento com atributos/textContent; parent default head para script/link/style/meta; retorna elemento ou null em erro de CSP. |
| `GM_registerMenuCommand` / `GM_unregisterMenuCommand` | sim | retorna id; estado no background por tab/frame/script; exibido na aba Scripts ("comandos da pagina"); callback via bridge; unregister aceita id (TM) ou caption (VM). |
| `GM_notification` | sim | `chrome.notifications` (icone default da extensao); opcoes text/title/tag/image/silent/timeout/url/onclick/ondone; `GM.notification` retorna Promise<boolean> (clicado); `GM_notification` sem retorno. |
| `GM_getResourceText`, `GM_getResourceURL` | sim | leitura de `us:<id>:resources`; URL como data URL base64. |
| `GM_info`, `GM.info` | sim | sempre disponivel; `scriptHandler:'SideAgent'`, `version` (extensao), `scriptMetaStr`, `scriptWillUpdate`, `isIncognito`, `downloadMode`, `sandboxMode`, `script` (name, namespace, version, description, author, grant, matches, includes, excludes, connects, resources, run-at, options...). |
| `GM_log` | sim | `console.log` no contexto do script (com dados do script). |
| `window.close`, `window.focus` | sim se grant | grant obrigatorio; background tabs.remove / tabs.update(focus). |
| `window.onurlchange` | sim | `@grant window.onurlchange`; `window.onurlchange = null` (feature detection) + evento `urlchange` com `{oldURL, newURL}` via webNavigation; suporta MAIN e USER_SCRIPT. |
| `GM_audio` / `GM.audio` | sim | `GM_audio` callback e `GM.audio` Promise (`setMute`, `getState`, `addStateChangeListener`, `removeStateChangeListener`); usa `chrome.tabs` (mutedInfo/audible) e `tabs.onUpdated`. |
| `GM_cookie`, `GM_getTab`/`GM_saveTab`/`GM_getTabs`, `GM_webRequest`, `GM_mcp` | nao (documentado) | fora do escopo escolhido; `GM_fetch` nao existe oficialmente. |

- Exposicao respeita `@grant`: sem `@grant` = lista vazia (so `GM_info`); `@grant none`
  = MAIN sem APIs GM alem de `GM_info`; `@grant unsafeWindow`, `GM_*`, `GM.*`,
  `window.close`/`window.focus` liberam somente o declarado.
- `@connect` enforcement e `@require`/`@resource` SRI sao obrigatorios desde a v1.

### Manifest e permissoes (aplicar no inicio da implementacao)

- `minimum_chrome_version: "138"`.
- Adicionar `permissions`: `unlimitedStorage`, `webNavigation`, `alarms`, `downloads`,
  `notifications`, `offscreen`, `declarativeNetRequestWithHostAccess`, `clipboardWrite`.
- Manter: `activeTab`, `scripting`, `tabs`, `sidePanel`, `storage`, `userScripts`.
- `host_permissions`: `<all_urls>` + Ollama/Basalt (existentes).
- Nao adicionar: `cookies`, `contextMenus`, `webRequest`.
- Onboarding: checar `chrome.userScripts` via try/catch em `getScripts()`; se
  indisponivel, mostrar instrucao do toggle "Allow User Scripts" na pagina de detalhes
  da extensao (Chrome/Chromium 138+).

### UI e confirmacao de alto risco

- Side panel com rail **Chat**, **Scripts**, **Skills**, **MCP** e **Config**. Scripts: lista (icone, nome, versao,
  resumo de matches, habilitado, acoes), detalhe/editor, instalar por URL/colar/drop de
  arquivo, preview de metadata (+ grants/connect/require/resource/warnings), remover,
  checar update manual, visualizar/limpar valores GM e comandos `GM_registerMenuCommand`
  da aba atual.
- **Confirmacao de alto risco**:
  - Agente: `runAgentLoop` ganha hook assincrono `confirmAction(toolCall)` antes de
    executar `execute_script`, `click` e `type` com `submit: true`; o chat mostra card
    com resumo + Confirmar/Cancelar; `Parar` cancela; `get_page_context`, `extract_text`,
    `screenshot` e `type` sem submit seguem sem confirmacao. Testar o hook com fake em
    `tests/agent.test.js`.
  - Userscripts: confirmar instalacao, edicao/salvamento e ativacao com resumo das
    permissoes/grants/connect/requires.
- UI sem framework, modulos em `src/sidebar/`; manter estado do chat atual.

### Update de scripts (v1)

- `@updateURL`/`@downloadURL` com fallback `lastInstallURL`; `none` desabilita; sem
  `@version` nao atualiza.
- `chrome.alarms` periodico (default 6h) + check manual na UI; fetch do `updateURL`
  (se igual ao `downloadURL` e a resposta ja for o script completo, usar direto), parse
  `@version`, comparar; se maior, baixar `downloadURL`/fallback, re-baixar deps, confirmar
  se a origem mudou e reinstalar preservando `values`.
- Interceptacao automatica de `.user.js` implementada em
  `src/background/userscripts/install-intercept.js` + pagina `src/install/install.html/js/css`:
  `webNavigation.onBeforeNavigate` (frame principal, http/https, pathname `*.user.js`)
  redireciona a aba para a pagina interna de confirmacao/instalacao. Toggle
  "Interceptar .user.js" nas Configuracoes (`US_CMD getAutoIntercept/setAutoIntercept`,
  chave `us:autoIntercept`, default ligado). Coexistencia: Chrome nao coordena dois
  gerenciadores; Tampermonkey e SideAgent podem ambos interceptar a mesma navegacao
  (corrida/duas telas) e executar scripts independentes - desligue a interceptacao em um
  deles se quiser comportamento deterministico.

### Itens fora da v1 / QAs residuais

- Documentados fora do escopo: `GM_cookie`, `GM_getTab`/`GM_saveTab`/`GM_getTabs`,
  `GM_webRequest`, `GM_mcp`, `@run-at context-menu`, context menu nativo para comandos de
  menu.
- QA manual/integracao na implementacao: reload da extensao e restart do navegador,
  Edge/Brave/outros Chromium, reativar toggle ON e comportamento de scripts registrados,
  limites/pratica de muitos `worldId`s/scripts, prototipo XHR offscreen+DNR+keepAlive,
  testes de ordem do registry apos `update()`.


## Fases 10 e 11 - Skills, MCP e capability de tool calling

- **Tool capability** (`src/core/tool-capability.js`, `src/sidebar/tool-capability.js`,
  `src/core/provider-errors.js`): cache `toolCapabilities` em `storage.local` por
  `provider::modelo`; probe minimo com tool `ping` (2 tentativas em texto puro), erros
  HTTP tipados (`TOOLS_UNSUPPORTED`, `AUTH_ERROR`, etc.) e atualizacao por runtime
  (`tool_use` real). Com `unsupported`, o turno remove indice/tools de skills e todas as
  tools MCP/helpers para aquele modelo; trocar de modelo reabilita. Config tem status +
  Testar tool calling + Esquecer resultado.
- **Skills** (`src/core/skills.js`, `src/sidebar/skills-store.js`, `skill-tools.js`,
  `skills-view.js`): `skills:index` + `skill:<id>`; frontmatter minimo, validacao de
  arquivos relativos/textuais, avisos de prompt injection, indice compacto no system
  prompt, tools `list_skills`/`read_skill`/`read_skill_file` + mutacoes confirmadas,
  limites por leitura e por turno com cache, importacao arquivo/pasta/paste/URL e export
  JSON. Tela Skills no rail.
- **MCP** (`src/core/mcp-protocol.js`, `src/background/mcp/{manager,http-client}.js`,
  `src/sidebar/{mcp-tools,mcp-view}.js`, `mcp/bridge.mjs`): JSON-RPC 2.0, Streamable
  HTTP/SSE com sessao e notificacoes via offscreen (`mcp.sseEvent`), stdio via sidecar
  Node localhost autenticado por token (spawn sem shell, JSON-RPC line-delimited, SSE
  `/events`), descoberta de tools/resources/prompts, tools dinamicas
  `mcp__<servidor>__<tool>` e helpers `list_mcp_*`/`read_mcp_resource`/`get_mcp_prompt`.
  Politica default `ask` (`allow`/`deny` por tool; `destructiveHint` forca ask), auditoria
  recente, secrets mascarados/redigidos. Background expoe `MSG.MCP_CMD`. Providers
  recebem `tools` dinamicas via `chat(messages, model, {tools})`.
- **Testes**: `tests/skills.test.js`, `tests/skills-store.test.js`, `tests/mcp.test.js`
  (protocolo, HTTP mock, sidecar real com servidor stdio mock), `tests/agent.test.js`
  (politica allow/ask/deny, tools dinamicas, alto risco de skills).


## Fase 7 - Providers externos e locais

- **Registry/config** (`src/providers/registry.js`, `config.js`, `index.js`,
  `src/core/provider-config.js`): catalogo local-first com 13 entradas (Basalt, Ollama,
  presets locais OpenAI-compatible, OpenAI-compatible custom/presets de nuvem, OpenAI,
  Anthropic, Gemini), metadados (`kind`, `local`, `requiresKey`, `defaults`,
  `capabilities.streaming=false`) e `getProvider(id)` unico. Configuracao em
  `providers:config` (storage.local) com segredo opcional em `providers:sessionSecrets`
  (storage.session); ultimo provider/modelo em `providers:last`. BaseURL valida http(s)
  sem credenciais; HTTP so localhost/LAN privada, HTTPS para remoto.
- **Adapters**: `openai-compatible.js` (OpenAI, locais e genericos; `/models`,
  `/chat/completions`), `anthropic.js` (Anthropic e Basalt; `/v1/models`,
  `/v1/messages`), `gemini.js` + `src/core/gemini.js` (`/v1beta/models`,
  `:generateContent`, chave em header `x-goog-api-key`), `ollama.js` (`/api/tags`,
  `/api/chat`). `http.js` centraliza timeout/abort, retry GET 429/5xx e erros tipados
  (`provider-errors.js`) com redacao de segredos. Streaming SSE fica fora da v1
  (proposta pendente no ROADMAP).
- **UI**: tela Provedores no rail (`providers-view.js`), status local testado com
  timeout curto, editor de baseURL/API key/headers/modelo padrao/timeout/preset,
  remover chave e testar conexao; header mantem dropdowns e restaura ultimo
  provider/modelo. Capability cache inclui o endpoint efetivo
  (`provider::model@baseUrl`), invalidando probes quando a baseURL muda.
- **Testes**: `tests/providers-config.test.js` e `tests/providers.test.js` (validacao de
  URL, store local/session, Gemini, OpenAI-compatible, Anthropic/Basalt, Ollama e
  redacao de chave); validado via CDP com servidor OpenAI-compatible mock (models,
  chat, selecao/restauracao e tela Provedores).
