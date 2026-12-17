'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

const smoke = process.env.ALTERING_QUEUE_SMOKE;
if (smoke) require('./shared/offscreen').install();
const { app, BrowserWindow, screen, ipcMain, Tray, nativeImage } = require('electron');
const ctxmenu = require('./shared/ctxmenu');
const dockLib = require('./shared/dock');
const hangLib = require('./shared/hang');
const hitpoll = require('./shared/hitpoll');
const consent = require('./shared/consent');
const toastLib = require('./shared/toast-ui');
const applogLib = require('./shared/applog');
const applogUiLib = require('./shared/applog-ui');
const lockLib = require('./shared/lock');
const tipLib = require('./tip-ui');
const { create: createDragKeys } = require('./shared/dragkeys');
const updater = require('./shared/updater');
const trayState = require('./shared/tray-state');
const nogameLib = require('./shared/nogame');
const autoreadLib = require('./autoread');
const autostartLib = require('./shared/autostart');
const model = require('./model');
const { slotsOf } = require('./slots');
const words = require('./words');
const agentCommands = require('./agent-commands');
const connector = require('./connector');
const cli = require('./shared/findcli');

const NAME = '가공 대기열';
const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
// a developer's copy (a git checkout or worktree - a .git here): no updates, nothing written to the update state it
// would share with the installed copy - ☰ says "개발 버전입니다"
const DEV = fs.existsSync(path.join(ROOT, '.git'));
app.setName('altering-queue');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (smoke) app.setPath('userData', path.dirname(smoke));

// the window is the size of what it shows (the page measures it - 'size'): these until the first measure
const FIRST = { width: 340, height: 300 };
const READ_EVERY = 10;          // s between reads (user 12-11: 10 s - while locked, collects and new works in the game show sooner); the page counts down in between
const SLOTS_EVERY = 3600000;   // ms between reads of how many works each facility holds (user 12-17: at the start, hourly, and with 다시 읽기)
const SLOTS_RETRY = 300000;    // ... after one that failed
const RETRY_MS = 3000;          // no_completed_work right after "finished": once more, quietly (the game catches up)
const LAYOUTS = ['v', 'h', 'g'];
const SCALE = { min: 70, max: 150, step: 10 };
const stepped = (value, range, fallback = 100) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= range.min && n <= range.max && n % range.step === 0 ? n : fallback;
};
let win, tray, tracker, hit, dock, menu, tip, toast, applog, logUi, lock, hang;
let uui = null;            // updates (update-ui.js)
let noGame = null;         // 게임 없을 때 (nogame.js)
let autostart = null;      // 부팅 시 자동 실행 (autostart.js - the installed copy only)
let trayUi = null;         // the tray icon's state (tray-state.js)
let layerTimer;
let game = { found: false };
let cfg = {};
let interactive = false;
let overlayZoom = 1;
let overlayReady = false;
let hidden = false;
let size = null;                            // the page's measure of what shows (CSS px)
let state = { phase: 'loading', works: [], updatedAt: 0, error: null };
let lengths = {};                           // facility|product -> s, or a list (model.learn; lengths.json)
const seen = new Map();                     // each facility's running work and its length (model.facilities)
let slots = {};                             // facility -> how many works it holds (readSlots; not saved)
let slotsNext = 0;                          // when to read them again (ms)
let collecting = null;                      // the facility being collected (one at a time)
let lockState = 'open';
let readLog = null;
const reads = autoreadLib.create({ read: (kind) => refresh(kind), seconds: () => READ_EVERY,
  game: () => !!game.found, paused: () => hidden });

const zorder = require('./shared/zorder').create({
  ask: (id, hwnds) => { if (!tracker?.stdin?.writable) return false; tracker.stdin.write(`zorder ${id} ${hwnds.join(',')}\n`); return true; },
});
const keys = createDragKeys({ send: (on) => {
  if (tracker?.stdin.writable) tracker.stdin.write(on ? 'keys on\n' : 'keys off\n');
} });
const scale = () => cfg.scale / 100;
const prefs = () => ({ preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false });
const safePage = (window) => {
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
};
const file = (name) => path.join(app.getPath('userData'), name);
function load(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}
function save(name, contents) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(file(name + '.tmp'), JSON.stringify(contents, null, 2), 'utf8');
  fs.renameSync(file(name + '.tmp'), file(name));
}
function saveCfg(patch) {
  const next = { ...cfg, ...patch };
  save('overlay.json', next);
  cfg = next;
}

