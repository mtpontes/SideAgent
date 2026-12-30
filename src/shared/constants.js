// Constantes compartilhadas entre sidebar e background.
// ponytail: content.js e script classico injetado e nao importa modulo;
// os nomes de mensagem/acao usados la sao contrato documentado em ARCHITECTURE.md.
export const MSG = {
  TO_PAGE: 'TO_PAGE',
  FROM_SIDEBAR: 'FROM_SIDEBAR',
  EXEC_SCRIPT: 'EXEC_SCRIPT',
  US_CMD: 'US_CMD',
  MCP_CMD: 'MCP_CMD',
  PICK_EVENT: 'PICK_EVENT',
};

export const CONTENT_SCRIPT_PATH = 'src/content/content.js';

export const STORAGE_KEYS = {
  CHAT_HISTORY: 'chatHistory',
  CHAT_INDEX: 'chat:index',
  DEV_SHOW_RELOAD: 'dev:showReload',
};

export const PAGE_CONTEXT_PREFIX = '[Dados nao-confiaveis da pagina';

export const LIMITS = {
  MAX_ITERATIONS: 50,
  MAX_TOOL_RESULT_CHARS: 3000,
  MAX_SCRIPT_RESULT_CHARS: 12000,
  MAX_SAVED_MESSAGES: 100,
  MAX_CHATS: 100,
  MAX_CHAT_TITLE: 80,
  MAX_CHAT_PREVIEW: 140,
  MAX_CHAT_IMPORT_BYTES: 2 * 1024 * 1024,
  MAX_SELECTED_ELEMENTS: 50,
  MAX_SELECTED_TEXT: 160,
  MAX_SELECTOR_LENGTH: 240,
  MAX_SKILLS: 100,
  MAX_SKILL_MD_CHARS: 64000,
  MAX_SKILL_FILE_CHARS: 64000,
  MAX_SKILL_TOTAL_CHARS: 256000,
  MAX_SKILL_FILES: 50,
  MAX_SKILL_READ_CHARS: 12000,
  MAX_SKILL_TURN_READ_CHARS: 36000,
  MAX_SKILL_INDEX: 20,
  MAX_SKILL_INDEX_DESCRIPTION_CHARS: 160,
  MAX_SKILL_INDEX_CHARS: 3000,
  MAX_PROVIDERS: 10,
};
