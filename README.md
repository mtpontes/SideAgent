# SideAgent - Agente para Manipulacao de Paginas

Extensao Chrome que permite interagir com um agente de IA via Sidebar e manipular elementos da pagina atual.

Propositalmente, o SideAgent e um **Tampermonkey assistido por IA**: foi pensado para ser
Tampermonkey-friendly, com gerenciador de userscripts integrado, compatibilidade com a
sintaxe/metadata do Tampermonkey (`@match`, `@include`, `@exclude`, `@grant`, `@require`,
`@resource`, `@run-at`, `@connect`, `GM_*` e `GM.*`) e interceptacao automatica da instalacao
de scripts `.user.js`. O agente cria, edita e depura userscripts, e acoes temporarias feitas
na pagina podem virar scripts permanentes.

## Features

- **Provedores**: locais-first (Basalt, Ollama, LM Studio, vLLM, llama.cpp server, LocalAI, Jan, text-generation-webui, KoboldCpp), OpenAI-compatible custom/presets (OpenRouter, Groq, Together, DeepSeek, Mistral, xAI), OpenAI, Anthropic e Gemini
- **Manipulacao total do DOM**: o agente pode executar JavaScript arbitrario na pagina
- **Tool calls nativas**: clique, digitar, extrair texto, screenshot e script customizado
- **Modelos dinamicos**: lista automaticamente os modelos disponiveis em cada provider
- **Contexto de pagina**: o agente ve automaticamente a pagina onde esta
- **Contexto por modelo (experimental, flag desligada por padrao)**: flag nas
  Configuracoes (default desligada) para estimar tokens, adaptar historico/tool results a
  janela do modelo, detectar/catalogar contexto (Ollama `/api/ps`, Gemini, etc.), permitir
  override manual e exibir diagnostico/medidor; quando desligada mantem o envio anterior
- **Selecao de elementos**: modo inspetor na pagina com destaque persistente, badges
  numerados, hover/tooltip, clicar de novo remove o item, lista na sidebar
  (remover/limpar/hover destaca) e acesso do
  agente por `get_selected_elements`/`selectedElements` para referenciar "elemento N"
- **Navegacao por rail**: painel lateral fixo com telas Chat, Scripts, Skills, MCP, Provedores e Config (agrupada em secoes recolhiveis)
- **Multiplos chats**: historico de conversas com lista, busca, fixar, arquivar, duplicar,
  renomear, excluir, exportar/importar JSON e migracao do historico antigo; cada chat tem
  seu proprio contexto e o rail lembra a tela/conversa/script abertos
- **Temas**: escuro neutro (padrao) e Shades of Purple (inspirado no tema VS Code),
  selecionaveis na tela Config; tokens/componentes em `src/styles` e guia em
  `DESIGN_SYSTEM.md`
- **Contexto automatico**: atualiza o contexto da pagina ao trocar de aba/navegar e antes de
  enviar mensagens (ativavel/desativavel nas configuracoes); indicador de pagina e status
  de conexao ao vivo no header
- **Gerenciador de userscripts (Tampermonkey-friendly)**: aba Scripts na sidebar para
  instalar por URL/colar/drop, editar, ativar/desativar, remover, ver valores GM/menus/updates;
  compativel com sintaxe, metadata e APIs do Tampermonkey (`GM_getValue`/`GM_setValue`,
  `GM_xmlhttpRequest`, `GM_download`, `GM_openInTab`, `GM_setClipboard`, `GM_addStyle`,
  `GM_addElement`, `GM_registerMenuCommand`, `GM_notification`, `GM_getResourceText`/`URL`,
  `GM_info`, `GM_log`, `GM_audio`/`GM.audio`, `window.onurlchange`, entre outras); o agente
  tambem cria, edita e depura userscripts (com confirmacao de alto risco); interceptacao
  automatica de `.user.js` (pagina de instalacao propria, com toggle na tela Config)
- **Skills**: tela propria para criar/importar/editar/exportar skills (`SKILL.md` +
  arquivos de referencia); o agente recebe indice compacto no prompt e usa tools
  `list_skills`/`read_skill`/`read_skill_file` + mutacoes confirmadas; skills com
  `quickAction: true` no frontmatter viram quick actions
