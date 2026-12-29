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
  tabChat: document.getElementById('tab-chat'),
  tabScripts: document.getElementById('tab-scripts'),
  chatView: document.getElementById('chat-view'),
  scriptsView: document.getElementById('scripts-view'),
  scriptsRoot: document.getElementById('scripts-root'),
  modalRoot: document.getElementById('modal-root'),
};

let activeConfirm = null;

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

export function switchTab(name) {
  const scripts = name === 'scripts';
  els.tabChat.classList.toggle('active', !scripts);
  els.tabScripts.classList.toggle('active', scripts);
  els.chatView.classList.toggle('active', !scripts);
  els.scriptsView.classList.toggle('active', scripts);
}

export function cancelConfirm() {
  if (!activeConfirm) return;
  const resolve = activeConfirm;
  activeConfirm = null;
  els.modalRoot.classList.add('hidden');
  els.modalRoot.innerHTML = '';
  resolve(false);
}

export function confirmDialog({ title, message, confirmText = 'Confirmar', cancelText = 'Cancelar' }) {
  cancelConfirm();
  return new Promise((resolve) => {
    activeConfirm = resolve;
    const root = els.modalRoot;
    root.innerHTML = '';
    root.classList.remove('hidden');

    const box = document.createElement('div');
    box.className = 'modal-box';
    const h = document.createElement('div');
    h.className = 'modal-title';
    h.textContent = title || 'Confirmar';
    const body = document.createElement('pre');
    body.className = 'modal-message';
    body.textContent = message || '';
    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const cancel = document.createElement('button');
    cancel.className = 'btn-secondary';
    cancel.textContent = cancelText;
    cancel.addEventListener('click', () => cancelConfirm());
    const ok = document.createElement('button');
    ok.className = 'btn-primary';
    ok.textContent = confirmText;
    ok.addEventListener('click', () => {
      const done = activeConfirm;
      activeConfirm = null;
      root.classList.add('hidden');
      root.innerHTML = '';
      if (done) done(true);
    });
    actions.append(cancel, ok);
    box.append(h, body, actions);
    root.appendChild(box);
  });
}
