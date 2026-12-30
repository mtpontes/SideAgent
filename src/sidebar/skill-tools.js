// Tools de skills do agente: leitura, mutacoes e limites de contexto por turno.
import { LIMITS } from '../shared/constants.js';
import { parseSkillSource, formatSkillSource } from '../core/skills.js';
import * as store from './skills-store.js';

const READ_TOOLS = new Set(['list_skills', 'read_skill', 'read_skill_file']);
const MUTATION_TOOLS = new Set(['create_skill', 'update_skill', 'delete_skill', 'toggle_skill']);

export function isSkillTool(name) {
  return READ_TOOLS.has(name) || MUTATION_TOOLS.has(name);
}

export function isSkillMutationTool(name) {
  return MUTATION_TOOLS.has(name);
}

function parseArgs(toolCall) {
  const raw = toolCall?.function?.arguments;
  if (raw == null) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }
  return raw;
}

function truncate(text, limit) {
  const s = String(text ?? '');
  if (s.length <= limit) return { text: s, truncated: false };
  return { text: `${s.slice(0, limit)}\n... [truncado em ${limit} chars]`, truncated: true };
}

function getSession(session) {
  if (session && typeof session === 'object') {
    if (!(session.skillCache instanceof Map)) session.skillCache = new Map();
    if (typeof session.skillReadChars !== 'number') session.skillReadChars = 0;
    return session;
  }
  return { skillCache: new Map(), skillReadChars: 0 };
}

function cachedRead(session, key, build) {
  if (session.skillCache.has(key)) return { ...session.skillCache.get(key), cached: true };
  const result = build();
  const added = String(result.content || '').length + String(result.files ? JSON.stringify(result.files) : '').length;
  if (session.skillReadChars + added > LIMITS.MAX_SKILL_TURN_READ_CHARS) {
    return { success: false, error: `Limite de leitura de skills neste turno (${LIMITS.MAX_SKILL_TURN_READ_CHARS} chars) atingido; reutilize o que ja foi lido` };
  }
  session.skillReadChars += added;
  session.skillCache.set(key, result);
  return result;
}

async function loadRecord(name) {
  const record = await store.getSkillByName(String(name || ''));
  if (!record) throw new Error(`Skill "${name}" nao encontrada`);
  if (record.enabled === false) throw new Error(`Skill "${name}" esta desativada`);
  return record;
}

export async function executeSkillTool(toolCall, session = null) {
  const name = toolCall?.function?.name;
  const args = parseArgs(toolCall);
  const turn = getSession(session);
  try {
    switch (name) {
      case 'list_skills': {
        const skills = await store.listSkills();
        return {
          success: true,
          skills: skills.filter((s) => s.enabled !== false).map((s) => ({
            name: s.name,
            description: s.description,
            tags: s.tags || [],
            version: s.version || '',
            files: s.size != null ? undefined : undefined,
          })),
        };
      }
      case 'read_skill': {
        const record = await loadRecord(args.name);
        const key = `skill:${record.id}:${record.updatedAt}`;
        const result = cachedRead(turn, key, () => {
          const body = truncate(record.body || '', LIMITS.MAX_SKILL_READ_CHARS);
          return {
            success: true,
            name: record.name,
            description: record.description,
            body: body.text,
            truncated: body.truncated,
            files: Object.keys(record.files || {}).map((p) => ({ path: p, chars: String(record.files[p] || '').length })),
          };
        });
        if (result.success) store.touchSkillUsage(record.id).catch(() => {});
        return result;
      }
      case 'read_skill_file': {
        const record = await loadRecord(args.name);
        const path = String(args.path || '').replace(/\\/g, '/').trim();
        if (!path) return { success: false, error: 'read_skill_file requer path' };
        if (!Object.prototype.hasOwnProperty.call(record.files || {}, path)) {
          return { success: false, error: `Arquivo "${path}" nao existe na skill "${record.name}". Disponiveis: ${Object.keys(record.files || {}).join(', ') || '(nenhum)'}` };
        }
        const key = `file:${record.id}:${record.updatedAt}:${path}`;
        const result = cachedRead(turn, key, () => {
          const content = truncate(record.files[path], LIMITS.MAX_SKILL_READ_CHARS);
          return { success: true, name: record.name, path, content: content.text, truncated: content.truncated };
        });
        if (result.success) store.touchSkillUsage(record.id).catch(() => {});
        return result;
      }
      case 'create_skill': {
        if (typeof args.source !== 'string' || !args.source.trim()) return { success: false, error: 'create_skill requer source (SKILL.md)' };
        const parsed = parseSkillSource(args.source, { files: args.files || {} });
        if (parsed.errors.length) return { success: false, error: parsed.errors.join('; ') };
        const record = await store.saveSkill(parsed.value, { origin: 'user', warnings: parsed.warnings });
        return { success: true, id: record.id, name: record.name, warnings: parsed.warnings };
      }
      case 'update_skill': {
        const current = await store.getSkillByName(String(args.name || ''));
        if (!current) return { success: false, error: `Skill "${args.name}" nao encontrada` };
        if (typeof args.source !== 'string' || !args.source.trim()) return { success: false, error: 'update_skill requer source (SKILL.md)' };
        const parsed = parseSkillSource(args.source, { files: args.files ?? current.files ?? {} });
        if (parsed.errors.length) return { success: false, error: parsed.errors.join('; ') };
        const record = await store.saveSkill(parsed.value, { id: current.id, origin: current.origin, sourceUrl: current.sourceUrl, warnings: parsed.warnings });
        return { success: true, id: record.id, name: record.name, warnings: parsed.warnings };
      }
      case 'delete_skill': {
        const current = await store.getSkillByName(String(args.name || ''));
        if (!current) return { success: false, error: `Skill "${args.name}" nao encontrada` };
        await store.deleteSkill(current.id);
        return { success: true, name: current.name };
      }
      case 'toggle_skill': {
        const current = await store.getSkillByName(String(args.name || ''));
        if (!current) return { success: false, error: `Skill "${args.name}" nao encontrada` };
        const record = await store.setSkillEnabled(current.id, Boolean(args.enabled));
        return { success: true, name: record.name, enabled: record.enabled !== false };
      }
      default:
        return { success: false, error: `Tool de skill nao suportada: ${name}` };
    }
  } catch (e) {
    return { success: false, error: String(e?.message || e) };
  }
}
