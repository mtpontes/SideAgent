// Constantes compartilhadas entre sidebar e background.
// ponytail: content.js e script classico injetado e nao importa modulo;
// os nomes de mensagem/acao usados la sao contrato documentado em ARCHITECTURE.md.
export const MSG = {
  TO_PAGE: 'TO_PAGE',
  FROM_SIDEBAR: 'FROM_SIDEBAR',
  EXEC_SCRIPT: 'EXEC_SCRIPT',
  US_CMD: 'US_CMD',
};

export const CONTENT_SCRIPT_PATH = 'src/content/content.js';

export const STORAGE_KEYS = {
  CHAT_HISTORY: 'chatHistory',
};

export const LIMITS = {
  MAX_ITERATIONS: 50,
  MAX_TOOL_RESULT_CHARS: 3000,
  MAX_SCRIPT_RESULT_CHARS: 12000,
  MAX_SAVED_MESSAGES: 100,
};