- **Quick actions**: a bolinha de brilhos acima do botao enviar abre um popover com
  "Selecionar elementos"/"Parar selecao" (picker) e quick actions (Resumir pagina, Extrair
  links, Tirar screenshot e skills marcadas); tambem acessiveis pelo menu `+`; quick
  actions preenchem o input sem enviar; ordem/visibilidade gerenciadas em Config
- **Acoes nas mensagens**: respostas do agente tem botao de copiar; a ultima resposta
  pode ser regenerada (remove o ultimo turno e reenvia o mesmo pedido ao modelo); blocos
  de codigo tem cabecalho com botao Copiar; feedback via toast
- **Script permanente a partir de execute_script**: apos uma mudanca temporaria
  bem-sucedida o chat mostra o card "Transformar em script permanente?" (Criar script
  permanente / Agora nao); o userscript e gerado com metadata da pagina atual (@name do
  titulo, @match da URL, @version 1.0.0) e instalado via confirmacao; a oferta fica
  pendente entre turnos ate o usuario decidir e e suprimida quando o turno ja
  cria/atualiza um userscript
- **Modo seguro**: com `ui:safeMode` ligado, `execute_script` que toca superficies
  sensiveis (rede, cookie, storage, `chrome.*`, `eval`) exige confirmacao informada,
  mesmo com execucao automatica liberada
- **Cache de tool results**: leituras repetidas identicas (`get_page_context`,
  `extract_text`, `extract_links`, `extract_table`, `get_selected_elements`) reutilizam
  o resultado por 15s, por aba, sem persistencia
- **MCP (cliente)**: tela propria para servidores MCP HTTP/SSE e stdio (via bridge local
  `node mcp/bridge.mjs --port 8765 --token <token>`, Node 22 sem dependencias); tools
  dinamicas `mcp__servidor__tool` com politica ask/allow/deny, resources/prompts e auditoria
- **Tool capability por modelo**: probe de tool calling persistido por provider/modelo/endpoint;
  quando o modelo nao suporta, skills e MCP ficam desativados apenas para ele (troque de
  modelo ou reteste em Config)
- **Tela Provedores**: baseURL, API key (storage.local ou apenas sessao), headers extras,
  modelo padrao, presets locais/OpenAI-compatible, testar conexao e status online/offline;
  ultimo provider/modelo lembrado; sem streaming SSE na v1

## Instalacao

1. Abra `chrome://extensions/`
2. Ative "Modo do desenvolvedor" (canto superior direito)
3. Clique em "Carregar sem compactacao"
4. Selecione a pasta `SideAgent`

## Uso

### Provider: Ollama

1. Instale o Ollama: https://ollama.ai
2. Instale um modelo: `ollama pull llama3.1`
3. Inicie o servidor: `ollama serve`
4. Abra a sidebar da extensao
5. Selecione "Ollama" no dropdown de provider

### Provider: Basalt

1. Basalt deve estar rodando em `http://127.0.0.1:8090`
2. Abra a sidebar da extensao
3. Selecione "Basalt" no dropdown de provider
4. O modelo sera carregado automaticamente

### Outros providers

Abra a tela **Provedores** no rail para configurar:

- locais OpenAI-compatible: LM Studio (`:1234/v1`), vLLM (`:8000/v1`), llama.cpp server
  (`:8080/v1`), LocalAI (`:8080/v1`), Jan (`:1337/v1`), text-generation-webui (`:5000/v1`),
  KoboldCpp (`:5001/v1`) e OpenAI-compatible custom;
- nuvem: OpenAI, Anthropic, Gemini e presets OpenAI-compatible (OpenRouter, Groq, Together,
  DeepSeek, Mistral, xAI);
- API key: por padrao em `chrome.storage.local` (mascarada), ou apenas na sessao
  (`chrome.storage.session`) desmarcando "Salvar chave neste navegador"; botao para remover.
- BaseURL remota exige HTTPS; HTTP e permitido para localhost/LAN privada com aviso.

<details>
  <summary><h2>Tools disponiveis</h2></summary>

O agente pode usar as seguintes ferramentas de pagina:

