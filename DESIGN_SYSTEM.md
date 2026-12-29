# SideAgent - Design System

Guia de UI/UX da extensao. Toda tela nova ou alteracao visual deve seguir os tokens e
componentes daqui (CSS puro, sem framework/bundler/dependencias).

## Principios

- **Dark neutro + 1 accent**: tema padrao preto/cinza puro com azul `#2f81f7`/`#58a6ff`
  (vibe GitHub Primer); densidade equilibrada, pensada para side panel estreito.
- **Tokens em duas camadas**: primitivos (escalas) + semanticos (`--color-*`) por
  `data-theme`; componentes usam SOMENTE tokens semanticos.
- **Temas atuais**: `default` (padrao) e `shades-of-purple` (inspirado no tema VS Code
  de mesmo nome: fundos indigo `#1E1E3F`/`#222244`/`#2D2B55`, amarelo `#FAD000`, roxo
  `#B362FF`, lavanda `#A599E9`, verde `#3AD900`). Futuro tema claro = novo bloco
  `:root[data-theme="light"]` em `tokens.css`.
- **Fontes do sistema**: UI `system-ui/-apple-system/Segoe UI/Roboto`; codigo
  `ui-monospace/Cascadia/Consolas`; sem download de fontes.
- **Acessibilidade AA**: contraste >= 4.5:1 para texto, foco visivel, teclado, modal
  com foco preso/restauracao/Esc/backdrop, `aria-live` em status/banners.
- **Movimento discreto**: transicoes 120-160ms; tudo desligado em
  `prefers-reduced-motion: reduce`.
- **Sem emojis/icones externos**: icones de UI sao SVG inline minimalista proprio
  (`src/sidebar/icons.js`, sem biblioteca/dependencia).

## Arquivos

- `src/styles/tokens.css` - primitivos, tipografia, espacamento, raios, sombras,
  movimento e blocos semanticos por tema.
- `src/styles/base.css` - reset, tipografia base, `:focus-visible`, selecao,
  `prefers-reduced-motion`.
- `src/styles/components.css` - botoes, formularios, cards, banners, previews, abas,
  modal, lista de menu, scrollbar.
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

### Escalas

- Espacamento (grade 4px): `--space-1` 2px, `--space-2` 4px, `--space-3` 6px,
  `--space-4` 8px, `--space-5` 12px, `--space-6` 16px, `--space-7` 20px,
  `--space-8` 24px.
- Tipografia: `--text-xs` 11px, `--text-sm` 12px, `--text-md` 13px, `--text-lg` 15px;
  `--leading-tight` 1.25, `--leading-normal` 1.5.
- Raios: `--radius-sm` 8px, `--radius-control` 10px, `--radius-card` 12px,
  `--radius-pill` 999px.
- Movimento: `--motion-fast` 120ms, `--motion-base` 160ms, `--ease`.

### Paletas (resumo)

| Token semantico | default (neutro) | shades-of-purple |
|---|---|---|
| `--color-bg` | `#0d0d0f` | `#1e1e3f` |
| `--color-surface` | `#141416` | `#222244` |
| `--color-surface-raised` | `#1c1c1f` | `#2d2b55` |
| `--color-border` | `#2a2a2e` | `#3a376a` |
| `--color-text` | `#e4e4e7` | `#f5f2ff` |
| `--color-text-muted` | `#a1a1aa` | `#a599e9` |
| `--color-accent` | `#2f81f7` | `#fad000` |
| `--color-accent-strong` | `#1f6feb` | `#fad000` |
| `--color-on-accent` | `#ffffff` | `#1e1e3f` |
| `--color-danger` | `#f85149` | `#ff628c` |
| `--color-success` | `#3fb950` | `#3ad900` |
| `--color-warning` | `#d29922` | `#ff9d00` |

Contraste conferido (texto/fundo, texto/surface, texto/raised >= 4.5:1; accent/on-accent
>= 4.5:1 nos dois temas).

## Componentes

- Botoes: `.btn-primary` (acao principal; usa `--color-accent-strong` +
  `--color-on-accent`), `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.btn-icon`,
  modificador `.btn-small`; estados hover/focus/disabled.
- Formularios: `.text-input`, `.code-editor`, `.select`, `input[type=checkbox]`,
  `input[type=file]`, `.field-label`.
- Estrutura: `.script-card` (`.is-disabled`), `.script-card-top`, `.script-heading`,
  `.script-title-row`, `.script-name`, `.script-meta`, `.script-actions`,
  `.scripts-toolbar`, `.view-title`, `.section-title`, `.empty-state`, `.flex-spacer`.
