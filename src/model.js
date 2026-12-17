// model.js - get_altering_works -> the six facilities and their queues (pure; main.js reads, renderer.js draws).
//  - The facilities are the game's six, always in this order; a work at a facility not listed here (a new one after a
//    game update) gets a row of its own after them.
//  - A facility holds 2 - 8 works by its level (slots.js), run one after another.
//  - A work's length (가공 시간): the game gives a work that has not started its full time as RemainingSeconds, so the
//    length of a product at a facility is learned from those (measured 12-11: 목재+ 360 s where the client's sheet says
//    1080 - the sheet's numbers are not what the game runs). A running work whose length was never seen: what it had
//    left when first seen (its ring starts empty then, never ahead of the game).
//  - Season 3 (12-17): one name can be two works - 목재 (45 s) and 대량 가공 목재 (675 s). Both lengths are kept, and a
//    running one takes the length it had as the first waiting work of its queue; not seen waiting, with more than one
//    length possible, it is taken as never seen.
'use strict';

const FACILITIES = ['금속 가공 시설', '목재 가공 시설', '옷감 가공 시설', '가죽 가공 시설', '약품 가공 시설', '식재료 가공 시설'];
const SHORT = (facility) => facility.replace(/\s*가공 시설$/, '');

const stateOf = (w) => (w.IsCompleted || w.State === 'Completed' ? 'done' : w.State === 'InProgress' ? 'run' : 'wait');
const seconds = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

// the connector's answer -> [{ name, facility, state: done | run | wait, left }] (the game's order) | throws
function readWorks(response) {
  const list = Array.isArray(response) ? response : response?.works;
  if (!Array.isArray(list)) throw new Error('get_altering_works 응답에 works가 없습니다');
  return list.filter((w) => w && typeof w.DisplayName === 'string' && typeof w.FacilityName === 'string').map((w) => {
    const state = stateOf(w);
    return { name: w.DisplayName, facility: w.FacilityName, state, left: state === 'done' ? 0 : seconds(w.RemainingSeconds) };
  });
}

const key = (facility, name) => `${facility}|${name}`;

const KEPT = 4;                    // lengths kept a name, the newest first (a faster facility, an event, 대량 가공)
const knownOf = (lengths, facility, name) => [lengths[key(facility, name)] ?? []].flat();

// what a read teaches about lengths: every waiting work's full time -> a new map (the old one when nothing changed).
// One length is a number, several a list.
function learn(lengths, works) {
  let next = lengths;
  for (const w of works) {
    if (w.state !== 'wait' || !w.left) continue;
    const known = knownOf(next, w.facility, w.name);
    if (known.includes(w.left)) continue;
    if (next === lengths) next = { ...lengths };
    const list = [w.left, ...known].slice(0, KEPT);
    next[key(w.facility, w.name)] = list.length === 1 ? list[0] : list;
  }
  return next;
}

// the running work of a queue: its whole time. seen (main.js's own map, updated here) keeps each facility's running
// work - { name, left, length, at } - and its first waiting one; at = when the works were read (ms)
const DRIFT = 20;                  // s a work's time left may be off between two reads and still be the same work
function runLength(w, queue, lengths, seen, at) {
  const before = seen.get(w.facility);
  const passed = before && at && before.at ? (at - before.at) / 1000 : null;
  const same = before && before.name === w.name && w.left <= before.left &&
    (passed === null || Math.abs(before.left - passed - w.left) <= DRIFT);
  let length;
  if (same) length = before.length;
  else if (before?.next?.name === w.name && before.next.left >= w.left) length = before.next.left;
  else {
    const fits = knownOf(lengths, w.facility, w.name).filter((s) => s >= w.left);
    length = fits.length === 1 ? fits[0] : w.left;
  }
  const next = queue.find((x) => x.state === 'wait' && x.left);
  seen.set(w.facility, { name: w.name, left: w.left, length, at, next: next ? { name: next.name, left: next.left } : null });
  return length;
}

function lengthOf(w, queue, lengths, seen, at) {
  if (w.state === 'run') return w.left == null ? null : runLength(w, queue, lengths, seen, at);
  if (w.state === 'wait' && w.left) return w.left;
  const known = knownOf(lengths, w.facility, w.name);
  return known.length === 1 ? known[0] : null;
}

// the works -> the facilities: { facility, short, works: [{ name, state, left, length }], done, running, waiting,
// slots (how many works it holds | null: not read yet), next (s to the running one's end | null), all (s until all end | null) } - left as of the read (the page counts down)
function facilities(works, lengths = {}, seen = new Map(), at = null, slots = {}) {
  const names = [...FACILITIES, ...new Set(works.map((w) => w.facility).filter((f) => !FACILITIES.includes(f)))];
  for (const f of [...seen.keys()]) if (!works.some((w) => w.state === 'run' && w.facility === f)) seen.delete(f);
  return names.map((facility) => {
    const here = works.filter((w) => w.facility === facility);
    const queue = here.map((w) => ({ name: w.name, state: w.state, left: w.left, length: lengthOf(w, here, lengths, seen, at) }));
    const run = queue.find((w) => w.state === 'run');
    const waiting = queue.filter((w) => w.state === 'wait');
    const all = run && run.left != null && waiting.every((w) => w.left != null)
      ? run.left + waiting.reduce((n, w) => n + w.left, 0) : null;
    return { facility, short: SHORT(facility), slots: slots[facility] ?? null, works: queue, done: queue.filter((w) => w.state === 'done').length,
      running: run ? 1 : 0, waiting: waiting.length, next: run?.left ?? null, all };
  });
}

// one facility's finished work to name in complete_altering_work (it collects every finished one there) | null
const collectName = (facility, works) => works.find((w) => w.facility === facility && w.state === 'done')?.name ?? null;

// lengths.json as saved -> only "facility|product": whole seconds 1 s - 7 days, one or a list of them
function cleanLengths(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const list = [v].flat().filter((s) => Number.isInteger(s) && s > 0 && s <= 7 * 86400).slice(0, KEPT);
    if (/^[^|]+\|[^|]+$/.test(k) && list.length) out[k] = list.length === 1 ? list[0] : list;
  }
  return out;
}

module.exports = { FACILITIES, SHORT, readWorks, learn, facilities, collectName, cleanLengths, key };