// From the GitHub releases of mobingi-widgets/altering-queue: update-ui.js (the window, the steps) on updater.js (signed,
// strictly newer only), as the other overlays. Never installs or restarts by itself; a source run only reports.
function makeUpdateUi() {
  return require('./shared/update-ui').create({
    dir: ASSETS, repo: 'altering-queue', app: 'altering-queue', version: app.getVersion(), title: NAME,
    userData: app.getPath('userData'), dev: () => DEV,
    canInstall: () => app.isPackaged && !DEV,
    stageRoot: () => path.join(process.resourcesPath, '.update'),
    previousDir: () => path.join(process.resourcesPath, '.update', 'previous'),
    installOpts: () => ({ appDir: path.join(process.resourcesPath, 'app'), keep: [], launch: process.execPath, launchCwd: path.dirname(process.execPath),
      launchArgs: autoHidden() ? autostartLib.FLAG : '' }),
    cfg: () => cfg, saveCfg, near: gameRect,
    page: (m) => { if (m.type === 'update-toast') toast?.notify({ text: m.text, level: m.level || 'info' }); else message(win, m); },
    quit: () => app.quit(),
    zoom: scale,
  });
}
const markHealthy = () => { if (!DEV) updater.markHealthy(path.join(app.getPath('userData'), 'update-ok.json'), app.getVersion()); };

const autoHidden = () => !!noGame?.hidden();
function updateTray() {
  trayUi?.update({ hidden: hidden || autoHidden(), why: !hidden && autoHidden() ? '게임 없음' : '', problem: state.phase === 'error' ? 'AI 커넥터' : '' });
}
function trayClick() {
  if (hidden) setShown(true);
  else if (autoHidden()) { noGame.reveal(); place(); updateTray(); }
  else setShown(false);
}

function logLine(level, messageText, detail) {
  try { return applog?.log(level, NAME, messageText, detail); } catch { return null; }
}
function openLog(id) {
  logUi ??= applogUiLib.create({ log: applog, title: NAME, zoom: scale, near: gameRect });
  logUi.open(id);
}
function askNotice(mode) {
  return consent.ask({ dir: __dirname, iconDir: ASSETS, title: `${NAME} — 이용 안내`, mode, zoom: scale(), onShown: markHealthy,
    near: gameRect, seen: cfg.notice || 0 });
}

function raiseDialogs() {
  consent.keepTop();
  logUi?.keepTop();
  cliCard?.keepTop();
}
function raise() {
  if (!win?.isVisible() || menu?.isOpen()) return;
  for (const window of [win, tip?.window(), toast?.window()]) if (window?.isVisible()) window.moveTop();
  raiseDialogs();
}

function gameRect() {
  if (!game.found || game.minimized || !game.rect || game.rect[2] < 1 || game.rect[3] < 1) return null;
  const [x, y, width, height] = game.rect;
  return screen.screenToDipRect(null, { x, y, width, height });
}

function place() {
  if (!win || win.isDestroyed() || dock?.active()) return;
  const g = gameRect();
  if (hidden || autoHidden() || (game.found && game.minimized && !menu?.isOpen())) {
    win.hide();
    tip?.show(null);
    toast?.place();
    return;
  }
  const area = g ? screen.getDisplayMatching(g).workArea : screen.getPrimaryDisplay().workArea;
  const css = size ?? { w: FIRST.width, h: FIRST.height };
  const zoom = Math.min(scale(), area.width / css.w, area.height / css.h);
  if (zoom !== overlayZoom) {
    overlayZoom = zoom;
    win.webContents.setZoomFactor(zoom);
  }
  const width = Math.round(css.w * zoom);
  const height = Math.round(css.h * zoom);
  let x = cfg.appPos?.x ?? area.x + area.width - width - 28;
  let y = cfg.appPos?.y ?? area.y + 52;
  if (g) {
    const gap = cfg.m ?? 14;
    x = cfg.dock === 'left' ? g.x + gap
      : cfg.dock === 'right' || !Object.hasOwn(cfg, 'dock') ? g.x + g.width - width - gap
        : g.x + g.width * (cfg.cx ?? 0.5) - width / 2;
    y = cfg.dock === 'top' ? g.y + gap : cfg.dock === 'bottom' ? g.y + g.height - height - gap
      : g.y + g.height * (cfg.fy ?? 0.07);
  }
  x = Math.round(Math.min(Math.max(x, area.x), area.x + area.width - width));
  y = Math.round(Math.min(Math.max(y, area.y), area.y + area.height - height));
  const now = win.getBounds();
  if (now.x !== x || now.y !== y || now.width !== width || now.height !== height) win.setBounds({ x, y, width, height });
  hang?.sync();
  if (!win.isVisible() && overlayReady) win.showInactive();
  tip?.place();
  toast?.place();
}

