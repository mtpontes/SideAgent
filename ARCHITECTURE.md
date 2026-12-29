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
  providers/
    index.js                   PROVIDERS (registry) + getProvider; ordem = ordem na UI
    ollama.js                  adapter Ollama (API nativa, localhost:11434)
    basalt.js                  adapter Basalt (API Anthropic local, 127.0.0.1:8090)
  sidebar/
    sidebar.html / sidebar.css UI do side panel
    main.js                    entry: estado, eventos, init, orquestracao
    ui.js                      refs DOM + render (mensagens, status, selects)
    agent.js                   loop de tool calls (provider-agnostic, testavel)
    page.js                    injecao do content script, sendToPage, screenshot, tool call
    storage.js                 leitura/escrita do chatHistory em chrome.storage.local
  background/
    index.js                   entry do service worker: configureWorld, onClicked, roteador
    exec-script.js             execInPage via chrome.userScripts (ponto de extensao da fase 2)
  content/
    content.js                 acoes no DOM (get_page_context, execute_script, click, type, extract_text)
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
  salva/restaura histórico e contexto inicial da aba.
- `sidebar/agent.js` - loop de tool calls com hooks (`onToolCall`, `onAssistant`,
  `onError`, `onStatus`), guard de loop repetido, teto de iteracoes, truncamento e
  cancelamento. Nao conhece DOM, chrome nem provider concreto.
- `sidebar/page.js` - re-injeta o content script antes de cada chamada (auto-recuperacao
  apos reload da aba), envia `TO_PAGE` e trata `screenshot` via `captureVisibleTab`.
- `sidebar/storage.js` - persistencia (`chatHistory`), aplicando sanitizacao no load e
  limite no save.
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
  -> salva mensagem do usuario em chatHistory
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
  -> salva chatHistory, ui.setProcessing(false)
```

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

### Persistencia

- Chave unica `chatHistory` em `chrome.storage.local` (lista flat, ultimas 100 mensagens).
- Grava ja na entrada da mensagem do usuario e ao final do turno.
- No load, `sanitizeHistory` remove turnos parciais de tool calls antes de renderizar.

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
  `click`, `type`, `extract_text`; `screenshot` e tratado na sidebar) sao contrato
  duplicado proposital. Ao mudar um nome, atualize ambos os lados.

### Resultados das actions do content

- Sucesso: `{ success: true, ... }`; falha: `{ success: false, error }` (exceto
  `get_page_context`, que retorna o objeto de contexto direto, e `extract_text`.
- Erros do roteamento no background chegam como `{ error }` (comportamento preservado
  da versao anterior; normalizar isso e debito opcional).

### Storage e limites

- `STORAGE_KEYS.CHAT_HISTORY = 'chatHistory'`.
- `LIMITS`: `MAX_ITERATIONS=50`, `MAX_TOOL_RESULT_CHARS=3000`, `MAX_SAVED_MESSAGES=100`.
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
