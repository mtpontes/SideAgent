// Helpers de UI da sidebar (DOM direto, sem framework).
export const els = {
  chat: document.getElementById('chat'),
  input: document.getElementById('user-input'),
  sendBtn: document.getElementById('send-btn'),
  status: document.getElementById('status-text'),
  pageIndicator: document.getElementById('page-indicator'),
  refreshBtn: document.getElementById('refresh-context'),
  providerSelect: document.getElementById('provider-select'),
  modelSelect: document.getElementById('model-select'),
};

export function addMessage(role, content, extra) {
  const div = document.createElement('div');
  div.className = `message ${role}`;

  if (role === 'agent') {
    div.textContent = content;
    if (extra?.screenshot) {
      const img = document.createElement('img');
      img.className = 'screenshot';
      img.src = extra.screenshot;
      div.appendChild(document.createElement('br'));
      div.appendChild(img);
    }
  } else {
    div.textContent = content;
  }

  els.chat.appendChild(div);
  els.chat.scrollTop = els.chat.scrollHeight;
}

export function setStatus(text) {
  els.status.textContent = text;
}

export function setProcessing(val) {
  els.input.disabled = val;
  // ponytail: durante o processamento o botao vira PARAR
  els.sendBtn.textContent = val ? '■' : '➤';
  els.sendBtn.title = val ? 'Parar' : 'Enviar';
}

export function populateProviders(providers) {
  els.providerSelect.innerHTML = '';
  for (const provider of providers) {
    const opt = document.createElement('option');
    opt.value = provider.id;
    opt.textContent = provider.label;
    els.providerSelect.appendChild(opt);
  }
}

export function populateModels(models) {
  els.modelSelect.innerHTML = '';
  for (const name of models) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    els.modelSelect.appendChild(opt);
  }
}

export function showModelMessage(text) {
  els.modelSelect.innerHTML = '';
  const opt = document.createElement('option');
  opt.value = '';
  opt.textContent = text;
  els.modelSelect.appendChild(opt);
}
