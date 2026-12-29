// GM_download via chrome.downloads.
import { registerMethod, nextInternalId } from './bridge.js';
import { sendCallback } from './values.js';

const downloads = new Map();
const byDownloadId = new Map();

function cleanup(rec) {
  downloads.delete(rec.internalId);
  byDownloadId.delete(rec.downloadId);
}

async function handleDownload(args, ctx, record) {
  const details = args?.details && typeof args.details === 'object' ? args.details : {};
  if (!details.url) throw new Error('GM_download sem url');
  const props = { url: String(details.url) };
  if (details.name) props.filename = String(details.name);
  if (details.saveAs != null) props.saveAs = Boolean(details.saveAs);
  if (['uniquify', 'overwrite', 'prompt'].includes(details.conflictAction)) {
    props.conflictAction = details.conflictAction;
  }
  const downloadId = await chrome.downloads.download(props);
  const rec = {
    internalId: nextInternalId('dl'),
    scriptId: record.id,
    callbackId: String(args?.id ?? ''),
    downloadId,
    tabId: ctx.tabId,
    frameId: ctx.frameId,
  };
  downloads.set(rec.internalId, rec);
  byDownloadId.set(downloadId, rec);
  return { id: downloadId };
}

async function handleDownloadAbort(args, ctx, record) {
  const callbackId = String(args?.id ?? '');
  for (const rec of downloads.values()) {
    if (rec.scriptId !== record.id || rec.callbackId !== callbackId) continue;
    if (rec.tabId !== ctx.tabId || rec.frameId !== ctx.frameId) continue;
    try { await chrome.downloads.cancel(rec.downloadId); } catch { /* ignore */ }
    cleanup(rec);
    return { ok: true };
  }
  return { ok: false };
}

if (typeof chrome !== 'undefined' && chrome.downloads?.onChanged) {
  chrome.downloads.onChanged.addListener((delta) => {
    const rec = byDownloadId.get(delta.id);
    if (!rec) return;
    if (delta.bytesReceived || delta.totalBytes) {
      sendCallback(rec.scriptId, rec.callbackId, 'progress', {
        id: delta.id,
        loaded: delta.bytesReceived?.current,
        total: delta.totalBytes?.current,
      }, { tabId: rec.tabId, frameId: rec.frameId });
    }
    const state = delta.state?.current;
    if (state === 'complete') {
      sendCallback(rec.scriptId, rec.callbackId, 'load', { id: delta.id }, {
        tabId: rec.tabId,
        frameId: rec.frameId,
      });
      cleanup(rec);
    } else if (state === 'interrupted') {
      sendCallback(rec.scriptId, rec.callbackId, 'error', {
        id: delta.id,
        error: delta.error?.current || 'Download interrompido',
      }, { tabId: rec.tabId, frameId: rec.frameId });
      cleanup(rec);
    }
  });
}

registerMethod('download', handleDownload);
registerMethod('downloadAbort', handleDownloadAbort);
