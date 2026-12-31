# SideAgent - Design System

Guia de UI/UX da extensao. Toda tela nova ou alteracao visual deve seguir os tokens e
componentes daqui (CSS puro, sem framework/bundler/dependencias).

## Principios

- **Dark neutro + 1 accent**: tema padrao preto/cinza neutro do open-webui
  (`#121212`/`#0e0e0e`/`#1a1a1a`/`#272727`) com primario invertido claro
  (`#f5f5f5` sobre `#0e0e0e`); no tema purple o primario e amarelo `#fad000`.
  Azul `#60a5fa`/`#3b82f6` somente para foco/link/realce. Densidade equilibrada,
  pensada para side panel estreito.
- **Tokens em duas camadas**: primitivos (escalas) + semanticos (`--color-*`) por
  `data-theme`; componentes usam SOMENTE tokens semanticos.
- **Temas atuais**: `default` (padrao) e `shades-of-purple` (inspirado no tema VS Code
  de mesmo nome: fundos indigo `#1E1E3F`/`#222244`/`#2D2B55`, amarelo `#FAD000`, roxo
  `#B362FF`, lavanda `#A599E9`, verde `#3AD900`). Futuro tema claro = novo bloco
  `:root[data-theme="light"]` em `tokens.css`.
- **Tipografia Inter-first**: `'Inter'` na frente da pilha de fontes do sistema
  (sem download de fontes); codigo `ui-monospace/Cascadia/Consolas`.
- **Cantos e sombras**: raios 8/10/14/16/24px (pill para badges/metros); sombras
  apenas em popovers (dropdown/actions menu), modal e composer. Cards e listas sao
  flat (sem sombra).
- **Controles compactos**: switch 28x16, botoes/inputs de 30px, selects de 28px,
  scrollbar fina global de 7px.
- **Acessibilidade AA**: contraste >= 4.5:1 para texto, foco visivel, teclado, modal
  com foco preso/restauracao/Esc/backdrop, `aria-live` em status/banners.
- **Movimento discreto**: transicoes 120-150ms; tudo desligado em
  `prefers-reduced-motion: reduce`.
- **Sem emojis/icones externos**: icones de UI sao SVG inline minimalista proprio
  (`src/sidebar/icons.js`, sem biblioteca/dependencia).

## Arquivos

- `src/styles/tokens.css` - primitivos, tipografia, espacamento, raios, sombras,
  movimento e blocos semanticos por tema.
- `src/styles/base.css` - reset, tipografia base, `:focus-visible`, selecao,
  `.hidden`, scrollbar fina global (7px) e `prefers-reduced-motion`.
- `src/styles/components.css` - botoes, formularios, dropdown, switch, badges, cards,
  banners, previews, empty state, modal e toast.
- `src/shared/theme.js` - `initTheme(selectEl?)`: popula seletor, aplica
  `data-theme`, persiste `ui:theme` em `chrome.storage.local` e sincroniza via
  `chrome.storage.onChanged`.
- `src/sidebar/sidebar.css` - apenas layout da sidebar (header, views, chat, input,
  scripts-root, responsividade).
- `src/install/install.css` - apenas layout da pagina de instalacao `.user.js`.

## Tokens principais

### Estrutura

- `--color-bg`, `--color-bg-elevated`, `--color-surface`, `--color-surface-raised`,
  `--color-surface-hover`
- `--color-border`, `--color-border-strong`
- `--color-text`, `--color-text-muted`, `--color-text-subtle`
- `--color-accent`, `--color-accent-hover`, `--color-accent-strong`,
  `--color-accent-strong-hover`, `--color-accent-soft`, `--color-on-accent`,
  `--color-focus`
- `--color-success`/`--color-success-soft`, `--color-danger`/`--color-danger-soft`,
  `--color-warning`/`--color-warning-soft`
- `--color-user-bubble`, `--color-user-border`, `--color-tool-bubble`,
  `--color-code-bg`, `--color-overlay`
- `--color-pick`, `--color-pick-ink` (numeros do picker de elementos, laranja)

### Escalas

- Espacamento (grade 4px): `--space-1` 2px, `--space-2` 4px, `--space-3` 6px,
  `--space-4` 8px, `--space-5` 12px, `--space-6` 16px, `--space-7` 20px,
  `--space-8` 24px.
- Tipografia: `--text-xs` 11px, `--text-sm` 12px, `--text-md` 13px, `--text-base`
  14px, `--text-lg` 15px, `--text-title` 16px; `--leading-tight` 1.3,
  `--leading-normal` 1.5, `--leading-relaxed` 1.6.
- Raios: `--radius-sm` 8px, `--radius-control` 10px, `--radius-card` 14px,
  `--radius-lg` 16px, `--radius-xl` 24px, `--radius-pill` 999px.
