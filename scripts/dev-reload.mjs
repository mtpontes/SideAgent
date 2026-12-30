// Hot reload de desenvolvimento: observa src/ e manifest.json e recarrega a
// extensao via CDP (Chrome com --remote-debugging-port=9222). Fora da extensao.
// Uso: npm run dev:reload (Chrome aberto com debug port e extensao carregada).
import { watch } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CDP_HTTP = process.env.CDP_HTTP || 'http://127.0.0.1:9222';
const DEBOUNCE_MS = 300;

let timer = null;
let reloading = false;

async function reloadExtension() {
  if (reloading) return;
  reloading = true;
  try {
    const res = await fetch(`${CDP_HTTP}/json/list`);
    if (!res.ok) throw new Error(`CDP respondeu ${res.status}`);
    const targets = await res.json();
    const worker = targets.find((t) => t.type === 'service_worker'
      && String(t.url || '').includes('src/background/index.js'));
    if (!worker?.webSocketDebuggerUrl) {
      console.log('[dev:reload] service worker da extensao nao encontrado; ignorando');
      return;
    }
    const ws = new WebSocket(worker.webSocketDebuggerUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      ws.addEventListener('open', resolveOpen, { once: true });
      ws.addEventListener('error', rejectOpen, { once: true });
    });
    const id = 1;
    ws.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression: 'chrome.runtime.reload()', returnByValue: true },
    }));
    await new Promise((resolveMsg, rejectMsg) => {
      const onMsg = (event) => {
        try {
          if (JSON.parse(event.data)?.id === id) {
            ws.removeEventListener('message', onMsg);
            ws.close();
            resolveMsg();
          }
        } catch { /* ignore */ }
      };
      ws.addEventListener('message', onMsg);
      setTimeout(() => rejectMsg(new Error('timeout aguardando CDP')), 5000);
    });
    console.log('[dev:reload] extensao recarregada');
  } catch (e) {
    console.warn('[dev:reload] falha ao recarregar:', e?.message || e);
  } finally {
    reloading = false;
  }
}

function scheduleReload(reason) {
  clearTimeout(timer);
  timer = setTimeout(() => { reloadExtension(); }, DEBOUNCE_MS);
  console.log(`[dev:reload] mudanca em ${reason}`);
}

watch(join(ROOT, 'src'), { recursive: true }, (_event, filename) => {
  if (filename) scheduleReload(`src/${filename}`);
});
watch(join(ROOT, 'manifest.json'), () => scheduleReload('manifest.json'));

console.log(`[dev:reload] observando ${ROOT} (CDP: ${CDP_HTTP})`);