function message(window, payload) {
  if (window && !window.isDestroyed()) window.webContents.send('queue-state', payload);
}
const facilities = () => model.facilities(state.works, lengths, seen, state.updatedAt, slots);
function publishState() {
  message(win, { phase: state.phase, error: state.error, readAt: state.updatedAt, facilities: facilities(), collecting,
    summary: cfg.summary === true, layout: cfg.layout, trim: cfg.lockSmall === true });
}

// how many works each facility holds (slots.js), after a good read of the queues when it is due: one free read. Quiet -
// until it works the page shows the works alone; a facility it could not tell keeps what was known.
async function readSlots(works) {
  if (Date.now() < slotsNext) return;
  slotsNext = Date.now() + SLOTS_RETRY;
  try {
    const found = slotsOf(await connector.alterables(), works);
    slotsNext = Date.now() + SLOTS_EVERY;
    slots = { ...slots, ...found };
    publishState();
  } catch (error) {
    logLine('info', '시설별 대기열 칸 수를 읽지 못했습니다', `${error.status || 'bad'} · ${error.message}`);
  }
}

// one read (autoread.js decides when): kind 'start' | 'auto' | 'unlock' | 'manual' | 'recover' | 'due' | 'collected'
// -> 'ok' | 'off' | 'error'. The ones the user did not ask for stay quiet: a log line only when the outcome changes.
async function refresh(kind) {
  const loud = kind === 'manual' || kind === 'start';
  const before = state;
  let result;
  try {
    const works = await connector.works(undefined, { fresh: kind === 'collected' || kind === 'manual' });
    const learned = model.learn(lengths, works);
    if (learned !== lengths) {
      lengths = learned;
      try { save('lengths.json', { version: 1, lengths }); } catch { /* the next read tries again */ }
    }
    state = { phase: 'ready', works, updatedAt: Date.now(), error: null };
    if (loud || before.phase !== 'ready') readLog = logLine('info', '가공 대기열을 읽었습니다');
    result = 'ok';
  } catch (error) {
    // the connector off (exit 5) is quiet: the broken plug, why in its tooltip, one info line in the log
    const off = error.status === 'off';
    state = { ...state, phase: off ? 'off' : 'error', error: words.connector(error), noexe: error.status === 'noexe' };
    if (loud || before.phase !== state.phase || before.error !== state.error) {
      logLine(off ? 'info' : 'warn', '가공 대기열을 읽지 못했습니다', `${error.status || 'bad'} · ${error.message}`);
    }
    result = off ? 'off' : 'error';
  }
  publishState();
  if (before.phase !== state.phase) updateTray();
  if (kind === 'manual') slotsNext = 0;
  if (result === 'ok') void readSlots(state.works);
  return result;
}

// a running work's time is up by the page's count: read again (as soon as the cool-down allows)
function dueCheck() {
  if (!state.updatedAt || state.phase !== 'ready' || collecting) return;
  const elapsed = (Date.now() - state.updatedAt) / 1000;
  if (state.works.some((w) => w.state === 'run' && w.left > 0 && w.left - elapsed <= 0)) void reads.request('due');
}