- Feedback: `.banner` (`.error`), `.preview-box` (`.error`), `.muted`, `.badge`
  (`.badge-muted`), `.switch-input`/`.switch-label`; `.mcp-bridge-card`, `.mcp-tool-list`,
  `.mcp-tool-row`, `.mcp-status` (`.connected`/`.error`/`.offline`), `.mcp-form-grid`,
  `.mcp-audit`, `.skill-desc`, `.skill-files`, `.skill-file-row`, `.provider-badges`,
  `.provider-badge-local`, `.provider-status` (`.online`/`.offline`/`.loading`),
  `.provider-form-grid`, `.provider-key-row`, `.provider-warning`.
- Navegacao: `.rail` / `.rail-brand` / `.rail-nav` / `.rail-item` (`.active`, `aria-current`)
  com telas Chat, Scripts, Skills, MCP, Provedores e Config; `.menu-list` / `.menu-row`.
- Header/config: `.brand-row`, `.brand-name`, `.header-actions`, `.header-controls`,
  `.connection-dot` (`.is-online`/`.is-offline`), `.config-screen`/`.settings-row`
  (tela Config do rail; tema + toggles de contexto
  automatico `ui:autoRefreshContext`, interceptacao `.user.js`, execucao automatica de
  scripts temporarios `ui:autoExecuteScripts` e criacao/atualizacao automatica de scripts
  guardados `ui:autoSaveScripts`) e status de tool calling por modelo (`toolCapabilities`,
  botoes Testar/Esquecer).
- Chat/lista: `.chat-list-panel`, `.chat-list-header`, `.chat-search-row`, `.chat-filter`,
  `.chat-list`, `.chat-card` (`.is-active`/`.is-pinned`/`.is-archived`), `.chat-card-main`,
  `.chat-card-actions`, `.chat-action-btn`, `.chat-list-footer`, `.chat-rename-input`;
  thread com `.chat-thread-panel`, `.chat-thread-header`, `.chat-title-btn`,
  `.chat-title-input` (subview lista/thread preservada ao trocar de rail).
- Contexto por modelo: `.context-meter` (`.is-warning`/`.is-over`), `.context-panel`,
  `.context-override-grid`, `.context-diagnostic` em `src/sidebar/sidebar.css`.
- Picker de elementos: `.element-picker`, `.element-picker-bar`, `.element-pick-toggle`
  (`.is-active` em warning), `.element-pick-state`, `.element-list`, `.element-row`
  (hover em warning-soft), `.element-row-number` (badge laranja `#f0883e`), `.element-row-info`,
  `.element-row-remove`; overlay na pagina em shadow DOM com selecionados laranja
  `#f0883e` + badge numerado, hover azul `#58a6ff` e tooltip escuro.
- Chat/status: mensagens do agente renderizam markdown minimo (blocos de codigo cercados,
  `.md-inline-code` e `strong` via `src/core/markdown.js`); sem rotulos de remetente; `.status-line` + `.typing-dots`
  acima do composer (oculto quando `Pronto`; animado em `Pensando/Parando/Carregando`);
  indicador de pagina no header atualiza via `chrome.tabs.onActivated/onUpdated`.
- Modal: `.modal-overlay` (`.hidden`), `.modal-box`, `.modal-title`, `.modal-message`,
  `.modal-actions`; construido em `src/sidebar/ui.js` (`confirmDialog`/`cancelConfirm`).
- Icones: `src/sidebar/icons.js` (`icon(name)`) gera SVG inline minimalista (16px,
  `currentColor`) para acoes da sidebar/scripts (plus, refresh, edit, trash, arrowLeft,
  save, download, check, alert, upload, globe); header usa SVGs inline equivalentes.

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
   primitivo + semantico nos dois temas.
3. Titulos/robustez: `textContent` (nunca `innerHTML` com dado de script/pagina).
4. Botoes/controles precisam de texto ou `aria-label`; status/banners usam
   `role="status"/"alert"` e `aria-live`; modal mantem foco preso e restaura foco.
5. Transicoes somente com `--motion-fast`/`--motion-base`; `prefers-reduced-motion` e
   global em `base.css`.
6. Tema: usar `initTheme()` (`src/shared/theme.js`) na entry da pagina; seletor no
   header da sidebar (`#theme-select`); instalacao herda via storage.
7. Imagens/icones existentes: manter os PNGs atuais; icones de UI usam SVG inline
   minimalista (`src/sidebar/icons.js`).

## Checklist de QA visual

- Chat: mensagens user/agent/tool-call/error/screenshot, composer, botao enviar/parar,
  historico restaurado, tema default e Shades of Purple.
- Scripts: lista com cards/ações/update pendente, editor + preview + valores GM,
  instalar por URL/colar/arquivo, banner de erro/loading/vazio, menu de comandos.
- Modal de confirmacao: foco inicial no botao seguro, Tab/Shift+Tab presos, Esc e
  clique no backdrop cancelam, foco volta ao elemento anterior.
- Pagina de instalacao `.user.js`: preview/erro/instalado, herda tema salvo.
- Teclado: toda acao alcancavel por Tab/Enter; `:focus-visible` visivel.
- Larguras ~320/400px sem overflow; `prefers-reduced-motion` desliga transicoes.
