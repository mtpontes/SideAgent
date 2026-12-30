// Roteador unico de tools do agente: page, userscript, skills e MCP.
import { isUserscriptTool, executeUserscriptTool } from './userscript-tools.js';
import { isSkillTool, executeSkillTool } from './skill-tools.js';
import { isMcpHelperTool, isMcpDynamicTool, executeMcpTool } from './mcp-tools.js';
import { executePageToolCall } from './page.js';
import { isTabTool, executeTabTool } from './tabs-tools.js';

export async function executeToolCall(toolCall, ctx = {}) {
  const name = toolCall?.function?.name;
  if (isTabTool(name)) return executeTabTool(toolCall, ctx.tabContext || {});
  if (isUserscriptTool(name)) return executeUserscriptTool(toolCall, ctx.tabId ?? null);
  if (isSkillTool(name)) return executeSkillTool(toolCall, ctx.skillSession ?? null);
  if (isMcpDynamicTool(name) || isMcpHelperTool(name)) return executeMcpTool(toolCall, ctx);
  return executePageToolCall(ctx.tabId ?? null, toolCall);
}