- Sombras: `--shadow-1` (popovers pequenos), `--shadow-2` (dropdown/actions menu/
  modal), `--shadow-composer` (composer).
- Movimento: `--motion-fast` 120ms, `--motion-base` 150ms, `--ease`.

### Paletas (resumo)

| Token semantico | default (neutro) | shades-of-purple |
|---|---|---|
| `--color-bg` | `#121212` | `#1e1e3f` |
| `--color-surface` | `#1a1a1a` | `#222244` |
| `--color-surface-raised` | `#272727` | `#2d2b55` |
| `--color-border` | `rgba(255,255,255,.08)` | `#3a376a` |
| `--color-text` | `#ececec` | `#f5f2ff` |
| `--color-text-muted` | `#b0b0b0` | `#a599e9` |
| `--color-accent` | `#60a5fa` | `#fad000` |
| `--color-accent-strong` | `#f5f5f5` | `#fad000` |
| `--color-on-accent` | `#0e0e0e` | `#1e1e3f` |
| `--color-danger` | `#f87171` | `#ff628c` |
| `--color-success` | `#22c55e` | `#3ad900` |
| `--color-warning` | `#fbbf24` | `#ff9d00` |

Contraste conferido (texto/fundo, texto/surface, texto/raised >= 4.5:1; accent/on-accent
>= 4.5:1 nos dois temas).

## Componentes

- Botoes: `.btn-primary` (acao principal; primario invertido: `--color-accent-strong`
  + `--color-on-accent`, sem borda), `.btn-secondary`, `.btn-ghost`, `.btn-danger`,
  `.btn-danger-ghost`, `.btn-icon`; todos min-height 30px, raio 8px, fonte 13px
  weight 500. `.btn-icon` ghost 28px com borda transparente (hover surface-hover).
  Modificador `.btn-small`; estados hover/focus/disabled (opacity .4).
- Formularios: `.text-input`, `.code-editor`, `.select` (30px, raio 8, foco borda
  forte + anel accent-soft; `.select` 28px com seta neutra em data URI),
  `input[type=checkbox]`, `input[type=file]`, `.field-label` (11px weight 500).
- Dropdown custom: `.dropdown-menu` raio 12, bg surface-raised, sombra `--shadow-2`;
  `.dropdown-option` 28px raio 8, selecionado com accent-soft/texto accent.
- Switch: `.switch-input` 28x16, knob 12px, checked track `--color-accent-strong` +
  knob `--color-on-accent`; `.switch-label`.
- Estrutura: `.script-card` flat (raio 14, bg `color-mix(surface 55%, bg)`, borda
  sutil, SEM sombra; `.is-disabled`), `.script-card.is-clickable` (cursor pointer;
  hover com `surface-hover` + borda forte), `.script-card-top`, `.script-heading`,
  `.script-title-row`, `.script-name` (13.5/600), `.script-meta` (11.5 muted),
  `.script-actions`, `.scripts-toolbar`, `.view-title` (16/600), `.section-title`
  (13/600), `.empty-state` (tracejado sutil, raio 14), `.flex-spacer`.
  Cards de lista de Scripts/Skills/MCP/Provedores sao clicaveis em qualquer area nao
  interativa (`role="button"`, `tabindex="0"`, `aria-label`; helper
  `makeCardActivatable` em `src/sidebar/ui.js`; controles internos como
  switch/select/details/botoes nao abrem; botoes `Editar`/`Configurar` removidos
  dos cards de lista).
- Feedback: `.banner` raio 10 sem faixa lateral (`.error` com danger-soft),
  `.preview-box` (bg code-bg, mono), `.muted`, `.badge`/`.badge-muted` pill 11px
  weight 500; `.mcp-bridge-card`, `.mcp-tool-list`, `.mcp-tool-row`, `.mcp-status`
  (`.connected`/`.error`/`.offline`), `.mcp-form-grid`, `.mcp-audit`, `.skill-desc`,
  `.skill-files`, `.skill-file-row`, `.provider-badges`, `.provider-badge-local`,
  `.provider-status` (`.online`/`.offline`/`.loading`), `.provider-form-grid`,
  `.provider-key-row`, `.provider-warning` (bg warning-soft).
- Navegacao: `.rail` (64px, bg bg-elevated) / `.rail-brand` / `.rail-nav` /
  `.rail-item` (50px, raio 10; ativo bg surface-raised + icone accent sem borda;
  `.active`, `aria-current`) com telas Chat, Scripts, Skills, MCP, Provedores e
  Config; `.menu-list` / `.menu-row`.
