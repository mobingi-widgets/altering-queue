'use strict';
// the overlay page: the facilities (main.js's model.facilities as of readAt) drawn as rows of 7 queue slots (기본 보기)
// or one indicator each (요약 보기), in the chosen layout (배치: v 세로 · h 가로 · g 행렬); the running works count down
// here between reads. A facility with finished works is a button: a click asks main.js to collect it.

const api = window.alteringQueue;
const $ = (id) => document.getElementById(id);
const LIMIT = 7;
const NS = 'http://www.w3.org/2000/svg';
let state = { phase: 'loading', facilities: [], readAt: 0, summary: false, layout: 'v', collecting: null };
let mini = false;
let tipTarget = null;
const live = [];            // what changes with the clock: [update(elapsed s)] of the drawn view

// ------------------------------------------------------------------ words
// the row / the line: 11분 · 1시간 5분 · 40초 (rounded up - never "0분" while something runs)
function short(s) {
  s = Math.max(0, Math.ceil(s));
  if (s >= 3600) { const h = Math.floor(s / 3600); const m = Math.ceil((s % 3600) / 60); return m ? `${h}시간 ${m}분` : `${h}시간`; }
  if (s >= 60) return `${Math.ceil(s / 60)}분`;
  return `${s}초`;
}
// the tooltip: 4분 12초 · 1시간 5분 · 16분
function long(s) {
  s = Math.max(0, Math.ceil(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) return m ? `${h}시간 ${m}분` : `${h}시간`;
  if (m) return sec ? `${m}분 ${sec}초` : `${m}분`;
  return `${sec}초`;
}
const elapsed = () => (state.readAt ? Math.max(0, (Date.now() - state.readAt) / 1000) : 0);
const leftOf = (w, e) => (w.left == null ? null : w.state === 'run' ? Math.max(0, w.left - e) : w.left);
const progressOf = (w, e) => {
  if (w.state === 'done') return 1;
  if (w.state !== 'run' || !w.length) return 0;
  return Math.min(1, Math.max(0, (w.length - leftOf(w, e)) / w.length));
};
const icon = (name, size) => window.itemIcons.svg(name, '가공', size).replace('<svg ', '<svg class="ic" ');
const canCollect = (f) => state.phase === 'ready' && f.done > 0 && !state.collecting;

// ------------------------------------------------------------------ tooltips
function facilityTip(f) {
  const e = elapsed();
  if (!f.works.length) return { title: `${f.facility} · 비어 있음` };
  const run = f.works.find((w) => w.state === 'run');
  const rows = [['완료', `${f.done}건`], ['진행 중', run ? `${run.name} · ${short(leftOf(run, e))} 남음` : '없음'], ['대기', `${f.waiting}건`]];
  if (f.all != null) rows.push(['모두 끝남', `${short(Math.max(0, f.all - e))} 뒤`]);
  const counts = new Map();
  for (const w of f.works) counts.set(w.name, (counts.get(w.name) ?? 0) + 1);
  return { title: `${f.facility} · ${f.works.length}/${LIMIT}`, rows, queue: [...counts],
    note: canCollect(f) ? `클릭하면 완료 ${f.done}건을 받습니다.` : '' };
}
function slotTip(f, w, i) {
  const e = elapsed();
  const status = w.state === 'done' ? '완료' : w.state === 'wait' ? '대기 중' : `진행 중 · ${long(leftOf(w, e))} 남음`;
  const rows = [['상태', status]];
  if (w.length) rows.push(['가공 시간', long(w.length)]);
  rows.push(['시설', `${f.facility} · ${i + 1}번째`]);
  return { title: w.name, icon: w.name, rows, note: canCollect(f) ? `클릭하면 ${f.facility}의 완료 ${f.done}건을 받습니다.` : '' };
}

// ------------------------------------------------------------------ rings
function track(size, r, width) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'track');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  const bg = document.createElementNS(NS, 'circle');
  const arc = document.createElementNS(NS, 'circle');
  for (const c of [bg, arc]) { c.setAttribute('cx', size / 2); c.setAttribute('cy', size / 2); c.setAttribute('r', r); c.setAttribute('stroke-width', width); }
  bg.setAttribute('class', 'bg');
  arc.setAttribute('class', 'arc');
  arc.setAttribute('transform', `rotate(-90 ${size / 2} ${size / 2})`);
  svg.append(bg, arc);
  const C = 2 * Math.PI * r;
  // (no arc at 0: a zero-length round cap still draws a dot)
  const set = (p) => { arc.style.display = p > 0 ? '' : 'none'; arc.setAttribute('stroke-dasharray', `${(p * C).toFixed(2)} ${C.toFixed(2)}`); };
  set(0);
  return { svg, set };
}

