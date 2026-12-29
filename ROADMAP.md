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
- Ativacao pelo usuario:
  - Chrome < 138: modo desenvolvedor ligado.
  - Chrome >= 138: toggle "Allow User Scripts" por extensao em
    chrome://extensions/?id=<id>. Com o toggle desligado, chrome.userScripts pode
    existir mas as chamadas lancam erro.
- Checagem de disponibilidade em runtime:
  `try { chrome.userScripts.getScripts(); return true } catch { return false }`
- Worlds: "USER_SCRIPT" (isolado do JS da pagina, isento do CSP da pagina) e
  "MAIN" (compartilha o JS da pagina). Para userscripts: USER_SCRIPT.
- configureWorld({ csp: "script-src 'self'", messaging: true }) antes de injetar
  codigo que faz messaging.
- Messaging dedicado: runtime.onUserScriptMessage / runtime.onUserScriptConnect
  (NAO usar onMessage/onConnect, que sao do content script).
- Scripts sao apagados quando a extensao e atualizada: re-registrar no handler
  runtime.onInstalled com reason === "update".
- API: register([{ id, matches, js: [{ code }] }]). Chrome 135+: InjectionTarget
  (tabId, allFrames, documentIds, frameIds) e InjectionResult (documentId, error,
  frameId, result) para injecao sob demanda.

## Fase 2 - Reproduzir o Tampermonkey (macro do plano)

Componentes (nenhum implementado ainda):

1. Parser do metadata block - regex sobre o cabecalho; extrai name, match/include/
   exclude, grant, run-at, require, resource, connect.
2. Armazenamento - scripts em chrome.storage.local (codigo fonte + metadados +
   enabled). Mesmo padrao do chatHistory: flat e simples.
3. Motor de injecao - `src/background/` (`user-scripts.js`, evoluindo
   `exec-script.js`) chama chrome.userScripts.register() com o codigo do script +
   shim GM_* no world USER_SCRIPT; re-registro no onInstalled("update"); se a API
   nao estiver disponivel (toggle off / Chrome antigo), avisar no chat/UI em vez de
   crashar. Detalhes do mapeamento em `ARCHITECTURE.md`.
4. Shim GM_* - codigo de bootstrap injetado antes do codigo do usuario (gerador
   puro em `src/core/gm-shim.js`), falando com o background via onUserScriptMessage:
   - GM_getValue/setValue/deleteValue/listValues -> chrome.storage.local
   - GM_addStyle/GM_addElement -> DOM direto (world USER_SCRIPT tem DOM)
   - GM_xmlhttpRequest -> fetch no background (host_permissions cobrem @connect)
   - GM_download -> chrome.downloads; GM_notification -> chrome.notifications;
     GM_openInTab -> chrome.tabs.create; GM_setClipboard -> via offscreen document
   - GM_info -> metadados do script
5. UI de gestao (sidebar ou popup) - listar scripts instalados, ativar/desativar,
   editar codigo, remover; instalacao por URL (baixar do GreasyFork, parse,
   salvar) e por colar codigo.
6. Compatibilidade - scripts comuns de Tampermonkey/Violentmonkey devem rodar sem
   mudanca; documentar divergencias (GM_getTab/GM_saveTab sao especificos do TM).

## Fase 3 - Integrar o agente da sidebar com os scripts

- Novas tools do agente (definidas em `src/core/tools.js`, traduzidas para Anthropic
  em `src/core/anthropic.js`):
  - get_scripts - listar scripts instalados (nome, matches, enabled)
  - get_script - codigo-fonte de um script
  - create_script / update_script - escrever/editar script (com metadata block)
  - delete_script / toggle_script - remover / ativar-desativar
- O agente passa a "codar" os userscripts: o usuario descreve o comportamento, o
  agente cria o script, registra via userScripts e testa na aba atual (as tools
  existentes - get_page_context, execute_script - continuam valendo para verificar).
- Depuracao: o agente ve o efeito dos scripts no DOM via get_page_context e pode
  receber GM_log sem o usuario abrir DevTools.
- Seguranca: userscript e codigo arbitrario rodando no mundo da pagina - mesma
  classe de risco do execute_script. As mitigacoes existentes continuam valendo
  (campos password fora do contexto, rotulo de dados nao-confiaveis, anti-injection
  no SYSTEM_PROMPT, teto de iteracoes). O dialogo de confirmacao para acoes de alto
  risco continua pendente de decisao do usuario - nao implementar sem pedido.

## Status e proximos passos

- Fase 0 concluida em 2026-12-28 (arquitetura + refactor; ver `ARCHITECTURE.md`).
- Fase 1: pesquisa concluida em 2026-12-28. Nenhuma implementacao da fase 2 iniciada.
- Ordem sugerida de implementacao da fase 2 (cada passo validavel no Chrome):
  1. Parser de metadata + armazenamento + UI minima de listagem
  2. Injecao via chrome.userScripts + shim GM nucleo (storage + addStyle + log)
  3. GM_xmlhttpRequest/download/notification + instalacao por URL do GreasyFork
  4. Tools do agente (fase 3) + ciclo "agente escreve e testa script"
- Decisoes em aberto:
  - Escopo do shim GM_*: nucleo (~15 APIs) vs quase completo
  - @require/@resource na v1 ou depois
  - Experiencia de instalacao: colar codigo vs URL vs ambos
  - Confirmacao de acoes de alto risco (pendente do usuario, regra de seguranca)

## Fontes

- https://developer.chrome.com/docs/extensions/reference/api/userScripts (2026-12-28)
- Documentacao do Tampermonkey (documentation.php, paginas GM_*, v5.x) - consultada
  na descoberta desta sessao
- Documentacao do Violentmonkey - consultada na descoberta desta sessao

## Descoberta aprofundada (segunda passada, 2026-12-28)

Referencia sintetizada: `.artifacts/DISCOVERY.md` (7 areas, fontes, implicacoes por
fase). Relatorios brutos em `.artifacts/*.md`. O diretorio `.artifacts/` e ignorado
pelo git (nao versionado).