// src/words.js - the approved wording (12-11): the connector's, a collect's refusal
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const w = require('../src/words');

test('connector failures', () => {
  assert.equal(w.connector({ status: 'off', reason: 'game_off' }), '게임이 꺼져 있습니다.');
  assert.equal(w.connector({ status: 'off', reason: 'option_off' }), '게임 설정에서 MM AI 에이전트 활성화를 켜 주세요.');
  assert.equal(w.connector({ status: 'noexe' }), 'AI 커넥터를 찾지 못했습니다 · ☰ → 커넥터 위치 지정…');
  assert.equal(w.connector({ status: 'timeout' }), 'AI 커넥터 응답이 없습니다.');
});

test('collect refusals', () => {
  assert.equal(w.refusal('not_in_field'), '집 안에서는 받을 수 없습니다');
  assert.equal(w.refusal('blocked'), '게임 화면에 열린 창이 있습니다');
  assert.equal(w.refusal('no_completed_work'), '게임에서 아직 완료로 보지 않습니다 · 잠시 뒤 다시 눌러 주세요');
  assert.equal(w.refusal('overweight'), '게임이 거절했습니다 (overweight)');
  assert.ok(w.notYet('no_completed_work') && w.notYet('no_completed_work_at_facility') && w.notYet('not_completed_yet'));
  assert.ok(!w.notYet('blocked'));
});