function slot(f, w, i) {
  const el = document.createElement('div');
  el.className = `slot tipm ${w ? { done: 'done', run: 'run', wait: 'wait' }[w.state] : 'free'}`;
  const t = track(26, 11, 2.4);
  el.append(t.svg);
  if (!w) { el.tipModel = facilityTip(f); return el; }
  el.insertAdjacentHTML('beforeend', icon(w.name, 14));
  el.dataset.name = w.name;
  if (w.state === 'run') live.push((e) => t.set(progressOf(w, e)));
  el.tipFor = () => slotTip(f, w, i);
  return el;
}

function numText(f, e) {
  if (state.collecting === f.facility) return '받는 중…';
  if (f.next != null) return short(Math.max(0, f.next - e));
  return f.works.length ? '' : '—';
}

function clickable(el, f) {
  el.dataset.facility = f.facility;
  el.classList.toggle('ready', canCollect(f));
  el.classList.toggle('busy', state.collecting === f.facility);
  el.classList.toggle('empty', !f.works.length);
  el.onclick = () => { if (canCollect(f)) api.send('collect', f.facility); };
}

// 기본 보기: one row a facility - name · 7 slots · time to the running work's end
function row(f) {
  const el = document.createElement('div');
  el.className = 'fac tipm';
  clickable(el, f);
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = f.short;
  const slots = document.createElement('div');
  slots.className = 'slots';
  for (let i = 0; i < Math.max(LIMIT, f.works.length); i++) slots.append(slot(f, f.works[i], i));
  const num = document.createElement('span');
  num.className = 'num';
  live.push((e) => { num.textContent = numText(f, e); });
  el.append(name, slots, num);
  el.tipFor = () => facilityTip(f);
  return el;
}

// 요약 보기: one indicator a facility - the running (else the first) work's item in a ring, finished ones counted on it
function tile(f, vertical) {
  const el = document.createElement('div');
  el.className = 'tile tipm';
  clickable(el, f);
  const shown = f.works.find((w) => w.state === 'run') ?? f.works[0];
  const ring = document.createElement('div');
  ring.className = 'ring';
  const t = track(40, 17, 3);
  ring.append(t.svg);
  if (shown) ring.insertAdjacentHTML('beforeend', icon(shown.name, 24));
  if (f.done) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = f.done; ring.append(b); }
  const run = f.works.find((w) => w.state === 'run');
  live.push((e) => t.set(run ? progressOf(run, e) : f.done ? 1 : 0));
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = f.short;
  const num = document.createElement('span');
  num.className = 'num';
  live.push((e) => {
    const time = numText(f, e);
    num.textContent = state.collecting === f.facility ? time : f.works.length ? `${f.works.length}/${LIMIT}` + (time ? ` · ${time}` : '') : '—';
  });
  if (vertical) {
    const txt = document.createElement('div');
    txt.className = 'txt';
    txt.append(name, num);
    el.append(ring, txt);
  } else el.append(ring, name, num);
  el.tipFor = () => facilityTip(f);
  return el;
}

