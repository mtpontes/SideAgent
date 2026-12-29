# ROADMAP - SideAgent como Tampermonkey com agente de IA

Meta: transformar o SideAgent num "Tampermonkey assistido por IA" - um gerenciador de
userscripts MV3 que executa scripts compativeis com Tampermonkey/Violentmonkey
(instalaveis do GreasyFork e afins) e cujo agente da sidebar consegue criar, editar e
depurar esses scripts por conversacao, em vez de o usuario codar na mao.

Fases:

0. Fundacao: definicao de arquitetura e refactor geral (primeira demanda; concluida)
1. Estudar o Tampermonkey
2. Reproduzir o Tampermonkey
3. Integrar o agente da sidebar com os scripts
4. Verificar se é possível o ter acesso as chamadas de rede

Fases 1-3 definidas pelo usuario em 2026-12-28; fase 0 adicionada como pre-requisito
antes de qualquer expansao.

Este documento e a descoberta completa da fase 1 + o plano macro das fases 2 e 3.
A definicao de arquitetura vigente e o registro da fase 0 estao em `ARCHITECTURE.md`.

## Fase 0 - Fundacao: arquitetura e refactor geral (concluida)

Primeira demanda antes de expandir o projeto: definir uma arquitetura escalavel para
as fases 2 e 3 (e features futuras) e refatorar o codigo para ela, sem mudar o
comportamento da extensao. Documento de referencia: `ARCHITECTURE.md`.

Escopo:

- [x] Discovery da arquitetura anterior: acoplamento por globais e ordem de `<script>`,
  `sidebar.js` como monolito, contrato de provider implicito, duplicacao no
  `test-basalt.html`, strings de protocolo espalhadas, guard do `content.js` inefetivo
  na re-injecao e ausencia de testes/`package.json`.
- [x] ES modules nativos (sidebar `type="module"`, service worker `type="module"`),
  sem bundler e sem dependencias.
- [x] Separacao em camadas: `src/core` puro (tools, anthropic, history),
  `src/providers` (registry + adapters), `src/sidebar` (main, ui, agent, page,
  storage), `src/background` (index, exec-script), `src/content` (classico, IIFE) e
  `src/shared/constants.js`.
- [x] Correcoes encontradas no caminho: indice da sanitizacao de historico (assistant
  com tool_calls podia nao ser removido e travar a restauracao) e guard de re-injecao
  do content script (IIFE com guard no topo).
- [x] Testes com `node --test` (conversao Anthropic, historico, loop de agente) e
  `package.json` minimo sem dependencias.
- [x] Remocao do `test-basalt.html` (duplicava o cliente Basalt e estava defasado).
- [x] Atualizacao de `AGENTS.md`, `README.md` e criacao de `ARCHITECTURE.md`.

Criterio de conclusao: comportamento atual preservado, `npm test` passando e extensao
validada no Chrome (providers, tool calls, execute_script, historico, cancelar loop).

Estado: concluida em 2026-12-28. Proxima etapa: Fase 2.

## Fase 1 - Descoberta

### 1.1 Bloco de metadata (formato de userscript)

Cabecalho entre `// ==UserScript==` e `// ==/UserScript==`. Campos relevantes:

Identidade:
- @name, @namespace, @version, @description, @author, @license, @copyright
- @icon, @icon64 (URLs de icone)

