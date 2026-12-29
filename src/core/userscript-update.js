// Regras puras de update de userscript (@updateURL/@downloadURL/@version).

function isNone(value) {
  return typeof value === 'string' && value.trim().toLowerCase() === 'none';
}

export function resolveUrl(value, baseUrl) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  try {
    return baseUrl ? new URL(raw, baseUrl).href : new URL(raw).href;
  } catch {
    return null;
  }
}

export function resolveUpdateUrls(meta, lastInstallURL) {
  const m = meta || {};
  if (isNone(m.updateURL) || isNone(m.downloadURL)) return null;
  if (!m.version) return null;
  const downloadRaw = m.downloadURL || lastInstallURL || null;
  const updateRaw = m.updateURL || downloadRaw;
  const downloadURL = resolveUrl(downloadRaw, lastInstallURL);
  const updateURL = resolveUrl(updateRaw, lastInstallURL) || downloadURL;
  if (!updateURL) return null;
  return {
    updateURL,
    downloadURL: downloadURL || updateURL,
  };
}

export function resolveInstallUrl(value, baseUrl) {
  return resolveUrl(value, baseUrl);
}
