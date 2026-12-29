// Parser do bloco de metadata de userscript (puro, sem chrome/DOM).
// Referencia: docs Tampermonkey/Violentmonkey + amostra GreasyFork (N=60).

const SCALAR_ALIASES = new Map([
  ['name', 'name'],
  ['namespace', 'namespace'],
  ['version', 'version'],
  ['description', 'description'],
  ['author', 'author'],
  ['license', 'license'],
  ['copyright', 'copyright'],
  ['note', 'note'],
  ['icon', 'icon'],
  ['iconurl', 'icon'],
  ['defaulticon', 'icon'],
  ['icon64', 'icon64'],
  ['icon64url', 'icon64'],
  ['homepage', 'homepageURL'],
  ['homepageurl', 'homepageURL'],
  ['website', 'homepageURL'],
  ['source', 'homepageURL'],
  ['supporturl', 'supportURL'],
  ['updateurl', 'updateURL'],
  ['downloadurl', 'downloadURL'],
  ['contributionurl', 'contributionURL'],
  ['contributionamount', 'contributionAmount'],
  ['run-at', 'runAt'],
  ['inject-into', 'injectInto'],
  ['sandbox', 'sandbox'],
]);

const FLAG_ALIASES = new Map([
  ['noframes', 'noframes'],
  ['unwrap', 'unwrap'],
  ['top-level-await', 'topLevelAwait'],
]);

const ARRAY_ALIASES = new Map([
  ['match', 'matches'],
  ['include', 'includes'],
  ['exclude', 'excludes'],
  ['exclude-match', 'excludeMatches'],
  ['connect', 'connects'],
  ['grant', 'grants'],
  ['require', 'requires'],
  ['tag', 'tags'],
  ['antifeature', 'antifeatures'],
  ['compatible', 'compatibles'],
]);

const LOCALIZED_FIELDS = new Set(['name', 'description']);
const OPEN_RE = /\/\/[ \t]*==UserScript==[ \t]*$/m;
const BLOCK_RE = /\/\/[ \t]*==UserScript==[ \t]*\n([\s\S]*?)\/\/[ \t]*==\/UserScript==/;
const LINE_RE = /^\s*\/\/\s*@([^\s]+)(?:\s+(.*?))?\s*$/;

function createMeta() {
  return {
    name: null,
    namespace: null,
    version: null,
    description: null,
    author: null,
    license: null,
    copyright: null,
    note: null,
    icon: null,
    icon64: null,
    homepageURL: null,
    supportURL: null,
    updateURL: null,
    downloadURL: null,
    contributionURL: null,
    contributionAmount: null,
    runAt: 'document-idle',
    injectInto: null,
    sandbox: null,
    noframes: false,
    unwrap: false,
    topLevelAwait: false,
    matches: [],
    includes: [],
    excludes: [],
    excludeMatches: [],
    connects: [],
    grants: [],
    requires: [],
    tags: [],
    antifeatures: [],
    compatibles: [],
    resources: {},
    i18n: {},
    options: {},
  };
}

function validateDependencyUrl(url, field, errors, warnings) {
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  if (!schemeMatch) return; // relativa a URL de instalacao
  const scheme = schemeMatch[1].toLowerCase();
  if (scheme === 'file') {
    errors.push(`@${field} nao pode apontar para arquivo local: ${url}`);
  } else if (scheme !== 'http' && scheme !== 'https' && scheme !== 'data') {
    warnings.push(`@${field} usa esquema nao suportado: ${url}`);
  }
}

