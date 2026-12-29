// Runtime de matching injetado nos userscripts quando o registro usa matches amplo.
// Deve espelhar src/core/userscript-match.js (sem export; script classico).
(() => {
  if (globalThis.__sideagentMatchTest) return;

  const MATCH_RE = /^(\*|http\*?|https?|file|ftp|urn):\/\/([^/]*)\/(.*)$/i;
  const INCLUDE_URL_RE = /^([^:]+):\/\/([^/]*)(\/[\s\S]*)?$/;

  function stripHash(url) {
    const s = String(url ?? '');
    const i = s.indexOf('#');
    return i >= 0 ? s.slice(0, i) : s;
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
      if (pattern.startsWith('.tld', i) && (i + 4 === pattern.length || '/?#'.includes(pattern[i + 4]))) {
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
      };
    } catch (e) {
      const m = /^([^:]*):\/\/([^/]*)\/(.*)$/.exec(clean);
      if (!m) return null;
      const [hostname, port] = splitHostPort(m[2]);
      return {
        scheme: m[1].toLowerCase(),
        hostname: hostname.toLowerCase(),
        port: port || defaultPort(m[1].toLowerCase()),
        pathname: `/${m[3]}`,
      };
    }
  }

  function compileMatchRule(rule) {
    if (typeof rule !== 'string' || !rule.trim()) return null;
    const m = MATCH_RE.exec(rule.trim());
    if (!m) return null;
    const rawScheme = m[1].toLowerCase();
    let schemes;
    if (rawScheme === '*' || rawScheme === 'http*') schemes = ['http', 'https'];
    else if (['http', 'https', 'file', 'ftp', 'urn'].includes(rawScheme)) schemes = [rawScheme];
    else return null;
    const [hostPart, portPart] = splitHostPort(m[2]);
    if (portPart && portPart !== '*' && !/^\d+$/.test(portPart)) return null;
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

  function compileIncludeRule(rule) {
    if (typeof rule !== 'string' || !rule.trim()) return null;
    const source = rule.trim();
    if (source.length > 1 && source.startsWith('/') && source.endsWith('/')) {
      try {
        const re = new RegExp(source.slice(1, -1), 'i');
        return { test: (url) => re.test(stripHash(url)) };
      } catch (e) {
        return null;
      }
    }
    let reSource;
    const urlMatch = INCLUDE_URL_RE.exec(source);
    if (urlMatch) {
      const [, scheme, host, pathPart] = urlMatch;
      const schemeSrc = globToRegexSource(scheme, '[^:]*?');
      const hostSrc = host === '*' ? '[^/]*?' : globToRegexSource(host, '[^/]*?');
      const pathSrc = pathPart == null ? '' : globToRegexSource(pathPart, '.*?');
      reSource = `^${schemeSrc}://${hostSrc}${pathSrc}$`;
    } else {
      reSource = `^${globToRegexSource(source, '.*?')}$`;
    }
    try {
      const re = new RegExp(reSource, 'i');
      return { test: (url) => re.test(stripHash(url)) };
    } catch (e) {
      return null;
    }
  }

  function compileList(rules, kind) {
    const out = [];
    for (const rule of rules || []) {
      const compiled = kind === 'match' ? compileMatchRule(rule) : compileIncludeRule(rule);
      if (compiled) out.push(compiled);
    }
    return out;
  }

  globalThis.__sideagentMatchTest = function matchTest(url, meta) {
    try {
      const m = meta || {};
      const matches = compileList(m.matches, 'match');
      const excludes = [
        ...compileList(m.excludeMatches, 'match'),
        ...compileList(m.excludes, 'include'),
      ];
      const includes = compileList(m.includes, 'include');
      const clean = stripHash(url);
      if (excludes.some((r) => r.test(clean))) return false;
      if (m.matches && m.matches.length) return matches.some((r) => r.test(clean));
      if (m.includes && m.includes.length) return includes.some((r) => r.test(clean));
      return true;
    } catch (e) {
      return false;
    }
  };
})();
