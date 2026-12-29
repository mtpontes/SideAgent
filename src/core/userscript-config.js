// Escolha de world/runAt e metadados de registro para userscripts (puro, testavel).

export function chooseWorld(meta) {
  const injectInto = String(meta?.injectInto || '').trim().toLowerCase();
  const sandbox = String(meta?.sandbox || '').trim().toLowerCase();
  if (injectInto === 'content' || sandbox === 'dom') return 'USER_SCRIPT';
  return 'MAIN';
}

export function mapRunAt(meta) {
  const raw = String(meta?.runAt || 'document-idle').trim().toLowerCase();
  if (raw === 'document-start') return 'document_start';
  if (raw === 'document-end' || raw === 'document-body') return 'document_end';
  return 'document_idle';
}

export function mapInjectInto(meta) {
  const raw = String(meta?.injectInto || '').trim().toLowerCase();
  if (raw === 'page') return 'page';
  if (raw === 'content') return 'content';
  return 'auto';
}

export function scriptRegistrationId(scriptId) {
  return `us-${scriptId}`;
}

export function userScriptWorldId(scriptId) {
  return `us-${scriptId}`;
}
