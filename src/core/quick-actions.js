// Quick actions fixas + skills marcadas (Fase 13.1). Estado em ui:quickActions:
// { order: [ids], hidden: [ids] }. Chips preenchem o input sem enviar.
export const BUILTIN_QUICK_ACTIONS = [
  { id: 'summarize', label: 'Resumir pagina', prompt: 'Resuma a pagina atual.' },
  { id: 'extract-links', label: 'Extrair links', prompt: 'Extraia os links da pagina atual e liste-os.' },
  { id: 'screenshot', label: 'Tirar screenshot', prompt: 'Tire um screenshot da pagina atual.' },
];

export function skillQuickActionId(skill) {
  return `skill:${skill.id || skill.name}`;
}

export function normalizeQuickActionsState(raw) {
  const order = [];
  for (const id of Array.isArray(raw?.order) ? raw.order : []) {
    if (typeof id === 'string' && id && !order.includes(id)) order.push(id);
  }
  for (const action of BUILTIN_QUICK_ACTIONS) {
    if (!order.includes(action.id)) order.push(action.id);
  }
  const hidden = [...new Set((Array.isArray(raw?.hidden) ? raw.hidden : []).filter((id) => typeof id === 'string' && id))];
  return { order, hidden };
}

export function resolveQuickActions(state, skills = []) {
  const { order, hidden } = normalizeQuickActionsState(state);
  const hiddenSet = new Set(hidden);
  const byId = new Map(BUILTIN_QUICK_ACTIONS.map((a) => [a.id, { ...a, kind: 'builtin' }]));
  for (const skill of skills || []) {
    if (!skill || skill.enabled === false || !skill.quickAction) continue;
    const id = skillQuickActionId(skill);
    byId.set(id, {
      id,
      label: skill.name,
      prompt: `Use a skill "${skill.name}"`,
      kind: 'skill',
    });
  }
  const visible = [];
  for (const id of order) {
    const action = byId.get(id);
    if (action && !hiddenSet.has(id)) visible.push(action);
  }
  for (const action of byId.values()) {
    if (!order.includes(action.id) && !hiddenSet.has(action.id)) visible.push(action);
  }
  return visible;
}

export function moveQuickAction(state, id, direction) {
  const normalized = normalizeQuickActionsState(state);
  const idx = normalized.order.indexOf(id);
  const next = idx + (direction === 'up' ? -1 : 1);
  if (idx === -1 || next < 0 || next >= normalized.order.length) return normalized;
  [normalized.order[idx], normalized.order[next]] = [normalized.order[next], normalized.order[idx]];
  return normalized;
}

export function toggleQuickActionHidden(state, id) {
  const normalized = normalizeQuickActionsState(state);
  normalized.hidden = normalized.hidden.includes(id)
    ? normalized.hidden.filter((h) => h !== id)
    : [...normalized.hidden, id];
  return normalized;
}
