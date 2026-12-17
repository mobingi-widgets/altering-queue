'use strict';
// The app run offscreen (ALTERING_QUEUE_SMOKE, test/page.js): made-up queues through the real page, menu, tooltip
// and toast windows; a stand-in connector for the collect (never the real exe). ALTERING_QUEUE_CAPTURE: pictures.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const model = require('../src/model');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(condition, label, tries = 120) {
  for (let i = 0; i < tries; i++) {
    const value = await condition();
    if (value) return value;
    await sleep(50);
  }
  throw new Error('page did not reach expected state: ' + label);
}

async function capture(window, name) {
  const output = process.env.ALTERING_QUEUE_CAPTURE;
  if (!output) return;
  await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  await sleep(120);
  fs.writeFileSync(path.join(output, name + '.png'), (await window.webContents.capturePage()).toPNG());
}

const W = (DisplayName, FacilityName, State, RemainingSeconds) => ({ DisplayName, FacilityName, State, IsCompleted: State === 'Completed', RemainingSeconds });
// made-up queues (the second mockup's): 금속 3 done · 1 running · 3 waiting, 목재 7, 옷감 2 done, 약품 2
const WORKS = model.readWorks({ works: [
  W('철괴', '금속 가공 시설', 'Completed', 0), W('철괴', '금속 가공 시설', 'Completed', 0), W('철괴', '금속 가공 시설', 'Completed', 0),
  W('강철괴', '금속 가공 시설', 'InProgress', 252), W('강철괴', '금속 가공 시설', 'NotStarted', 960), W('강철괴', '금속 가공 시설', 'NotStarted', 960),
  W('강철괴', '금속 가공 시설', 'NotStarted', 960),
  W('목재+', '목재 가공 시설', 'InProgress', 655), ...Array.from({ length: 6 }, () => W('목재+', '목재 가공 시설', 'NotStarted', 1080)),
  W('옷감+', '옷감 가공 시설', 'Completed', 0), W('옷감+', '옷감 가공 시설', 'Completed', 0),
  W('튼튼 버섯 진액', '약품 가공 시설', 'InProgress', 431), W('튼튼 버섯 진액', '약품 가공 시설', 'NotStarted', 600),
] });

