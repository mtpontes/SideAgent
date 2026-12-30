// Erros tipados de provider para diferenciar falta de tool calling de falhas comuns.
export class ProviderError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = details.status ?? null;
    this.body = details.body ?? '';
  }
}

function bodyText(body) {
  if (body == null) return '';
  if (typeof body === 'string') return body.slice(0, 600);
  try { return JSON.stringify(body).slice(0, 600); } catch { return String(body).slice(0, 600); }
}

export function classifyProviderHttpError(status, body, label = 'Provider') {
  const raw = bodyText(body);
  const text = raw.toLowerCase();
  const toolsMention = /tool|function[_ -]?call|function calling/.test(text);
  if ((status === 400 || status === 422) && toolsMention && /(not supported|unsupported|does not support|do not support|invalid|unknown|unrecognized|not allowed|unexpected)/.test(text)) {
    return new ProviderError('TOOLS_UNSUPPORTED', `${label} recusou a lista de ferramentas (HTTP ${status}: ${raw})`, { status, body: raw });
  }
  if (status === 401 || status === 403) {
    return new ProviderError('AUTH_ERROR', `${label} recusou a autenticacao (HTTP ${status}: ${raw})`, { status, body: raw });
  }
  if (status === 404) {
    return new ProviderError('MODEL_NOT_FOUND', `${label} nao encontrou o modelo/endpoint (HTTP 404: ${raw})`, { status, body: raw });
  }
  if (status === 429) {
    return new ProviderError('RATE_LIMIT', `${label} atingiu limite de requisicoes (HTTP 429: ${raw})`, { status, body: raw });
  }
  if (/context|token limit|too many tokens|maximum context/.test(text)) {
    return new ProviderError('CONTEXT_LENGTH_EXCEEDED', `${label} excedeu o limite de contexto (HTTP ${status}: ${raw})`, { status, body: raw });
  }
  if (status >= 500) {
    return new ProviderError('PROVIDER_SERVER_ERROR', `${label} falhou no servidor (HTTP ${status}: ${raw})`, { status, body: raw });
  }
  return new ProviderError('PROVIDER_HTTP_ERROR', `${label} retornou HTTP ${status}: ${raw}`, { status, body: raw });
}

export function providerErrorMessage(error) {
  if (!error) return 'Erro desconhecido';
  if (error.message) return String(error.message);
  return String(error);
}

export function redactText(text, secrets = []) {
  let s = String(text ?? '');
  for (const secret of secrets) {
    const value = String(secret || '');
    if (value.length >= 3) s = s.split(value).join('***');
  }
  return s.replace(/(authorization|x-api-key|api-key)\s*[:=]\s*[^\n]+/gi, '$1: ***');
}
