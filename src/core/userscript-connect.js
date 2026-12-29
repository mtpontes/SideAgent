// Matching de @connect para GM_xmlhttpRequest (puro, testavel).

function normalizeHost(host) {
  return String(host || '').trim().toLowerCase().replace(/\.$/, '');
}

export function normalizeConnectValue(value) {
  let v = String(value || '').trim().toLowerCase();
  if (!v) return '';
  if (v.endsWith('/')) v = v.slice(0, -1);
  return v;
}

export function hostMatchesConnect(host, value) {
  const h = normalizeHost(host);
  const v = normalizeConnectValue(value);
  if (!h || !v) return false;
  if (v === '*') return true;
  if (v === 'localhost') return h === 'localhost';
  if (v.startsWith('*.')) {
    const base = v.slice(2);
    return h === base || h.endsWith('.' + base);
  }
  // IPs (v4/v6) e hosts comuns: match exato, ou dominio permitindo subdominios
  if (v.includes(':')) return h === v; // IPv6 literal
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return h === v;
  return h === v || h.endsWith('.' + v);
}

export function isConnectAllowed(url, connects, pageUrl) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return { allowed: false, reason: 'URL invalida' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'Esquema nao permitido: ' + parsed.protocol };
  }
  const list = Array.isArray(connects) ? connects : [];
  if (!list.length) {
    return { allowed: false, reason: 'Script sem @connect para: ' + parsed.hostname };
  }
  for (const raw of list) {
    const value = normalizeConnectValue(raw);
    if (!value) continue;
    if (value === 'self') {
      try {
        const page = new URL(String(pageUrl));
        if (normalizeHost(parsed.hostname) === normalizeHost(page.hostname)) {
          return { allowed: true };
        }
      } catch { /* pageUrl invalida */ }
      continue;
    }
    if (hostMatchesConnect(parsed.hostname, value)) return { allowed: true };
  }
  return { allowed: false, reason: 'Host nao autorizado por @connect: ' + parsed.hostname };
}
