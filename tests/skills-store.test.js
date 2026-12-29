import test from 'node:test';
import assert from 'node:assert/strict';

const data = {};
globalThis.chrome = {
  storage: {
    local: {
      async get(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        const out = {};
        for (const k of list) if (k in data) out[k] = data[k];
        return out;
      },
      async set(obj) { Object.assign(data, obj); },
      async remove(keys) {
        for (const k of (Array.isArray(keys) ? keys : [keys])) delete data[k];
      },
    },
  },
};

const store = await import('../src/sidebar/skills-store.js');
const tools = await import('../src/sidebar/skill-tools.js');

const SRC = `---
name: skill-teste
description: Skill de teste
version: 1.0.0
---

Passo 1.
`;
const FILE_SRC = `---
name: skill-arquivo
description: Skill com arquivo
---

Leia references/a.md.
`;

test('skills-store CRUD, duplicidade, toggle e limite', async () => {
  const rec = await store.saveSkill({ name: 'skill-teste', description: 'Skill de teste', body: 'Passo 1.' }, { origin: 'user' });
  assert.equal(rec.name, 'skill-teste');
  assert.equal((await store.listSkills()).length, 1);
  assert.equal((await store.getSkillByName('SKILL-TESTE')).id, rec.id);
  await assert.rejects(() => store.saveSkill({ name: 'skill-teste', description: 'x', body: 'y' }));
  await store.setSkillEnabled(rec.id, false);
  assert.equal((await store.getEnabledSkills()).length, 0);
  await store.setAllSkillsEnabled(true);
  assert.equal((await store.getEnabledSkills()).length, 1);
  await store.deleteSkill(rec.id);
  assert.equal((await store.listSkills()).length, 0);
});

test('skill-tools: create/list/read/read_file/update/toggle/delete e cache', async () => {
  const create = await tools.executeSkillTool({ function: { name: 'create_skill', arguments: JSON.stringify({ source: SRC }) } });
  assert.equal(create.success, true);
  await tools.executeSkillTool({ function: { name: 'create_skill', arguments: JSON.stringify({ source: FILE_SRC, files: { 'references/a.md': 'conteudo ref' } }) } });
  const list = await tools.executeSkillTool({ function: { name: 'list_skills', arguments: '{}' } });
  assert.equal(list.skills.length, 2);
  const session = { skillCache: new Map(), skillReadChars: 0 };
  const read = await tools.executeSkillTool({ function: { name: 'read_skill', arguments: JSON.stringify({ name: 'skill-arquivo' }) } }, session);
  assert.match(read.body, /Leia references/);
  assert.equal(read.files[0].path, 'references/a.md');
  const cached = await tools.executeSkillTool({ function: { name: 'read_skill', arguments: JSON.stringify({ name: 'skill-arquivo' }) } }, session);
  assert.equal(cached.cached, true);
  const file = await tools.executeSkillTool({ function: { name: 'read_skill_file', arguments: JSON.stringify({ name: 'skill-arquivo', path: 'references/a.md' }) } }, session);
  assert.equal(file.content, 'conteudo ref');
  const toggled = await tools.executeSkillTool({ function: { name: 'toggle_skill', arguments: JSON.stringify({ name: 'skill-teste', enabled: false }) } });
  assert.equal(toggled.enabled, false);
  const blocked = await tools.executeSkillTool({ function: { name: 'read_skill', arguments: JSON.stringify({ name: 'skill-teste' }) } });
  assert.equal(blocked.success, false);
  const updated = await tools.executeSkillTool({ function: { name: 'update_skill', arguments: JSON.stringify({ name: 'skill-arquivo', source: FILE_SRC.replace('Passo', 'Passo') + '\nExtra.' }) } });
  assert.equal(updated.success, true);
  const del = await tools.executeSkillTool({ function: { name: 'delete_skill', arguments: JSON.stringify({ name: 'skill-teste' }) } });
  assert.equal(del.success, true);
});