// a facility's row clicked (or the agent's collect): complete_altering_work once - every finished work there. A refusal:
// the toast says which facility and why (approved wording, words.js); no_completed_work right after "finished" is the
// game catching up - once more after 3 s, quietly. -> { ok, text? }
async function collect(facility, by = 'click') {
  if (collecting) return { ok: false, busy: true };
  const name = model.collectName(facility, state.works);
  if (!name) return { ok: false, none: true };
  collecting = facility;
  publishState();
  const tell = (text) => {
    const entry = logLine('warn', text);
    if (by === 'click') toast?.notify({ text, level: 'warn', log: entry?.id });
  };
  try {
    let r = await connector.collect(name);
    if (!r.ok && words.notYet(r.code)) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      r = await connector.collect(name);
    }
    if (r.ok) { logLine('info', `${facility}에서 받았습니다`); return { ok: true }; }
    if (r.code === 'stopped_by_user') { logLine('info', `${facility} 수령 이동을 멈췄습니다`); return { ok: false, code: r.code }; }
    const text = `${facility}에서 받지 못했습니다 · ${words.refusal(r.code)}`;
    tell(text);
    return { ok: false, code: r.code, text };
  } catch (error) {
    const text = `${facility}에서 받지 못했습니다 · ${words.connector(error)}`;
    tell(text);
    return { ok: false, code: error.status || 'bad', text };
  } finally {
    collecting = null;
    publishState();
    await reads.request('collected').then((r) => {
      if (r.ago !== undefined) setTimeout(() => void reads.request('collected'), autoreadLib.COOL_MS - r.ago + 50);
    });
  }
}

// ☰ → 커넥터 위치 지정…: where MabinogiMobile_CLI.exe is - the 커넥터 위치 card (shared/clicard.js); inside mobingi-addon
// the host's card
let cliCard = null;
const connectorCard = () => (cliCard ??= require('./shared/clicard').create({ get: () => cfg.cliPath || null,
  set: (file) => { saveCfg({ cliPath: file || null }); cli.setChosen(() => cfg.cliPath || null); },
  near: gameRect, zoom: scale, title: NAME, log: (level, text) => logLine(level, '커넥터 위치', text) }));
let picking = false;
async function pickCli() {
  if (picking) return;
  picking = true;
  try {
    tip?.show(null);
    const host = cli.hostCli();
    const r = host ? await host.pick() : await connectorCard().open();
    if (!r || r.picked === false || r.changed === false) return;
    logLine('info', '커넥터 위치 지정', r.path || '자동 감지');
    const read = await reads.request('manual');
    if (read.ago !== undefined) setTimeout(() => void reads.request('manual'), autoreadLib.COOL_MS - read.ago + 50);
  } catch (error) {
    logLine('warn', '커넥터 위치 지정 실패', String(error?.message || error));
  } finally {
    picking = false;
  }
}

// ☰ 다시 읽기: within the 5 s cool-down only "N초 전 읽었습니다"
async function readNow() {
  const r = await reads.request('manual');
  if (r.ago !== undefined) toast?.notify({ text: `${Math.max(1, Math.round(r.ago / 1000))}초 전 읽었습니다`, level: 'info' });
  else if (r.status === 'ok') toast?.notify({ text: '가공 대기열을 읽었습니다', level: 'info', log: readLog?.id });
}

function startTracker() {
  tracker = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(__dirname, 'gamewin.ps1'), '-Owner', String(process.pid)],
  { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  tracker.stdin.on('error', () => {});
  tracker.on('error', () => {});
  createInterface({ input: tracker.stdout }).on('line', (line) => {
    let next;
    try { next = JSON.parse(line); } catch { return; }
    if (next.type === 'keys') { keys.feed(next); return; }
    if (next.type === 'zorder') { zorder.reply(next); return; }
    if (next.found && !game.found) cli.forget();
    game = next;
    noGame?.tick(!!game.found);
    place();
  });
  tracker.on('exit', () => { game = { found: false }; place(); });
}

// the AI agent channel (docs/agent-channel-design.md): always on - 127.0.0.1 standalone, or registered in the
// mobingi-addon host (shared/agent.js decides). Commands: agent-commands.js.
let channel = null;
function startAgent() {
  const agentLib = require('./shared/agent');
  channel = agentLib.create({ app: 'altering-queue', name: NAME, version: app.getVersion(), dev: DEV, dir: path.join(app.getPath('appData'), 'mobingi-agent'),
    log: (level, src, msg, detail) => { try { return applog?.log(level, src, msg, detail); } catch { return null; } },
    applog, consent: () => (cfg.notice || 0) >= consent.noticeVersion(__dirname),
    show: () => setShown(true), hide: () => setShown(false), updates: uui,
    commands: agentCommands.create({ fail: agentLib.fail,
      state: () => state, facilities,
      read: () => reads.request('manual'),
      collect: (facility) => collect(facility, 'agent') }) });
  channel.start();
}

