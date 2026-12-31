// Tools de abas (Fase 14.1): list/open/switch de contexto. Sem confirmacao
// (leitura/abertura). ctx: { getContextTabId, onSwitchContext(tabId), onFollowActive() }.
import { summarizeTab, isWebUrl, parseTabId } from '../core/tabs.js';

const TAB_TOOLS = new Set(['list_tabs', 'open_tab', 'switch_context']);
export function isTabTool(name) { return TAB_TOOLS.has(name); }

function parseArgs(toolCall) {
  const args = toolCall?.function?.arguments;
  if (typeof args === 'string') { try { return JSON.parse(args) || {}; } catch { return {}; } }
  return args || {};
}

export async function executeTabTool(toolCall, ctx = {}) {
  const name = toolCall?.function?.name;
  const args = parseArgs(toolCall);
  try {
    if (name === 'list_tabs') {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      return { success: true, contextTabId: ctx.getContextTabId?.() ?? null, tabs: tabs.map(summarizeTab).filter(Boolean) };
    }
    if (name === 'open_tab') {
      if (!isWebUrl(args.url)) return { success: false, error: 'URL invalida: use http(s)' };
      const tab = await chrome.tabs.create({ url: String(args.url), active: Boolean(args.active) });
      if (args.active) await ctx.onFollowActive?.();
      return { success: true, tab: summarizeTab(tab) };
    }
    if (name === 'switch_context') {
      if (args.followActive) {
        await ctx.onFollowActive?.();
        return { success: true, contextTabId: ctx.getContextTabId?.() ?? null, followActive: true };
      }
      const tabId = parseTabId(args.tabId);
      if (!tabId) return { success: false, error: 'tabId invalido' };
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) return { success: false, error: `Aba ${tabId} nao encontrada` };
      await ctx.onSwitchContext?.(tabId);
      return { success: true, contextTabId: tabId, tab: summarizeTab(tab) };
    }
  } catch (e) {
    return { success: false, error: String(e?.message || e) };
  }
  return { success: false, error: `Tool de aba desconhecida: ${name}` };
}