export function parseUserscriptMeta(source) {
  const errors = [];
  const warnings = [];
  const text = String(source ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  const block = BLOCK_RE.exec(text);
  if (!block) {
    if (OPEN_RE.test(text)) {
      errors.push('Bloco de metadata ==UserScript== sem fechamento ==/UserScript==');
    } else {
      errors.push('Bloco de metadata ==UserScript== nao encontrado');
    }
    return { meta: null, metaStr: '', errors, warnings };
  }

  if (text.slice(0, block.index).trim()) {
    warnings.push('Texto extra antes do bloco de metadata foi ignorado');
  }

  const meta = createMeta();
  const scalarSeen = new Set();
  const inner = block[1];

  for (const line of inner.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!trimmed.startsWith('//')) {
      warnings.push(`Linha ignorada no bloco de metadata: ${trimmed.slice(0, 80)}`);
      continue;
    }
    const m = LINE_RE.exec(line);
    if (!m) {
      if (trimmed !== '//') warnings.push(`Linha de metadata malformada: ${trimmed.slice(0, 80)}`);
      continue;
    }

    const rawKey = m[1];
    const val = (m[2] ?? '').trim();
    const parts = rawKey.split(':');
    const baseLower = parts[0].toLowerCase();
    const locale = parts.length > 1 ? parts.slice(1).join(':').toLowerCase() : null;

    if (locale) {
      const field = SCALAR_ALIASES.get(baseLower);
      if (!field || !LOCALIZED_FIELDS.has(field)) {
        warnings.push(`Chave localizada ignorada: @${rawKey}`);
        continue;
      }
      if (!val) {
        warnings.push(`@${rawKey} sem valor`);
        continue;
      }
      meta.i18n[field] ??= {};
      meta.i18n[field][locale] = val;
      continue;
    }

    const scalarField = SCALAR_ALIASES.get(baseLower);
    if (scalarField) {
      if (!val) {
        warnings.push(`@${rawKey} sem valor`);
        continue;
      }
      if (!scalarSeen.has(scalarField)) {
        scalarSeen.add(scalarField);
        meta[scalarField] = val;
      }
      continue;
    }

    const flagField = FLAG_ALIASES.get(baseLower);
    if (flagField) {
      meta[flagField] = true;
      continue;
    }

    const arrayField = ARRAY_ALIASES.get(baseLower);
    if (arrayField) {
      if (!val) {
        warnings.push(`@${rawKey} sem valor`);
        continue;
      }
      meta[arrayField].push(val);
      if (arrayField === 'requires') validateDependencyUrl(val, 'require', errors, warnings);
      continue;
    }

    if (baseLower === 'resource') {
      const pair = /^(\S+)\s+(.+)$/.exec(val);
      if (!pair) {
        warnings.push(`@resource invalido: ${val}`);
        continue;
      }
      const [, name, url] = pair;
      if (Object.prototype.hasOwnProperty.call(meta.resources, name)) {
        warnings.push(`@resource duplicado: ${name} (ultimo vence)`);
      }
      meta.resources[name] = url.trim();
      validateDependencyUrl(url.trim(), 'resource', errors, warnings);
      continue;
    }

    warnings.push(`Campo desconhecido ignorado: @${rawKey}`);
  }

  // fallback de campos localizados quando nao ha o campo base
  if (meta.name == null && meta.i18n.name) {
    meta.name = Object.values(meta.i18n.name)[0] ?? null;
  }
  if (meta.description == null && meta.i18n.description) {
    meta.description = Object.values(meta.i18n.description)[0] ?? null;
  }

  if (!meta.name) errors.push('@name e obrigatorio');
  if (!meta.version) warnings.push('@version ausente: o script nao sera atualizado automaticamente');
  if (meta.grants.includes('none') && meta.grants.length > 1) {
    warnings.push('@grant none combinado com outros grants: none prevalece');
  }

  meta.options = {
    check_for_updates: Boolean(meta.version),
    run_at: meta.runAt,
    inject_into: meta.injectInto,
    noframes: meta.noframes,
    sandbox: meta.sandbox,
    unwrap: meta.unwrap,
  };

  return { meta, metaStr: block[0], errors, warnings };
}

export function pickLocalized(meta, field, locale) {
  const defaultValue = meta?.[field] ?? '';
  const table = meta?.i18n?.[field];
  if (!table || !locale) return defaultValue;
  const norm = String(locale).toLowerCase();
  if (table[norm] != null) return table[norm];
  const lang = norm.split('-')[0];
  if (table[lang] != null) return table[lang];
  for (const [key, value] of Object.entries(table)) {
    if (key.split('-')[0] === lang) return value;
  }
  return defaultValue;
}
