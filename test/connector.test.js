// src/connector.js - the two free commands, on a stand-in execFile (never the real exe). Made-up answers.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runCli, works, alterables, collect, encodeBody, ALLOWED } = require('../src/connector');

const fake = (answer, seen = []) => (file, argv, options, done) => {
  seen.push({ file, argv, options });
  setImmediate(() => answer(done));
};
const ok = (body) => (done) => done(null, Buffer.from(JSON.stringify(body)));
const base = { exe: 'C:\\x\\MabinogiMobile_CLI.exe', lastPath: 'C:\\nowhere\\last.json' };

test('only the three free commands: anything else refused before a process starts', async () => {
  assert.deepEqual([...ALLOWED].sort(), ['complete_altering_work', 'get_alterable_items', 'get_altering_works']);
  const seen = [];
  for (const command of ['execute_altering', 'execute_crafting', 'execute_gathering', 'get_items', 'write_chat']) {
    await assert.rejects(runCli(command, { ...base, execFileImpl: fake(ok({}), seen) }), (e) => e.status === 'refused');
  }
  assert.equal(seen.length, 0);
});

test('a read: the works; fresh asks the host broker for a new one', async () => {
  const seen = [];
  const run = (command, o) => runCli(command, { ...base, ...o, execFileImpl: fake(ok({ works: [{ DisplayName: '철괴', FacilityName: '금속 가공 시설', State: 'InProgress', RemainingSeconds: 9 }] }), seen) });
  assert.deepEqual(await works(run), [{ name: '철괴', facility: '금속 가공 시설', state: 'run', left: 9 }]);
  assert.equal(seen[0].options.mobingiFresh, undefined);
  await works(run, { fresh: true });
  assert.equal(seen[1].options.mobingiFresh, true);
  assert.deepEqual(seen[0].argv, ['get_altering_works']);
});

test('the works a facility can take: the rows; an odd answer throws', async () => {
  const run = (answer) => (command, o) => runCli(command, { ...base, ...o, execFileImpl: fake(answer) });
  const row = { DisplayName: '철괴', Alterable: false, Reason: 'queue_full' };
  assert.deepEqual(await alterables(run(ok({ items: [row, { x: 1 }] }))), [row]);
  await assert.rejects(alterables(run(ok({ rows: [] }))), (e) => e.status === 'bad');
});

test('failures: exit 5 off (with its reason), no exe, timeout, blocked, an odd answer', async () => {
  const fails = [
    [(done) => done(Object.assign(new Error('x'), { code: 5 }), Buffer.from('{"reason":"game_off"}')), (e) => e.status === 'off' && e.reason === 'game_off'],
    [(done) => done(Object.assign(new Error('x'), { code: 'ENOENT' })), (e) => e.status === 'noexe'],
    [(done) => done(Object.assign(new Error('x'), { killed: true })), (e) => e.status === 'timeout'],
    [ok({ status: 'blocked', kind: 'continuous_run_limit' }), (e) => e.status === 'blocked'],
    [(done) => done(null, Buffer.from('nope')), (e) => e.status === 'bad'],
    [ok({ error: 'unknown' }), (e) => e.status === 'bad'],
  ];
  for (const [answer, check] of fails) await assert.rejects(runCli('get_altering_works', { ...base, execFileImpl: fake(answer) }), check);
});

test('collect: the body names a finished work (Korean as base64), a long timeout; the game\'s refusals come back as codes', async () => {
  const seen = [];
  const run = (answer) => (command, o) => runCli(command, { ...base, ...o, execFileImpl: fake(answer, seen) });
  assert.deepEqual(await collect('철괴', run(ok({ collected: 3, rewards: [] }))), { ok: true, collected: 3 });
  assert.equal(seen[0].argv[0], 'complete_altering_work');
  assert.equal(seen[0].argv[1], encodeBody(JSON.stringify({ displayName: '철괴' })));
  assert.match(seen[0].argv[1], /^base64:/);
  assert.ok(seen[0].options.timeout >= 9 * 60 * 1000);
  assert.deepEqual(await collect('철괴', run(ok({ status: 'rejected', error: 'not_in_field', message: 'm' }))), { ok: false, code: 'not_in_field', kind: undefined, message: 'm' });
  assert.deepEqual(await collect('철괴', run(ok({ error: 'blocked', kind: 'dialog', message: '' }))), { ok: false, code: 'blocked', kind: 'dialog', message: '' });
  assert.deepEqual(await collect('철괴', run(ok({ result: 'stopped_by_user' }))), { ok: false, code: 'stopped_by_user', message: '' });
  assert.deepEqual(await collect('철괴', run(ok({ status: 'rejected' }))), { ok: false, code: 'rejected', kind: undefined, message: '' });
  // the connector itself failing still throws (the toast uses the connector's words)
  await assert.rejects(collect('철괴', run((done) => done(Object.assign(new Error('x'), { code: 5 })))), (e) => e.status === 'off');
});