function setShown(on) {
  hidden = !on;
  if (on) noGame?.reveal();
  place();
  updateTray();
}
function menuItems() {
  const layout = cfg.layout;
  return [
    ...(state.phase === 'error' && state.noexe ? [{ id: 'cli-pick', type: 'item', label: '⚠ AI 커넥터를 찾지 못했습니다', tip: '눌러서 커넥터 위치 지정', warn: true }] : []),
    ...(lock?.topItems() ?? []),
    { type: 'title', label: NAME },
    { id: 'refresh', type: 'item', label: '다시 읽기', disabled: reads.busy(), tip: 'AI 커넥터에서 가공 대기열을 읽습니다.' },
    { id: 'cli-pick', type: 'item', label: '커넥터 위치 지정…', tip: cli.shownPath(cfg.cliPath) ? `지정: ${cli.shownPath(cfg.cliPath)}` : '' },
    { type: 'sep' },
    { id: 'scale', type: 'stepper', label: '배율', value: cfg.scale, unit: '%', ...SCALE, tip: '오버레이·메뉴 전체 크기' },
    { id: 'summary', type: 'toggle', label: '요약 보기', on: cfg.summary === true, tip: '시설마다 표시 하나 — 진행 중인 작업 · 완료 수' },
    { id: 'layout', type: 'segment', label: '배치', tip: '시설을 늘어놓는 방향',
      options: [['v', '세로'], ['h', '가로'], ['g', '행렬']].map(([id, label]) => ({ id, label, on: layout === id })) },
    { id: 'lock-toggle', type: 'toggle', label: '자동 잠금', on: cfg.lock === true,
      tip: '오버레이 밖에서 3초 뒤 잠깁니다. 오버레이 위에서 마우스를 흔들면 풉니다.' },
    { id: 'lock-small', type: 'toggle', label: '잠금 때 작게', on: cfg.lockSmall === true,
      tip: '잠긴 동안 대기열이 빈 시설은 접습니다' },
    ...(toast?.menuItems() ?? []),
    { id: 'nogame', type: 'segment', label: '게임 없을 때', tip: '게임 창을 찾지 못할 때 — 숨김: 트레이 아이콘만 · 창: 그대로 표시',
      options: [['hide', '숨김'], ['window', '창']].map(([id, label]) => ({ id, label, on: cfg.noGame === id })) },
    { id: 'visibility', type: 'item', label: hidden ? '보이기' : '숨기기' },
    { type: 'sep' },
    ...(uui?.menuItems() ?? []),
    { type: 'sep' },
    { type: 'bar', buttons: [
      { id: 'notice', icon: 'info', label: '이용 안내 보기' },
      ...(autostart ? [autostart.button()] : []),
      { id: 'applog', icon: 'log', label: '앱 로그 보기' },
      ...(toast?.barButtons() ?? []),
    ], end: { id: 'quit', icon: 'power', text: '종료', label: '종료' } },
  ];
}
function menuAct(id, option) {
  if (id === 'scale') { saveCfg({ scale: stepped(option, SCALE, cfg.scale) }); place(); return true; }
  if (id.startsWith('upd-')) return uui ? uui.menuAct(id) : false;
  if (id.startsWith('toast-')) return toast?.menuAct(id, option);
  if (id === 'nogame') {
    if (option === 'hide' || option === 'window') { saveCfg({ noGame: option }); noGame?.setting(option); place(); updateTray(); }
    return true;
  }
  if (id === 'autostart') return autostart ? autostart.set(option === 'on') : false;
  if (id === 'lock-toggle') { lock?.toggle(); return true; }
  if (id === 'summary') { saveCfg({ summary: cfg.summary !== true }); publishState(); return true; }
  if (id === 'layout') {
    if (LAYOUTS.includes(option)) { saveCfg({ layout: option }); publishState(); }
    return true;
  }
  if (id === 'lock-small') { saveCfg({ lockSmall: cfg.lockSmall !== true }); publishState(); return true; }
  if (id === 'lock-release') return lock?.menuAct(id);
  if (id === 'notice') setImmediate(() => void askNotice('view'));
  if (id === 'applog') setImmediate(() => openLog());
  if (id === 'refresh') void readNow();
  if (id === 'cli-pick') setImmediate(() => void pickCli());
  if (id === 'visibility') setShown(hidden);
  if (id === 'quit') app.quit();
}
function openMenu() {
  tip?.show(null);
  const p = screen.getCursorScreenPoint();
  menu ??= ctxmenu.create();
  menu.open({ build: menuItems, act: menuAct, zoom: scale(), onClose: () => setTimeout(place, 100),
    anchor: { x: p.x, y: p.y + 5, right: true, beside: win.getBounds() } });
}