- **get_page_context({selector?, include_html?, include_text?, interactive_limit?, max_chars?})**: Retorna URL, titulo, texto/interativos/scroll e elementos selecionados; HTML bruto e opcional (`include_html:true`) e limitado; `selector` foca um elemento/subarvore.
- **execute_script({code, timeout_ms?, target?})**: Executa JavaScript arbitrario na pagina (aguarda Promise, serializa objetos como JSON, timeout configuravel). `target` (seletor CSS) guarda um snapshot `outerHTML` (ate 200k) para o `undo_last_action`; sem `target` a acao nao e reversivel. Em paginas com CSP restritivo depende de `chrome.userScripts` (Chrome 138+: ative "Allow user scripts" em `chrome://extensions`); sem a API cai no eval local quando permitido.
- **click({selector})**: Clica em um elemento validando visibilidade/habilitacao; rola para a viewport se preciso.
- **type({selector, text, submit?, clear?})**: Digita em input/textarea/contenteditable, com limpeza/append e submit opcional.
- **extract_text({selector?, max_chars?})**: Extrai texto visivel com limite.
- **screenshot({format?, quality?})**: Captura screenshot da aba de contexto (precisa estar ativa); PNG/JPEG.
- **get_selected_elements({number?})**: Elementos selecionados pelo picker, numerados, com seletor CSS e atributos (dados nao-confiaveis).
- **wait_for({selector?, text?, state?, timeout_ms?})**: Aguarda elemento visivel/anexado/oculto ou texto na pagina.
- **hover({selector})**: Dispara hover (menus/tooltips).
- **press_key({key, selector?, modifiers?})**: Pressiona tecla no elemento focado/seletor; Enter pede confirmacao.
- **scroll({selector?, direction?, amount?})**: Rola a pagina ou traz um elemento para a viewport.
- **select_option({selector, value?, label?})**: Seleciona opcao em `<select>` (pede confirmacao).
- **extract_links({selector?, limit?})**: Extrai links (texto, href, selector).
- **extract_table({selector})**: Extrai tabela HTML (headers + linhas).
- **undo_last_action()**: Desfaz a ultima acao reversivel na pagina (type, select_option ou execute_script com target); click e script sem target nao sao reversiveis (pede confirmacao).

O agente tambem tem tools de userscripts (`get_scripts` a `get_script_diff`, incluindo
diff de update somente leitura antes de `apply_update`), skills, MCP e a tool
`get_selected_elements` integrada ao picker.

</details>

<details>
  <summary><h2>Exemplos de uso</h2></summary>

### "Muda a cor de fundo do site para azul"

```javascript
// O agente vai executar:
document.body.style.backgroundColor = 'blue';
```

### "Clica no botao de enviar"

```javascript
// O agente vai usar a tool:
click({selector: 'button[type="submit"]'})
```

### "Extrai todos os links da pagina"

```javascript
// O agente vai usar execute_script:
Array.from(document.querySelectorAll('a')).map(a => a.href).join('\n')
```

</details>

<details>
  <summary><h2>Desenvolvimento</h2></summary>

Nenhuma build step - vanilla JS puro com ES modules nativos. Edite os arquivos e
recarregue a extensao no Chrome. Detalhes de arquitetura e regras para novas features
estao em `ARCHITECTURE.md`.

Hot reload (opcional): ative "Modo dev" nas Configuracoes para mostrar o botao
"Recarregar extensao", ou rode `npm run dev:reload` com o Chrome aberto em
`--remote-debugging-port=9222` para recarregar automaticamente ao editar `src/` ou
`manifest.json` (via CDP, sem nova permissao no manifest).

### Testes

`npm test` roda os testes unitarios com `node --test` (Node 22, sem dependencias).
Para verificar manualmente se o Basalt esta acessivel:
`curl http://127.0.0.1:8090/v1/models`.

### Estrutura

- `manifest.json` - Manifesto da extensao (Manifest V3)
- `src/styles/` - Design system: `tokens.css` (tokens/temas `default` e
  `shades-of-purple`), `base.css`, `components.css`; `src/shared/theme.js` gerencia o tema
- `src/sidebar/` - Interface e logica do chat: `sidebar.html`, `sidebar.css`,
  `main.js` (orquestracao), `ui.js` (DOM/render), `chats-view.js` (lista/thread de chats),
  `agent.js` (loop de tool calls), `page.js` (injecao do content script, sendToPage,
  screenshot), `storage.js` (store multi-chat), `scripts-view.js` (tela Scripts:
  editor/valores/menus/updates)
- `src/background/userscripts/` - gerenciador de userscripts (store, registry, bridge,
  values, commands, installer, update, xhr offscreen/DNR, downloads, notifications);
  `src/userscripts/runtime/` - companion/transportes estaticos; `src/offscreen/` - offscreen
  document; `src/core/userscript-*.js` e `gm-shim.js` - logica pura dos userscripts
