// Matching de URLs para userscripts: semantica TM/VM sobre @match/@include/@exclude.
// Puro (sem chrome/DOM); usado pelo preludio de injecao e pelo parser/registry.

const MATCH_RE = /^(\*|http\*?|https?|file|ftp|urn):\/\/([^/]*)\/(.*)$/i;
const INCLUDE_URL_RE = /^([^:]+):\/\/([^/]*)(\/[\s\S]*)?$/;
function stripHash(url) {
  const i = String(url ?? '').indexOf('#');
  return i >= 0 ? url.slice(0, i) : String(url ?? '');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitHostPort(host) {
  const i = host.lastIndexOf(':');
  return i > host.lastIndexOf(']')
    ? [host.slice(0, i), host.slice(i + 1)]
    : [host, ''];
}

function globToRegexSource(pattern, star = '.*?') {
  let out = '';
  for (let i = 0; i < pattern.length;) {
    if (
      pattern.startsWith('.tld', i)
      && (i + 4 === pattern.length || '/?#'.includes(pattern[i + 4]))
    ) {
      out += '(?:\\.[a-z0-9-]+)+';
      i += 4;
      continue;
    }
    const ch = pattern[i];
    out += ch === '*' ? star : escapeRegExp(ch);
    i += 1;
  }
  return out;
}

function hostRegexSource(host, star = '.*?') {
  if (host === '*') return null;
  if (host.startsWith('*.')) {
    const rest = globToRegexSource(host.slice(2), star);
    return `(?:[^/]*?\\.)?${rest}`;
  }
  return globToRegexSource(host, star);
}

function defaultPort(scheme) {
  if (scheme === 'http') return '80';
  if (scheme === 'https') return '443';
  if (scheme === 'ftp') return '21';
  return '';
}

function parseUrl(url) {
  const clean = stripHash(url);
  try {
    const u = new URL(clean);
    const scheme = u.protocol.replace(/:$/, '').toLowerCase();
    return {
      scheme,
      hostname: u.hostname.toLowerCase(),
      port: u.port || defaultPort(scheme),
      pathname: u.pathname,
      href: clean,
    };
  } catch {
    const m = /^([^:]*):\/\/([^/]*)\/(.*)$/.exec(clean);
    if (!m) return null;
    const [hostname, port] = splitHostPort(m[2]);
    return {
      scheme: m[1].toLowerCase(),
      hostname: hostname.toLowerCase(),
      port: port || defaultPort(m[1].toLowerCase()),
      pathname: `/${m[3]}`,
      href: clean,
    };
  }
}

export function compileMatchRule(rule) {
  if (typeof rule !== 'string' || !rule.trim()) return { error: 'Regra @match vazia' };
  const m = MATCH_RE.exec(rule.trim());
  if (!m) return { error: `@match invalido: ${rule}` };
  const rawScheme = m[1].toLowerCase();
  let schemes;
  if (rawScheme === '*' || rawScheme === 'http*') schemes = ['http', 'https'];
  else if (rawScheme === 'http' || rawScheme === 'https' || rawScheme === 'file' || rawScheme === 'ftp' || rawScheme === 'urn') schemes = [rawScheme];
  else return { error: `@match com esquema invalido: ${rule}` };

  const [hostPart, portPart] = splitHostPort(m[2]);
  if (portPart && portPart !== '*' && !/^\d+$/.test(portPart)) {
    return { error: `@match com porta invalida: ${rule}` };
  }
  const hostReSrc = hostRegexSource(hostPart.toLowerCase());
  const hostRe = hostReSrc == null ? null : new RegExp(`^${hostReSrc}$`, 'i');
  const pathPattern = `/${m[3]}`;
  const pathRe = pathPattern === '/*'
    ? null
    : new RegExp(`^${globToRegexSource(pathPattern, '.*?')}$`);

  return {
    test(url) {
      const parsed = typeof url === 'string' ? parseUrl(url) : url;
      if (!parsed) return false;
      if (!schemes.includes(parsed.scheme)) return false;
      if (hostRe && !hostRe.test(parsed.hostname)) return false;
      if (portPart && portPart !== '*' && portPart !== parsed.port) return false;
      if (pathRe && !pathRe.test(parsed.pathname)) return false;
      return true;
    },
  };
}

export function compileIncludeRule(rule) {
  if (typeof rule !== 'string' || !rule.trim()) return { error: 'Regra @include vazia' };
  const source = rule.trim();
  if (source.length > 1 && source.startsWith('/') && source.endsWith('/')) {
    try {
      const re = new RegExp(source.slice(1, -1), 'i');
      return { test: (url) => re.test(stripHash(url)) };
    } catch (e) {
      return { error: `@include regex invalido: ${rule} (${e.message})` };
    }
  }

  let reSource;
  const urlMatch = INCLUDE_URL_RE.exec(source);
  if (urlMatch) {
    const [, scheme, host, pathPart] = urlMatch;
    const schemeSrc = globToRegexSource(scheme, '[^:]*?');
    const hostSrc = host === '*'
      ? '[^/]*?'
      : globToRegexSource(host, '[^/]*?');
    const pathSrc = pathPart == null ? '' : globToRegexSource(pathPart, '.*?');
    reSource = `^${schemeSrc}://${hostSrc}${pathSrc}$`;
  } else {
    reSource = `^${globToRegexSource(source, '.*?')}$`;
  }
  try {
    const re = new RegExp(reSource, 'i');
    return { test: (url) => re.test(stripHash(url)) };
  } catch (e) {
    return { error: `@include invalido: ${rule} (${e.message})` };
  }
}

export function compileUrlRule(rule, kind) {
  if (kind === 'match' || kind === 'exclude-match') return compileMatchRule(rule);
  return compileIncludeRule(rule);
}

function compileList(rules, kind) {
  const out = [];
  const warnings = [];
  for (const rule of rules || []) {
    const compiled = compileUrlRule(rule, kind);
    if (compiled.error) warnings.push(compiled.error);
    else out.push(compiled);
  }
  return { rules: out, warnings };
}

export function validateMatch(meta) {
  const warnings = [];
  if (!meta) return { valid: true, warnings };
  warnings.push(
    ...compileList(meta.matches, 'match').warnings,
    ...compileList(meta.excludeMatches, 'exclude-match').warnings,
    ...compileList(meta.includes, 'include').warnings,
    ...compileList(meta.excludes, 'exclude').warnings,
  );
  return { valid: warnings.length === 0, warnings };
}

export function createMatcher(meta) {
  const matches = compileList(meta?.matches, 'match').rules;
  const excludes = [
    ...compileList(meta?.excludeMatches, 'exclude-match').rules,
    ...compileList(meta?.excludes, 'exclude').rules,
  ];
  const includes = compileList(meta?.includes, 'include').rules;
  const hasMatches = Boolean(meta?.matches?.length);
  const hasIncludes = Boolean(meta?.includes?.length);

  return {
    test(url) {
      const clean = stripHash(url);
      if (excludes.some((r) => r.test(clean))) return false;
      if (hasMatches) return matches.some((r) => r.test(clean));
      if (hasIncludes) return includes.some((r) => r.test(clean));
      return true;
    },
  };
}

export function matchUrl(url, meta) {
  return createMatcher(meta).test(url);
}

function toChromeMatchPattern(rule) {
  const m = MATCH_RE.exec(String(rule).trim());
  if (!m) return null;
  const rawScheme = m[1].toLowerCase();
  if (!['*', 'http', 'https'].includes(rawScheme)) return null;
  const [hostPart, portPart] = splitHostPort(m[2]);
  const hostLower = hostPart.toLowerCase();
  if (hostPart.length > 1 && (hostPart.startsWith('*') && !hostLower.startsWith('*.') || hostLower.includes('.tld'))) {
    return null;
  }
  const hostOk = hostLower === '*' || /^\*\.[a-z0-9.-]+$/i.test(hostLower) || /^[a-z0-9.-]+$/i.test(hostLower);
  if (!hostOk) return null;
  if (portPart && portPart !== '*' && !/^\d+$/.test(portPart)) return null;
  if (m[3].includes('?') || m[3].includes('#')) return null;
  const host = portPart ? `${hostPart}:${portPart}` : hostPart;
  return `${rawScheme}://${host}/${m[3]}`;
}

export function deriveChromeMatchPatterns(meta) {
  const metaMatches = meta?.matches || [];
  const includes = meta?.includes || [];
  const excludes = meta?.excludes || [];
  const excludeMatches = meta?.excludeMatches || [];
  let needsRuntimeCheck = excludes.length > 0 || excludeMatches.length > 0;
  let patterns = [];

  if (metaMatches.length) {
    const derived = [];
    for (const rule of metaMatches) {
      const pattern = toChromeMatchPattern(rule);
      if (!pattern) {
        patterns = ['<all_urls>'];
        needsRuntimeCheck = true;
        derived.length = 0;
        break;
      }
      derived.push(pattern);
    }
    if (derived.length) patterns = derived;
  } else if (includes.length) {
    patterns = ['<all_urls>'];
    needsRuntimeCheck = true;
  } else {
    patterns = ['<all_urls>'];
  }

  if (!patterns.length) patterns = ['<all_urls>'];
  return {
    patterns: [...new Set(patterns)],
    needsRuntimeCheck,
  };
}