Alcance (onde o script roda):
- @match - padrao de URL (esquema://host/caminho, curinga *, sem query string)
- @include - regex de URL (mais flexivel, mais lento)
- @exclude - URLs a excluir (prioridade sobre match/include)
- @exclude-match - idem, formato @match
- @noframes - so no top frame, nao em iframes

Execucao:
- @run-at - document-start | document-end | document-idle
- @grant - whitelist de APIs GM_* expostas ao script (none = sem GM_*)
- @require - carrega bibliotecas externas antes do script (ex.: jQuery)
- @resource - recursos embutidos no script (lidos via GM_getResourceText/URL)
- @connect - dominios que o GM_xmlhttpRequest pode alcancar
- @run-in / @sandbox - variantes de world/sandbox (TM)

Manutencao:
- @updateURL, @downloadURL, @supportURL, @homepageURL - verificacao de updates

Descoberta importante: nao existe API GM para gerenciar outros scripts (nao ha
GM_listScripts/GM_saveScript na documentacao do TM). O CRUD de scripts e
responsabilidade do nosso proprio codigo (background via chrome.userScripts +
storage), nao do shim GM_*. Alternativas descartadas na pesquisa: CRUD via
postMessage (userscript nao alcanca outros userscripts) e chrome.management
(lista extensoes, nao edita codigo).

### 1.2 Inventario das APIs GM_* (documentacao do Tampermonkey v5.x)

Nucleo (suportado por TM e Violentmonkey):
- DOM/estilo: GM_addStyle, GM_addElement, GM_getResourceText, GM_getResourceURL
- Storage: GM_getValue, GM_setValue, GM_deleteValue, GM_listValues,
  GM_addValueChangeListener, GM_removeValueChangeListener
- Rede: GM_xmlhttpRequest, GM_download
- UI/integracao: GM_notification, GM_registerMenuCommand, GM_setClipboard,
  GM_openInTab, GM_log, GM_info
- Estado de aba: GM_getTab, GM_saveTab (especifico do TM)

Adicoes mais novas do TM:
- v5.3+: GM_setValues, GM_getValues, GM_deleteValues (lotes)
- v5.4+: GM_audio (setMute, getState, add/removeStateChangeListener)
- GM_unregisterMenuCommand, GM_getTabs, GM_close
- GM_cookie / GM_getCookie / GM_setCookie / GM_deleteCookie (cookies)
- GM_getMetadata (metadados do script atual)
- GM_webRequest (observacao/bloqueio de requests)
- GM_fetch - RESOLVIDO: nao existe em nenhum manager (TM, VM, Greasemonkey; issue TM
  #1977 fechada sem implementacao). Se precisar, e wrapper proprio sobre GM_xmlhttpRequest

Implicacao: o shim GM_* cobre o nucleo primeiro; o resto entra por demanda. Medido em
amostra de 60 scripts do GreasyFork (2026-12-28, `.artifacts/greasyfork-usage.md`): o
nucleo real e storage get/setValue (~47%), GM_xmlhttpRequest (~45%), GM_addStyle (~35%),
GM_registerMenuCommand (~30%); GM_notification e Tier 3 (~5%), nao core. @updateURL/
@downloadURL tem ocorrencia zero na amostra (GF gerencia updates pela propria infra).

### 1.3 MV3: chrome.userScripts

Fonte: https://developer.chrome.com/docs/extensions/reference/api/userScripts
(consulta 2026-12-28).

- MV3 removeu codigo hospedado remotamente; userScripts e o mecanismo oficial do
  Chrome para executar codigo de usuario dentro da extensao (caminho usado pelo
  AdGuard).
- Requisitos: permissao "userScripts" + host_permissions no manifest;
  minimum_chrome_version "120". MV3+ desde o Chrome 148.
- NAO e restrito a enterprise: qualquer extensao pode pedir a permissao
  (verificado na documentacao oficial).
- Ativacao pelo usuario: Chrome/Chromium 138+ com toggle "Allow User Scripts" por
  extensao em chrome://extensions/?id=<id>. Baseline decidida para a Fase 2:
  `minimum_chrome_version: "138"`, sem caminhos legados de Developer Mode. Com o
  toggle desligado `chrome.userScripts` fica `undefined` em novo contexto e scripts
  ja registrados param de executar (spike Chrome 159).
- Checagem de disponibilidade em runtime:
  `try { chrome.userScripts.getScripts(); return true } catch { return false }`
- Worlds: "USER_SCRIPT" (isolado do JS da pagina, isento do CSP) e "MAIN"
  (compartilha o JS da pagina). Decisao para usuarioscripts: default MAIN (compat
  TM raw / VM auto); USER_SCRIPT para `@inject-into content` / `@sandbox DOM`.
- configureWorld({ worldId?, csp, messaging: true }) antes de injetar codigo que faz
  messaging; worldId por script no USER_SCRIPT isola globais (spike).
- Messaging dedicado: runtime.onUserScriptMessage / runtime.onUserScriptConnect
  (NAO usar onMessage/onConnect, que sao do content script).
- Scripts sao apagados quando a extensao e atualizada: re-registrar no handler
  runtime.onInstalled com reason === "update" (reload de extensao descompactada
  tambem dispara reason "update").
- API: register/update/unregister/getScripts/execute/configureWorld (sem
  `updateScripts`/`enabled`); `update()` aceita js novo no Chrome 159 mas move o
  script para o fim da ordem de execucao (ver ARCHITECTURE.md).

### 1.4 Revisao do discovery (2026-12-29) - lacunas fechadas

Revisao completa em `.artifacts/gap-review.md`; fechamento detalhado em
`.artifacts/discovery-closure.md`; resultados de spike real no Chrome 159 em
`.artifacts/spike-results.md` (artefatos nao versionados). Correcoes aplicadas ao
`DISCOVERY.md`: `chrome.userScripts` usa `update()` (nao `updateScripts`), `register`
retorna `Promise<void>`, nao existe campo `enabled` (desativar = unregister), `execute()`
recebe `js` + `target` (nao `scriptId`), worlds sao `USER_SCRIPT`/`MAIN`, reload de
extensao descompactada dispara `onInstalled("update")`, `MessageSender` nao identifica o
script, e `GM.*`/`unsafeWindow`/@grant none existem na amostra (14/60 usam GM.*; 25/60
usam unsafeWindow; 15/60 tem @grant none; 37/60 tem metadados localizados).

As 20 lacunas do gap-review foram fechadas em design, pesquisa ou spike. Decisoes
principais (detalhes e contratos em `ARCHITECTURE.md`, secao "Fase 2 - Userscripts"):

- Worlds: default MAIN para compatibilidade; USER_SCRIPT (com `worldId` por script) para
  `@inject-into content` / `@sandbox DOM`; companion em USER_SCRIPT faz bridge DOM
  sincrono para scripts MAIN (CustomEvent.detail nao cruza worlds; dataset/evento
  funciona; pagina consegue observar -> MAIN e raw como TM raw).
- Storage sincrono: snapshot de GM values embutido no codigo registrado; `update(js)`
  funciona em documento novo mas reposiciona o script -> registry reconcilia em lote
  ordenado; values em `chrome.storage.local` + `unlimitedStorage`, commit debounced,
  broadcast por porta.
- Registro/matching: registro estatico por script; matcher puro proprio para extensoes
  TM/VM (http*://, `*` no host, `.tld`, @include glob/regex, excludes/query/hash) com
  preludio de checagem; `includeGlobs` nao substitui `matches`; default `document-idle`;
  `allFrames` true salvo `@noframes`.
- Decisoes do usuario: Chrome 138+ sem legado; shim Tier 1/2 + `GM.*`; `@require` e
  `@resource` na v1; confirmacao de alto risco (agente e userscripts); interceptacao
  automatica `.user.js` depois da v1 (v1: URL, colar, drop).
- GM_xmlhttpRequest: offscreen XHR + DNR de sessao + keepAlive; @connect enforcement.
- Parser/metadata, permissoes, seguranca/isolamento, UI (abas Chat/Scripts), update por
  alarms e matriz GM_* documentados em `ARCHITECTURE.md`.

QAs que ficam para a implementacao/validacao manual (nao bloqueiam iniciar a Fase 2):
reload da extensao/restart do navegador, Edge/Brave/outros Chromium, reativar toggle ON
com scripts registrados, limites de muitos worlds/scripts, prototipo XHR offscreen e
testes de ordem do registry apos update.

## Fase 2 - Reproduzir o Tampermonkey (macro do plano)

Componentes (nenhum implementado ainda; arquitetura detalhada em `ARCHITECTURE.md`):

1. Parser do metadata block - regex sobre o cabecalho; extrai name, match/include/
   exclude, grant, run-at, require, resource, connect (spec em ARCHITECTURE.md).
2. Armazenamento - scripts em chrome.storage.local (id interno estavel, metadados,
   codigo, requires/resources, values, enabled no registry), com `unlimitedStorage`.
3. Motor de injecao - modulo `src/background/userscripts/` (registry) chama
   chrome.userScripts.register/update/unregister com codigo + shim; worlds por script
   (default MAIN, USER_SCRIPT por worldId quando sandbox DOM/content); re-registro em
   onInstalled("update"); se a API nao estiver disponivel, avisar na UI em vez de
   crashar. Detalhes em `ARCHITECTURE.md`.
4. Shim GM_* - codigo de bootstrap injetado antes do codigo do usuario (gerador
   puro em `src/core/gm-shim.js`), falando com o background via onUserScriptMessage /
   onUserScriptConnect (USER_SCRIPT) ou bridge DOM pelo companion (MAIN):
   - GM_getValue/setValue/deleteValue/listValues -> snapshot local + chrome.storage.local
   - GM_addStyle/GM_addElement -> DOM direto (os dois worlds tem DOM)
   - GM_xmlhttpRequest -> offscreen document XHR + DNR de sessao + keepAlive;
     enforcement de @connect
   - GM_download -> chrome.downloads; GM_notification -> chrome.notifications;
     GM_openInTab -> chrome.tabs.create; GM_setClipboard -> DOM/clipboardWrite
   - GM_info -> metadados do script; aliases GM.* para todas as APIs v1
   - @require/@resource baixados no install/update e embutidos/expostos no bundle
5. UI de gestao (side panel, aba Scripts) - listar scripts instalados, ativar/desativar,
   editar codigo, remover; instalacao por URL, colar codigo e drop de arquivo;
   confirmacao de alto risco; update por alarms (6h) e manual.
6. Compatibilidade - scripts comuns de Tampermonkey/Violentmonkey devem rodar sem
   mudanca; documentar divergencias (GM_getTab/GM_saveTab, GM_cookie, GM_audio,
   GM_webRequest e window.onurlchange ficam pos-v1; interceptacao .user.js pos-v1).

## Fase 3 - Integrar o agente da sidebar com os scripts (implementada)

- Tools do agente (definidas em `src/core/tools.js`, traduzidas para Anthropic
  em `src/core/anthropic.js`, roteadas em `src/sidebar/userscript-tools.js`):
  - get_scripts - listar scripts instalados (id, nome, namespace, versao, matches,
    enabled, pendingUpdate)
  - get_script - codigo-fonte e metadados de um script
  - create_script / update_script - escrever/editar script (com metadata block)
  - delete_script / toggle_script - remover / ativar-desativar
  - check_update / apply_update - verificar e aplicar update disponivel
  - get_script_logs - logs recentes de GM_log por aba/script
- O agente "coda" os userscripts: descreve o comportamento, cria/edita o script,
  registra via userScripts e testa na aba atual (get_page_context/execute_script
  continuam valendo para verificar).
- Depuracao: o agente ve o efeito dos scripts no DOM via get_page_context e recebe
  GM_log sem abrir DevTools (buffer no background + `get_script_logs`).
- Seguranca: userscript e codigo arbitrario - mitigacoes existentes mantidas
  (password fora do contexto, dados nao-confiaveis rotulados, anti-injection,
  teto de iteracoes). Confirmacao de alto risco: dialogos para execute_script,
  click, type com submit, create/update/delete/toggle/apply_update.

Status Fase 3 (2026-12-29): concluida (validacao manual pelo usuario).
- [x] 9 tools + SYSTEM_PROMPT + roteamento US_CMD
- [x] confirmacoes de alto risco no loop do agente
- [x] captura de GM_log sem DevTools
- [x] testes unitarios (64) e harness CDP (install/worlds/snapshot/XHR/menu/UI/toggle/logs)
- [x] validacao manual com provider real (Basalt/Ollama) pelo usuario
- [x] QA manual residual (reload/restart, Edge/Brave, download/notificacao/clipboard,
  update remoto) pelo usuario
- [ ] commit das extensoes pos-v1 e release `release/x.x.x`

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

## Status e proximos passos

- Fase 0 concluida em 2026-12-28 (arquitetura + refactor; ver `ARCHITECTURE.md`).
- Fase 1 concluida: pesquisa em 2026-12-28, revisao em 2026-12-29 e fechamento das 20
  lacunas (research + spike Chrome 159) em `.artifacts/discovery-closure.md` e
  `.artifacts/spike-results.md`.
- Fase 2 implementada em 2026-12-29 (etapas 1-4): manifest com Chrome 138+ e permissoes;
  core puro (`userscript-version/meta/match/config/connect/update/gm-shim`) com testes;
  store/registry/bridge/values, worlds MAIN/USER_SCRIPT + transportes/companion, UI Scripts
  (instalar por URL/colar/drop, editar, valores, menus, toggle, remover, confirmacoes),
  confirmacao de alto risco do agente, update por `@updateURL`/alarms (aplicar confirmado),
  offscreen XHR + DNR/@connect, downloads/notifications/clipboard/tabs.
  Validado em Chromium 159 headless (integracao: install, snapshot sincrono, duas abas,
  USER_SCRIPT, XHR/offscreen, menu/invoke, UI Scripts, toggle) e `npm test` (54 testes).
- Decisoes de produto fechadas: Chrome 138+ sem legado; shim Tier 1/2 + GM.*;
  @require/@resource na v1; confirmacao de alto risco; instalacao v1 por URL/colar/drop
  (interceptacao .user.js pos-v1); UI em abas Chat/Scripts.
- Fase 2 etapas 1-4 concluidas (ver acima).
- Extensoes pos-v1 implementadas em 2026-12-29: `window.onurlchange`, `GM_audio`/`GM.audio`
  e interceptacao automatica de `.user.js` (pagina interna de instalacao + toggle na aba
  Scripts), validadas no harness CDP (SPA `urlchange`, mute/estado de audio, interceptacao
  on/off). Fora do escopo documentado: `GM_cookie`, `GM_getTab`/`GM_saveTab`/`GM_getTabs`,
  `GM_webRequest`, `GM_mcp`.
- Fase 3 implementada em 2026-12-29: tools do agente (`get_scripts`, `get_script`,
  `create_script`, `update_script`, `delete_script`, `toggle_script`, `check_update`,
  `apply_update`, `get_script_logs`) via `src/sidebar/userscript-tools.js`; confirmacao de
  alto risco para mutacoes (`confirmAction`); `GM_log` capturado no background e exposto
  por `get_script_logs`; prompt do sistema atualizado; testes unitarios (64) e harness CDP
  (install, worlds, snapshot, @require/@resource, XHR, menu, UI, toggle, logs) passando.
  `get_scripts` inclui matches no resumo.
- Fase 3 concluida em 2026-12-29: validacao manual com provider real e QAs residuais
  feitas pelo usuario. Pendente apenas commit das extensoes pos-v1 e release
  `release/x.x.x`.
- Fase 4 (opcional): servidor MCP local para agentes externos - ver secao propria acima;
  nao iniciada.

## Fontes

- https://developer.chrome.com/docs/extensions/reference/api/userScripts (2026-12-28)
- Documentacao do Tampermonkey (documentation.php, paginas GM_*, v5.x) - consultada
  na descoberta desta sessao
- Documentacao do Violentmonkey - consultada na descoberta desta sessao

## Descoberta aprofundada (segunda passada, 2026-12-28)

Referencia sintetizada: `.artifacts/DISCOVERY.md` (7 areas, fontes, implicacoes por
fase). Relatorios brutos em `.artifacts/*.md`. O diretorio `.artifacts/` e ignorado
pelo git (nao versionado).