- Header/config: `.brand-row`, `.brand-name` (13/600), `.header-actions`,
  `.header-controls`, `.connection-dot` (`.is-online`/`.is-offline`, 7px com glow),
  `#page-indicator` (pill), `.rate-limit-info`,
  `.config-screen`/`.config-group`/`.settings-row` (tela Config do rail; tema +
  toggles de contexto automatico `ui:autoRefreshContext`, interceptacao `.user.js`,
  execucao automatica de scripts temporarios `ui:autoExecuteScripts` e
  criacao/atualizacao automatica de scripts guardados `ui:autoSaveScripts`) e status
  de tool calling por modelo (`toolCapabilities`, botoes Testar/Esquecer).
- Chat/lista: `.chat-list-panel` (bg bg-elevated), `.chat-list-header`,
  `.chat-search-row`, `.chat-filter`, `.chat-list`, `.chat-card` flat raio 14
  (chat ativo sem destaque de fundo/barra, so hover; indicado por badge `Aberto`
  no topo e `aria-current="true"` no card; `.is-pinned`/`.is-archived`
  opacity .65), `.chat-card-main`, `.chat-card-actions`,
  `.chat-action-btn` (24px raio 7 ghost), `.chat-list-footer`, `.chat-rename-input`;
  thread com `.chat-thread-panel`, `.chat-thread-header` (min-height 40, bg
  var(--color-bg)), `.chat-title-btn`, `.chat-title-input` (subview lista/thread
  preservada ao trocar de rail).
- Mensagens: bolha do usuario (raio 20, canto inferior direito 6, bg
  `--color-user-bubble`, max-width 88%); agente flat (sem bg/borda/sombra, fonte 14
  line-height 1.6); markdown minimo renderiza `.md-text`, `strong`, `.md-inline-code`
  (bg surface, raio 5) e code blocks `.md-code` (raio 14, bg code-bg, mono) via
  `src/core/markdown.js`; `.message.tool-call` (raio 8, mono 11), `.message.activity`
  (card raio 12), `.message.error` (danger-soft, raio 12), `.message .screenshot`
  (raio 12). Ativos na Fase 2: code blocks do agente usam `.md-code-wrap` +
  `.md-code-head` (linguagem do fence ou `codigo`) + `.md-code-copy` (botao Copiar
  com icone `copy`); mensagens do agente tem `.message-actions` com `.msg-action-btn`
  (copiar mensagem; a ultima mensagem do agente tambem mostra regenerar com icone
  `rotateCcw`); `.toast-root`/`.toast` sao criados sob demanda por `ui.showToast`
  (somem apos 2400ms). `.screenshot-placeholder` continua apenas como classe
  reservada (mock do prototipo). Card `.script-offer` (oferta pos `execute_script`
  bem-sucedido no turno sem mutacao de userscript bem-sucedida): `.script-offer`
  (card flat, raio 14, borda sutil, bg surface 55%), `.script-offer-title`
  (13/600), `.script-offer-desc` (12 muted), `.script-offer-actions` (botoes pequenos
  `Criar script permanente` / `Agora nao`); criado por `ui.addScriptOffer`, removido
  por `ui.clearScriptOffer`; metadata gerada por `src/core/userscript-draft.js`; a
  oferta persiste entre turnos ate ser aceita/dispensada/substituida ou o chat trocar,
  e e re-renderizada no fim do chat nos turnos sem nova oferta.
- Contexto por modelo: `.context-meter` pill 11px (`.is-warning`/`.is-over`),
  `.context-panel` (raio 12), `.context-override-grid`, `.context-diagnostic` em
  `src/sidebar/sidebar.css`. O `.context-meter` fica dentro de `.quick-actions-row`
  a esquerda da bolinha (mesma linha, bordas inferiores alinhadas via
  `align-items: flex-end` + `padding-bottom: 5px` para que bolinha e medidor fiquem
  a mesma distancia do composer; `max-width: calc(100% - 40px)`; com medidor oculto
  a bolinha segue a direita via `margin-left: auto`).
- Picker de elementos: `.element-picker`, `.element-picker-bar`, `.element-pick-toggle`
  (`.is-active` em warning), `.element-pick-state`, `.element-list`, `.element-row`
  (hover surface-hover), `.element-row-number` (badge com `--color-pick`/
  `--color-pick-ink`), `.element-row-info`, `.element-row-remove`; overlay na pagina
  em shadow DOM com selecionados laranja + badge numerado, hover azul e tooltip.
