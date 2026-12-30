// Tokens/custo por turno (Fase 13.2): normalizacao de `usage` dos providers e
// precos estimados por 1M de tokens. Modulo puro, sem DOM/chrome.
// ponytail: precos sao estimativas de catalogo; providers locais e endpoints
// openai-compatible desconhecidos nao tem preco (priced: false, cost: null).

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null;
}

export function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  // Aceita formatos crus dos providers e o formato ja normalizado {input, output, total}.
  const input = num(raw.prompt_tokens ?? raw.input_tokens ?? raw.promptTokenCount ?? raw.prompt_eval_count ?? raw.input);
  const output = num(raw.completion_tokens ?? raw.output_tokens ?? raw.candidatesTokenCount ?? raw.eval_count ?? raw.output);
  if (input == null && output == null) return null;
  const total = num(raw.total_tokens ?? raw.totalTokenCount ?? raw.total) ?? (input != null && output != null ? input + output : (input ?? output));
  return { input: input ?? 0, output: output ?? 0, total };
}

// USD por 1M de tokens (input, output) — estimativas.
const PRICING = {
  openai: [
    { re: /gpt-4o-mini/i, input: 0.15, output: 0.6 },
    { re: /gpt-4o/i, input: 2.5, output: 10 },
    { re: /gpt-4\.1-mini/i, input: 0.4, output: 1.6 },
    { re: /gpt-4\.1/i, input: 2, output: 8 },
    { re: /gpt-5/i, input: 1.25, output: 10 },
  ],
  anthropic: [
    { re: /opus/i, input: 15, output: 75 },
    { re: /sonnet/i, input: 3, output: 15 },
    { re: /haiku/i, input: 0.8, output: 4 },
  ],
  gemini: [
    { re: /gemini-2\.5-pro/i, input: 1.25, output: 10 },
    { re: /gemini-2\.5-flash/i, input: 0.3, output: 2.5 },
    { re: /gemini-2\.0-flash/i, input: 0.1, output: 0.4 },
    { re: /gemini-1\.5-pro/i, input: 1.25, output: 5 },
    { re: /gemini-1\.5-flash/i, input: 0.075, output: 0.3 },
  ],
};

export function estimateCost(providerId, modelId, usage) {
  const u = normalizeUsage(usage);
  if (!u) return null;
  const entries = PRICING[providerId] || [];
  const entry = entries.find((e) => e.re.test(String(modelId || '')));
  if (!entry) return { ...u, priced: false, cost: null };
  const cost = (u.input / 1e6) * entry.input + (u.output / 1e6) * entry.output;
  return { ...u, priced: true, cost };
}

export function formatCost(cost) {
  if (cost == null || !Number.isFinite(cost)) return null;
  if (cost === 0) return '$0';
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  return `$${cost.toFixed(2)}`;
}
