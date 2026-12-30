// Helpers puros para elementos selecionados pelo picker (normalizacao/rotulo/limites).
// O content script e classico (nao importa modulos); aqui fica o contrato consumido pela sidebar.
import { LIMITS } from '../shared/constants.js';

function cleanText(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 3)).trimEnd()}...`;
}

export function formatSelectionLabel(selection) {
  const tag = String(selection?.tag || 'element').toLowerCase();
  const id = selection?.id ? `#${selection.id}` : '';
  const classes = Array.isArray(selection?.classes)
    ? selection.classes.slice(0, 3).map((c) => `.${c}`).join('')
    : '';
  return `${tag}${id}${classes}`;
}

export function normalizeSelectionSnapshot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const number = Number(raw.number);
  if (!Number.isFinite(number) || number < 1) return null;
  const rectRaw = raw.rect && typeof raw.rect === 'object' ? raw.rect : {};
  const rect = {
    x: Math.round(Number(rectRaw.x) || 0),
    y: Math.round(Number(rectRaw.y) || 0),
    width: Math.max(0, Math.round(Number(rectRaw.width) || 0)),
    height: Math.max(0, Math.round(Number(rectRaw.height) || 0)),
  };
  const attributes = {};
  if (raw.attributes && typeof raw.attributes === 'object') {
    for (const [key, value] of Object.entries(raw.attributes)) {
      if (typeof value !== 'string') continue;
      if (Object.keys(attributes).length >= 10) break;
      attributes[String(key).slice(0, 40)] = cleanText(value, 200);
    }
  }
  const out = {
    number: Math.trunc(number),
    ref: String(raw.ref || `sel_${Math.trunc(number)}`),
    selector: cleanText(raw.selector, LIMITS.MAX_SELECTOR_LENGTH),
    tag: String(raw.tag || '').toLowerCase().slice(0, 30),
    id: raw.id ? String(raw.id).slice(0, 100) : null,
    classes: Array.isArray(raw.classes)
      ? raw.classes.slice(0, 6).map((c) => String(c).slice(0, 80))
      : [],
    text: cleanText(raw.text, LIMITS.MAX_SELECTED_TEXT),
    role: raw.role ? String(raw.role).slice(0, 60) : null,
    ariaLabel: raw.ariaLabel ? cleanText(raw.ariaLabel, 160) : null,
    placeholder: raw.placeholder ? cleanText(raw.placeholder, 160) : null,
    href: raw.href ? String(raw.href).slice(0, 300) : null,
    name: raw.name ? String(raw.name).slice(0, 100) : null,
    type: raw.type ? String(raw.type).slice(0, 40) : null,
    attributes,
    visible: Boolean(raw.visible),
    rect,
  };
  return out;
}

export function normalizeSelections(rawList, limit = LIMITS.MAX_SELECTED_ELEMENTS) {
  if (!Array.isArray(rawList)) return [];
  const seenNumbers = new Set();
  const seenSelectors = new Set();
  const out = [];
  for (const item of rawList) {
    const snapshot = normalizeSelectionSnapshot(item);
    if (!snapshot || !snapshot.selector) continue;
    if (seenNumbers.has(snapshot.number) || seenSelectors.has(snapshot.selector)) continue;
    seenNumbers.add(snapshot.number);
    seenSelectors.add(snapshot.selector);
    out.push(snapshot);
    if (out.length >= limit) break;
  }
  return out;
}

export function formatSelectionContext(selection) {
  const label = formatSelectionLabel(selection);
  const parts = [`Elemento ${selection.number} (${selection.ref || `sel_${selection.number}`}): ${label}`];
  if (selection.text) parts.push(`texto: "${selection.text}"`);
  if (selection.selector) parts.push(`selector: ${selection.selector}`);
  return parts.join(' | ');
}
