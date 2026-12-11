// src/agent-commands.js - the agent channel's commands, on stand-in deps. Made-up queues.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const agentCommands = require('../src/agent-commands');
const model = require('../src/model');

function rig(o = {}) {
  const works = model.readWorks({ works: [
    { DisplayName: '철괴', FacilityName: '금속 가공 시설', State: 'Completed', IsCompleted: true, RemainingSeconds: 0 },
    { DisplayName: '강철괴', FacilityName: '금속 가공 시설', State: 'InProgress', RemainingSeconds: 100 },
    { DisplayName: '강철괴', FacilityName: '금속 가공 시설', State: 'NotStarted', RemainingSeconds: 300 },
  ] });
  const state = o.state ?? { phase: 'ready', updatedAt: Date.now() - 10000 };
  const asked = [];
  const cmds = Object.fromEntries(agentCommands.create({
    state: () => state, facilities: () => model.facilities(works, model.learn({}, works)),
    read: async () => o.read ?? { ran: true, status: 'ok' },
    collect: async (facility) => { asked.push(facility); return o.collect ?? { ok: true }; },
  }).map((c) => [c.name, c]));
  return { run: async (name, args = {}) => cmds[name].handler(args, { by: 'test' }), cmds, asked };
}
const refused = (code) => (e) => e instanceof agentCommands.AgentError && e.code === code;

test('queues: each facility, its works, the running one counted down to now', async () => {
  const q = await rig().run('queues');
  const metal = q.facilities[0];
  assert.equal(q.facilities.length, 6);
  assert.equal(metal.facility, '금속 가공 시설');
  assert.equal(metal.done, 1);
  assert.ok(metal.works[1].left >= 89 && metal.works[1].left <= 90, String(metal.works[1].left));
  assert.deepEqual(metal.works.map((w) => w.state), ['완료', '진행 중', '대기']);
  assert.equal(metal.works[2].length, 300);
});

test('queues: nothing read yet -> not_now', async () => {
  await assert.rejects(rig({ state: { phase: 'off', error: '게임이 꺼져 있습니다.' } }).run('queues'), refused('not_now'));
});

test('collect: by short or full name, only where something is finished; refusals say why', async () => {
  const r = rig();
  assert.deepEqual(await r.run('collect', { facility: '금속' }), { collected: true, facility: '금속 가공 시설' });
  assert.deepEqual(await r.run('collect', { facility: '금속 가공 시설' }), { collected: true, facility: '금속 가공 시설' });
  assert.deepEqual(r.asked, ['금속 가공 시설', '금속 가공 시설']);
  await assert.rejects(r.run('collect', { facility: '목재' }), refused('not_now'));
  await assert.rejects(r.run('collect', { facility: '대장간' }), refused('bad_args'));
  await assert.rejects(rig({ collect: { ok: false, code: 'not_in_field', text: '금속 가공 시설에서 받지 못했습니다 · 집 안에서는 받을 수 없습니다' } })
    .run('collect', { facility: '금속' }), (e) => refused('not_now')(e) && /집 안/.test(e.message));
  await assert.rejects(rig({ collect: { ok: false, busy: true } }).run('collect', { facility: '금속' }), refused('not_now'));
});

test('refresh: the cool-down answered, a failure refused', async () => {
  assert.equal((await rig({ read: { ran: false, ago: 2000 } }).run('refresh')).coolDown, 2);
  assert.equal((await rig().run('refresh')).status, 'ok');
  await assert.rejects(rig({ read: { ran: true, status: 'off' } }).run('refresh'), refused('not_now'));
});

test('no paid command, every command a read or free', () => {
  const kinds = rig().cmds;
  assert.deepEqual(Object.keys(kinds).sort(), ['collect', 'queues', 'refresh']);
  assert.ok(Object.values(kinds).every((c) => c.kind === 'read' || c.kind === 'free'));
});
