// Tema da UI: aplica data-theme no document root e sincroniza entre paginas.
export const THEME_STORAGE_KEY = 'ui:theme';

export const THEMES = [
  { id: 'default', label: 'Escuro (padrao)' },
  { id: 'shades-of-purple', label: 'Shades of Purple' },
];

const VALID = new Set(THEMES.map((t) => t.id));

function normalizeTheme(value) {
  return VALID.has(value) ? value : 'default';
}

function applyTheme(value, selectEl) {
  const theme = normalizeTheme(value);
  document.documentElement.dataset.theme = theme;
  if (selectEl) selectEl.value = theme;
  return theme;
}

export async function initTheme(selectEl = null) {
  if (selectEl) {
    selectEl.innerHTML = '';
    for (const theme of THEMES) {
      const opt = document.createElement('option');
      opt.value = theme.id;
      opt.textContent = theme.label;
      selectEl.appendChild(opt);
    }
    selectEl.addEventListener('change', () => {
      const next = normalizeTheme(selectEl.value);
      applyTheme(next, selectEl);
      chrome.storage.local.set({ [THEME_STORAGE_KEY]: next }).catch(() => {});
    });
  }

  let saved = 'default';
  try {
    const data = await chrome.storage.local.get(THEME_STORAGE_KEY);
    saved = normalizeTheme(data[THEME_STORAGE_KEY]);
  } catch {
    saved = 'default';
  }
  applyTheme(saved, selectEl);

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(THEME_STORAGE_KEY in changes)) return;
      applyTheme(changes[THEME_STORAGE_KEY].newValue, selectEl);
    });
  }

  return saved;
}