- `src/content/content.js` - Content script (executa as acoes no DOM)
- `src/providers/` - Registry (`index.js`) e adapters Ollama (`ollama.js`) e Basalt (`basalt.js`)
- `src/core/` - Logica pura testavel: `tools.js` (TOOLS + SYSTEM_PROMPT),
  `anthropic.js` (conversao OpenAI <-> Anthropic), `history.js` (sanitizacao/limite),
  `chats.js` (titulos/preview/ordenacao/busca/export-import de chats), `markdown.js`
- `src/background/` - Service worker (`index.js`) e execucao via userScripts (`exec-script.js`)
- `src/shared/constants.js` - Tipos de mensagem, caminho do content script, chaves e limites
- `tests/` - Testes unitarios (`node --test`)
- `ARCHITECTURE.md` - Definicao de arquitetura e regras para novas features

### Desafios superados

Detalhes chatos que apareceram no caminho e como foram resolvidos:

#### CSP da pagina bloqueava `eval`

Paginas com Content-Security-Policy restritiva (GitHub, Google, etc.) bloqueiam
`eval`, entao o `execute_script` falhava nos sites mais importantes. Solucao:
executar o codigo no mundo `USER_SCRIPT` via `chrome.userScripts` (Chrome 135+),
que e isento do CSP da pagina. O service worker configura esse mundo com
`unsafe-eval` via `configureWorld` (so no mundo isolado, nunca na pagina).
Aviso: no Chrome 138+ existe um toggle manual "Permitir user scripts" (Allow
user scripts) na pagina de detalhes da extensao em `chrome://extensions` -
sem ele a API fica `undefined`. Nesse caso o codigo cai no eval local e o erro
retorna um motivo explicito dizendo para ativar o toggle, em vez de o usuario
ver só a mensagem crua do CSP.

#### "Receiving end does not exist" apos recarregar a aba

O content script morre quando a aba recarrega, e a primeira tool call seguinte
falhava com erro fatal de mensagem. Solucao: a sidebar re-injeta o `content.js`
antes de CADA chamada (`sendToPage`), e o content script tem um guard
(`window.__aiSidebarInjected`) para nao registrar o listener duas vezes.
A conexao se restabelece sozinha.

#### Historico de conversa nao sobrevivia a recarga

Fechar a sidebar ou recarregar a extensao apagava o chat. Solucao: persistencia
em `chrome.storage.local` (`chat:index` + `chat:<id>`, ultimas 100 mensagens por chat),
salvando ja na entrada de cada mensagem do usuario. Detalhe chato: se a extensao
recarregar no MEIO do loop de tool calls, o historico salvo fica parcial (tool_use sem
tool_result correspondente) e os providers rejeitam a requisicao. Por isso a
restauracao remove mensagens orfas (assistant com tool_calls e tool results sem par).
O formato antigo de chave unica `chatHistory` e migrado automaticamente para um chat
"Conversa" na primeira abertura.

#### API Anthropic exige tool_results agrupados

O formato Anthropic proibe mensagens `tool` isoladas: todos os tool_results de
um turno devem estar num unico user message com blocos `tool_result`. O
`toAnthropicMessages` (`src/core/anthropic.js`) agrupa mensagens tool consecutivas antes do
envio, e converte a resposta (ignorando blocos de thinking).

#### Modelo travando em loop

Modelos pequenos as vezes repetem o mesmo batch de tool calls infinitamente.
Guard em `src/sidebar/agent.js`: se a assinatura do batch (nomes + argumentos)
repetir a anterior, o loop para com mensagem pedindo para reformular o pedido.
Alem disso ha teto de 50 iteracoes; o botao de enviar vira PARAR enquanto o
agente roda.

#### Contexto explodindo

`get_page_context` em paginas complexas gerava 50k+ tokens e estourava o
contexto do modelo. Solucao em duas camadas: o content script limita o que
coleta (HTML 15k chars, texto 5k, max 80 elementos interativos, extract_text
8k), e a sidebar trunca cada tool result em 3000 chars antes de entrar no
historico.

#### Digitar em sites React/Vue

`input.value = texto` nao dispara os eventos que frameworks escutam, e o campo
ficava vazio para a pagina. Solucao: usar o setter nativo do prototype do input
e disparar eventos `input` e `change` manualmente (trick do React).

