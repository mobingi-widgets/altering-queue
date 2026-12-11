// Dialog placement (user 2026-12-01, every program alike - the rule itself is shared/place.js): the game window's exact
// middle (P1), the primary monitor's without one or with it minimized (P2); never stepping aside for the overlays.
// 가공 대기열 has no dialog of its own - its cards (이용 안내, 앱 로그, 커넥터 위치) are shared ones given gameRect.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const t = require('./lib/check')();
const { center, gameAnchor } = require('../src/shared/place');

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const scr = { getPrimaryDisplay: () => ({ workArea: primary }), getDisplayMatching: () => ({ workArea: primary }) };
const mid = (r) => JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]);
const same = (r) => r;

const g = gameAnchor({ found: true, minimized: false, rect: [100, 80, 1600, 900] }, same);
let r = center(590, 430, g, { scr });
t.check('P1: the exact middle of the game window', mid(r) === mid(g), JSON.stringify(r));
t.check('P2: a minimized game -> no anchor', gameAnchor({ found: true, minimized: true, rect: [100, 80, 1600, 900] }, same) === null);
r = center(590, 430, null, { scr });
t.check('P2: the middle of the primary work area', mid(r) === mid(primary), JSON.stringify(r));

const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
t.check('the shared cards get gameRect (이용 안내 · 앱 로그 · 커넥터 위치)', (main.match(/near: gameRect/g) || []).length >= 4);
t.check('gameRect() is null for a minimized game (P2, not its last place)', /game\.minimized/.test(main.slice(main.indexOf('function gameRect'), main.indexOf('function gameRect') + 300)));

process.exitCode = t.done() ? 0 : 1;
