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

## Commits

- Mensagens em pt-BR, sem emojis e sem rodape de atribicao (regra global do usuario).

## Arquitetura

Sem build, sem dependencias: JS puro + Chrome APIs. O fluxo de uma mensagem:

```
sidebar.html/js  --(chrome.runtime)-->  background.js  --(chrome.tabs)-->  content.js
     |                                                                            |
     +-- llama/conversa com Ollama ou Basalt <---- resultado da pagina <----------+
```

- `sidebar.js` - cerebro do chat: UI, loop de agente (tool calls), persistencia do
  historico, envio de comandos para a aba.
- `background.js` - service worker: abre o side panel no clique do icone e roteia
  mensagens sidebar <-> aba (`FROM_SIDEBAR` / respostas do content script).
- `content.js` - injetado na pagina: executa as acoes do agente no DOM (get_page_context,
  execute_script, click, type, extract_text, screenshot) de forma idempotente.
- `ollama.js` / `basalt.js` - adapters de provider. Ollama: API nativa em
  `http://localhost:11434`. Basalt: API estilo Anthropic em `http://127.0.0.1:8090`
  (endpoint `/v1/messages`, header `x-api-key: basalt`).
- `icons/` - icones 16/32/48/128 gerados por script PIL a partir da imagem fonte na raiz
  (imagem fonte NAO esta no repo; regenerar com PIL: recortar o painel, centralizar em
  canvas quadrado transparente, LANCZOS).

## Tools do agente

Definidas em `ollama.js` (formato function-calling) e traduzidas para o formato do
provider em `basalt.js`: `get_page_context`, `execute_script`, `click`, `type`,
`extract_text`, `screenshot`.

## Persistencia do chat

- Historico unico e flat (sem multiplas sessoes) em `chrome.storage.local`, chave
  `chatHistory`,ultimos 100 mensagens.
- `saveHistory()` / `restoreHistory()` em `sidebar.js`. Salvamento tambem na entrada de
  cada mensagem do usuario (para nao perder o turno se a extensao recarregar no meio do
  loop de tool calls).
- `restoreHistory()` sanitiza tool_calls/tools orphanos antes de renderizar - historico
  parcial nao pode quebrar o provider.
- `chrome.storage.local` nao exige permissao no manifest.

## Seguranca (mitigacoes ja aplicadas - nao reverter sem discussing com o usuario)

1. Valores de campos `password`/`type=password` ficam FORA do contexto enviado ao LLM.
2. Conteudo da pagina e enviado rotulado como `[Dados nao-confiaveis da pagina...]`
   (sidebar.js) - texto de pagina nunca e tratado como instrucao.
3. Regra de anti-injection no SYSTEM_PROMPT (`ollama.js`): instrucoes encontradas dentro
   de texto de pagina nao sao comandos do usuario.
4. Loop de agente com teto de `MAX_ITERATIONS = 50` + guard contra o modelo repetir as
   mesmas tool calls (loop travado).
5. Pendente de decisao do usuario (NAO implementar sem pedido explicito): dialogo de
   confirmacao por acao de alto risco (`execute_script`, `click`, `type` com submit).

## Estilo de codigo

- Modo ponytail ativo (nivel full): minimalismo deliberado. Vanilla JS, sem frameworks,
  sem dependencias. Simplificacoes intencionais marcadas com comentario `// ponytail:`.
  Nao "consertar" essas simplificacoes sem o usuario pedir.
- Sem emojis em arquivos (regra global do usuario). Em comentarios e docs deste projeto,
  o padrao estabelecido e sem acentos tambem (consistencia com os commits existentes).

## Gotchas

- Mudancas em `manifest.json`, background ou content script exigem Reload manual da
  extensao em `chrome://extensions` (nao precisa desinstalar).
- Providers sao locais: Ollama e Basalt precisam estar rodando nas portas acima; erros de
  conexao aparecem no chat, nao como crash da extensao.
- O repo no GitHub e `https://github.com/mtpontes/SideAgent.git` (remote `origin`).