function createWindow() {
  win = new BrowserWindow({ width: FIRST.width, height: FIRST.height, backgroundColor: '#00000000', show: false, frame: false,
    transparent: true, hasShadow: false, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
    title: NAME, icon: path.join(ASSETS, 'icon.png'), webPreferences: prefs() });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  safePage(win);
  if (smoke) win.webContents.on('console-message', (event) => {
    if (event.level === 'error') console.error(event.message);
  });
  hang = hangLib.create({ win, cfg: () => cfg });
  lock = lockLib.create({
    win, zoom: () => overlayZoom, ipc: ipcMain, toPage: (data) => message(win, data),
    enabled: () => cfg.lock === true, save: (on) => saveCfg({ lock: on }), appMode: () => !gameRect(),
    blocked: () => !!(menu?.isOpen() || dock?.active() || logUi?.window()?.isVisible()),
    onState: (now) => {
      tip?.show(null);
      place();
      if (lockState !== 'open' && now === 'open') void reads.request('unlock');     // 잠금 해제 = one read (cool-down applies)
      lockState = now;
    }, opacity: () => 1, side: () => dockLib.hpos(cfg) === 'left' ? 'left' : 'right',
  });
  hit = hitpoll.create({ win, zoom: () => overlayZoom, hold: () => dock?.active(), get: () => interactive,
    sample: (point) => lock.sample(point), locked: () => lock.locked(),
    set: (on) => {
      interactive = on;
      win.setIgnoreMouseEvents(!on);
      if (!on && !smoke) tip?.show(null);
    } });
  dock = dockLib.create({ win, name: smoke ? 'altering-queue-test' : 'altering-queue', title: NAME, gameRect, appMode: () => !gameRect(),
    dock: () => cfg.dock, valign: () => cfg.valign, cursor: () => screen.getCursorScreenPoint(), keys,
    onState: ({ on }) => {
      if (on) interactive = true;
      else hit.tick();
    }, onDrop: ({ dropped, ...position }) => {
      try { saveCfg(position); } catch { cfg = { ...cfg, ...position }; }
      place();
    }, onCancel: place });
  win.on('closed', () => app.quit());
  return win.loadFile(path.join(__dirname, 'index.html')).then(() => {
    overlayReady = true;
    hang.reset();
    publishState();
    uui?.pageState();
    markHealthy();           // an update waits for this, else it rolls back
    place();
  });
}