- Composer: `.composer` em linha, raio 20, bg `color-mix(surface 55%, bg)` com blur
  8, borda sutil, sombra `--shadow-composer`; foco borda forte + anel accent-soft.
  `#user-input` 14/1.5 (min 30, max 120); `#actions-menu-btn` 30px ghost;
  `.btn-send` 30px circulo (primario invertido; disabled bg surface); `.btn-send-stop`
  danger-soft/danger com toggles `.icon-send`/`.icon-stop`.
  Bolinha de quick actions: `.quick-actions-row` (linha propria acima do composer,
  `padding-right: 7px` para alinhar ao enviar), `.quick-actions-wrap` (relativo),
  `.quick-fab` (30px circulo, icone `sparkles`, fundo surface-raised/borda sutil,
  hover neutro, `[aria-expanded="true"]` accent-soft/borda accent/icone accent),
  `.quick-menu` (popover para cima `right: 0; bottom: calc(100% + 8px)`, raio 12,
  surface-raised, shadow-2, min 200/max 240, max-height 220), `.quick-menu-item`
  (reusa `.actions-menu-item` + largura 100%) e `.quick-menu-empty`; quick actions
  abrem pela bolinha e tambem pelo menu `+`. O menu da bolinha tem o item
  `Selecionar elementos` (icone `target`; vira `Parar selecao` quando ativo) como
  PRIMEIRO item, seguido das quick actions; `.quick-menu-empty` aparece depois do
  item do picker quando nao ha quick actions visiveis.
- Status: `.status-line` (raio 10, sem sombra; `.is-typing` com accent) +
  `.typing-dots` acima do composer (oculto quando `Pronto`; animado em
  `Pensando/Parando/Carregando`); indicador de pagina no header atualiza via
  `chrome.tabs.onActivated/onUpdated`.
- Modal: `.modal-overlay` (blur 4px, `.hidden`), `.modal-box` raio 24 (max-width
  380, padding 16, sombra `--shadow-2`), `.modal-title` 14/600, `.modal-message`
  (sem caixa de codigo: font-family UI, bg transparente, 12.5px muted, pre-wrap),
  `.modal-actions`; variantes `.modal-box-diff`, `.diff-body`, `.diff-summary`,
  `.diff-line.diff-add/.diff-remove`; construido em `src/sidebar/ui.js`
  (`confirmDialog`/`cancelConfirm`).
- Icones: `src/sidebar/icons.js` (`icon(name)`) gera SVG inline minimalista (16px,
  `currentColor`) para acoes da sidebar/scripts (plus, refresh, edit, trash, arrowLeft,
  save, download, check, alert, upload, globe, copy, rotateCcw, sparkles); header usa
  SVGs inline equivalentes.

Exemplo de botao + banner:

```html
<button class="btn-primary">Instalar</button>
<button class="btn-secondary btn-small">Editar</button>
<div class="banner error" role="alert">Mensagem de erro</div>
```

## Regras para novas telas/componentes

1. Carregar `../styles/tokens.css`, `../styles/base.css` e `../styles/components.css`
   antes do CSS de layout da pagina; usar `data-theme="default"` no `<html>`.
2. Nao escrever hex/px arbitrario em CSS novo: usar tokens; se faltar token, criar
   primitivo + semantico nos dois temas. Excecoes ja estabelecidas: `rgba` da
   scrollbar global (base.css) e data URI da seta do select (components.css).
3. Titulos/robustez: `textContent` (nunca `innerHTML` com dado de script/pagina).
4. Botoes/controles precisam de texto ou `aria-label`; status/banners usam
   `role="status"/"alert"` e `aria-live`; modal mantem foco preso e restaura foco.
5. Transicoes somente com `--motion-fast`/`--motion-base`; `prefers-reduced-motion` e
   global em `base.css`.
6. Tema: usar `initTheme()` (`src/shared/theme.js`) na entry da pagina; seletor no
   header da sidebar (`#theme-select`); instalacao herda via storage.
7. Imagens/icones existentes: manter os PNGs atuais; icones de UI usam SVG inline
   minimalista (`src/sidebar/icons.js`).
8. Cards, listas e telas: flat, sem sombra; sombra apenas em popovers, modal e
   composer.

## Checklist de QA visual

- Conferir os DOIS temas (default e Shades of Purple) em todas as telas.
- Chat: mensagens user/agent/tool-call/error/screenshot, composer, botao enviar/parar,
  historico restaurado, tema default e Shades of Purple.
- Scripts: lista com cards/acoes/update pendente, editor + preview + valores GM,
  instalar por URL/colar/arquivo, banner de erro/loading/vazio, menu de comandos.
- Modal de confirmacao: foco inicial no botao seguro, Tab/Shift+Tab presos, Esc e
  clique no backdrop cancelam, foco volta ao elemento anterior.
- Pagina de instalacao `.user.js`: preview/erro/instalado, herda tema salvo.
- Teclado: toda acao alcancavel por Tab/Enter; `:focus-visible` visivel.
- Larguras ~320/400px sem overflow horizontal; `prefers-reduced-motion` desliga
  transicoes.