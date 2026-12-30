// Validador heuristico de execute_script (modo seguro, Fase 16.1).
// Inspecao estatica por regex, sem dependencias. Nao e bloqueio rigido:
// retorna achados sensiveis para a sidebar exigir confirmacao informada.
const RULES = [
  { id: 'chrome-api', label: 'acesso a chrome.*', pattern: /\bchrome\s*\./ },
  { id: 'fetch', label: 'fetch (rede)', pattern: /\bfetch\s*\(/ },
  { id: 'xhr', label: 'XMLHttpRequest (rede)', pattern: /\bXMLHttpRequest\b/ },
  { id: 'send-beacon', label: 'navigator.sendBeacon (rede)', pattern: /\bsendBeacon\s*\(/ },
  { id: 'websocket', label: 'WebSocket', pattern: /\bWebSocket\b/ },
  { id: 'event-source', label: 'EventSource', pattern: /\bEventSource\b/ },
  { id: 'cookie', label: 'document.cookie', pattern: /\bdocument\s*\.\s*cookie\b/ },
  { id: 'local-storage', label: 'localStorage', pattern: /\blocalStorage\b/ },
  { id: 'session-storage', label: 'sessionStorage', pattern: /\bsessionStorage\b/ },
  { id: 'eval', label: 'eval()', pattern: /\beval\s*\(/ },
  { id: 'new-function', label: 'new Function()', pattern: /\bnew\s+Function\s*\(/ },
  { id: 'dynamic-import', label: 'import() dinamico', pattern: /\bimport\s*\(/ },
  { id: 'script-injection', label: 'criacao de <script>', pattern: /createElement\s*\(\s*['"]script['"]/ },
  { id: 'script-src', label: 'atribuicao de src de script', pattern: /\.src\s*=\s*['"]https?:/ },
];

export function validateScriptSafety(code) {
  const text = typeof code === 'string' ? code : '';
  const findings = [];
  for (const rule of RULES) {
    if (rule.pattern.test(text)) findings.push({ id: rule.id, label: rule.label });
  }
  return { sensitive: findings.length > 0, findings };
}