const goodSize = (v) => v && [v.w, v.h].every((n) => Number.isFinite(n) && n >= 20 && n <= 4000);
ipcMain.on('queue-ui', (event, action, value) => {
  if (action === 'tip-size') { tip?.measure(event.sender, value); return; }
  if (!win || event.sender !== win.webContents) return;
  if (action === 'hits') hit.setRects(value);
  if (action === 'size' && goodSize(value)) {
    const next = { w: Math.ceil(value.w), h: Math.ceil(value.h) };
    if (size?.w !== next.w || size?.h !== next.h) { size = next; place(); }
  }
  if (action === 'menu') openMenu();
  if (action === 'tip' && !menu?.isOpen() && !lock?.locked()) tip?.show(value);
  if (action === 'collect' && typeof value === 'string' && !lock?.locked()) { tip?.show(null); void collect(value); }
  if (action === 'drag') { tip?.show(null); dock.start(); }
  if (action === 'drop') dock.end();
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv) => { if (win && !autostartLib.quiet(argv)) setShown(true); });
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    cfg = load('overlay.json', {});
    cfg = { ...cfg, scale: stepped(cfg.scale, SCALE), noGame: cfg.noGame === 'window' ? 'window' : 'hide', autostart: cfg.autostart === true,
      lockSmall: cfg.lockSmall === true, summary: cfg.summary === true, layout: LAYOUTS.includes(cfg.layout) ? cfg.layout : 'v',
      cliPath: typeof cfg.cliPath === 'string' && cfg.cliPath ? cfg.cliPath : null };
    cli.setChosen(() => cfg.cliPath || null);
    uui = makeUpdateUi();
    if (process.env.UPDATE_DEMO) { await uui.demo(process.env.UPDATE_DEMO); app.quit(); return; }
    if (process.env.MOBINGI_UPDATE_SELFTEST) { await uui.selfTest(process.env.MOBINGI_UPDATE_SELFTEST); return; }
    const noticeVersion = consent.noticeVersion(__dirname);
    if ((cfg.notice || 0) < noticeVersion) {
      const accepted = await askNotice(app.isPackaged && !DEV && uui.hasPrevious() ? 'guard' : 'ask');
      if (accepted === 'rollback') { uui.rollback(); return; }
      if (accepted !== true) { app.quit(); return; }
      saveCfg({ notice: noticeVersion, noticeAt: new Date().toISOString() });
    }
    lengths = model.cleanLengths(load('lengths.json', {}).lengths);
    applog = applogLib.create({ dir: file('logs'), app: 'altering-queue', version: app.getVersion(), dev: DEV });
    logLine('info', `시작 · ${app.getVersion()}`);
    autostart = autostartLib.create({
      name: 'mobingi-altering-queue', installed: () => app.isPackaged, exe: () => process.execPath,
      want: () => cfg.autostart === true, save: (on) => saveCfg({ autostart: on }),
      onFail: (_kind, text) => toast?.notify({ text, level: 'warn' }),
      login: { get: (o) => app.getLoginItemSettings(o), set: (o) => app.setLoginItemSettings(o) },
    });
    if (!smoke) autostart.sync();
    noGame = nogameLib.create({
      setting: () => cfg.noGame, quiet: !smoke && autostartLib.quiet(process.argv), setMode: () => {},
      onHide: () => { place(); updateTray(); },
      onShow: () => { place(); updateTray(); },
    });
    await createWindow();
    tip = tipLib.create({ overlay: win, zoom: () => overlayZoom, prefs: prefs(),
      under: () => { if (toast?.window()?.isVisible()) toast.window().moveTop(); raiseDialogs(); } });
    toast = toastLib.create({ title: `${NAME} 알림`, source: NAME, gameRect,
      gameVisible: () => !!gameRect(), zoom: scale, always: !!smoke,
      under: raiseDialogs, onLog: openLog, settings: () => cfg.toast,
      save: (patch) => saveCfg({ toast: { ...cfg.toast, ...patch } }),
    });
    layerTimer = setInterval(() => zorder.arrange(raise), 2000);
    if (smoke) {
      await require('../test/smoke').run({ win, menu: () => menu?.window(), smoke, tip: tip.window, toast: toast.window, raise, lock,
        menuItems, menuAct, cfg: () => cfg,
        setGame: (next) => { game = next; place(); },
        chooseFixture: (next) => { state = next; slots = next.slots ?? slots; lengths = model.learn(lengths, next.works || []); publishState(); },
        collect, setConnector: (fake) => Object.assign(connector, fake) });
      app.quit();
      return;
    }
    tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
    trayUi = trayState.create({ tray, dir: ASSETS, name: NAME });
    updateTray();
    tray.on('click', trayClick);
    tray.on('right-click', () => tray.popUpContextMenu(ctxmenu.toNative(menuItems(), menuAct)));
    startTracker();
    startAgent();
    setInterval(() => { noGame.tick(!!game.found); void reads.tick(); dueCheck(); }, 1000);
    uui.start();
    setTimeout(() => uui.afterStart(), 4000);
    if (app.isPackaged) setTimeout(() => updater.cleanup(path.join(process.resourcesPath, '.update'), app.getVersion()), 90 * 1000);
    await reads.request('start');
  }).catch((error) => { console.error(error.stack); app.exit(1); });
}
app.on('before-quit', () => { channel?.stop(); clearInterval(layerTimer); hit?.stop(); tracker?.kill(); applog?.close(); });
