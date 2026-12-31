# ROADMAP - SideAgent como Tampermonkey com agente de IA

Meta: transformar o SideAgent num "Tampermonkey assistido por IA" - um gerenciador de
userscripts MV3 que executa scripts compativeis com Tampermonkey/Violentmonkey
(instalaveis do GreasyFork e afins) e cujo agente da sidebar consegue criar, editar e
depurar esses scripts por conversacao, em vez de o usuario codar na mao.

Este arquivo lista apenas o que ainda falta implementar: a Fase 18 (proxima feature
matadora) e a Fase 4 (opcional). Fases 7b, 8 e 9 foram adiadas para
`.artifacts/ROADMAP-DEFERRED.md` (talvez algum dia). O historico das fases ja concluidas
(0, 1, 2, 3, 5, 6, 7, 10, 11, 12, 15, 17, 13.1, 13.2, 13.3, 14.1, 14.2, 14.3, 16.1 e
16.2), descoberta, fontes e decisoes de produto fica em
`.artifacts/ROADMAP-IMPLEMENTED.md` (nao versionado). A definicao de arquitetura
vigente esta em `ARCHITECTURE.md`.

## Sumario das fases pendentes

- **Fase 18 - Compatibilidade com importacao e exportacao do Tampermonkey (proxima
  feature matadora)**: importar backups exportados pelo Tampermonkey e exportar os
  scripts do SideAgent num formato que o Tampermonkey aceite, incluindo userscripts,
  valores GM e estado dos scripts. Status: nao iniciada.
- **Fase 4 - Servidor MCP local (opcional)**: expor o SideAgent como servidor MCP para
  agentes externos na maquina, via sidecar local com pareamento e autorizacao por aba.
  Status: nao iniciada.

## Fase 18 - Compatibilidade com importacao e exportacao do Tampermonkey (proxima feature matadora)

Objetivo: permitir migracao sem atrito entre Tampermonkey e SideAgent nos dois
sentidos. O usuario deve conseguir importar um backup exportado pelo Tampermonkey sem
perder scripts nem valores, e gerar um backup do SideAgent que o Tampermonkey importe
como se fosse um backup proprio. Reforca a identidade "Tampermonkey assistido por IA":
o SideAgent deixa de ser so compativel em runtime e passa a ser compativel tambem na
portabilidade dos dados.

Escopo proposto:
- Importar backup do Tampermonkey: todos os userscripts (codigo completo + metadata),
  valores GM (`GM_setValue`) por script, estado habilitado/desabilitado e, quando
  mapeavel, configs de execucao; ignorar com aviso campos exclusivos do Tampermonkey
  que nao tenham equivalente.
- Exportar backup do SideAgent no formato do Tampermonkey: scripts, valores GM e estado,
  pronto para ser restaurado no Tampermonkey; exportacao individual de um script como
  `.user.js` tambem (util para compartilhar/versionar).
- Previsualizacao antes de importar: lista de scripts/valores detectados, conflitos por
  identidade (`@name` + `@namespace`), opcoes de resolver (pular, sobrescrever, importar
  como copia) e confirmacao explicita antes de qualquer mutacao em lote.
- Preservar metadados e APIs ja suportados (`@match`, `@include`, `@exclude`, `@grant`,
  `@require`, `@resource`, `@run-at`, `@connect`, `GM_*`/`GM.*`); avisar sobre recursos
  nao suportados (`GM_cookie`, `GM_webRequest` etc.) em vez de falhar silenciosamente.
- Round-trip: exportar do SideAgent -> importar no Tampermonkey e vice-versa produz o
  mesmo conjunto de scripts e valores, sem perda de dados.

Arquitetura proposta:
- Logica pura em `src/core/` para parse/serialize/validacao/diff do backup e mapeamento
  de campos do Tampermonkey, com testes unitarios; nada de DOM/Chrome API no core.
- `src/background/userscripts/backup.js` (ou modulo equivalente) expondo comandos
  `US_CMD` de exportar/importar em lote, reaproveitando `installer.js`/`store.js` e as
  regras de reconciliacao do registry; exportacao individual como `.user.js`.
- UI na tela Scripts/Config: botao "Exportar backup", "Importar backup do Tampermonkey"
  e "Exportar .user.js" no menu do script, com dialogo de previsualizacao/conflitos.
- Sem dependencias/build: lidar com ZIP (se o backup do Tampermonkey for zipado) usando
  APIs nativas quando disponiveis (`DecompressionStream`/`CompressionStream`) ou parser
  minimo em JS puro; confirmar formato exato e variacoes por versao/navegador na
  descoberta antes de implementar.
- Limites e seguranca: tamanho maximo do arquivo, numero maximo de scripts/valores,
  validacao de metadata/seletores antes de instalar, valores GM tratados como dados
  nao-confiaveis, sem escrita fora do storage da extensao; importacao em lote sempre
  confirmada e nunca executa scripts sem o usuario habilitar.

Testes/requisitos:
- Fixtures reais (anonimizadas) de backups exportados pelo Tampermonkey; round-trip
  importacao/exportacao; backups malformados/truncados/zip bomb; valores GM de todos os
  tipos suportados; conflitos de identidade e politicas de resolucao; scripts com
  recursos nao suportados.
- Testes unitarios em `tests/` (`npm test`) e validacao manual no Chrome: exportar do
  Tampermonkey real, importar no SideAgent, rodar um script, exportar do SideAgent e
  restaurar no Tampermonkey.
- Decisoes em aberto (resolver na descoberta): formato exato do backup Tampermonkey
  atual (ZIP/JSON/outro, versoes Chrome/Firefox/Edge), o que incluir de configuracoes
  globais, se valores GM exportam em claro (e aviso de privacidade) e politica padrao
  para conflitos.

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

- Fase 18 (proxima feature matadora): compatibilidade com importacao e exportacao do
  Tampermonkey - ver secao propria acima; nao iniciada.
- Fase 4 (opcional): servidor MCP local para agentes externos - ver secao propria
  acima; nao iniciada.
- Adiadas (`.artifacts/ROADMAP-DEFERRED.md`): Fase 7b (streaming SSE), Fase 8
  (automacoes estilo Puppeteer) e Fase 9 (schedules/cron).
