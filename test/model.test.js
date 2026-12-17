// src/model.js - the connector's queues -> the six facilities. Made-up queues (the shape measured 12-11: a waiting work's
// RemainingSeconds is its whole time).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../src/model');

const work = (DisplayName, FacilityName, State, RemainingSeconds) => ({ DisplayName, FacilityName, State, IsCompleted: State === 'Completed', RemainingSeconds });
const response = { completedCount: 2, works: [
  work('철괴', '금속 가공 시설', 'Completed', 0),
  work('철괴', '금속 가공 시설', 'Completed', 0),
  work('강철괴', '금속 가공 시설', 'InProgress', 252),
  work('강철괴', '금속 가공 시설', 'NotStarted', 300),
  work('강철괴', '금속 가공 시설', 'NotStarted', 300),
  work('목재+', '목재 가공 시설', 'InProgress', 283),
] };

test('readWorks: each work - name, facility, done | run | wait, seconds left (0 when done)', () => {
  const w = m.readWorks(response);
  assert.deepEqual(w[0], { name: '철괴', facility: '금속 가공 시설', state: 'done', left: 0 });
  assert.deepEqual(w[2], { name: '강철괴', facility: '금속 가공 시설', state: 'run', left: 252 });
  assert.equal(w[3].state, 'wait');
  assert.deepEqual(m.readWorks({ works: [] }), []);
  assert.throws(() => m.readWorks({ error: 'x' }), /works/);
  // a row without names is skipped, not drawn as an empty slot
  assert.equal(m.readWorks({ works: [{ State: 'InProgress' }] }).length, 0);
});

test('facilities: always the six in the game order, a new one after them', () => {
  const f = m.facilities(m.readWorks({ works: [...response.works, work('무언가', '새 가공 시설', 'InProgress', 10)] }));
  assert.deepEqual(f.map((x) => x.short), ['금속', '목재', '옷감', '가죽', '약품', '식재료', '새']);
  assert.equal(m.facilities([]).length, 6);
  assert.ok(m.facilities([]).every((x) => x.works.length === 0 && x.next === null && x.all === null));
});

test('facilities: counts, the running one\'s end, all ends', () => {
  const metal = m.facilities(m.readWorks(response))[0];
  assert.equal(metal.facility, '금속 가공 시설');
  assert.deepEqual([metal.done, metal.running, metal.waiting, metal.next, metal.all], [2, 1, 2, 252, 852]);
  const wood = m.facilities(m.readWorks(response))[1];
  assert.deepEqual([wood.done, wood.running, wood.waiting, wood.next, wood.all], [0, 1, 0, 283, 283]);
});

test('lengths: learned from waiting works; a running one uses it', () => {
  const works = m.readWorks(response);
  const lengths = m.learn({}, works);
  assert.deepEqual(lengths, { '금속 가공 시설|강철괴': 300 });
  assert.equal(m.learn(lengths, works), lengths);              // nothing new: the same object (main.js saves only on change)
  const metal = m.facilities(works, lengths)[0];
  assert.equal(metal.works[2].length, 300);                     // the running 강철괴: 48 s of 300 done
  assert.equal(metal.works[3].length, 300);
  assert.equal(metal.works[0].length, null);                    // 철괴 never seen waiting
});

test('lengths: a running work never seen waiting - what it had left when first seen, kept while it runs', () => {
  const seen = new Map();
  let wood = m.facilities(m.readWorks(response), {}, seen)[1];
  assert.equal(wood.works[0].length, 283);
  wood = m.facilities(m.readWorks({ works: [work('목재+', '목재 가공 시설', 'InProgress', 200)] }), {}, seen)[1];
  assert.equal(wood.works[0].length, 283);                       // the ring has moved on: 83 of 283
  m.facilities([], {}, seen);
  assert.equal(seen.size, 0);                                    // gone from the queue: forgotten
  // a learned length shorter than what is left (a slower facility since): what is left wins
  const longer = m.facilities(m.readWorks({ works: [work('목재+', '목재 가공 시설', 'InProgress', 500)] }), { '목재 가공 시설|목재+': 360 }, new Map())[1];
  assert.equal(longer.works[0].length, 500);
});

test('lengths: 대량 가공 of the same name - both kept, each ring by its own (season 3)', () => {
  const WOOD = '목재 가공 시설';
  const read = (...works) => m.readWorks({ works });
  const ring = (works, lengths, seen, at) => m.facilities(works, lengths, seen, at)[1].works.find((w) => w.state === 'run').length;
  const seen = new Map();
  let works = read(work('목재', WOOD, 'InProgress', 20), work('목재', WOOD, 'NotStarted', 675), work('목재', WOOD, 'NotStarted', 45));
  let lengths = m.learn({ [`${WOOD}|목재`]: 45 }, works);
  assert.deepEqual(lengths, { [`${WOOD}|목재`]: [675, 45] });
  assert.equal(m.learn(lengths, works), lengths);
  const row = m.facilities(works, lengths, seen, 1000)[1].works;
  assert.deepEqual(row.map((w) => w.length), [20, 675, 45]);      // the running one could be either: never ahead of the game
  // the 대량 one starts: the length it had waiting, kept to its end though 45 fits too by then
  works = read(work('목재', WOOD, 'InProgress', 670), work('목재', WOOD, 'NotStarted', 45));
  assert.equal(ring(works, lengths, seen, 26000), 675);
  works = read(work('목재', WOOD, 'InProgress', 30), work('목재', WOOD, 'NotStarted', 45));
  assert.equal(ring(works, lengths, seen, 666000), 675);
  // the normal one after it
  works = read(work('목재', WOOD, 'InProgress', 25));
  assert.equal(ring(works, lengths, seen, 716000), 45);
  // the PC slept: another work of the name runs by now - not the one seen before
  works = read(work('목재', WOOD, 'InProgress', 12));
  assert.equal(ring(works, lengths, seen, 9000000), 12);
});

test('collectName: a finished work at that facility (the game collects every finished one there)', () => {
  const works = m.readWorks(response);
  assert.equal(m.collectName('금속 가공 시설', works), '철괴');
  assert.equal(m.collectName('목재 가공 시설', works), null);
});

test('cleanLengths: only facility|product -> whole seconds within a week', () => {
  assert.deepEqual(m.cleanLengths({ '금속 가공 시설|강철괴': 300, bad: 3, '가|나': -1, '다|라': 1.5, '마|바': 9e9 }), { '금속 가공 시설|강철괴': 300 });
  assert.deepEqual(m.cleanLengths({ '가|나': [675, 45], '다|라': [300], '마|바': ['x', -1] }), { '가|나': [675, 45], '다|라': 300 });
  assert.deepEqual(m.cleanLengths(null), {});
});
