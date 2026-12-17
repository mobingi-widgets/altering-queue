// connector.js - the game's AI connector (MabinogiMobile_CLI.exe), called straight from Node (no Python, nothing of the
// workspace): the altering queues (get_altering_works), the works a facility can take (get_alterable_items - its slots,
//   slots.js) and collecting one facility (complete_altering_work).
// - Only these three: ALLOWED - anything else, above all the paid execute_*, is refused here, before a process starts.
//   All are free.
// - The exe: shared/findcli.js (MOBINGI_CLI, the registry's install folder, a running game's folder, Program Files (x86) on
//   C: - F:, PATH - the same file as the other apps); a 'noexe' says where it looked.
// - A body: ASCII as it is, anything else as base64:<utf-8> - Windows eats Korean in argv (the item names are Korean).
// - A failure throws { status }: 'off' (exit 5 - the game's "MM AI 에이전트 활성화" off, or no game: quiet),
//   'noexe', 'blocked' (the game's hourly AI check up), 'timeout', 'bad' (an odd answer), 'refused'.
// - Inside the mobingi-addon host execFile is the host's game broker: reads may come from its cache of at least 5 s
//   (docs/game-broker-design.md); fresh asks for a new one (the read right after a collect). Node ignores the option.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { readWorks } = require('./model');
const cli = require('./shared/findcli');

const ALLOWED = new Set(['get_altering_works', 'get_alterable_items', 'complete_altering_work']);
const LAST_PATH = () => path.join(process.env.LOCALAPPDATA || '', 'MabinogiMobileCLI', 'last-response.json');
const READ_TIMEOUT = 20000;
const COLLECT_TIMEOUT = 10 * 60 * 1000;      // a collect walks to the facility; the game itself answers by 9 minutes

// eslint-disable-next-line no-control-regex
const encodeBody = (body) => (/^[\x20-\x7e]*$/.test(body) ? body : `base64:${Buffer.from(body, 'utf8').toString('base64')}`);
const fail = (status, text) => Object.assign(new Error(text), { status });

// exit 5's reason, when the CLI printed one (game_off / option_off)
function reasonOf(stdout) {
  try { return JSON.parse(Buffer.from(stdout || '').toString('utf8')).reason || null; } catch { return null; }
}

// one allowed command -> the parsed body (stdout JSON; an empty stdout -> the CLI's last-response.json if it was written
// just now) | throws (above). raw: the game's own refusals ({ error }) come back as they are (the collect reads them)
async function runCli(command, { body, exe, timeout, fresh = false, raw = false, lastPath = LAST_PATH(), execFileImpl = execFile,
  locate = cli.locate, searched = cli.searched } = {}) {
  if (!ALLOWED.has(command)) throw fail('refused', `보내지 않는 명령: ${command}`);
  const argv = body == null ? [command] : [command, encodeBody(String(body))];
  const file = exe ?? await locate();
  const started = Date.now();
  const options = { windowsHide: true, timeout: timeout ?? (command === 'complete_altering_work' ? COLLECT_TIMEOUT : READ_TIMEOUT),
    encoding: 'buffer', maxBuffer: 16 << 20 };
  if (fresh) options.mobingiFresh = true;
  return new Promise((resolve, reject) => {
    execFileImpl(file, argv, options, (err, stdout) => {
      if (err) {
        if (err.code === 'ENOENT') reject(fail('noexe', ['MabinogiMobile_CLI.exe를 찾지 못함', searched()].filter(Boolean).join(' · ')));
        else if (err.killed) reject(fail('timeout', '응답 시간 초과'));
        else if (err.code === 5) reject(Object.assign(fail('off', '커넥터 꺼짐 (exit 5)'), { reason: reasonOf(stdout) }));
        else reject(fail('bad', `exit ${err.code}`));
        return;
      }
      const out = Buffer.from(stdout || '').toString('utf8').trim();
      let parsed;
      if (out) {
        try { parsed = JSON.parse(out); } catch { reject(fail('bad', 'JSON이 아닌 응답')); return; }
      } else {
        try {
          if (fs.statSync(lastPath).mtimeMs < started - 1000) throw new Error('old');
          parsed = JSON.parse(fs.readFileSync(lastPath, 'utf8'));
        } catch { reject(fail('bad', '빈 응답')); return; }
      }
      if (raw && parsed && typeof parsed === 'object') { resolve(parsed); return; }
      if (parsed && (parsed.status === 'blocked' || parsed.error === 'blocked')) reject(fail('blocked', String(parsed.kind || 'blocked')));
      else if (!parsed || parsed.error || parsed.status === 'rejected') reject(fail('bad', String(parsed?.error || parsed?.status || '응답 없음')));
      else resolve(parsed);
    });
  });
}

// the queues -> [{ name, facility, state, left }]
async function works(run = (command, o) => runCli(command, o), { fresh = false } = {}) {
  const response = await run('get_altering_works', { fresh });
  try { return readWorks(response); } catch (e) { throw fail('bad', e.message); }
}

// every 가공 work with whether it can be registered now -> the connector's rows
async function alterables(run = (command, o) => runCli(command, o)) {
  const response = await run('get_alterable_items', {});
  const rows = Array.isArray(response) ? response : response?.items;
  if (!Array.isArray(rows)) throw fail('bad', 'get_alterable_items 응답에 items가 없습니다');
  return rows.filter((row) => row && typeof row.DisplayName === 'string');
}

// collect the facility that makes `name` (every finished work there) -> { ok: true, collected } |
// { ok: false, code, kind?, message } (the game refused or stopped it - not thrown: the page says why) | throws (above)
async function collect(name, run = (command, o) => runCli(command, o)) {
  const r = await run('complete_altering_work', { body: JSON.stringify({ displayName: name }), raw: true });
  if (r.result === 'stopped_by_user') return { ok: false, code: 'stopped_by_user', message: '' };
  const code = r.error || (['rejected', 'invalid_body', 'blocked'].includes(r.status) ? r.status : null);
  if (code) return { ok: false, code: String(code), kind: r.kind ? String(r.kind) : undefined, message: String(r.message || '') };
  return { ok: true, collected: r.collected ?? null };
}

module.exports = { works, alterables, collect, runCli, encodeBody, ALLOWED };
