// agent-commands.js - 가공 대기열's commands on the AI agent channel (common contract: docs/agent-channel-design.md - the
// server · tokens · audit · common commands are shared/agent.js). No paid commands: the app's only game calls are the
// free get_altering_works, get_alterable_items and complete_altering_work.
//
// - read: queues (the last read, the times counted down to now)
// - free: refresh (the app's 5 s cool-down - autoread.js) · collect <facility> (as a click on its row: every finished
//   work there; the character walks to the facility)
'use strict';

class AgentError extends Error {
  constructor(code, message, extra = {}) { super(message); Object.assign(this, { code, extra }); }
}
let failWith = (code, message, extra) => new AgentError(code, message, extra);
const fail = (code, message, extra) => { throw failWith(code, message, extra); };
const STATE = { done: '완료', run: '진행 중', wait: '대기' };

// deps:
//   state() -> { phase: loading|ready|off|error, error, updatedAt }
//   facilities() -> model.facilities (as of updatedAt)
//   read() -> Promise<{ ran, status?, ago? }> (autoread.js request('manual'))
//   collect(facility) -> Promise<{ ok, busy?, none?, code?, text? }> (main.js collect)
function create(deps) {
  if (deps.fail) failWith = deps.fail;
  const ready = () => {
    const s = deps.state();
    if (!s.updatedAt) fail('not_now', s.error || '아직 가공 대기열을 읽지 못했습니다. refresh를 먼저 부르세요.', { phase: s.phase });
    return s;
  };
  const facilityOf = (value) => {
    const list = deps.facilities();
    const f = list.find((x) => x.facility === value || x.short === value);
    if (!f) fail('bad_args', `facility는 ${list.map((x) => x.short).join(' · ')} 중 하나입니다(전체 이름도 됨).`);
    return f;
  };

  return [
    { name: 'queues', kind: 'read', summary: '시설별 가공 대기열: 작업마다 품목 · 상태 · 남은 초(마지막 읽기에서 지금까지 센 값)',
      returns: '{ readAt, phase, facilities: [{ facility, slots, done, waiting, next, all, works: [{ name, state, left, length }] }] }',
      notes: ['slots = 대기열 칸 수(시설 레벨에 따라 2~8, 아직 읽지 못했으면 null)', 'left = 남은 초(진행 중은 지금까지 줄인 값), length = 한 건의 가공 시간(게임이 보여 준 적이 없으면 null)'],
      handler: () => {
        const s = ready();
        const e = Math.max(0, (Date.now() - s.updatedAt) / 1000);
        const down = (n) => (n == null ? null : Math.max(0, Math.round(n - e)));
        return { readAt: new Date(s.updatedAt).toISOString(), phase: s.phase,
          facilities: deps.facilities().map((f) => ({ facility: f.facility, slots: f.slots, done: f.done, waiting: f.waiting, next: down(f.next), all: down(f.all),
            works: f.works.map((w) => ({ name: w.name, state: STATE[w.state], left: w.state === 'run' ? down(w.left) : w.left, length: w.length })) })) };
      } },
    { name: 'refresh', kind: 'free', summary: '지금 다시 읽기(무료 조회 둘: 대기열 · 칸 수) — 직전 읽기 5초 안이면 하지 않음',
      returns: '{ status: ok, readAt } | { coolDown: n초 }',
      handler: async () => {
        const r = await deps.read();
        const at = () => (deps.state().updatedAt ? new Date(deps.state().updatedAt).toISOString() : null);
        if (r.ago !== undefined) return { coolDown: Math.max(1, Math.round(r.ago / 1000)), readAt: at() };
        if (r.status !== 'ok') fail('not_now', deps.state().error || '가공 대기열을 읽지 못했습니다.', { status: r.status });
        return { status: 'ok', readAt: at() };
      } },
    { name: 'collect', kind: 'free', summary: '한 시설의 완료된 가공을 모두 받기(무료) — 캐릭터가 시설까지 이동함',
      args: [{ name: 'facility', type: 'string', required: true, doc: '금속 · 목재 · 옷감 · 가죽 · 약품 · 식재료(또는 "금속 가공 시설")' }],
      returns: '{ collected: true, facility } | 실패는 not_now(이유)',
      notes: ['받는 동안 다른 시설은 받지 않음(busy)', '게임이 거절하면 이유를 그대로 돌려줌 — 오버레이 클릭과 같고 토스트는 띄우지 않음'],
      handler: async (args) => {
        ready();
        const f = facilityOf(args.facility);
        if (!f.done) fail('not_now', `${f.facility}에 완료된 가공이 없습니다.`);
        const r = await deps.collect(f.facility);
        if (r.busy) fail('not_now', '다른 시설에서 받는 중입니다.');
        if (r.none) fail('not_now', `${f.facility}에 완료된 가공이 없습니다.`);
        if (!r.ok) fail('not_now', r.text || `${f.facility}에서 받지 못했습니다.`, { code: r.code });
        return { collected: true, facility: f.facility };
      } },
  ];
}

module.exports = { create, AgentError };
