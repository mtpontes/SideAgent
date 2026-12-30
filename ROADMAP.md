# ROADMAP - SideAgent como Tampermonkey com agente de IA

Meta: transformar o SideAgent num "Tampermonkey assistido por IA" - um gerenciador de
userscripts MV3 que executa scripts compativeis com Tampermonkey/Violentmonkey
(instalaveis do GreasyFork e afins) e cujo agente da sidebar consegue criar, editar e
depurar esses scripts por conversacao, em vez de o usuario codar na mao.

Este arquivo lista apenas o que ainda falta implementar: Fase 4 (opcional) e os itens
restantes das Fases 13, 14 e 16. Fases 7b, 8 e 9 foram adiadas para
`.artifacts/ROADMAP-DEFERRED.md` (talvez algum dia). O historico das fases ja
concluidas (0, 1, 2, 3, 5, 6, 7, 10, 11, 12, 15, 17 e 13.1/14.2/16.1), descoberta,
fontes e decisoes de produto fica em `.artifacts/ROADMAP-IMPLEMENTED.md` (nao
versionado). A definicao de arquitetura vigente esta em `ARCHITECTURE.md`.

## Sumario das fases pendentes

- **Fase 4 - Servidor MCP local (opcional)**: expor o SideAgent como servidor MCP para
  agentes externos na maquina, via sidecar local com pareamento e autorizacao por aba.
  Status: nao iniciada.
- **Fase 13 - UX do chat**: faltam 13.2 (tokens/custo por turno) e 13.3 (trilha de
  atividade do agente). 13.1 (quick actions) entregue.
- **Fase 14 - Capacidades avancadas do agente**: faltam 14.1 (multi-abas) e 14.3
  (`undo_last_action`). 14.2 (cache de tool results) entregue.
- **Fase 16 - Seguranca**: falta 16.2 (rate limiting com backoff). 16.1 (modo seguro)
  entregue.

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


## Fase 13 - UX do chat (quick actions, custo por turno e trilha de atividade)

Objetivo: reduzir friccao no uso diario e dar visibilidade ao que o agente fez durante o
turno, sem poluir o chat.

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
- Fase 13: faltam 13.2 (tokens/custo por turno) e 13.3 (trilha de atividade do agente);
  13.1 entregue.
- Fase 14: faltam 14.1 (multi-abas) e 14.3 (`undo_last_action`); 14.2 entregue.
- Fase 16: falta 16.2 (rate limiting com backoff); 16.1 entregue.
- Adiadas (`.artifacts/ROADMAP-DEFERRED.md`): Fase 7b (streaming SSE), Fase 8
  (automacoes estilo Puppeteer) e Fase 9 (schedules/cron).
