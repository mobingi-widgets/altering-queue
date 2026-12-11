// shared/hang.js - the common content alignment (user 2026-12-11): docked left -> left, right -> right, top / bottom /
// free -> the middle; an old setting with no dock -> its align side. On a stand-in window.
'use strict';

const t = require('./lib/check')();
const hang = require('../src/shared/hang');

let sent = [];
let destroyed = false;
const win = { isDestroyed: () => destroyed, webContents: { executeJavaScript: (code) => { sent.push(code); return Promise.resolve(); } } };
let cfg = { dock: 'left' };
const h = hang.create({ win, cfg: () => cfg });

const side = (c) => { cfg = c; return h.side(); };
t.check('left dock -> left', side({ dock: 'left' }) === 'left');
t.check('right dock -> right', side({ dock: 'right' }) === 'right');
t.check('top / bottom dock -> center', side({ dock: 'top' }) === 'center' && side({ dock: 'bottom' }) === 'center');
t.check('free (dock null) -> center', side({ dock: null }) === 'center');
t.check('an old setting (no dock): its align side', side({ align: 'left' }) === 'left' && side({}) === 'right');

cfg = { dock: 'left' };
h.sync();
h.sync();
t.check('sync: one send for one side', sent.length === 1 && /dataset\.hang = "left"/.test(sent[0]), JSON.stringify(sent));
cfg = { dock: 'top' };
h.sync();
t.check('sync: a change sends again', sent.length === 2 && /"center"/.test(sent[1]));
h.reset();
h.sync();
t.check('reset (the page reloaded): the next sync sends again', sent.length === 3);
destroyed = true;
cfg = { dock: 'right' };
h.sync();
t.check('a destroyed window: nothing sent', sent.length === 3);

process.exitCode = t.done() ? 0 : 1;
