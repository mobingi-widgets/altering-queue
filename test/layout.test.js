// The app's files: src/shared is a byte-for-byte copy of the other overlays' (the 망호 스캐너 beside this folder, when it
// is there), the notice (a version, its <style> under the CSP hash, what it must say), the page titles (this app's
// name), the ☰ pictures, the data folder's name, .ps1 ASCII + CRLF, no game pictures.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const t = require('./lib/check')();

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const SHARED = path.join(SRC, 'shared');

// ------------------------------------------------------------- shared copy
const other = path.join(ROOT, '..', 'mangho-scanner', 'src', 'shared');
if (fs.existsSync(other)) {
  const mine = fs.readdirSync(SHARED).sort();
  const theirs = fs.readdirSync(other).sort();
  t.check('src/shared: the same files as 망호 스캐너\'s', mine.join() === theirs.join(), `${mine.filter((f) => !theirs.includes(f))} / ${theirs.filter((f) => !mine.includes(f))}`);
  const diff = mine.filter((f) => theirs.includes(f) && !fs.readFileSync(path.join(SHARED, f)).equals(fs.readFileSync(path.join(other, f))));
  t.check('src/shared: byte for byte', diff.length === 0, diff.join());
} else {
  t.check('src/shared: there (no 망호 스캐너 beside to compare)', fs.existsSync(path.join(SHARED, 'dock.js')));
}

// ----------------------------------------------------------------- notice
const notice = fs.readFileSync(path.join(SRC, 'notice.html'), 'utf8');
t.check('notice: a version', /<meta name="notice-version" content="\d+">/.test(notice));
const style = /<style>([\s\S]*?)<\/style>/.exec(notice)[1];
const hash = crypto.createHash('sha256').update(style).digest('base64');
t.check('notice: its <style> under the CSP hash', notice.includes(`'sha256-${hash}'`), hash);
t.check('notice: the two commands, no wings, where it saves, how to delete, the icons are fan work',
  /get_altering_works/.test(notice) && /complete_altering_work/.test(notice) && /정령의 날개/.test(notice)
  && /altering-queue/.test(notice) && /지웁니다/.test(notice) && /팬이 다시 그린/.test(notice));
t.check('notice: none of 무게추\'s words left', !/무게추|weight-widget|보관처|get_items|get_inventory/.test(notice));

// ---------------------------------------------------------------- window titles: this app's name
const titles = fs.readdirSync(SRC).filter((f) => f.endsWith('.html')).map((f) => [f, (/<title>([^<]*)<\/title>/.exec(fs.readFileSync(path.join(SRC, f), 'utf8')) || [])[1] || '']);
const foreign = titles.filter(([, x]) => !x.startsWith('가공 대기열'));
t.check('every page title of this app', foreign.length === 0, JSON.stringify(foreign));
const mainSrc = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
t.check('no other app\'s name left in the app code', !fs.readdirSync(SRC).filter((f) => /\.(js|html|css)$/.test(f) && f !== 'item-icons.js')
  .some((f) => /무게추|weight-widget|weightWidget|weight-state|weight-ui/.test(fs.readFileSync(path.join(SRC, f), 'utf8'))));

// ---------------------------------------------------------------- menu pictures exist
const menuJs = fs.readFileSync(path.join(SHARED, 'menu.js'), 'utf8');
const known = new Set([...menuJs.matchAll(/^\s{2}([a-z]+): '/gm)].map((m) => m[1]));
const asked = [...new Set([...mainSrc.matchAll(/\bicon: '([a-z]+)'/g)].map((m) => m[1]))];
t.check('every ☰ picture main.js asks for is in shared/menu.js', known.size > 5 && asked.every((i) => known.has(i)), asked.filter((i) => !known.has(i)).join());

// ---------------------------------------------------------------- the data folder (%APPDATA%\altering-queue)
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
t.check('package.json name altering-queue, no productName', pkg.name === 'altering-queue' && !('productName' in pkg));
t.check('main.js: app.setName(\'altering-queue\')', /app\.setName\('altering-queue'\)/.test(mainSrc));
t.check('the build keeps that name', /name: 'altering-queue'/.test(fs.readFileSync(path.join(ROOT, 'scripts', 'build_exe.js'), 'utf8')));
t.check('the host\'s game broker may cache the reads (package.json mobingi.gameCache)', pkg.mobingi?.gameCache === 1);

// ---------------------------------------------------------------- scripts, pictures
for (const f of ['gamewin.ps1']) {
  const b = fs.readFileSync(path.join(SRC, f));
  t.check(`${f}: ASCII`, [...b].every((c) => c < 128));
  const s = b.toString('latin1');
  t.check(`${f}: CRLF only`, !/[^\r]\n/.test(s) && /\r\n/.test(s));
}
const pictures = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pictures(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const images = pictures(path.join(ROOT, 'assets')).filter((f) => /\.(png|jpe?g|ico)$/i.test(f)).map((f) => path.basename(f));
t.check('assets: only the app\'s own icon and tray pictures', images.every((f) => /^(icon|tray(@2x)?)\.png$/.test(f)), images.join());

process.exitCode = t.done() ? 0 : 1;