// 잠금 때 작게: the facilities in use - the item, then finished/all (lit) or the time to the next end; idle ones 흐리게
function renderMini() {
  const box = $('mini-cells');
  box.replaceChildren();
  const lost = state.phase === 'off' || state.phase === 'error';
  $('mini').classList.toggle('lost', lost);
  $('mini').tipModel = lost ? { title: 'AI 커넥터 연결 끊김', lines: [state.error || ''] } : { title: '가공 대기열' };
  const used = state.facilities.filter((f) => f.works.length);
  for (const f of used) {
    const shown = f.works.find((w) => w.state === 'run') ?? f.works[0];
    const cell = document.createElement('span');
    cell.className = 'cell' + (f.done ? ' ready' : f.running ? '' : ' idle');
    cell.insertAdjacentHTML('beforeend', icon(shown.name, 17));
    const b = document.createElement('b');
    cell.append(b);
    live.push((e) => { b.textContent = f.done ? `${f.done}/${f.works.length}` : f.next != null ? short(Math.max(0, f.next - e)) : '—'; });
    box.append(cell);
  }
  if (!used.length && state.phase === 'ready') {
    const cell = document.createElement('span');
    cell.className = 'cell idle';
    cell.innerHTML = '<b>—</b>';
    box.append(cell);
  }
}

function render() {
  live.length = 0;
  showTip(null);
  const list = $('list');
  list.replaceChildren();
  const off = state.phase === 'off' || state.phase === 'error';
  $('offline').hidden = !off;
  $('offline').tipModel = { title: 'AI 커넥터', lines: [state.error || ''] };
  $('blank').hidden = off || state.phase !== 'loading' || !!state.readAt;
  $('blank').tipModel = { title: '읽는 중' };
  list.hidden = off || !state.readAt;
  if (!list.hidden) {
    const layout = ['v', 'h', 'g'].includes(state.layout) ? state.layout : 'v';
    list.className = state.summary ? `sum ${layout}` : `list ${layout}`;
    for (const f of state.facilities) list.append(state.summary ? tile(f, layout === 'v') : row(f));
  }
  renderMini();
  tick();
  measure();
}

function tick() {
  const e = elapsed();
  for (const update of live) update(e);
}
setInterval(tick, 1000);

// ------------------------------------------------------------------ the window's size: what shows, measured
function measure() {
  const el = mini ? $('mini').querySelector('.row') : $('box');
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  api.send('size', mini ? { mini: true, w: r.width + 28, h: 30 } : { w: r.width, h: r.height });
}
new ResizeObserver(measure).observe($('box'));
new ResizeObserver(measure).observe($('mini'));

// ------------------------------------------------------------------ tooltips, the ☰
function showTip(target) {
  if (target === tipTarget) return;
  tipTarget = target;
  const model = target ? (target.tipFor?.() ?? target.tipModel) : null;
  api.send('tip', model ? { rect: { y: target.getBoundingClientRect().top }, model } : null);
}
document.addEventListener('pointerover', (event) => showTip(event.target.closest('.tipm')));
document.addEventListener('pointerout', (event) => showTip(event.relatedTarget?.closest?.('.tipm') ?? null));

const menu = $('menu');
menu.tipModel = { title: '메뉴', lines: ['클릭하면 메뉴를 엽니다.', '끌어서 위치를 옮깁니다.'] };
let pointer = null;
let moved = false;
menu.onpointerdown = (event) => {
  if (event.button !== 0) return;
  pointer = [event.screenX, event.screenY]; moved = false;
  menu.setPointerCapture(event.pointerId);
};
menu.onpointermove = (event) => {
  if (!pointer || moved || Math.hypot(event.screenX - pointer[0], event.screenY - pointer[1]) < 5) return;
  moved = true;
  api.send('drag');
};
menu.onpointerup = menu.onpointercancel = () => { if (moved) api.send('drop'); pointer = null; };
menu.onclick = () => { if (!moved) api.send('menu'); moved = false; };

window.watchHitRects('.head .pill,#lockbtn,.panel,#mini:not([hidden])', (rects) => api.send('hits', rects));
api.subscribe((next) => {
  if (next.type === 'lock') { if (next.state !== 'open') showTip(null); return; }
  if (next.type === 'update') { $('menu').classList.toggle('upd', !!next.version); return; }
  // 잠금 때 작게 on/off (main.js: locked with the option on) - the window is resized there, to the measure
  if (next.type === 'mini') {
    mini = !!next.on;
    document.body.classList.toggle('mini', mini);
    $('mini').hidden = !mini;
    showTip(null);
    measure();
    return;
  }
  if (next.type) return;
  state = next;
  render();
});
render();