</details>

<details>
  <summary><h2>Permissões do manifest</h2></summary>

- `activeTab`, `tabs` - identificar e consultar a aba ativa
- `scripting` - injetar o content script sob demanda (`chrome.scripting.executeScript`)
- `sidePanel` - abrir a sidebar ao clicar no icone da extensao
- `storage` - persistir o historico do chat em `chrome.storage.local`
- `userScripts` - executar codigo isento do CSP da pagina (ver "Desafios" abaixo)
- `unlimitedStorage` - storage de scripts/valores GM sem limite de 10 MB
- `webNavigation` - `window.onurlchange` (SPA) e interceptacao automatica de `.user.js`
- `alarms`, `downloads`, `notifications`, `offscreen`,
  `declarativeNetRequestWithHostAccess`, `clipboardWrite` - update periodico, APIs GM de
  download/notificacao/clipboard e XHR de userscripts
- `host_permissions`: `<all_urls>` para manipular qualquer site, mais
  `http://localhost:11434/*` (Ollama) e `http://127.0.0.1:8090/*` (Basalt) para as chamadas de API

</details>

<details>
  <summary><h2>Configuração dos providers</h2></summary>

### Ollama

- Servidor em `http://localhost:11434` (padrao do `ollama serve`)
- Health check e lista de modelos via `GET /api/tags` (timeout de 3s)
- Chat via `POST /api/chat` com `stream: false` e tools nativas (`tools` no corpo da requisicao)
- Modelo preferido: `llama3.1` - se existir na lista, vem pre-selecionado
- **Importante**: Configure `OLLAMA_ORIGINS="*"` (ou pelo menos `chrome-extension://*`) antes de iniciar o Ollama. Sem isso, a extensao recebe erro de CORS ao tentar chamar a API. No Windows: defina a variavel de ambiente antes de rodar `ollama serve` ou use `OLLAMA_ORIGINS="*" ollama serve` no terminal.

### Basalt

- API local em formato Anthropic: `http://127.0.0.1:8090`
- Headers obrigatorios: `x-api-key: basalt` e `anthropic-version: 2023-06-01`
- Health check via `GET /v1/models`; chat via `POST /v1/messages` com `max_tokens: 4096`
- As mensagens do historico (formato OpenAI) sao convertidas para o formato Anthropic antes do envio

</details>

## Problemas conhecidos

<details>
  <summary><h3>API local no Brave (opcional)</h3></summary>

Esta secao so e necessaria para quem usa o **Brave** e precisa que uma pagina ou userscript
(por exemplo, Tampermonkey) chame uma API local em `http://localhost:<porta>` ou
`http://127.0.0.1:<porta>`. No Chrome isso normalmente nao e necessario; quem nao chama API
local pode ignorar.

O Shields do Brave bloqueia por padrao requisicoes de sites para `localhost` e
`127.0.0.1`. O sintoma costuma ser `net::ERR_BLOCKED_BY_CLIENT` no console ou
`TypeError: Failed to fetch`, sem status HTTP. Para liberar apenas o dominio onde o script
roda, abra `brave://settings/shields/filters` e adicione em "Criar filtros personalizados"
(ou equivalente) uma linha para cada host local usado, com `$domain=` apontando para o site
de origem:

```text
@@||localhost^$domain=seu-site.com
@@||127.0.0.1^$domain=seu-site.com
```

Salve e recarregue a pagina. Se o script roda em `https://app.exemplo.com`, use
`$domain=app.exemplo.com` ou `$domain=exemplo.com`. A regra cobre todas as portas do host
local; troque `localhost`/`127.0.0.1` apenas se a API estiver em outro endereco local. Nao
e preciso alterar o script nem desligar o Shields inteiro: a excecao libera somente o
dominio informado.

</details>

## Notas

- A extensao precisa de permissao para todas as URLs (`<all_urls>`) para funcionar em qualquer site
- O agente pode executar JavaScript arbitrario - use apenas em sitios confiaveis
- Os chats sao persistidos em `chrome.storage.local` (`chat:index` + `chat:<id>`, ultimas
  100 mensagens por chat) e sobrevivem a recarga da extensao e a fechar/abrir o painel
- O modelo escolhido precisa suportar tool calling para o agente funcionar (ex.: llama3.1)
- Em `chrome://` e paginas da web store a injecao e ignorada silenciosamente