async function run({ win, smoke, tip, toast, menuItems, menuAct, cfg, setGame, chooseFixture, setConnector }) {
  const configFile = path.join(path.dirname(smoke), 'overlay.json');
  assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).notice, 2);         // 이용 안내 2판
  assert.equal(win.isFocusable(), false);
  const page = (source) => win.webContents.executeJavaScript(source);
  setGame({ found: true, minimized: false, front: 'game', rect: [0, 0, 1400, 900] });

  // the connector off before any read: the broken plug and its words, why in the tooltip
  chooseFixture({ phase: 'off', works: [], updatedAt: 0, error: '게임이 꺼져 있습니다.' });
  await waitFor(() => page("!document.querySelector('#offline').hidden"), 'connector off');
  assert.equal(await page("document.querySelector('#offline span').textContent"), '커넥터 연결 끊김');
  assert.equal(await page("document.querySelector('#offline').tipModel.lines[0]"), '게임이 꺼져 있습니다.');
  assert.equal(await page("document.querySelector('#list').hidden"), true);
  await capture(win, 'offline');

  // how many slots is not read yet: the works alone, "7건"; the rows equally long all the same
  chooseFixture({ phase: 'ready', works: WORKS, updatedAt: Date.now(), error: null });
  await waitFor(() => page("document.querySelectorAll('.fac').length === 6"), 'six rows');
  assert.deepEqual(await page("[...document.querySelectorAll('.fac')].map((f) => f.querySelectorAll('.slot').length)"), [7, 7, 2, 0, 2, 0]);
  assert.equal(await page("document.querySelectorAll('.slot.free').length"), 0);
  assert.equal(await page("new Set([...document.querySelectorAll('.slots')].map((s) => s.getBoundingClientRect().width)).size"), 1);
  await capture(win, 'unread-v');
  // a facility of level 7 holds 8, of level 1 holds 2
  const slotsOfLevels = (list) => Object.fromEntries(model.FACILITIES.map((f, i) => [f, list[i]]));
  chooseFixture({ phase: 'ready', works: WORKS, updatedAt: Date.now(), error: null, slots: slotsOfLevels([8, 8, 8, 2, 5, 7]) });
  await waitFor(() => page("document.querySelectorAll('.slot.free').length > 0"), 'slots read');
  assert.deepEqual(await page("[...document.querySelectorAll('.fac')].map((f) => f.querySelectorAll('.slot').length)"), [8, 8, 8, 2, 5, 7]);
  assert.equal(await page("new Set([...document.querySelectorAll('.slots')].map((s) => s.getBoundingClientRect().width)).size"), 1);
  await capture(win, 'slots-v');

  // the queues: 6 rows of 7 slots, the four looks, the row with finished works a button
  chooseFixture({ phase: 'ready', works: WORKS, updatedAt: Date.now(), error: null, slots: slotsOfLevels([7, 7, 7, 7, 7, 7]) });
  await waitFor(() => page("document.querySelectorAll('.slot.free').length === 24 && document.querySelectorAll('.slot').length === 42"), 'seven each');
  assert.deepEqual(await page("[...document.querySelectorAll('.fac')].map((f) => f.querySelectorAll('.slot').length)"), [7, 7, 7, 7, 7, 7]);
  assert.deepEqual(await page("['done','run','wait','free'].map((k) => document.querySelectorAll('.fac')[0].querySelectorAll('.slot.' + k).length)"), [3, 1, 3, 0]);
  assert.deepEqual(await page("[...document.querySelectorAll('.fac.ready')].map((f) => f.dataset.facility)"), ['금속 가공 시설', '옷감 가공 시설']);
  assert.deepEqual(await page("[...document.querySelectorAll('.fac')].map((f) => f.querySelector('.name').textContent)"), ['금속', '목재', '옷감', '가죽', '약품', '식재료']);
  assert.equal(await page("document.querySelectorAll('.fac')[3].classList.contains('empty') && document.querySelectorAll('.fac')[3].querySelector('.num').textContent"), '—');
  assert.match(await page("document.querySelectorAll('.fac')[0].querySelector('.num').textContent"), /^[45]분$/);
  // the window is the size of what shows
  await waitFor(async () => {
    const box = await page("(() => { const r = document.querySelector('#box').getBoundingClientRect(); return [Math.ceil(r.width), Math.ceil(r.height)]; })()");
    const b = win.getBounds();
    return Math.abs(b.width - box[0]) <= 1 && Math.abs(b.height - box[1]) <= 1;
  }, 'window = content');
  await capture(win, 'full-v');

  // a slot looked at: that work
  await page("document.querySelectorAll('.fac')[0].querySelectorAll('.slot')[3].dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))");
  const runTip = (source) => tip().webContents.executeJavaScript(source);
  await waitFor(() => runTip("document.querySelector('#tip').textContent.includes('4번째')").catch(() => false), 'slot tooltip');
  const tipText = await runTip("document.querySelector('#tip').innerText");
  assert.match(tipText, /강철괴/);
  assert.match(tipText, /진행 중 · [45]분 \d+초 남음/);
  assert.match(tipText, /가공 시간\s+16분/);
  assert.match(tipText, /금속 가공 시설 · 4번째/);
  assert.match(tipText, /클릭하면 금속 가공 시설의 완료 3건을 받습니다\./);
  await capture(tip(), 'tip-slot');
  // the facility's name: the approved facility tooltip
  await page("document.querySelectorAll('.fac')[1].querySelector('.name').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))");
  await waitFor(() => runTip("document.querySelector('#tip').textContent.includes('목재 가공 시설 · 7/7')").catch(() => false), 'facility tooltip');
  const facText = await runTip("document.querySelector('#tip').innerText");
  assert.match(facText, /완료\s+0건/);
  assert.match(facText, /대기\s+6건/);
  assert.match(facText, /목재\+ ×7/);
  assert.doesNotMatch(facText, /클릭하면/);
  await page("document.querySelectorAll('.fac')[3].querySelector('.name').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))");
  await waitFor(() => runTip("document.querySelector('#tip').textContent === '가죽 가공 시설 · 비어 있음'").catch(() => false), 'empty facility tooltip');
  await page("document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))");

  // the ☰ items: 요약 보기 · 배치 right after 배율
  const items = menuItems().map((i) => i.id || i.type);
  assert.deepEqual(items.slice(items.indexOf('scale'), items.indexOf('scale') + 3), ['scale', 'summary', 'layout']);
  assert.deepEqual(menuItems().find((i) => i.id === 'layout').options.map((o) => [o.label, o.on]), [['세로', true], ['가로', false], ['행렬', false]]);
  for (const [layout, name] of [['h', 'full-h'], ['g', 'full-g']]) {
    menuAct('layout', layout);
    await waitFor(() => page(`document.querySelector('#list').className === 'list ${layout}'`), name);
    await capture(win, name);
  }
  menuAct('layout', 'v');
  menuAct('summary');
  assert.equal(cfg().summary, true);
  for (const [layout, name] of [['v', 'sum-v'], ['h', 'sum-h'], ['g', 'sum-g']]) {
    menuAct('layout', layout);
    await waitFor(() => page(`document.querySelector('#list').className === 'sum ${layout}' && document.querySelectorAll('.tile').length === 6`), name);
    await capture(win, name);
  }
  assert.deepEqual(await page("[...document.querySelectorAll('.tile .badge')].map((b) => b.textContent)"), ['3', '2']);
  assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).layout, 'g');
  menuAct('layout', 'v');

  // locked, the full view (user 12-11): no head, no panel behind - the queues only; the 🔒 hint still shows
  win.webContents.send('queue-state', { type: 'lock', on: true, state: 'locked', hint: 'small', faded: false, dim: 0.5, side: 'right' });
  await waitFor(() => page("document.body.classList.contains('locked')"), 'locked');
  assert.equal(await page("getComputedStyle(document.querySelector('.head')).visibility"), 'hidden');
  assert.equal(await page("getComputedStyle(document.querySelector('.panel')).backgroundColor"), 'rgba(0, 0, 0, 0)');
  // the green aura only where every work is finished (옷감 2/2), not a partly finished one (금속 3/7)
  assert.deepEqual(await page("[...document.querySelectorAll('.tile.alldone')].map((t) => t.dataset.facility)"), ['옷감 가공 시설']);
  await capture(win, 'locked-sum-v');
  menuAct('lock-small');
  assert.equal(cfg().lockSmall, true);
  await waitFor(() => page("[...document.querySelectorAll('.tile')].filter((t) => getComputedStyle(t).display !== 'none').length === 4"), 'empty facilities folded (summary)');
  await capture(win, 'locked-sum-v-trim');
  menuAct('summary');
  await waitFor(() => page("document.querySelectorAll('.fac').length === 6"), 'rows again');
  await waitFor(() => page("[...document.querySelectorAll('.fac')].filter((t) => getComputedStyle(t).display !== 'none').map((f) => f.dataset.facility).join() === '금속 가공 시설,목재 가공 시설,옷감 가공 시설,약품 가공 시설'"), 'empty facilities folded');
  // the window follows the shorter list
  await waitFor(async () => Math.abs(win.getBounds().height - await page("Math.ceil(document.querySelector('#box').getBoundingClientRect().height)")) <= 1, 'window = folded list');
  await capture(win, 'locked-full-v-trim');
  menuAct('lock-small');
  await waitFor(() => page("[...document.querySelectorAll('.fac')].every((f) => getComputedStyle(f).display !== 'none')"), 'unfolded');
  await capture(win, 'locked-full-v');
  win.webContents.send('queue-state', { type: 'lock', on: true, state: 'locked', hint: 'big', wiggle: 1, axis: 'x', faded: false, dim: 0.5, side: 'right' });
  await waitFor(() => page("!document.querySelector('#lockhint').hidden && document.querySelector('#lockhint').classList.contains('big')"), 'shake hint');
  await capture(win, 'locked-shake');
  win.webContents.send('queue-state', { type: 'lock', on: true, state: 'open', hint: 'none', wiggle: 1, axis: 'x', faded: false, dim: 1, side: 'right' });
  await waitFor(() => page("!document.body.classList.contains('locked')"), 'unlocked');
  assert.equal(await page("getComputedStyle(document.querySelector('.head')).visibility"), 'visible');

  // 잠금 때 작게 folds only while locked: open, every row shows; the one-line view is gone (user 12-11)
  menuAct('lock-small');
  await waitFor(() => page("document.body.classList.contains('trim')"), 'trim on');
  assert.equal(await page("[...document.querySelectorAll('.fac')].every((f) => getComputedStyle(f).display !== 'none')"), true);
  assert.equal(await page("document.querySelector('#mini')"), null);
  assert.deepEqual(await page("[...document.querySelectorAll('.fac.alldone')].map((t) => t.dataset.facility)"), ['옷감 가공 시설']);
  menuAct('lock-small');
  assert.equal(menuItems().find((i) => i.id === 'lock-small').tip, '잠긴 동안 대기열이 빈 시설은 접습니다');

  // docking: the content gathers to the docked side (shared/hang.js -> body[data-hang])
  for (const [dock, side] of [['left', 'left'], ['top', 'center'], ['right', 'right']]) {
    Object.assign(cfg(), { dock });
    setGame({ found: true, minimized: false, front: 'game', rect: [0, 0, 1400, 900 + (dock === 'top' ? 1 : 0)] });
    await waitFor(() => page(`document.body.dataset.hang === '${side}'`), `hang ${side}`);
  }

  // a click on a ready row: one complete_altering_work; a refusal -> the toast says which and why
  const calls = [];
  setConnector({ collect: async (name) => { calls.push(name); return { ok: false, code: 'not_in_field', message: '' }; },
    works: async () => WORKS });
  await page("document.querySelector('.fac.ready').click()");
  await waitFor(() => calls.length === 1, 'collect called');
  assert.deepEqual(calls, ['철괴']);
  const toastWin = toast();
  await waitFor(() => toastWin.webContents.executeJavaScript("document.body.innerText.includes('금속 가공 시설에서 받지 못했습니다 · 집 안에서는 받을 수 없습니다')").catch(() => false), 'refusal toast');
  await capture(toastWin, 'toast');
  // no_completed_work right after "finished": once more after 3 s, quietly; then it went through
  calls.length = 0;
  let n = 0;
  setConnector({ collect: async (name) => { calls.push(name); n += 1; return n === 1 ? { ok: false, code: 'no_completed_work', message: '' } : { ok: true, collected: 2 }; } });
  await waitFor(() => page("!!document.querySelector('.fac.ready')"), 'ready again');
  await page("[...document.querySelectorAll('.fac.ready')].pop().click()");
  await waitFor(() => page("[...document.querySelectorAll('.fac')].some((f) => f.querySelector('.num').textContent === '받는 중…')"), 'collecting shown');
  assert.equal(await page("document.querySelectorAll('.fac.ready').length"), 0);       // one at a time: no other row clickable
  await waitFor(() => calls.length === 2, 'retried once', 200);
  assert.deepEqual(calls, ['옷감+', '옷감+']);

  fs.writeFileSync(smoke, JSON.stringify({ ok: true }));
}

module.exports = { run };
