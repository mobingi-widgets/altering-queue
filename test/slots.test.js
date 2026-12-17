// src/slots.js - how many works a facility holds, from get_alterable_items' refusals. Made-up answers.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { slotsOf, NEEDS } = require('../src/slots');
const { FACILITIES, facilities } = require('../src/model');

// the rows a game with these facility levels answers; full: the facilities whose queue is full
const answer = (levels, full = []) => FACILITIES.flatMap((facility) => Object.entries(NEEDS[facility]).flatMap(([DisplayName, need]) => [need].flat()
  .map((level) => (level > levels[facility] ? { DisplayName, Alterable: false, Reason: 'insufficient_facility_level' }
    : full.includes(facility) ? { DisplayName, Alterable: false, Reason: 'queue_full' }
      : level % 2 ? { DisplayName, Alterable: true } : { DisplayName, Alterable: false, Reason: 'not_enough_ingredient' }))));
const all = (n) => Object.fromEntries(FACILITIES.map((f) => [f, n]));

test('a facility of level n holds n + 1 works, at every facility and level', () => {
  for (let level = 1; level <= 7; level += 1) assert.deepEqual(slotsOf(answer(all(level)), []), all(level + 1), `level ${level}`);
});

test('a full queue: its level when one is refused for it, else what it holds', () => {
  const metal = FACILITIES[0];
  const held = (n) => Array.from({ length: n }, () => ({ facility: metal, name: '철괴', state: 'wait', left: 1 }));
  assert.equal(slotsOf(answer(all(3), [metal]), held(4))[metal], 4);
  assert.equal(slotsOf(answer(all(7), [metal]), held(8))[metal], 8);
  // every row says queue_full, whatever the level
  const rows = answer(all(3)).map((row) => (NEEDS[metal][row.DisplayName] ? { DisplayName: row.DisplayName, Alterable: false, Reason: 'queue_full' } : row));
  assert.equal(slotsOf(rows, held(4))[metal], 4);
});

test('nothing known: no number; a work the table does not have changes nothing', () => {
  assert.deepEqual(slotsOf([], []), {});
  assert.deepEqual(slotsOf([...answer(all(6)), { DisplayName: '새 가공', Alterable: false, Reason: 'insufficient_facility_level' }], []), all(7));
  assert.deepEqual(facilities([], {}, new Map(), null, { [FACILITIES[0]]: 5 }).map((f) => f.slots), [5, null, null, null, null, null]);
});
